package com.zenmusic.app.media;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioManager;
import android.os.Build;
import android.os.IBinder;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import android.util.LruCache;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.media.app.NotificationCompat.MediaStyle;

import com.zenmusic.app.MainActivity;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class ZenPlaybackService extends Service {
    public static final String CHANNEL_ID = "zen_music_playback_channel";
    public static final int NOTIFICATION_ID = 4041;

    public static final String ACTION_UPDATE = "com.zenmusic.app.ACTION_UPDATE";
    public static final String ACTION_PLAY = "com.zenmusic.app.ACTION_PLAY";
    public static final String ACTION_PAUSE = "com.zenmusic.app.ACTION_PAUSE";
    public static final String ACTION_NEXT = "com.zenmusic.app.ACTION_NEXT";
    public static final String ACTION_PREV = "com.zenmusic.app.ACTION_PREV";
    public static final String ACTION_STOP = "com.zenmusic.app.ACTION_STOP";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    public static final String EXTRA_ARTWORK = "artwork";
    public static final String EXTRA_IS_PLAYING = "isPlaying";
    public static final String EXTRA_DURATION_MS = "durationMs";
    public static final String EXTRA_POSITION_MS = "positionMs";

    private MediaSessionCompat mediaSession;
    private ExecutorService artworkExecutor;
    private LruCache<String, Bitmap> artworkCache;
    private boolean receiverRegistered = false;

    private String currentTitle = "Zen-Music";
    private String currentArtist = "";
    private String currentArtworkUrl = "";
    private boolean isPlaying = false;
    private long durationMs = 0L;
    private long positionMs = 0L;

    private final BroadcastReceiver controlReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || intent.getAction() == null) return;
            String action = intent.getAction();
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(action)) {
                ZenMediaPlugin.dispatchActionToJs("becomingNoisy", null);
                return;
            }
            switch (action) {
                case ACTION_PLAY:
                    ZenMediaPlugin.dispatchActionToJs("play", null);
                    break;
                case ACTION_PAUSE:
                    ZenMediaPlugin.dispatchActionToJs("pause", null);
                    break;
                case ACTION_NEXT:
                    ZenMediaPlugin.dispatchActionToJs("next", null);
                    break;
                case ACTION_PREV:
                    ZenMediaPlugin.dispatchActionToJs("previous", null);
                    break;
                case ACTION_STOP:
                    ZenMediaPlugin.dispatchActionToJs("stop", null);
                    stopForeground(true);
                    stopSelf();
                    break;
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        artworkExecutor = Executors.newSingleThreadExecutor();
        artworkCache = new LruCache<String, Bitmap>(8 * 1024 * 1024) {
            @Override
            protected int sizeOf(String key, Bitmap value) {
                return value.getByteCount();
            }
        };

        mediaSession = new MediaSessionCompat(this, "ZenMusicMediaSession");
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                ZenMediaPlugin.dispatchActionToJs("play", null);
            }

            @Override
            public void onPause() {
                ZenMediaPlugin.dispatchActionToJs("pause", null);
            }

            @Override
            public void onSkipToNext() {
                ZenMediaPlugin.dispatchActionToJs("next", null);
            }

            @Override
            public void onSkipToPrevious() {
                ZenMediaPlugin.dispatchActionToJs("previous", null);
            }

            @Override
            public void onSeekTo(long pos) {
                ZenMediaPlugin.dispatchActionToJs("seekTo", pos);
            }

            @Override
            public void onStop() {
                ZenMediaPlugin.dispatchActionToJs("stop", null);
            }
        });
        mediaSession.setActive(true);

        IntentFilter filter = new IntentFilter();
        filter.addAction(ACTION_PLAY);
        filter.addAction(ACTION_PAUSE);
        filter.addAction(ACTION_NEXT);
        filter.addAction(ACTION_PREV);
        filter.addAction(ACTION_STOP);
        filter.addAction(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        ContextCompat.registerReceiver(
                this,
                controlReceiver,
                filter,
                ContextCompat.RECEIVER_NOT_EXPORTED
        );
        receiverRegistered = true;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_UPDATE.equals(intent.getAction())) {
            currentTitle = intent.getStringExtra(EXTRA_TITLE) != null
                    ? intent.getStringExtra(EXTRA_TITLE)
                    : "Zen-Music";
            currentArtist = intent.getStringExtra(EXTRA_ARTIST) != null
                    ? intent.getStringExtra(EXTRA_ARTIST)
                    : "";
            String nextArt = intent.getStringExtra(EXTRA_ARTWORK);
            isPlaying = intent.getBooleanExtra(EXTRA_IS_PLAYING, false);
            durationMs = intent.getLongExtra(EXTRA_DURATION_MS, 0L);
            positionMs = intent.getLongExtra(EXTRA_POSITION_MS, 0L);

            Bitmap cachedBitmap = (nextArt != null && !nextArt.isEmpty())
                    ? artworkCache.get(nextArt)
                    : null;

            publishSessionAndNotification(cachedBitmap);

            if (nextArt != null && !nextArt.isEmpty() && cachedBitmap == null && !nextArt.equals(currentArtworkUrl)) {
                currentArtworkUrl = nextArt;
                final String targetUrl = nextArt;
                artworkExecutor.execute(() -> {
                    Bitmap loaded = downloadBitmap(targetUrl);
                    if (loaded != null) {
                        artworkCache.put(targetUrl, loaded);
                        publishSessionAndNotification(loaded);
                    }
                });
            }
        }
        return START_NOT_STICKY;
    }

    private void publishSessionAndNotification(@Nullable Bitmap artwork) {
        int state = isPlaying
                ? PlaybackStateCompat.STATE_PLAYING
                : PlaybackStateCompat.STATE_PAUSED;
        long actions = PlaybackStateCompat.ACTION_PLAY
                | PlaybackStateCompat.ACTION_PAUSE
                | PlaybackStateCompat.ACTION_PLAY_PAUSE
                | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
                | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
                | PlaybackStateCompat.ACTION_SEEK_TO
                | PlaybackStateCompat.ACTION_STOP;

        PlaybackStateCompat playbackState = new PlaybackStateCompat.Builder()
                .setActions(actions)
                .setState(state, positionMs, isPlaying ? 1.0f : 0.0f)
                .build();
        mediaSession.setPlaybackState(playbackState);

        MediaMetadataCompat.Builder metaBuilder = new MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, currentTitle)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, currentArtist)
                .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, durationMs);
        if (artwork != null) {
            metaBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, artwork);
        }
        mediaSession.setMetadata(metaBuilder.build());

        Notification notification = buildNotification(artwork);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            );
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private Notification buildNotification(@Nullable Bitmap artwork) {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
                | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPendingIntent = PendingIntent.getActivity(this, 100, openIntent, piFlags);

        PendingIntent prevPi = PendingIntent.getBroadcast(
                this, 101, new Intent(ACTION_PREV).setPackage(getPackageName()), piFlags);
        PendingIntent togglePi = PendingIntent.getBroadcast(
                this,
                102,
                new Intent(isPlaying ? ACTION_PAUSE : ACTION_PLAY).setPackage(getPackageName()),
                piFlags
        );
        PendingIntent nextPi = PendingIntent.getBroadcast(
                this, 103, new Intent(ACTION_NEXT).setPackage(getPackageName()), piFlags);
        PendingIntent stopPi = PendingIntent.getBroadcast(
                this, 104, new Intent(ACTION_STOP).setPackage(getPackageName()), piFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setContentTitle(currentTitle)
                .setContentText(currentArtist)
                .setContentIntent(contentPendingIntent)
                .setDeleteIntent(stopPi)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOnlyAlertOnce(true)
                .setOngoing(isPlaying)
                .addAction(android.R.drawable.ic_media_previous, "Previous", prevPi)
                .addAction(
                        isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                        isPlaying ? "Pause" : "Play",
                        togglePi
                )
                .addAction(android.R.drawable.ic_media_next, "Next", nextPi)
                .setStyle(new MediaStyle()
                        .setMediaSession(mediaSession.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2));

        if (artwork != null) {
            builder.setLargeIcon(artwork);
        }

        return builder.build();
    }

    @Nullable
    private Bitmap downloadBitmap(String urlString) {
        HttpURLConnection connection = null;
        try {
            URL url = new URL(urlString);
            connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(5000);
            connection.setReadTimeout(5000);
            connection.setDoInput(true);
            connection.connect();
            try (InputStream input = connection.getInputStream()) {
                return BitmapFactory.decodeStream(input);
            }
        } catch (Exception ignored) {
            return null;
        } finally {
            if (connection != null) {
                connection.disconnect();
            }
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Zen-Music Playback",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Kontrol pemutaran musik di latar belakang & layar kunci");
            channel.setShowBadge(false);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    @Override
    public void onDestroy() {
        if (receiverRegistered) {
            try {
                unregisterReceiver(controlReceiver);
            } catch (Exception ignored) {
            }
            receiverRegistered = false;
        }
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
        }
        if (artworkExecutor != null) {
            artworkExecutor.shutdownNow();
        }
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
