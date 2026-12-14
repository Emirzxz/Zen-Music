package com.zenmusic.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;
import com.zenmusic.app.media.ZenMediaPlugin;

public class MainActivity extends BridgeActivity {
    private static final int REQ_POST_NOTIFICATIONS = 5001;
    private static volatile boolean inForeground = false;

    public static boolean isInForeground() {
        return inForeground;
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ZenMediaPlugin.class);
        super.onCreate(savedInstanceState);

        dispatchOAuthCallback(getIntent());

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.setBackgroundColor(Color.parseColor("#070709"));
            WebSettings settings = webView.getSettings();
            // Allow seamless queue auto-advance & background audio transitions
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setDomStorageEnabled(true);
        }

        requestNotificationPermissionIfNeeded();
    }

    @Override
    public void onStart() {
        super.onStart();
        inForeground = true;
    }

    @Override
    public void onStop() {
        inForeground = false;
        super.onStop();
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                        this,
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQ_POST_NOTIFICATIONS
                );
            }
        }
    }

    /**
     * Captures Spotify OAuth redirects delivered via the zenmusic:// scheme and
     * forwards the callback URL to the WebView so the JS layer can exchange the
     * code for tokens.
     */
    @Override
    protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        dispatchOAuthCallback(intent);
    }

    private void dispatchOAuthCallback(android.content.Intent intent) {
        if (intent == null) return;
        android.net.Uri data = intent.getData();
        if (data == null || !"zenmusic".equalsIgnoreCase(data.getScheme())) {
            return;
        }
        String url = data.toString();
        final android.webkit.WebView webView =
                getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        // Escape the URL for safe JS string injection.
        String escaped = url.replace("\\", "\\\\").replace("'", "\\'").replace("\n", "\\n");
        String js = "(function(){var u='" + escaped + "';"
                + "window.dispatchEvent(new CustomEvent('spotify-oauth-callback',{detail:{url:u}}));})();";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }
}
