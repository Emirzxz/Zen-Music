package com.zenmusic.app.media;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.getcapacitor.JSObject;

import org.json.JSONObject;

public final class ZenTrackItem {
    public final String id;
    public final String title;
    public final String artist;
    public final String artwork;
    public final long durationSec;

    public ZenTrackItem(
            @NonNull String id,
            @NonNull String title,
            @NonNull String artist,
            @NonNull String artwork,
            long durationSec
    ) {
        this.id = id;
        this.title = title;
        this.artist = artist;
        this.artwork = artwork;
        this.durationSec = Math.max(0L, durationSec);
    }

    @Nullable
    public static ZenTrackItem fromJson(@Nullable JSONObject obj) {
        if (obj == null) return null;
        String id = obj.optString("id", "").trim();
        if (id.isEmpty()) return null;
        String title = obj.optString("title", "Unknown Track").trim();
        String artist = obj.optString("artist", "YouTube Music").trim();
        String artwork = obj.optString("artwork", "").trim();
        if (artwork.isEmpty()) {
            artwork = obj.optString("thumb", "").trim();
        }
        if (artwork.isEmpty()) {
            artwork = "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg";
        }
        long dur = obj.optLong("durationSec", obj.optLong("dur", 0L));
        return new ZenTrackItem(id, title, artist, artwork, dur);
    }

    @NonNull
    public JSObject toJSObject() {
        JSObject obj = new JSObject();
        obj.put("id", id);
        obj.put("title", title);
        obj.put("artist", artist);
        obj.put("artwork", artwork);
        obj.put("durationSec", durationSec);
        return obj;
    }
}
