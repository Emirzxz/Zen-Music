package com.zenmusic.app.media;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Persists the active playback queue + playback state to SharedPreferences so that
 * the ZenPlaybackService can self-heal and resume playing after the app process is
 * killed by the system (e.g. swiping the app away from recents) and START_STICKY
 * restarts the service with an empty, stateless queue.
 */
public final class PlaybackStateStore {
    private static final String PREF_NAME = "zenmusic_playback_state";
    private static final String KEY_QUEUE = "queue_json";
    private static final String KEY_START_INDEX = "start_index";
    private static final String KEY_POSITION_MS = "position_ms";
    private static final String KEY_SHUFFLE = "shuffle";
    private static final String KEY_REPEAT = "repeat_mode";
    private static final String KEY_VOLUME = "volume";
    private static final String KEY_PAUSE_ON_DISCONNECT = "pause_on_disconnect";
    private static final String KEY_AUTOPLAY_RADIO = "autoplay_radio";
    private static final String KEY_BACKGROUND_PLAYBACK = "background_playback";
    private static final String KEY_IS_PLAYING = "is_playing";

    private final SharedPreferences prefs;

    public PlaybackStateStore(@NonNull Context context) {
        prefs = context.getApplicationContext().getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
    }

    public void save(
            @NonNull List<ZenTrackItem> tracks,
            int startIndex,
            long positionMs,
            boolean shuffle,
            @NonNull String repeatMode,
            float volume,
            boolean pauseOnDisconnect,
            boolean autoplayRadio,
            boolean backgroundPlayback,
            boolean isPlaying
    ) {
        if (tracks == null || tracks.isEmpty()) {
            clear();
            return;
        }
        JSONArray arr = new JSONArray();
        for (ZenTrackItem t : tracks) {
            if (t == null) continue;
            JSONObject obj = new JSONObject();
            try {
                obj.put("id", t.id);
                obj.put("title", t.title);
                obj.put("artist", t.artist);
                obj.put("artwork", t.artwork);
                obj.put("durationSec", t.durationSec);
                arr.put(obj);
            } catch (Exception ignored) {
                // skip malformed entry
            }
        }
        if (arr.length() == 0) {
            clear();
            return;
        }

        prefs.edit()
                .putString(KEY_QUEUE, arr.toString())
                .putInt(KEY_START_INDEX, startIndex)
                .putLong(KEY_POSITION_MS, positionMs)
                .putBoolean(KEY_SHUFFLE, shuffle)
                .putString(KEY_REPEAT, repeatMode)
                .putFloat(KEY_VOLUME, volume)
                .putBoolean(KEY_PAUSE_ON_DISCONNECT, pauseOnDisconnect)
                .putBoolean(KEY_AUTOPLAY_RADIO, autoplayRadio)
                .putBoolean(KEY_BACKGROUND_PLAYBACK, backgroundPlayback)
                .putBoolean(KEY_IS_PLAYING, isPlaying)
                .apply();
    }

    /**
     * @return a restored request if a saved state exists, otherwise null.
     */
    @Nullable
    public ZenPlaybackService.QueueLoadRequest restore() {
        String queueJson = prefs.getString(KEY_QUEUE, null);
        if (queueJson == null || queueJson.isEmpty()) return null;

        try {
            JSONArray arr = new JSONArray(queueJson);
            List<ZenTrackItem> tracks = new ArrayList<>(arr.length());
            for (int i = 0; i < arr.length(); i++) {
                ZenTrackItem item = ZenTrackItem.fromJson(arr.optJSONObject(i));
                if (item != null) tracks.add(item);
            }
            if (tracks.isEmpty()) {
                clear();
                return null;
            }

            int startIndex = Math.max(0, Math.min(
                    prefs.getInt(KEY_START_INDEX, 0), tracks.size() - 1));
            long positionMs = Math.max(0L, prefs.getLong(KEY_POSITION_MS, 0L));
            boolean shuffle = prefs.getBoolean(KEY_SHUFFLE, false);
            String repeatMode = prefs.getString(KEY_REPEAT, "off");
            float volume = prefs.getFloat(KEY_VOLUME, 0.9f);
            boolean pauseOnDisconnect = prefs.getBoolean(KEY_PAUSE_ON_DISCONNECT, true);
            boolean autoplayRadio = prefs.getBoolean(KEY_AUTOPLAY_RADIO, true);
            boolean backgroundPlayback = prefs.getBoolean(KEY_BACKGROUND_PLAYBACK, true);
            boolean isPlaying = prefs.getBoolean(KEY_IS_PLAYING, true);

            return new ZenPlaybackService.QueueLoadRequest(
                    tracks,
                    startIndex,
                    positionMs,
                    isPlaying,
                    shuffle,
                    repeatMode,
                    volume,
                    pauseOnDisconnect,
                    autoplayRadio,
                    backgroundPlayback
            );
        } catch (Exception ignored) {
            clear();
            return null;
        }
    }

    public void clear() {
        prefs.edit().clear().apply();
    }
}
