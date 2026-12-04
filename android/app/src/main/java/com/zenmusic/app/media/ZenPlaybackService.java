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
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import android.util.LruCache;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.media.app.NotificationCompat.MediaStyle;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.FileDataSource;
import androidx.media3.datasource.ResolvingDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.zenmusic.app.MainActivity;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

@OptIn(markerClass = UnstableApi.class)
public class ZenPlaybackService extends Service {
    public static final String CHANNEL_ID = "zen_music_playback_channel";
    public static final int NOTIFICATION_ID = 4041;

    public static final String ACTION_START_NATIVE_QUEUE = "com.zenmusic.app.ACTION_START_NATIVE_QUEUE";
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

    public static final class QueueLoadRequest {
        public final List<ZenTrackItem> tracks;
        public final int startIndex;
        public final long startPositionMs;
        public final boolean autoplay;
        public final boolean shuffle;
        public final String repeatMode;
        public final float volume;
        public final boolean pauseOnDisconnect;
        public final boolean autoplayRadio;
        public final boolean backgroundPlayback;

        public QueueLoadRequest(
                @NonNull List<ZenTrackItem> tracks,
                int startIndex,
                long startPositionMs,
                boolean autoplay,
                boolean shuffle,
                @NonNull String repeatMode,
                float volume,
                boolean pauseOnDisconnect,
                boolean autoplayRadio,
                boolean backgroundPlayback
        ) {
            this.tracks = new ArrayList<>(tracks);
            this.startIndex = startIndex;
            this.startPositionMs = Math.max(0L, startPositionMs);
            this.autoplay = autoplay;
            this.shuffle = shuffle;
            this.repeatMode = repeatMode;
            this.volume = Math.max(0f, Math.min(1f, volume));
            this.pauseOnDisconnect = pauseOnDisconnect;
            this.autoplayRadio = autoplayRadio;
            this.backgroundPlayback = backgroundPlayback;
        }
    }

    private static volatile ZenPlaybackService activeInstance;
    private static volatile QueueLoadRequest pendingLoadRequest;

    @Nullable
    public static ZenPlaybackService getInstance() {
        return activeInstance;
    }

    public static void setPendingLoadRequest(@Nullable QueueLoadRequest req) {
        pendingLoadRequest = req;
    }

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ZenStreamResolver streamResolver = new ZenStreamResolver();
    private PlaybackStateStore playbackStateStore;
    private ZenDownloadManager downloadManager;

    private ExoPlayer exoPlayer;
    private MediaSessionCompat mediaSession;
    private ExecutorService backgroundExecutor;
    private LruCache<String, Bitmap> artworkCache;
    private PowerManager.WakeLock fallbackWakeLock;
    private WifiManager.WifiLock fallbackWifiLock;

    private boolean receiverRegistered = false;
    private boolean foregroundStarted = false;
    private boolean nativeModeActive = false;

    private final List<ZenTrackItem> nativeQueue = new ArrayList<>();
    private boolean pauseOnDisconnect = true;
    private boolean autoplayRadio = true;
    private boolean backgroundPlayback = true;
    private Long sleepTimerTargetMs = null;
    private boolean sleepAtEndOfTrack = false;
    private String radioFetchInflightId = null;
    private int consecutiveBackgroundErrors = 0;

    private String currentTitle = "Zen-Music";
    private String currentArtist = "";
    private String currentArtworkUrl = "";
    private boolean isPlaying = false;
    private long durationMs = 0L;
    private long positionMs = 0L;

    private final Runnable progressLoopRunnable = new Runnable() {
        private int persistCounter = 0;

        @Override
        public void run() {
            mainHandler.removeCallbacks(this);
            checkNativeSleepTimer();
            if (!nativeModeActive || exoPlayer == null) return;

            positionMs = Math.max(0L, exoPlayer.getCurrentPosition());
            long exoDur = exoPlayer.getDuration();
            if (exoDur != C.TIME_UNSET && exoDur > 0L) {
                durationMs = exoDur;
            }
            emitNativeStateToJs(resolvePlayerStatusString(), null);

            // Persist playback state periodically (~every 5s) so a killed process can resume
            persistCounter++;
            if (persistCounter >= 10) {
                persistCounter = 0;
                persistCurrentState();
            }

            if (exoPlayer.isPlaying() || exoPlayer.getPlaybackState() == Player.STATE_BUFFERING) {
                mainHandler.postDelayed(this, 500L);
            }
        }
    };

