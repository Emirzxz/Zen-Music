package com.zenmusic.app.media;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.getcapacitor.JSObject;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Manages downloading audio streams to local device storage for offline playback.
 *
 * <p>Resolves the real audio URL via {@link ZenStreamResolver}, streams the bytes to
 * {@code filesDir/zenmusic/downloads/<videoId>.audio}, and keeps a persisted manifest
 * of completed downloads. {@link ZenStreamResolver} consults this manager so that
 * ExoPlayer automatically plays the local file when a track is downloaded — enabling
 * true offline playback without changing the playback pipeline.</p>
 */
public final class ZenDownloadManager {
    private static final String TAG = "ZenDownloadManager";
    private static final String PREFS_NAME = "zenmusic_downloads";
    private static final String KEY_MANIFEST = "download_manifest";
    private static final String DOWNLOADS_DIR = "zenmusic/downloads";

    private final Context context;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newFixedThreadPool(2);
    private final ZenStreamResolver streamResolver;

    /** videoId -> DownloadTask (active or completed tracking) */
    private final Map<String, DownloadTask> activeTasks = new ConcurrentHashMap<>();

    public ZenDownloadManager(@NonNull Context context, @NonNull ZenStreamResolver streamResolver) {
        this.context = context.getApplicationContext();
        this.streamResolver = streamResolver;
    }

    public enum Status {
        NOT_DOWNLOADED,
        DOWNLOADING,
        COMPLETED,
        FAILED
    }

    public static final class DownloadedTrack {
        public final String videoId;
        public final String title;
        public final String artist;
        public final String artwork;
        public final long durationSec;
        public final long sizeBytes;
        public final long downloadedAt;

        public DownloadedTrack(
                @NonNull String videoId,
                @NonNull String title,
                @NonNull String artist,
                @NonNull String artwork,
                long durationSec,
                long sizeBytes,
                long downloadedAt
        ) {
            this.videoId = videoId;
            this.title = title;
            this.artist = artist;
            this.artwork = artwork;
            this.durationSec = durationSec;
            this.sizeBytes = sizeBytes;
            this.downloadedAt = downloadedAt;
        }
    }

    private static final class DownloadTask {
        final String videoId;
        final String title;
        final String artist;
        final String artwork;
        final long durationSec;
        volatile long bytesDownloaded = 0L;
        volatile long totalBytes = 0L;
        volatile boolean cancelled = false;
        volatile boolean completed = false;
        volatile boolean failed = false;

        DownloadTask(
                @NonNull String videoId,
                @NonNull String title,
                @NonNull String artist,
                @NonNull String artwork,
                long durationSec
        ) {
            this.videoId = videoId;
            this.title = title;
            this.artist = artist;
            this.artwork = artwork;
            this.durationSec = durationSec;
        }
    }

    public Status getStatus(@NonNull String videoId) {
        DownloadTask task = activeTasks.get(videoId);
        if (task != null) {
            if (task.completed) return Status.COMPLETED;
            if (task.failed) return Status.FAILED;
            return Status.DOWNLOADING;
        }
        return isDownloaded(videoId) ? Status.COMPLETED : Status.NOT_DOWNLOADED;
    }

    public boolean isDownloaded(@NonNull String videoId) {
        return getDownloadedFile(videoId) != null;
    }

    @Nullable
    public Uri getFileUri(@NonNull String videoId) {
        File f = getDownloadedFile(videoId);
        if (f != null && f.exists()) {
            return Uri.fromFile(f);
        }
        return null;
    }

    @Nullable
    private File getDownloadedFile(@NonNull String videoId) {
        File dir = new File(context.getFilesDir(), DOWNLOADS_DIR);
        File f = new File(dir, safeFileName(videoId));
        return f.exists() ? f : null;
    }

    public List<DownloadedTrack> getAllDownloads() {
        List<DownloadedTrack> result = new ArrayList<>();
        Map<String, JSONObject> manifest = loadManifest();
        for (Map.Entry<String, JSONObject> entry : manifest.entrySet()) {
            JSONObject obj = entry.getValue();
            if (obj == null) continue;
            if (getDownloadedFile(entry.getKey()) == null) continue;
            result.add(new DownloadedTrack(
                    entry.getKey(),
                    obj.optString("title", "Unknown"),
                    obj.optString("artist", "Unknown"),
                    obj.optString("artwork", ""),
                    obj.optLong("durationSec", 0L),
                    obj.optLong("sizeBytes", 0L),
                    obj.optLong("downloadedAt", 0L)
            ));
        }
        return result;
    }

