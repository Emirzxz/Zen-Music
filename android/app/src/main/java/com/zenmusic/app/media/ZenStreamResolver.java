package com.zenmusic.app.media;

import android.net.Uri;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSpec;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@OptIn(markerClass = UnstableApi.class)
public final class ZenStreamResolver {
    public static final String SCHEME_ZENTRACK = "zentrack";
    public static final String USER_AGENT =
            "Mozilla/5.0 (Linux; Android 14; Zen-Music) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    public static final String MUSICMU_API_URL = "https://www.musicmu.my.id/api/a";
    public static final String MUSICMU_REFERER = "https://www.musicmu.my.id/";
    private static final long CACHE_TTL_MS = 10L * 60L * 1000L;

    private static final String[] PIPED_FALLBACK_INSTANCES = new String[]{
            "https://pipedapi.kavin.rocks",
            "https://api.piped.private.coffee"
    };

    private static final class ResolvedStream {
        final String url;
        final Map<String, String> headers;
        final long expiresAtMs;

        ResolvedStream(String url, Map<String, String> headers, long expiresAtMs) {
            this.url = url;
            this.headers = headers;
            this.expiresAtMs = expiresAtMs;
        }
    }

    private final ConcurrentHashMap<String, ResolvedStream> streamCache = new ConcurrentHashMap<>();

    @Nullable
    private ZenDownloadManager downloadManager;

    public void setDownloadManager(@Nullable ZenDownloadManager downloadManager) {
        this.downloadManager = downloadManager;
    }

    @NonNull
    public static Uri buildTrackUri(@NonNull String videoId) {
        return Uri.parse(SCHEME_ZENTRACK + "://stream/" + Uri.encode(videoId));
    }

    public void invalidate(@NonNull String videoId) {
        streamCache.remove(videoId);
    }