    private final BroadcastReceiver controlReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || intent.getAction() == null) return;
            String action = intent.getAction();
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(action)) {
                if (!nativeModeActive) {
                    ZenMediaPlugin.dispatchActionToJs("becomingNoisy", null);
                } else if (pauseOnDisconnect && exoPlayer != null) {
                    exoPlayer.pause();
                }
                return;
            }
            switch (action) {
                case ACTION_PLAY:
                    handlePlayAction();
                    break;
                case ACTION_PAUSE:
                    handlePauseAction();
                    break;
                case ACTION_NEXT:
                    handleNextAction();
                    break;
                case ACTION_PREV:
                    handlePrevAction();
                    break;
                case ACTION_STOP:
                    handleStopAction();
                    break;
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        activeInstance = this;
        playbackStateStore = new PlaybackStateStore(this);
        downloadManager = new ZenDownloadManager(this, streamResolver);
        streamResolver.setDownloadManager(downloadManager);
        createNotificationChannel();
        backgroundExecutor = Executors.newFixedThreadPool(2);
        artworkCache = new LruCache<String, Bitmap>(10 * 1024 * 1024) {
            @Override
            protected int sizeOf(String key, Bitmap value) {
                return value.getByteCount();
            }
        };

        initMediaSession();
        initExoPlayer();
        initFallbackLocks();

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

    private void initMediaSession() {
        mediaSession = new MediaSessionCompat(this, "ZenMusicMediaSession");
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                handlePlayAction();
            }

            @Override
            public void onPause() {
                handlePauseAction();
            }

            @Override
            public void onSkipToNext() {
                handleNextAction();
            }

            @Override
            public void onSkipToPrevious() {
                handlePrevAction();
            }

            @Override
            public void onSeekTo(long pos) {
                handleSeekAction(pos);
            }

            @Override
            public void onStop() {
                handleStopAction();
            }
        });
        mediaSession.setActive(true);
    }

    private void initExoPlayer() {
        DefaultHttpDataSource.Factory httpFactory = new DefaultHttpDataSource.Factory()
                .setUserAgent(ZenStreamResolver.USER_AGENT)
                .setConnectTimeoutMs(12000)
                .setReadTimeoutMs(15000)
                .setAllowCrossProtocolRedirects(true);

        // DefaultDataSource handles BOTH file:// (offline downloads) and http(s):// URIs,
        // so ExoPlayer can play local files seamlessly when a track is downloaded.
        DataSource.Factory dataSourceFactory = new DefaultDataSource.Factory(
                new FileDataSource.Factory(),
                httpFactory
        );

        ResolvingDataSource.Factory resolvingFactory = new ResolvingDataSource.Factory(
                dataSourceFactory,
                streamResolver::resolveDataSpec
        );

        AudioAttributes exoAudioAttrs = new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build();

        exoPlayer = new ExoPlayer.Builder(this)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(resolvingFactory))
                .setAudioAttributes(exoAudioAttrs, true)
                .setHandleAudioBecomingNoisy(pauseOnDisconnect)
                .setWakeMode(C.WAKE_MODE_NETWORK)
                .build();

        exoPlayer.addListener(new Player.Listener() {
            @Override
            public void onMediaItemTransition(@Nullable MediaItem mediaItem, int reason) {
                if (!nativeModeActive || exoPlayer == null) return;
                consecutiveBackgroundErrors = 0;

                if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO && sleepAtEndOfTrack) {
                    sleepAtEndOfTrack = false;
                    exoPlayer.pause();
                    isPlaying = false;
                    ZenMediaPlugin.dispatchEventToJs(buildSimpleEvent("nativeSleepTimerFired"));
                    publishSessionAndNotification(getCachedArtwork(currentArtworkUrl));
                    return;
                }

                int idx = exoPlayer.getCurrentMediaItemIndex();
                ZenTrackItem track = (idx >= 0 && idx < nativeQueue.size())
                        ? nativeQueue.get(idx)
                        : null;
                if (track != null) {
                    currentTitle = track.title;
                    currentArtist = track.artist;
                    positionMs = 0L;
                    durationMs = track.durationSec * 1000L;
                    updateMetadataAndArtworkAsync(track.artwork);

                    JSObject ev = new JSObject();
                    ev.put("action", "nativeTrackChanged");
                    ev.put("trackId", track.id);
                    ev.put("queueIndex", idx);
                    ev.put("durationMs", durationMs);
                    ZenMediaPlugin.dispatchEventToJs(ev);

                    maybeExtendRadioInBackground(track.id, idx);
                }
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (!nativeModeActive || exoPlayer == null) return;
                syncFromExoPlayerState();
                if (playbackState == Player.STATE_ENDED) {
                    isPlaying = false;
                    mainHandler.removeCallbacks(progressLoopRunnable);
                    emitNativeStateToJs("paused", null);
                    publishSessionAndNotification(getCachedArtwork(currentArtworkUrl));
                }
            }

            @Override
            public void onIsPlayingChanged(boolean playing) {
                if (!nativeModeActive || exoPlayer == null) return;
                syncFromExoPlayerState();
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                if (!nativeModeActive || exoPlayer == null) return;
                MediaItem cur = exoPlayer.getCurrentMediaItem();
                if (cur != null && cur.mediaId != null) {
                    streamResolver.invalidate(cur.mediaId);
                }

                boolean fg = MainActivity.isInForeground();
                if (!fg && consecutiveBackgroundErrors < 3 && exoPlayer.hasNextMediaItem()) {
                    consecutiveBackgroundErrors++;
                    exoPlayer.seekToNextMediaItem();
                    exoPlayer.prepare();
                    exoPlayer.play();
                    return;
                }

                isPlaying = false;
                mainHandler.removeCallbacks(progressLoopRunnable);
                publishSessionAndNotification(getCachedArtwork(currentArtworkUrl));

                JSObject ev = new JSObject();
                ev.put("action", "nativeStreamError");
                ev.put("errorMessage", "Gagal memutar stream audio langsung.");
                ev.put("isForeground", fg);
                ZenMediaPlugin.dispatchEventToJs(ev);
            }
        });
    }

    private void initFallbackLocks() {
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            fallbackWakeLock = pm.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "ZenMusic:WebViewFallbackWakeLock"
            );
            fallbackWakeLock.setReferenceCounted(false);
        }
        WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wm != null) {
            int wifiMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                    : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
            fallbackWifiLock = wm.createWifiLock(wifiMode, "ZenMusic:WebViewFallbackWifiLock");
            fallbackWifiLock.setReferenceCounted(false);
        }
    }

    private void setFallbackLocksHeld(boolean hold) {
        try {
            if (fallbackWakeLock != null) {
                if (hold && !fallbackWakeLock.isHeld()) {
                    fallbackWakeLock.acquire(4L * 60L * 60L * 1000L);
                } else if (!hold && fallbackWakeLock.isHeld()) {
                    fallbackWakeLock.release();
                }
            }
            if (fallbackWifiLock != null) {
                if (hold && !fallbackWifiLock.isHeld()) {
                    fallbackWifiLock.acquire();
                } else if (!hold && fallbackWifiLock.isHeld()) {
                    fallbackWifiLock.release();
                }
            }
        } catch (Exception ignored) {
            // Safe guard across OEM ROMs
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;

        // System restarted this service after the app process was killed (swipe-away).
        // Restore the persisted queue so playback resumes instead of silently stopping.
        if (intent == null) {
            restorePersistedState();
            return START_STICKY;
        }

        if (ACTION_START_NATIVE_QUEUE.equals(action)) {
            QueueLoadRequest req = pendingLoadRequest;
            pendingLoadRequest = null;
            if (req != null) {
                applyLoadRequestInternal(req);
            } else {
                publishSessionAndNotification(getCachedArtwork(currentArtworkUrl));
            }
            return START_STICKY;
        }

        if (ACTION_UPDATE.equals(action) && intent != null) {
            // Used only when WebView fallback mode (YouTube Official / Video tab) is active
            if (!nativeModeActive) {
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

                setFallbackLocksHeld(isPlaying && backgroundPlayback);
                updateMetadataAndArtworkAsync(nextArt);
            } else {
                publishSessionAndNotification(getCachedArtwork(currentArtworkUrl));
            }
            return START_STICKY;
        }

        publishSessionAndNotification(getCachedArtwork(currentArtworkUrl));
        return START_STICKY;
    }

    /**
     * The user swiped the app away from recents. stopWithTask="false" keeps the service
     * alive, but as an explicit safety net for aggressive OEMs, ensure the foreground
     * notification is (re)published so the system does not kill the media playback.
     */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        super.onTaskRemoved(rootIntent);
        if (nativeModeActive && exoPlayer != null) {
            mainHandler.post(() -> publishSessionAndNotification(getCachedArtwork(currentArtworkUrl)));
        }
    }

    public void loadQueueFromPlugin(@NonNull QueueLoadRequest req) {
        mainHandler.post(() -> applyLoadRequestInternal(req));
    }

    private void applyLoadRequestInternal(@NonNull QueueLoadRequest req) {
        if (exoPlayer == null || req.tracks.isEmpty()) {
            publishSessionAndNotification(getCachedArtwork(currentArtworkUrl));
            return;
        }

        setFallbackLocksHeld(false);
        nativeModeActive = true;
        consecutiveBackgroundErrors = 0;
        pauseOnDisconnect = req.pauseOnDisconnect;
        autoplayRadio = req.autoplayRadio;
        backgroundPlayback = req.backgroundPlayback;

        nativeQueue.clear();
        nativeQueue.addAll(req.tracks);

        int safeStart = Math.max(0, Math.min(req.startIndex, nativeQueue.size() - 1));
        ZenTrackItem initial = nativeQueue.get(safeStart);
        currentTitle = initial.title;
        currentArtist = initial.artist;
        positionMs = req.startPositionMs;
        durationMs = initial.durationSec * 1000L;
        isPlaying = req.autoplay;

        List<MediaItem> mediaItems = buildMediaItems(nativeQueue);
        exoPlayer.setHandleAudioBecomingNoisy(pauseOnDisconnect);
        exoPlayer.setVolume(req.volume);
        exoPlayer.setRepeatMode(parseRepeatMode(req.repeatMode));
        exoPlayer.setShuffleModeEnabled(req.shuffle);
        exoPlayer.setMediaItems(mediaItems, safeStart, req.startPositionMs);
        exoPlayer.prepare();
        exoPlayer.setPlayWhenReady(req.autoplay);

        updateMetadataAndArtworkAsync(initial.artwork);
        emitNativeStateToJs(req.autoplay ? "loading" : "paused", null);
        if (req.autoplay) {
            mainHandler.postDelayed(progressLoopRunnable, 350L);
        }

        // Prefetch upcoming stream URLs so track transitions start instantly without a fresh HTTP probe
        prefetchUpcomingStreams(safeStart);

        // Persist the active queue so playback can be restored if the process is killed
        persistCurrentState();

        maybeExtendRadioInBackground(initial.id, safeStart);
    }

    private void prefetchUpcomingStreams(int currentIndex) {
        if (nativeQueue == null || nativeQueue.isEmpty()) return;
        List<String> ids = new ArrayList<>();
        int count = Math.min(nativeQueue.size(), currentIndex + 3);
        for (int i = currentIndex + 1; i < count; i++) {
            ZenTrackItem t = nativeQueue.get(i);
            if (t != null && t.id != null) ids.add(t.id);
        }
        if (ids.isEmpty()) return;
        if (backgroundExecutor != null) {
            backgroundExecutor.execute(() -> streamResolver.prefetch(ids));
        } else {
            streamResolver.prefetch(ids);
        }
    }

    private void restorePersistedState() {
        if (playbackStateStore == null) return;
        ZenPlaybackService.QueueLoadRequest saved = playbackStateStore.restore();
        if (saved == null) return;

        // The system restarted us after process death — re-apply the saved queue so playback
        // resumes automatically instead of silently stopping.
        pendingLoadRequest = saved;
        applyLoadRequestInternal(saved);
    }

    private void persistCurrentState() {
        if (playbackStateStore == null || !nativeModeActive || exoPlayer == null) return;
        if (nativeQueue.isEmpty()) return;
        int idx = Math.max(0, Math.min(exoPlayer.getCurrentMediaItemIndex(), nativeQueue.size() - 1));
        long pos = exoPlayer.getCurrentPosition();
        playbackStateStore.save(
                nativeQueue,
                idx,
                pos,
                exoPlayer.getShuffleModeEnabled(),
                resolveRepeatModeString(exoPlayer.getRepeatMode()),
                exoPlayer.getVolume(),
                pauseOnDisconnect,
                autoplayRadio,
                backgroundPlayback,
                exoPlayer.isPlaying()
        );
    }

    @NonNull
    private static String resolveRepeatModeString(int repeatMode) {
        if (repeatMode == Player.REPEAT_MODE_ONE) return "one";
        if (repeatMode == Player.REPEAT_MODE_ALL) return "all";
        return "off";
    }

    public void syncQueueFromPlugin(
            @NonNull List<ZenTrackItem> updatedTracks,
            int targetCurrentIndex,
            boolean shuffle,
            @NonNull String repeatMode,
            boolean nextAutoplayRadio
    ) {
        mainHandler.post(() -> {
            autoplayRadio = nextAutoplayRadio;
            if (!nativeModeActive || exoPlayer == null || updatedTracks.isEmpty()) return;

            exoPlayer.setShuffleModeEnabled(shuffle);
            exoPlayer.setRepeatMode(parseRepeatMode(repeatMode));

            int exoCurIdx = exoPlayer.getCurrentMediaItemIndex();
            MediaItem curMedia = exoPlayer.getCurrentMediaItem();
            String curId = curMedia != null ? curMedia.mediaId : null;

            int resolvedNewIdx = (targetCurrentIndex >= 0
                    && targetCurrentIndex < updatedTracks.size()
                    && updatedTracks.get(targetCurrentIndex).id.equals(curId))
                    ? targetCurrentIndex
                    : findIndexById(updatedTracks, curId);

            if (curId == null || resolvedNewIdx == -1 || exoCurIdx < 0) {
                return;
            }

            // Seamlessly replace surrounding items around the actively playing MediaItem
            int count = exoPlayer.getMediaItemCount();
            if (exoCurIdx + 1 < count) {
                exoPlayer.removeMediaItems(exoCurIdx + 1, count);
            }
            if (exoCurIdx > 0) {
                exoPlayer.removeMediaItems(0, exoCurIdx);
            }

            if (resolvedNewIdx > 0) {
                List<MediaItem> before = buildMediaItems(updatedTracks.subList(0, resolvedNewIdx));
                exoPlayer.addMediaItems(0, before);
            }
            if (resolvedNewIdx + 1 < updatedTracks.size()) {
                List<MediaItem> after = buildMediaItems(
                        updatedTracks.subList(resolvedNewIdx + 1, updatedTracks.size())
                );
                exoPlayer.addMediaItems(exoPlayer.getMediaItemCount(), after);
            }

            nativeQueue.clear();
            nativeQueue.addAll(updatedTracks);
        });
    }

    public void applyControlsFromPlugin(
            @Nullable Boolean play,
            @Nullable Long seekToMs,
            @Nullable Float volume,
            @Nullable Boolean shuffle,
            @Nullable String repeatMode,
            @Nullable Boolean nextPauseOnDisconnect,
            @Nullable Boolean nextAutoplayRadio,
            boolean updateSleepTimer,
            @Nullable Long nextSleepTargetMs,
            @Nullable Boolean nextSleepEndOfTrack,
            @Nullable Boolean nextBackgroundPlayback
    ) {
        mainHandler.post(() -> {
            if (nextPauseOnDisconnect != null) {
                pauseOnDisconnect = nextPauseOnDisconnect;
                if (exoPlayer != null) {
                    exoPlayer.setHandleAudioBecomingNoisy(pauseOnDisconnect);
                }
            }
            if (nextAutoplayRadio != null) {
                autoplayRadio = nextAutoplayRadio;
            }
            if (nextBackgroundPlayback != null) {
                backgroundPlayback = nextBackgroundPlayback;
            }
            if (updateSleepTimer) {
                sleepTimerTargetMs = nextSleepTargetMs;
            }
            if (nextSleepEndOfTrack != null) {
                sleepAtEndOfTrack = nextSleepEndOfTrack;
            }

            if (!nativeModeActive || exoPlayer == null) return;

            if (volume != null) {
                exoPlayer.setVolume(Math.max(0f, Math.min(1f, volume)));
            }
            if (shuffle != null) {
                exoPlayer.setShuffleModeEnabled(shuffle);
            }
            if (repeatMode != null) {
                exoPlayer.setRepeatMode(parseRepeatMode(repeatMode));
            }
            if (seekToMs != null) {
                long safePos = Math.max(0L, seekToMs);
                exoPlayer.seekTo(safePos);
                positionMs = safePos;
                publishSessionAndNotification(getCachedArtwork(currentArtworkUrl));
            }
            if (play != null) {
                if (play) {
                    handlePlayAction();
                } else {
                    handlePauseAction();
                }
            }
        });
    }

    public void stopNativePlayerFromPlugin() {
        mainHandler.post(() -> {
            nativeModeActive = false;
            mainHandler.removeCallbacks(progressLoopRunnable);
            if (playbackStateStore != null) {
                playbackStateStore.clear();
            }
            if (exoPlayer != null) {
                exoPlayer.stop();
                exoPlayer.clearMediaItems();
            }
        });
    }

    @NonNull
    public JSObject captureSnapshotBlocking() {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            return buildSnapshotOnMainThread();
        }
        AtomicReference<JSObject> ref = new AtomicReference<>(new JSObject());
        CountDownLatch latch = new CountDownLatch(1);
        mainHandler.post(() -> {
            try {
                ref.set(buildSnapshotOnMainThread());
            } finally {
                latch.countDown();
            }
        });
        try {
            latch.await(1500, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        return ref.get();
    }

    @NonNull
    private JSObject buildSnapshotOnMainThread() {
        JSObject snap = new JSObject();
        if (!nativeModeActive || exoPlayer == null || nativeQueue.isEmpty()) {
            snap.put("active", false);
            snap.put("status", "idle");
            snap.put("trackId", JSObject.NULL);
            snap.put("queueIndex", 0);
            snap.put("positionMs", 0L);
            snap.put("durationMs", 0L);
            return snap;
        }

        int idx = Math.max(0, Math.min(exoPlayer.getCurrentMediaItemIndex(), nativeQueue.size() - 1));
        ZenTrackItem cur = nativeQueue.get(idx);
        long pos = Math.max(0L, exoPlayer.getCurrentPosition());
        long dur = exoPlayer.getDuration();
        long resolvedDur = (dur != C.TIME_UNSET && dur > 0L) ? dur : (cur.durationSec * 1000L);

        JSArray tracksArr = new JSArray();
        for (ZenTrackItem item : nativeQueue) {
            tracksArr.put(item.toJSObject());
        }

        snap.put("active", true);
        snap.put("status", resolvePlayerStatusString());
        snap.put("trackId", cur.id);
        snap.put("queueIndex", idx);
        snap.put("positionMs", pos);
        snap.put("durationMs", resolvedDur);
        snap.put("tracks", tracksArr);
        return snap;
    }

    private void handlePlayAction() {
        if (nativeModeActive && exoPlayer != null) {
            if (exoPlayer.getPlaybackState() == Player.STATE_IDLE) {
                exoPlayer.prepare();
            } else if (exoPlayer.getPlaybackState() == Player.STATE_ENDED) {
                exoPlayer.seekToDefaultPosition();
            }
            exoPlayer.play();
            syncFromExoPlayerState();
        } else {
            ZenMediaPlugin.dispatchActionToJs("play", null);
        }
    }

    private void handlePauseAction() {
        if (nativeModeActive && exoPlayer != null) {
            exoPlayer.pause();
            syncFromExoPlayerState();
        } else {
            setFallbackLocksHeld(false);
            ZenMediaPlugin.dispatchActionToJs("pause", null);
        }
    }

    private void handleNextAction() {
        if (nativeModeActive && exoPlayer != null) {
            if (exoPlayer.hasNextMediaItem()) {
                exoPlayer.seekToNextMediaItem();
                exoPlayer.play();
            } else if (!nativeQueue.isEmpty() && exoPlayer.getRepeatMode() != Player.REPEAT_MODE_OFF) {
                exoPlayer.seekTo(0, 0L);
                exoPlayer.play();
            }
        } else {
            ZenMediaPlugin.dispatchActionToJs("next", null);
        }
    }

    private void handlePrevAction() {
        if (nativeModeActive && exoPlayer != null) {
            if (exoPlayer.getCurrentPosition() > 3500L) {
                exoPlayer.seekTo(0L);
                positionMs = 0L;
                publishSessionAndNotification(getCachedArtwork(currentArtworkUrl));
                emitNativeStateToJs(resolvePlayerStatusString(), null);
            } else if (exoPlayer.hasPreviousMediaItem()) {
                exoPlayer.seekToPreviousMediaItem();
                exoPlayer.play();
            } else {
                exoPlayer.seekTo(0L);
            }
        } else {
            ZenMediaPlugin.dispatchActionToJs("previous", null);
        }
    }

    private void handleSeekAction(long posMs) {
        long safePos = Math.max(0L, posMs);
        if (nativeModeActive && exoPlayer != null) {
            exoPlayer.seekTo(safePos);
            positionMs = safePos;
            publishSessionAndNotification(getCachedArtwork(currentArtworkUrl));
            emitNativeStateToJs(resolvePlayerStatusString(), null);
        } else {
            ZenMediaPlugin.dispatchActionToJs("seekTo", safePos);
        }
    }

    private void handleStopAction() {
        mainHandler.removeCallbacks(progressLoopRunnable);
        setFallbackLocksHeld(false);
        if (playbackStateStore != null) {
            playbackStateStore.clear();
        }
        if (exoPlayer != null) {
            exoPlayer.stop();
            exoPlayer.clearMediaItems();
        }
        nativeModeActive = false;
        isPlaying = false;
        ZenMediaPlugin.dispatchActionToJs("stop", null);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        foregroundStarted = false;
        stopSelf();
    }

    private void syncFromExoPlayerState() {
        if (exoPlayer == null) return;
        isPlaying = exoPlayer.isPlaying();
        positionMs = Math.max(0L, exoPlayer.getCurrentPosition());
        long exoDur = exoPlayer.getDuration();
        if (exoDur != C.TIME_UNSET && exoDur > 0L) {
            durationMs = exoDur;
        }

        String statusStr = resolvePlayerStatusString();
        emitNativeStateToJs(statusStr, null);
        publishSessionAndNotification(getCachedArtwork(currentArtworkUrl));

        if (isPlaying || exoPlayer.getPlaybackState() == Player.STATE_BUFFERING) {
            mainHandler.postDelayed(progressLoopRunnable, 500L);
        } else {
            mainHandler.removeCallbacks(progressLoopRunnable);
        }
    }

    @NonNull
    private String resolvePlayerStatusString() {
        if (exoPlayer == null) return "idle";
        int state = exoPlayer.getPlaybackState();
        if (state == Player.STATE_BUFFERING) {
            return exoPlayer.getPlayWhenReady() ? "buffering" : "paused";
        }
        if (state == Player.STATE_READY) {
            return exoPlayer.isPlaying() ? "playing" : "paused";
        }
        if (state == Player.STATE_ENDED) {
            return "paused";
        }
        return exoPlayer.getPlayWhenReady() ? "loading" : "idle";
    }

    private void checkNativeSleepTimer() {
        if (sleepTimerTargetMs == null) return;
        if (System.currentTimeMillis() >= sleepTimerTargetMs) {
            sleepTimerTargetMs = null;
            if (nativeModeActive && exoPlayer != null) {
                exoPlayer.pause();
            }
            isPlaying = false;
            setFallbackLocksHeld(false);
            ZenMediaPlugin.dispatchEventToJs(buildSimpleEvent("nativeSleepTimerFired"));
            publishSessionAndNotification(getCachedArtwork(currentArtworkUrl));
        }
    }

    private void maybeExtendRadioInBackground(@NonNull String seedId, int currentIdx) {
        if (!autoplayRadio || backgroundExecutor == null) return;
        int remaining = nativeQueue.size() - 1 - currentIdx;
        if (remaining > 2) return;
        if (seedId.equals(radioFetchInflightId)) return;

        radioFetchInflightId = seedId;
        backgroundExecutor.execute(() -> {
            List<ZenTrackItem> fetched = ZenStreamResolver.fetchRadioTracks(seedId);
            mainHandler.post(() -> {
                radioFetchInflightId = null;
                if (!nativeModeActive || exoPlayer == null || fetched.isEmpty()) return;

                Set<String> existingIds = new HashSet<>();
                for (ZenTrackItem t : nativeQueue) {
                    existingIds.add(t.id);
                }

                List<ZenTrackItem> additions = new ArrayList<>();
                for (ZenTrackItem candidate : fetched) {
                    if (!existingIds.contains(candidate.id)) {
                        existingIds.add(candidate.id);
                        additions.add(candidate);
                        if (additions.size() >= 15) break;
                    }
                }

                if (additions.isEmpty()) return;
                nativeQueue.addAll(additions);
                exoPlayer.addMediaItems(buildMediaItems(additions));

                JSArray addedJson = new JSArray();
                for (ZenTrackItem added : additions) {
                    addedJson.put(added.toJSObject());
                }
                JSObject ev = new JSObject();
                ev.put("action", "nativeQueueExtended");
                ev.put("addedTracks", addedJson);
                ZenMediaPlugin.dispatchEventToJs(ev);
            });
        });
    }

    private void emitNativeStateToJs(@NonNull String status, @Nullable String errorMessage) {
        JSObject ev = new JSObject();
        ev.put("action", "nativeState");
        ev.put("status", status);
        ev.put("positionMs", positionMs);
        ev.put("durationMs", durationMs);
        if (errorMessage != null) {
            ev.put("errorMessage", errorMessage);
        }
        ZenMediaPlugin.dispatchEventToJs(ev);
    }

    @NonNull
    private static JSObject buildSimpleEvent(@NonNull String action) {
        JSObject ev = new JSObject();
        ev.put("action", action);
        return ev;
    }

    @NonNull
    private static List<MediaItem> buildMediaItems(@NonNull List<ZenTrackItem> tracks) {
        List<MediaItem> items = new ArrayList<>(tracks.size());
        for (ZenTrackItem t : tracks) {
            items.add(new MediaItem.Builder()
                    .setMediaId(t.id)
                    .setUri(ZenStreamResolver.buildTrackUri(t.id))
                    .build());
        }
        return items;
    }

    private static int parseRepeatMode(@NonNull String mode) {
        if ("one".equalsIgnoreCase(mode)) return Player.REPEAT_MODE_ONE;
        if ("all".equalsIgnoreCase(mode)) return Player.REPEAT_MODE_ALL;
        return Player.REPEAT_MODE_OFF;
    }

    private static int findIndexById(@NonNull List<ZenTrackItem> list, @Nullable String id) {
        if (id == null) return -1;
        for (int i = 0; i < list.size(); i++) {
            if (id.equals(list.get(i).id)) return i;
        }
        return -1;
    }

    @Nullable
    private Bitmap getCachedArtwork(@Nullable String url) {
        if (url == null || url.isEmpty() || artworkCache == null) return null;
        return artworkCache.get(url);
    }

    private void updateMetadataAndArtworkAsync(@Nullable String nextArt) {
        Bitmap cached = getCachedArtwork(nextArt);
        publishSessionAndNotification(cached);

        if (nextArt != null && !nextArt.isEmpty() && cached == null && !nextArt.equals(currentArtworkUrl)) {
            currentArtworkUrl = nextArt;
            final String targetUrl = nextArt;
            if (backgroundExecutor != null) {
                backgroundExecutor.execute(() -> {
                    Bitmap loaded = downloadBitmap(targetUrl);
                    if (loaded != null) {
                        artworkCache.put(targetUrl, loaded);
                        mainHandler.post(() -> {
                            if (targetUrl.equals(currentArtworkUrl)) {
                                publishSessionAndNotification(loaded);
                            }
                        });
                    }
                });
            }
        } else if (nextArt != null && !nextArt.isEmpty()) {
            currentArtworkUrl = nextArt;
        }
    }

    public boolean isForegroundStarted() {
        return foregroundStarted;
    }

    @Nullable
    public ZenDownloadManager getDownloadManager() {
        return downloadManager;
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
            metaBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_DISPLAY_ICON, artwork);
        }
        mediaSession.setMetadata(metaBuilder.build());

        Notification notification = buildNotification(artwork);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            foregroundStarted = true;
        } catch (Exception ignored) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, notification);
            }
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
            connection.setRequestProperty("User-Agent", ZenStreamResolver.USER_AGENT);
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
        activeInstance = null;
        foregroundStarted = false;
        mainHandler.removeCallbacks(progressLoopRunnable);
        setFallbackLocksHeld(false);
        if (receiverRegistered) {
            try {
                unregisterReceiver(controlReceiver);
            } catch (Exception ignored) {
            }
            receiverRegistered = false;
        }
        if (exoPlayer != null) {
            exoPlayer.release();
            exoPlayer = null;
        }
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
        }
        if (backgroundExecutor != null) {
            backgroundExecutor.shutdownNow();
        }
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