    public long getTotalDownloadedSizeBytes() {
        long total = 0L;
        File dir = new File(context.getFilesDir(), DOWNLOADS_DIR);
        File[] files = dir.listFiles();
        if (files != null) {
            for (File f : files) {
                if (f.isFile()) total += f.length();
            }
        }
        return total;
    }

    /**
     * Starts (or resumes) downloading a track. Returns the current status.
     */
    public Status downloadTrack(
            @NonNull String videoId,
            @NonNull String title,
            @NonNull String artist,
            @NonNull String artwork,
            long durationSec
    ) {
        if (isDownloaded(videoId)) return Status.COMPLETED;

        DownloadTask existing = activeTasks.get(videoId);
        if (existing != null && !existing.completed && !existing.failed) {
            return Status.DOWNLOADING;
        }

        DownloadTask task = new DownloadTask(videoId, title, artist, artwork, durationSec);
        activeTasks.put(videoId, task);
        executor.execute(() -> runDownload(task));
        return Status.DOWNLOADING;
    }

    private void runDownload(@NonNull DownloadTask task) {
        File dir = new File(context.getFilesDir(), DOWNLOADS_DIR);
        if (!dir.exists() && !dir.mkdirs()) {
            failTask(task, "Gagal membuat folder penyimpanan");
            return;
        }
        File tempFile = new File(dir, safeFileName(task.videoId) + ".tmp");
        File finalFile = new File(dir, safeFileName(task.videoId));

        try {
            String audioUrl = resolveStream(task.videoId);
            if (audioUrl == null || audioUrl.isEmpty()) {
                failTask(task, "Gagal resolve URL audio untuk download");
                return;
            }

            HttpURLConnection conn = null;
            try {
                URL url = new URL(audioUrl);
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                conn.setRequestMethod("GET");
                conn.setInstanceFollowRedirects(true);
                conn.setRequestProperty("User-Agent", ZenStreamResolver.USER_AGENT);
                conn.setRequestProperty("Accept", "*/*");
                conn.setRequestProperty("Accept-Encoding", "identity");
                if (ZenStreamResolver.isMusicmuHost(url.getHost())) {
                    conn.setRequestProperty("Referer", ZenStreamResolver.MUSICMU_REFERER);
                }

                int code = conn.getResponseCode();
                if (code < 200 || code >= 400) {
                    failTask(task, "Server audio tidak merespons (HTTP " + code + ")");
                    return;
                }

                long contentLength = conn.getContentLengthLong();
                task.totalBytes = contentLength > 0 ? contentLength : 0L;

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(tempFile)) {
                    byte[] buffer = new byte[64 * 1024];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        if (task.cancelled) {
                            out.close();
                            deleteQuietly(tempFile);
                            activeTasks.remove(task.videoId);
                            return;
                        }
                        out.write(buffer, 0, read);
                        task.bytesDownloaded += read;
                        // Report progress periodically
                        if (task.bytesDownloaded % (256 * 1024) < read) {
                            reportProgress(task);
                        }
                    }
                }

                if (task.cancelled) {
                    deleteQuietly(tempFile);
                    activeTasks.remove(task.videoId);
                    return;
                }

                // Rename temp -> final
                if (finalFile.exists()) deleteQuietly(finalFile);
                if (!tempFile.renameTo(finalFile)) {
                    // Fallback: copy
                    if (!tempFile.renameTo(new File(dir, safeFileName(task.videoId) + ".rename"))) {
                        failTask(task, "Gagal menyimpan file audio");
                        return;
                    }
                }

                long finalSize = finalFile.exists() ? finalFile.length() : task.bytesDownloaded;
                task.completed = true;
                task.totalBytes = finalSize;
                saveManifestEntry(task.videoId, task, finalSize);
                activeTasks.remove(task.videoId);
                reportCompleted(task, finalSize);
            } finally {
                if (conn != null) conn.disconnect();
            }
        } catch (Exception e) {
            failTask(task, e.getMessage() != null ? e.getMessage() : "Gagal download lagu");
        }
    }


    @Nullable
    private String resolveStream(@NonNull String videoId) {
        // Reuse the resolver's redirect/JSON handling to obtain the real audio URL.
        return streamResolver.resolveAudioUrl(videoId);
    }

    public void cancelDownload(@NonNull String videoId) {
        DownloadTask task = activeTasks.get(videoId);
        if (task != null) {
            task.cancelled = true;
        }
    }

    public boolean deleteDownload(@NonNull String videoId) {
        cancelDownload(videoId);
        File f = getDownloadedFile(videoId);
        boolean deleted = false;
        if (f != null && f.exists()) {
            deleted = f.delete();
        }
        if (deleted) {
            removeManifestEntry(videoId);
        }
        return deleted;
    }

    private void failTask(@NonNull DownloadTask task, @Nullable String message) {
        task.failed = true;
        deleteQuietly(new File(context.getFilesDir(), DOWNLOADS_DIR + "/" + safeFileName(task.videoId) + ".tmp"));
        activeTasks.remove(task.videoId);
        mainHandler.post(() -> {
            JSObject payload = new JSObject();
            payload.put("videoId", task.videoId);
            payload.put("status", "failed");
            payload.put("errorMessage", message != null ? message : "Gagal download lagu");
            ZenMediaPlugin.dispatchDownloadEvent(payload);
        });
    }

    private void reportProgress(@NonNull DownloadTask task) {
        mainHandler.post(() -> {
            JSObject payload = new JSObject();
            payload.put("videoId", task.videoId);
            payload.put("status", "downloading");
            payload.put("bytesDownloaded", task.bytesDownloaded);
            payload.put("totalBytes", task.totalBytes);
            payload.put("progress", task.totalBytes > 0
                    ? Math.min(100, (int) (task.bytesDownloaded * 100 / task.totalBytes))
                    : 0);
            ZenMediaPlugin.dispatchDownloadEvent(payload);
        });
    }

    private void reportCompleted(@NonNull DownloadTask task, long size) {
        mainHandler.post(() -> {
            JSObject payload = new JSObject();
            payload.put("videoId", task.videoId);
            payload.put("status", "completed");
            payload.put("sizeBytes", size);
            payload.put("title", task.title);
            payload.put("artist", task.artist);
            payload.put("artwork", task.artwork);
            payload.put("durationSec", task.durationSec);
            ZenMediaPlugin.dispatchDownloadEvent(payload);
        });
    }

    @NonNull
    private static String safeFileName(@NonNull String videoId) {
        // videoId is Base64url YouTube id — safe, but strip any non-alphanumeric for safety.
        String cleaned = videoId.replaceAll("[^A-Za-z0-9_-]", "");
        return cleaned.isEmpty() ? "track" : cleaned;
    }

    private static void deleteQuietly(@Nullable File f) {
        if (f != null && f.exists()) {
            try {
                f.delete();
            } catch (Exception ignored) {
            }
        }
    }

    // ---- Manifest persistence ----

    private SharedPreferences prefs() {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private void saveManifestEntry(
            @NonNull String videoId,
            @NonNull DownloadTask task,
            long sizeBytes
    ) {
        Map<String, JSONObject> manifest = loadManifest();
        JSONObject obj = new JSONObject();
        try {
            obj.put("title", task.title);
            obj.put("artist", task.artist);
            obj.put("artwork", task.artwork);
            obj.put("durationSec", task.durationSec);
            obj.put("sizeBytes", sizeBytes);
            obj.put("downloadedAt", System.currentTimeMillis());
            manifest.put(videoId, obj);
        } catch (Exception ignored) {
        }
        saveManifest(manifest);
    }

    private void removeManifestEntry(@NonNull String videoId) {
        Map<String, JSONObject> manifest = loadManifest();
        manifest.remove(videoId);
        saveManifest(manifest);
    }

    private Map<String, JSONObject> loadManifest() {
        Map<String, JSONObject> manifest = new HashMap<>();
        String json = prefs().getString(KEY_MANIFEST, null);
        if (json == null || json.isEmpty()) return manifest;
        try {
            JSONObject root = new JSONObject(json);
            Iterator<String> keys = root.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                JSONObject obj = root.optJSONObject(key);
                if (obj != null) manifest.put(key, obj);
            }
        } catch (Exception ignored) {
        }
        return manifest;
    }

    private void saveManifest(@NonNull Map<String, JSONObject> manifest) {
        try {
            JSONObject root = new JSONObject();
            for (Map.Entry<String, JSONObject> entry : manifest.entrySet()) {
                root.put(entry.getKey(), entry.getValue());
            }
            prefs().edit().putString(KEY_MANIFEST, root.toString()).apply();
        } catch (JSONException e) {
            Log.w(TAG, "saveManifest failed", e);
        }
    }

}
