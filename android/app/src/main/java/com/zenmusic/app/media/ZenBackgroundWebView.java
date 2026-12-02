package com.zenmusic.app.media;

import android.content.Context;
import android.util.AttributeSet;
import android.view.View;

import com.getcapacitor.CapacitorWebView;

/**
 * Custom CapacitorWebView that keeps Chromium's media pipeline awake when
 * WebView-based fallback playback (e.g. Official YouTube IFrame mode) is active
 * in the background, while allowing normal power-saving sleep when idle or when
 * Native ExoPlayer is handling audio in ZenPlaybackService.
 */
public class ZenBackgroundWebView extends CapacitorWebView {
    private static volatile boolean keepMediaAwake = false;

    public ZenBackgroundWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    public static void setKeepMediaAwake(boolean active) {
        keepMediaAwake = active;
    }

    public static boolean isKeepMediaAwake() {
        return keepMediaAwake;
    }

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        if (keepMediaAwake && visibility != View.VISIBLE) {
            super.onWindowVisibilityChanged(View.VISIBLE);
            return;
        }
        super.onWindowVisibilityChanged(visibility);
    }
}