    /**
     * Resolves and returns the real, directly-streamable audio URL for a videoId
     * (following redirects and JSON extraction). Used by the download manager to
     * fetch bytes for offline storage.
     *
     * @return the resolved audio URL, or null if resolution failed.
     */
    @Nullable
    public String resolveAudioUrl(@NonNull String videoId) {
        try {
            ResolvedStream resolved = resolveForVideoId(videoId.trim());
            return resolved != null ? resolved.url : null;
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * Resolves and caches stream URLs for the given video IDs in the background
     * so that track transitions start instantly without a fresh HTTP probe.
     * Failures are swallowed — a later on-demand resolve will still work.
     */
    public void prefetch(@NonNull List<String> videoIds) {
        if (videoIds == null || videoIds.isEmpty()) return;
        for (String id : videoIds) {
            if (id == null || id.trim().isEmpty()) continue;
            String key = id.trim();
            if (streamCache.containsKey(key)) continue;
            try {
                resolveForVideoId(key);
            } catch (Exception ignored) {
                // Best-effort prefetch; on-demand resolve will retry later
            }
        }
    }

    @NonNull
    public DataSpec resolveDataSpec(@NonNull DataSpec dataSpec) throws IOException {
        Uri uri = dataSpec.uri;
        if (!SCHEME_ZENTRACK.equalsIgnoreCase(uri.getScheme())) {
            return dataSpec;
        }

        String videoId = uri.getLastPathSegment();
        if (videoId == null || videoId.trim().isEmpty()) {
            throw new IOException("Invalid zentrack URI: missing videoId");
        }

        // Offline playback: if the track is downloaded locally, play the local file
        // instead of resolving the remote stream. This enables true offline playback.
        if (downloadManager != null) {
            Uri localUri = downloadManager.getFileUri(videoId.trim());
            if (localUri != null) {
                return dataSpec.withUri(localUri);
            }
        }

        ResolvedStream resolved = resolveForVideoId(videoId.trim());
        DataSpec updated = dataSpec.withUri(Uri.parse(resolved.url));
        if (!resolved.headers.isEmpty()) {
            updated = updated.withAdditionalHeaders(resolved.headers);
        }
        return updated;
    }

    @NonNull
    private ResolvedStream resolveForVideoId(@NonNull String videoId) throws IOException {
        long now = System.currentTimeMillis();
        ResolvedStream cached = streamCache.get(videoId);
        if (cached != null && now < cached.expiresAtMs) {
            return cached;
        }

        IOException primaryFailure = null;
        try {
            ResolvedStream musicmu = resolveFromMusicmu(videoId);
            if (musicmu != null) {
                pruneCacheIfNeeded();
                streamCache.put(videoId, musicmu);
                return musicmu;
            }
        } catch (IOException ex) {
            primaryFailure = ex;
        }

        ResolvedStream fallback = resolveFromPiped(videoId);
        if (fallback != null) {
            pruneCacheIfNeeded();
            streamCache.put(videoId, fallback);
            return fallback;
        }

        if (primaryFailure != null) {
            throw primaryFailure;
        }
        throw new IOException("Gagal memuat stream audio untuk lagu " + videoId);
    }

    @Nullable
    private ResolvedStream resolveFromMusicmu(@NonNull String videoId) throws IOException {
        String encodedId = URLEncoder.encode(videoId, "UTF-8");
        String currentUrl = MUSICMU_API_URL + "?op=audio&id=" + encodedId;

        for (int hop = 0; hop < 4; hop++) {
            HttpURLConnection conn = null;
            try {
                URL parsedUrl = new URL(currentUrl);
                conn = (HttpURLConnection) parsedUrl.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                conn.setRequestMethod("GET");
                conn.setRequestProperty("User-Agent", USER_AGENT);
                conn.setRequestProperty("Accept", "*/*");
                conn.setRequestProperty("Accept-Encoding", "identity");
                conn.setRequestProperty("Connection", "keep-alive");
                if (isMusicmuHost(parsedUrl.getHost())) {
                    conn.setRequestProperty("Referer", MUSICMU_REFERER);
                }

                int code = conn.getResponseCode();
                if (code == HttpURLConnection.HTTP_MOVED_PERM
                        || code == HttpURLConnection.HTTP_MOVED_TEMP
                        || code == HttpURLConnection.HTTP_SEE_OTHER
                        || code == 307
                        || code == 308) {
                    String location = conn.getHeaderField("Location");
                    if (location == null || location.trim().isEmpty()) {
                        return null;
                    }
                    URL nextUrl = new URL(parsedUrl, location.trim());
                    String nextStr = nextUrl.toString();
                    // If redirected to an external audio CDN (e.g. googlevideo.com), hand off directly to ExoPlayer
                    if (!isMusicmuHost(nextUrl.getHost())) {
                        return new ResolvedStream(
                                nextStr,
                                Collections.emptyMap(),
                                System.currentTimeMillis() + CACHE_TTL_MS
                        );
                    }
                    currentUrl = nextStr;
                    continue;
                }

                if (code >= 200 && code < 300) {
                    String contentType = conn.getContentType();
                    String ctLower = contentType != null ? contentType.toLowerCase(Locale.US) : "";

                    if (ctLower.contains("application/json") || ctLower.startsWith("text/")) {
                        String body = readBoundedUtf8(conn.getInputStream(), 65536);
                        String extracted = extractUrlFromJson(body);
                        if (extracted != null && extracted.startsWith("http")) {
                            URL target = new URL(extracted);
                            Map<String, String> hdrs = isMusicmuHost(target.getHost())
                                    ? buildMusicmuHeaders()
                                    : Collections.emptyMap();
                            return new ResolvedStream(
                                    extracted,
                                    hdrs,
                                    System.currentTimeMillis() + CACHE_TTL_MS
                            );
                        }
                        return null;
                    }

                    // Direct binary audio/video stream from endpoint — disconnect probe immediately
                    // so ExoPlayer streams it directly with HTTP Range support.
                    Map<String, String> hdrs = isMusicmuHost(parsedUrl.getHost())
                            ? buildMusicmuHeaders()
                            : Collections.emptyMap();
                    return new ResolvedStream(
                            currentUrl,
                            hdrs,
                            System.currentTimeMillis() + CACHE_TTL_MS
                    );
                }

                throw new IOException("Musicmu audio HTTP " + code);
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }
        return null;
    }

    @Nullable
    private ResolvedStream resolveFromPiped(@NonNull String videoId) {
        for (String base : PIPED_FALLBACK_INSTANCES) {
            HttpURLConnection conn = null;
            try {
                String encodedId = URLEncoder.encode(videoId, "UTF-8");
                URL url = new URL(base + "/streams/" + encodedId);
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(6000);
                conn.setRequestMethod("GET");
                conn.setRequestProperty("User-Agent", USER_AGENT);
                conn.setRequestProperty("Accept", "application/json");

                if (conn.getResponseCode() != 200) {
                    continue;
                }

                String jsonText = readBoundedUtf8(conn.getInputStream(), 262144);
                JSONObject root = new JSONObject(jsonText);
                JSONArray audioStreams = root.optJSONArray("audioStreams");
                if (audioStreams == null || audioStreams.length() == 0) {
                    continue;
                }

                String bestUrl = null;
                int bestScore = -1;
                for (int i = 0; i < audioStreams.length(); i++) {
                    JSONObject item = audioStreams.optJSONObject(i);
                    if (item == null) continue;
                    String streamUrl = item.optString("url", "").trim();
                    if (!streamUrl.startsWith("http")) continue;
                    String mime = item.optString("mimeType", "").toLowerCase(Locale.US);
                    int bitrate = item.optInt("bitrate", 0);
                    int m4aBonus = mime.contains("mp4") ? 1_000_000 : 0;
                    int score = m4aBonus + bitrate;
                    if (score > bestScore) {
                        bestScore = score;
                        bestUrl = streamUrl;
                    }
                }

                if (bestUrl != null) {
                    return new ResolvedStream(
                            bestUrl,
                            Collections.emptyMap(),
                            System.currentTimeMillis() + CACHE_TTL_MS
                    );
                }
            } catch (Exception ignored) {
                // Try next Piped instance
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }
        return null;
    }

    @NonNull
    public static List<ZenTrackItem> fetchRadioTracks(@NonNull String seedVideoId) {
        List<ZenTrackItem> result = new ArrayList<>();
        HttpURLConnection conn = null;
        try {
            String encodedId = URLEncoder.encode(seedVideoId, "UTF-8");
            URL url = new URL(MUSICMU_API_URL + "?op=radio&id=" + encodedId);
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(6500);
            conn.setReadTimeout(6500);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("User-Agent", USER_AGENT);
            conn.setRequestProperty("Referer", MUSICMU_REFERER);
            conn.setRequestProperty("Accept", "application/json");

            if (conn.getResponseCode() >= 200 && conn.getResponseCode() < 300) {
                String body = readBoundedUtf8(conn.getInputStream(), 262144);
                JSONArray arr = new JSONArray(body);
                for (int i = 0; i < arr.length() && result.size() < 20; i++) {
                    ZenTrackItem item = ZenTrackItem.fromJson(arr.optJSONObject(i));
                    if (item != null) {
                        result.add(item);
                    }
                }
            }
        } catch (Exception ignored) {
            // Best-effort radio fetch in background
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
        return result;
    }

    @Nullable
    private static String extractUrlFromJson(@NonNull String jsonBody) {
        try {
            JSONObject obj = new JSONObject(jsonBody);
            String direct = firstHttpUrl(obj, "url", "audioUrl", "stream", "src");
            if (direct != null) return direct;

            JSONObject nestedResult = obj.optJSONObject("result");
            if (nestedResult != null) {
                String fromRes = firstHttpUrl(nestedResult, "url", "audioUrl", "stream", "src");
                if (fromRes != null) return fromRes;
            }

            JSONObject nestedData = obj.optJSONObject("data");
            if (nestedData != null) {
                return firstHttpUrl(nestedData, "url", "audioUrl", "stream", "src");
            }
        } catch (Exception ignored) {
            // Invalid JSON
        }
        return null;
    }

    @Nullable
    private static String firstHttpUrl(@NonNull JSONObject obj, @NonNull String... keys) {
        for (String k : keys) {
            String v = obj.optString(k, "").trim();
            if (v.startsWith("http://") || v.startsWith("https://")) {
                return v;
            }
        }
        return null;
    }

    public static boolean isMusicmuHost(@Nullable String host) {
        if (host == null) return false;
        String lower = host.toLowerCase(Locale.US);
        return lower.equals("musicmu.my.id") || lower.endsWith(".musicmu.my.id");
    }

    @NonNull
    private static Map<String, String> buildMusicmuHeaders() {
        Map<String, String> map = new HashMap<>();
        map.put("Referer", MUSICMU_REFERER);
        return map;
    }

    @NonNull
    private static String readBoundedUtf8(@NonNull InputStream in, int maxBytes) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[4096];
        int total = 0;
        int read;
        while ((read = in.read(chunk)) != -1) {
            int allowed = Math.min(read, maxBytes - total);
            if (allowed > 0) {
                buffer.write(chunk, 0, allowed);
                total += allowed;
            }
            if (total >= maxBytes) break;
        }
        return new String(buffer.toByteArray(), StandardCharsets.UTF_8);
    }

    private void pruneCacheIfNeeded() {
        if (streamCache.size() <= 100) return;
        long now = System.currentTimeMillis();
        for (Map.Entry<String, ResolvedStream> entry : streamCache.entrySet()) {
            if (now >= entry.getValue().expiresAtMs) {
                streamCache.remove(entry.getKey());
            }
        }
    }
}
