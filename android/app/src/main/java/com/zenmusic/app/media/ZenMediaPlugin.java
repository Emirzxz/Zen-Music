package com.zenmusic.app.media;

import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;

import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.lang.ref.WeakReference;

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

    private void emitMediaAction(String action, @Nullable Long positionMs) {
        JSObject payload = new JSObject();
        payload.put("action", action);
        if (positionMs != null) {
            payload.put("positionMs", positionMs);
        }
        notifyListeners("mediaAction", payload);
    }

    @PluginMethod
    public void updateNotification(PluginCall call) {
        String title = call.getString("title", "Zen-Music");
        String artist = call.getString("artist", "");
        String artwork = call.getString("artwork", "");
        boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", false));
        Long durVal = call.getLong("durationMs", 0L);
        Long posVal = call.getLong("positionMs", 0L);
        long durationMs = durVal != null ? durVal : 0L;
        long positionMs = posVal != null ? posVal : 0L;

        Intent serviceIntent = new Intent(getContext(), ZenPlaybackService.class);
        serviceIntent.setAction(ZenPlaybackService.ACTION_UPDATE);
        serviceIntent.putExtra(ZenPlaybackService.EXTRA_TITLE, title);
        serviceIntent.putExtra(ZenPlaybackService.EXTRA_ARTIST, artist);
        serviceIntent.putExtra(ZenPlaybackService.EXTRA_ARTWORK, artwork);
        serviceIntent.putExtra(ZenPlaybackService.EXTRA_IS_PLAYING, isPlaying);
        serviceIntent.putExtra(ZenPlaybackService.EXTRA_DURATION_MS, durationMs);
        serviceIntent.putExtra(ZenPlaybackService.EXTRA_POSITION_MS, positionMs);

        ContextCompat.startForegroundService(getContext(), serviceIntent);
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

    @Override
    protected void handleOnDestroy() {
        releaseFocusInternal();
        super.handleOnDestroy();
    }
}
