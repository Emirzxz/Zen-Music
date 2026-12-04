package com.zenmusic.app.media;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(name = "ZenMedia")
public class ZenMediaPlugin extends Plugin {
    private static WeakReference<ZenMediaPlugin> activeInstanceRef;

    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;

    private final AudioManager.OnAudioFocusChangeListener focusChangeListener = focusChange -> {
        switch (focusChange) {
            case AudioManager.AUDIOFOCUS_LOSS:
                emitMediaAction("audioFocusLoss", null);
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
                emitMediaAction("audioFocusLossTransient", null);
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                emitMediaAction("audioFocusDuck", null);
                break;
            case AudioManager.AUDIOFOCUS_GAIN:
                emitMediaAction("audioFocusGain", null);
                break;
        }
    };

    @Override
    public void load() {
        super.load();
        activeInstanceRef = new WeakReference<>(this);
        audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
    }

    public static void dispatchActionToJs(String action, @Nullable Long positionMs) {
        if (activeInstanceRef == null) return;
        ZenMediaPlugin instance = activeInstanceRef.get();
        if (instance != null) {
            instance.emitMediaAction(action, positionMs);
        }
    }

    public static void dispatchEventToJs(@NonNull JSObject eventPayload) {
        if (activeInstanceRef == null) return;
        ZenMediaPlugin instance = activeInstanceRef.get();
        if (instance != null) {
            instance.notifyListeners("mediaAction", eventPayload);
        }
    }

    public static void dispatchDownloadEvent(@NonNull JSObject eventPayload) {
        if (activeInstanceRef == null) return;
        ZenMediaPlugin instance = activeInstanceRef.get();
        if (instance != null) {
            instance.notifyListeners("downloadEvent", eventPayload);
        }
    }

    private void emitMediaAction(String action, @Nullable Long positionMs) {
        JSObject payload = new JSObject();
        payload.put("action", action);
        if (positionMs != null) {
            payload.put("positionMs", positionMs);
        }
        notifyListeners("mediaAction", payload);
    }

    @NonNull
    private List<ZenTrackItem> parseTracksArray(@Nullable JSArray rawArray) {
        List<ZenTrackItem> list = new ArrayList<>();
        if (rawArray == null) return list;
        for (int i = 0; i < rawArray.length(); i++) {
            JSONObject obj = rawArray.optJSONObject(i);
            ZenTrackItem item = ZenTrackItem.fromJson(obj);
            if (item != null) {
                list.add(item);
            }
        }
        return list;
    }

    @Nullable
    private static Long readLongNullable(@NonNull JSObject data, @NonNull String key) {
        if (!data.has(key) || data.isNull(key)) return null;
        Object raw = data.opt(key);
        if (raw instanceof Number) {
            return ((Number) raw).longValue();
        }
        try {
            return Long.parseLong(String.valueOf(raw));
        } catch (Exception ignored) {
            return null;
        }
    }

    private static long readLong(@NonNull JSObject data, @NonNull String key, long fallback) {
        Long val = readLongNullable(data, key);
        return val != null ? val : fallback;
    }

    private static int readInt(@NonNull JSObject data, @NonNull String key, int fallback) {
        if (!data.has(key) || data.isNull(key)) return fallback;
        Object raw = data.opt(key);
        if (raw instanceof Number) {
            return ((Number) raw).intValue();
        }
        return fallback;
    }

    @PluginMethod
    public void loadQueue(PluginCall call) {
        List<ZenTrackItem> tracks = parseTracksArray(call.getArray("tracks"));
        JSObject ret = new JSObject();
        if (tracks.isEmpty()) {
            ret.put("started", false);
            call.resolve(ret);
            return;
        }

        // Release any manual WebView audio focus so Native ExoPlayer owns AudioFocus cleanly
        releaseFocusInternal();

        JSObject data = call.getData();
        int startIndex = readInt(data, "startIndex", 0);
        long startPosMs = readLong(data, "startPositionMs", 0L);
        boolean autoplay = Boolean.TRUE.equals(call.getBoolean("autoplay", true));
        boolean shuffle = Boolean.TRUE.equals(call.getBoolean("shuffle", false));
        String repeatMode = call.getString("repeatMode", "off");
        Float volVal = call.getFloat("volume", 0.9f);
        float volume = volVal != null ? volVal : 0.9f;
        boolean pauseOnDisconnect = Boolean.TRUE.equals(call.getBoolean("pauseOnDisconnect", true));
        boolean autoplayRadio = Boolean.TRUE.equals(call.getBoolean("autoplayRadio", true));
        boolean backgroundPlayback = Boolean.TRUE.equals(call.getBoolean("backgroundPlayback", true));

        ZenPlaybackService.QueueLoadRequest req = new ZenPlaybackService.QueueLoadRequest(
                tracks,
                startIndex,
                startPosMs,
                autoplay,
                shuffle,
                repeatMode != null ? repeatMode : "off",
                volume,
                pauseOnDisconnect,
                autoplayRadio,
                backgroundPlayback
        );

        ZenPlaybackService service = ZenPlaybackService.getInstance();
        if (service != null && service.isForegroundStarted()) {
            service.loadQueueFromPlugin(req);
        } else {
            ZenPlaybackService.setPendingLoadRequest(req);
            Intent serviceIntent = new Intent(getContext(), ZenPlaybackService.class);
            serviceIntent.setAction(ZenPlaybackService.ACTION_START_NATIVE_QUEUE);
            ContextCompat.startForegroundService(getContext(), serviceIntent);
        }

        ret.put("started", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void syncQueue(PluginCall call) {
        ZenPlaybackService service = ZenPlaybackService.getInstance();
        if (service != null) {
            List<ZenTrackItem> tracks = parseTracksArray(call.getArray("tracks"));
            int curIdx = readInt(call.getData(), "currentIndex", 0);
            boolean shuffle = Boolean.TRUE.equals(call.getBoolean("shuffle", false));
            String repeatMode = call.getString("repeatMode", "off");
            boolean autoplayRadio = Boolean.TRUE.equals(call.getBoolean("autoplayRadio", true));
            service.syncQueueFromPlugin(
                    tracks,
                    curIdx,
                    shuffle,
                    repeatMode != null ? repeatMode : "off",
                    autoplayRadio
            );
        }
        call.resolve();
    }

    @PluginMethod
    public void controlNative(PluginCall call) {
        ZenPlaybackService service = ZenPlaybackService.getInstance();
        if (service != null) {
            JSObject data = call.getData();
            Boolean play = data.has("play") ? call.getBoolean("play") : null;
            Long seekToMs = readLongNullable(data, "seekToMs");
            Float volume = data.has("volume") ? call.getFloat("volume") : null;
            Boolean shuffle = data.has("shuffle") ? call.getBoolean("shuffle") : null;
            String repeatMode = data.has("repeatMode") ? call.getString("repeatMode") : null;
            Boolean pauseOnDisconnect = data.has("pauseOnDisconnect")
                    ? call.getBoolean("pauseOnDisconnect")
                    : null;
            Boolean autoplayRadio = data.has("autoplayRadio")
                    ? call.getBoolean("autoplayRadio")
                    : null;
            boolean hasSleepTarget = data.has("sleepTimerTargetMs");
            Long sleepTargetMs = readLongNullable(data, "sleepTimerTargetMs");
            Boolean sleepAtEnd = data.has("sleepAtEndOfTrack")
                    ? call.getBoolean("sleepAtEndOfTrack")
                    : null;
            Boolean backgroundPlayback = data.has("backgroundPlayback")
                    ? call.getBoolean("backgroundPlayback")
                    : null;

            service.applyControlsFromPlugin(
                    play,
                    seekToMs,
                    volume,
                    shuffle,
                    repeatMode,
                    pauseOnDisconnect,
                    autoplayRadio,
                    hasSleepTarget,
                    sleepTargetMs,
                    sleepAtEnd,
                    backgroundPlayback
            );
        }
        call.resolve();
    }

    @PluginMethod
    public void stopNativePlayer(PluginCall call) {
        ZenPlaybackService service = ZenPlaybackService.getInstance();
        if (service != null) {
            service.stopNativePlayerFromPlugin();
        }
        call.resolve();
    }

    @PluginMethod
    public void getPlaybackSnapshot(PluginCall call) {
        ZenPlaybackService service = ZenPlaybackService.getInstance();
        if (service == null) {
            JSObject snap = new JSObject();
            snap.put("active", false);
            snap.put("status", "idle");
            snap.put("trackId", JSObject.NULL);
            snap.put("queueIndex", 0);
            snap.put("positionMs", 0L);
            snap.put("durationMs", 0L);
            call.resolve(snap);
            return;
        }
        call.resolve(service.captureSnapshotBlocking());
    }

    @PluginMethod
    public void setWebViewBackgroundActive(PluginCall call) {
        boolean active = Boolean.TRUE.equals(call.getBoolean("active", false));
        ZenBackgroundWebView.setKeepMediaAwake(active);
        call.resolve();
    }

    @PluginMethod
    public void getBatteryOptimizationStatus(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("ignoringBatteryOptimizations", isIgnoringBatteryOptimizationsInternal());
        call.resolve(ret);
    }

    @SuppressLint("BatteryLife")
    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        boolean alreadyIgnoring = isIgnoringBatteryOptimizationsInternal();
        if (!alreadyIgnoring && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && getActivity() != null) {
            try {
                Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                getActivity().startActivity(intent);
            } catch (Exception ignored) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                    getActivity().startActivity(fallback);
                } catch (Exception ignored2) {
                    // ignore
                }
            }
        }
        JSObject ret = new JSObject();
        ret.put("requested", true);
        ret.put("ignoringBatteryOptimizations", isIgnoringBatteryOptimizationsInternal());
        call.resolve(ret);
    }

    private boolean isIgnoringBatteryOptimizationsInternal() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        if (pm == null) return true;
        return pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
    }

    @PluginMethod
    public void updateNotification(PluginCall call) {
        String title = call.getString("title", "Zen-Music");
        String artist = call.getString("artist", "");
        String artwork = call.getString("artwork", "");
        boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", false));
        JSObject data = call.getData();
        long durationMs = readLong(data, "durationMs", 0L);
        long positionMs = readLong(data, "positionMs", 0L);

        Intent serviceIntent = new Intent(getContext(), ZenPlaybackService.class);
        serviceIntent.setAction(ZenPlaybackService.ACTION_UPDATE);
        serviceIntent.putExtra(ZenPlaybackService.EXTRA_TITLE, title);
        serviceIntent.putExtra(ZenPlaybackService.EXTRA_ARTIST, artist);
        serviceIntent.putExtra(ZenPlaybackService.EXTRA_ARTWORK, artwork);
        serviceIntent.putExtra(ZenPlaybackService.EXTRA_IS_PLAYING, isPlaying);
        serviceIntent.putExtra(ZenPlaybackService.EXTRA_DURATION_MS, durationMs);
        serviceIntent.putExtra(ZenPlaybackService.EXTRA_POSITION_MS, positionMs);

        try {
            ContextCompat.startForegroundService(getContext(), serviceIntent);
        } catch (Exception ignored) {
            // Guard against Android 12+ background start restrictions if service wasn't started yet
        }
        call.resolve();
    }

    @PluginMethod
    public void dismissNotification(PluginCall call) {
        Intent serviceIntent = new Intent(getContext(), ZenPlaybackService.class);
        getContext().stopService(serviceIntent);
        call.resolve();
    }

    @PluginMethod
    public void requestAudioFocus(PluginCall call) {
        boolean ducking = Boolean.TRUE.equals(call.getBoolean("ducking", true));
        boolean granted = false;

        if (audioManager != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build();
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(attrs)
                        .setWillPauseWhenDucked(!ducking)
                        .setOnAudioFocusChangeListener(focusChangeListener)
                        .build();
                int res = audioManager.requestAudioFocus(audioFocusRequest);
                granted = (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
            } else {
                @SuppressWarnings("deprecation")
                int res = audioManager.requestAudioFocus(
                        focusChangeListener,
                        AudioManager.STREAM_MUSIC,
                        AudioManager.AUDIOFOCUS_GAIN
                );
                granted = (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
            }
        }

        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void abandonAudioFocus(PluginCall call) {
        releaseFocusInternal();
        call.resolve();
    }

    private void releaseFocusInternal() {
        if (audioManager == null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
                audioFocusRequest = null;
            }
        } else {
            @SuppressWarnings("deprecation")
            int ignored = audioManager.abandonAudioFocus(focusChangeListener);
        }
    }

    @PluginMethod
    public void downloadTrack(PluginCall call) {
        String videoId = call.getString("videoId", "").trim();
        if (videoId.isEmpty()) {
            call.resolve(makeResult("started", false, "videoId wajib diisi"));
            return;
        }
        ZenDownloadManager dm = getDownloadManager();
        if (dm == null) {
            call.resolve(makeResult("started", false, "Download manager belum siap"));
            return;
        }
        JSObject data = call.getData();
        String title = call.getString("title", "Lagu");
        String artist = call.getString("artist", "Unknown");
        String artwork = call.getString("artwork", "");
        long durationSec = readLong(data, "durationSec", 0L);

        ZenDownloadManager.Status status = dm.downloadTrack(videoId, title, artist, artwork, durationSec);
        JSObject ret = new JSObject();
        ret.put("started", status == ZenDownloadManager.Status.DOWNLOADING);
        ret.put("status", status.name().toLowerCase());
        ret.put("videoId", videoId);
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        String videoId = call.getString("videoId", "").trim();
        if (videoId.isEmpty()) {
            call.resolve(makeResult("cancelled", false));
            return;
        }
        ZenDownloadManager dm = getDownloadManager();
        if (dm != null) dm.cancelDownload(videoId);
        JSObject ret = new JSObject();
        ret.put("cancelled", true);
        ret.put("videoId", videoId);
        call.resolve(ret);
    }

    @PluginMethod
    public void deleteDownload(PluginCall call) {
        String videoId = call.getString("videoId", "").trim();
        if (videoId.isEmpty()) {
            call.resolve(makeResult("deleted", false));
            return;
        }
        ZenDownloadManager dm = getDownloadManager();
        boolean deleted = dm != null && dm.deleteDownload(videoId);
        JSObject ret = new JSObject();
        ret.put("deleted", deleted);
        ret.put("videoId", videoId);
        call.resolve(ret);
    }

    @PluginMethod
    public void getDownloadStatus(PluginCall call) {
        String videoId = call.getString("videoId", "").trim();
        ZenDownloadManager dm = getDownloadManager();
        JSObject ret = new JSObject();
        if (dm == null || videoId.isEmpty()) {
            ret.put("status", "not_downloaded");
            ret.put("videoId", videoId);
            call.resolve(ret);
            return;
        }
        ZenDownloadManager.Status status = dm.getStatus(videoId);
        ret.put("status", status.name().toLowerCase());
        ret.put("videoId", videoId);
        ret.put("downloaded", status == ZenDownloadManager.Status.COMPLETED);
        call.resolve(ret);
    }

    @PluginMethod
    public void getDownloadedTracks(PluginCall call) {
        ZenDownloadManager dm = getDownloadManager();
        JSArray tracks = new JSArray();
        long totalSize = 0L;
        if (dm != null) {
            for (ZenDownloadManager.DownloadedTrack t : dm.getAllDownloads()) {
                JSObject obj = new JSObject();
                obj.put("videoId", t.videoId);
                obj.put("id", t.videoId);
                obj.put("title", t.title);
                obj.put("artist", t.artist);
                obj.put("artwork", t.artwork);
                obj.put("durationSec", t.durationSec);
                obj.put("sizeBytes", t.sizeBytes);
                obj.put("downloadedAt", t.downloadedAt);
                tracks.put(obj);
                totalSize += t.sizeBytes;
            }
        }
        JSObject ret = new JSObject();
        ret.put("tracks", tracks);
        ret.put("count", tracks.length());
        ret.put("totalSizeBytes", totalSize);
        call.resolve(ret);
    }

    @Nullable
    private ZenDownloadManager getDownloadManager() {
        ZenPlaybackService service = ZenPlaybackService.getInstance();
        return service != null ? service.getDownloadManager() : null;
    }

    @NonNull
    private static JSObject makeResult(String key, boolean value, String error) {
        JSObject ret = new JSObject();
        ret.put(key, value);
        ret.put("error", error);
        return ret;
    }

    @NonNull
    private static JSObject makeResult(String key, boolean value) {
        JSObject ret = new JSObject();
        ret.put(key, value);
        return ret;
    }

    @Override
    protected void handleOnDestroy() {
        releaseFocusInternal();
        super.handleOnDestroy();
    }
}
