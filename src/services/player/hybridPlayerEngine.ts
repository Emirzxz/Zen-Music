import { Capacitor } from '@capacitor/core';
import type {
  ActiveStreamEngine,
  PlaybackEnginePreference,
  PlaybackStatus,
  RepeatMode,
  Track,
} from '../../core/types';
import { upgradeThumbnailUrl } from '../../core/formatters';
import {
  getPrefetchedOrResolveAudioStream,
  prefetchAudioStream,
  resolvePipedAudioStreamUrl,
} from '../../data/api/musicmuClient';
import {
  zenMediaBridge,
  type NativeTrackPayload,
} from '../../plugins/zenMediaPlugin';

declare global {
  interface Window {
    YT?: {
      Player: new (elementId: string | HTMLElement, options: Record<string, unknown>) => YTPlayer;
      PlayerState: {
        UNSTARTED: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayer {
  loadVideoById: (opts: { videoId: string; startSeconds?: number }) => void;
  cueVideoById: (opts: { videoId: string; startSeconds?: number }) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

export interface EngineCallbacks {
  onStatusChange: (status: PlaybackStatus, errorMessage?: string) => void;
  onProgress: (positionSec: number, durationSec: number) => void;
  onEngineResolved: (engine: ActiveStreamEngine) => void;
  onEnded: () => void;
  onRemoteNext: () => void;
  onRemotePrevious: () => void;
  onRemoteTogglePlay: (shouldPlay?: boolean) => void;
  onNativeTrackTransition?: (trackId: string, queueIndex: number, durationSec: number) => void;
  onNativeQueueExtended?: (addedTracks: Track[]) => void;
  onNativeSleepTimerFired?: () => void;
  onNativeWakeSync?: (snapshot: {
    trackId: string | null;
    queueIndex: number;
    positionSec: number;
    durationSec: number;
    status: PlaybackStatus;
    tracks?: Track[];
  }) => void;
}

export interface LoadTrackOptions {
  autoplay?: boolean;
  startSeconds?: number;
  forceYoutubeVideo?: boolean;
  queue?: Track[];
  queueIndex?: number;
  shuffle?: boolean;
  repeatMode?: RepeatMode;
}

function toNativeTrack(track: Track): NativeTrackPayload {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    artwork: upgradeThumbnailUrl(track.thumbnail, track.id, 'high'),
    durationSec: track.duration || 0,
  };
}

function fromNativeTrack(item: NativeTrackPayload): Track {
  return {
    id: item.id,
    title: item.title,
    artist: item.artist,
    thumbnail: item.artwork,
    duration: item.durationSec || 0,
  };
}

class HybridPlayerEngine {
  private callbacks: EngineCallbacks | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private ytPlayer: YTPlayer | null = null;
  private ytApiPromise: Promise<void> | null = null;
  private ytHostEl: HTMLDivElement | null = null;
  private activeEngine: ActiveStreamEngine = Capacitor.isNativePlatform()
    ? 'native_exo'
    : 'youtube_iframe';
  private enginePreference: PlaybackEnginePreference = 'hybrid';
  private backgroundPlaybackEnabled = true;
  private autoplayRadioEnabled = true;
  private currentTrack: Track | null = null;
  private latestQueue: Track[] = [];
  private latestQueueIndex = 0;
  private latestShuffle = false;
  private latestRepeatMode: RepeatMode = 'off';
  private status: PlaybackStatus = 'idle';
  private nativePosSec = 0;
  private nativeDurSec = 0;
  private volume = 0.9;
  private muted = false;
  private isDucked = false;
  private duckingEnabled = true;
  private pauseOnDisconnect = true;
  private userPaused = false;
  private lastPlayingAt = 0;
  private backgroundHandoffInFlight = false;
  private progressTimer: number | null = null;
  private loadSequenceId = 0;
  private lastAudioDeviceCount: number | null = null;
  private removeNativeListener: (() => void) | null = null;
  private lifecycleAttached = false;

  init(callbacks: EngineCallbacks): void {
    this.callbacks = callbacks;
    this.ensureAudioElement();
    this.ensureYoutubeHostElement();
    this.setupMediaSessionHandlers();
    this.setupAudioOutputDisconnectWatcher();
    this.setupBackgroundLifecycleHandlers();
    void this.setupNativeBridgeListener();
  }

  configurePreferences(opts: {
    enginePreference: PlaybackEnginePreference;
    backgroundPlayback: boolean;
    autoplayRadio: boolean;
    duckingEnabled: boolean;
    pauseOnDisconnect: boolean;
  }): void {
    this.enginePreference = opts.enginePreference;
    this.backgroundPlaybackEnabled = opts.backgroundPlayback;
    this.autoplayRadioEnabled = opts.autoplayRadio;
    this.duckingEnabled = opts.duckingEnabled;
    this.pauseOnDisconnect = opts.pauseOnDisconnect;

    if (this.activeEngine === 'native_exo') {
      void zenMediaBridge.controlNative({
        pauseOnDisconnect: opts.pauseOnDisconnect,
        autoplayRadio: opts.autoplayRadio,
        backgroundPlayback: opts.backgroundPlayback,
      });
    } else {
      void zenMediaBridge.setWebViewBackgroundActive(
        opts.backgroundPlayback && (this.status === 'playing' || this.status === 'loading')
      );
    }
  }

  syncQueueMetadata(opts: {
    queue: Track[];
    queueIndex: number;
    shuffle: boolean;
    repeatMode: RepeatMode;
  }): void {
    this.latestQueue = opts.queue;
    this.latestQueueIndex = opts.queueIndex;
    this.latestShuffle = opts.shuffle;
    this.latestRepeatMode = opts.repeatMode;

    if (this.activeEngine === 'native_exo' && opts.queue.length > 0) {
      void zenMediaBridge.syncQueue({
        tracks: opts.queue.map(toNativeTrack),
        currentIndex: Math.max(0, Math.min(opts.queueIndex, opts.queue.length - 1)),
        shuffle: opts.shuffle,
        repeatMode: opts.repeatMode,
        autoplayRadio: this.autoplayRadioEnabled,
      });
    }
  }

  syncSleepTimer(targetMs: number | null, sleepAtEndOfTrack: boolean): void {
    if (Capacitor.isNativePlatform()) {
      void zenMediaBridge.controlNative({
        sleepTimerTargetMs: targetMs,
        sleepAtEndOfTrack,
      });
    }
  }

  private ensureAudioElement(): HTMLAudioElement {
    if (this.audioEl) return this.audioEl;
    const audio = new Audio();
    // Critical: Do NOT set audio.crossOrigin = 'anonymous' so cross-origin direct audio
    // streams & 302 redirects play natively in browser/WebView without CORS rejection.
    audio.preload = 'auto';
    audio.setAttribute('playsinline', 'true');
    audio.setAttribute('webkit-playsinline', 'true');
    try {
      (audio as HTMLAudioElement & { referrerPolicy?: string }).referrerPolicy = 'no-referrer';
    } catch {
      // ignore if unsupported in older WebView
    }
    audio.volume = this.getEffectiveVolume();

    audio.addEventListener('playing', () => {
      if (this.activeEngine !== 'musicmu_audio') return;
      this.userPaused = false;
      this.lastPlayingAt = Date.now();
      this.setStatus('playing');
      this.startProgressLoop();
      this.syncMediaSessionState();
    });

    audio.addEventListener('timeupdate', () => {
      if (this.activeEngine !== 'musicmu_audio') return;
      const pos = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
      const dur = Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : this.currentTrack?.duration || 0;
      if (this.status === 'playing') {
        this.lastPlayingAt = Date.now();
      }
      this.callbacks?.onProgress(pos, dur);
      this.syncPositionStateOnly(pos, dur);
    });

    audio.addEventListener('pause', () => {
      if (this.activeEngine !== 'musicmu_audio') return;
      if (!audio.ended && this.status !== 'loading') {
        // If browser unexpectedly paused <audio> on tab hide while backgroundPlayback is enabled, resume
        if (
          !this.userPaused &&
          this.backgroundPlaybackEnabled &&
          typeof document !== 'undefined' &&
          document.visibilityState === 'hidden'
        ) {
          void audio.play().catch(() => {
            this.setStatus('paused');
            this.stopProgressLoop();
            this.syncMediaSessionState();
          });
          return;
        }
        this.setStatus('paused');
        this.stopProgressLoop();
        this.syncMediaSessionState();
      }
    });

    audio.addEventListener('waiting', () => {
      if (this.activeEngine !== 'musicmu_audio') return;
      this.setStatus('buffering');
    });

    audio.addEventListener('loadedmetadata', () => {
      if (this.activeEngine !== 'musicmu_audio') return;
      const dur = Number.isFinite(audio.duration) ? audio.duration : 0;
      this.callbacks?.onProgress(audio.currentTime || 0, dur);
      this.syncMediaSessionState();
    });

    audio.addEventListener('ended', () => {
      if (this.activeEngine !== 'musicmu_audio') return;
      this.stopProgressLoop();
      this.callbacks?.onEnded();
    });

    this.audioEl = audio;
    return audio;
  }

  private ensureYoutubeHostElement(): HTMLDivElement {
    if (this.ytHostEl) return this.ytHostEl;
    let existing = document.getElementById('zen-yt-singleton-host') as HTMLDivElement | null;
    if (!existing) {
      existing = document.createElement('div');
      existing.id = 'zen-yt-singleton-host';
      existing.setAttribute('aria-hidden', 'true');
      existing.style.position = 'fixed';
      existing.style.width = '1px';
      existing.style.height = '1px';
      existing.style.bottom = '0px';
      existing.style.left = '0px';
      existing.style.opacity = '0.001';
      existing.style.pointerEvents = 'none';
      existing.style.zIndex = '-1';
      existing.style.overflow = 'hidden';
      existing.style.borderRadius = '16px';

      const inner = document.createElement('div');
      inner.id = 'zen-yt-iframe-mount';
      existing.appendChild(inner);
      document.body.appendChild(existing);
    }
    this.ytHostEl = existing;
    return existing;
  }

  /**
   * Positions the persistent YouTube iframe over a viewport rectangle (in Full-Screen Video tab)
   * without reparenting the iframe in the DOM (preventing iframe reload & playback interruption).
   */
  dockVideoToRect(rect: DOMRect | null): void {
    const host = this.ensureYoutubeHostElement();
    if (!rect || rect.width < 20 || rect.height < 20) {
      host.style.width = '1px';
      host.style.height = '1px';
      host.style.bottom = '0px';
      host.style.left = '0px';
      host.style.top = 'auto';
      host.style.opacity = '0.001';
      host.style.pointerEvents = 'none';
      host.style.zIndex = '-1';
      return;
    }

    host.style.top = `${Math.round(rect.top)}px`;
    host.style.left = `${Math.round(rect.left)}px`;
    host.style.bottom = 'auto';
    host.style.width = `${Math.round(rect.width)}px`;
    host.style.height = `${Math.round(rect.height)}px`;
    host.style.opacity = '1';
    host.style.pointerEvents = 'auto';
    host.style.zIndex = '65';
  }

  private loadYouTubeIframeApi(): Promise<void> {
    if (window.YT && window.YT.Player) {
      return Promise.resolve();
    }
    if (this.ytApiPromise) return this.ytApiPromise;

    this.ytApiPromise = new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        this.ytApiPromise = null;
        reject(new Error('YouTube IFrame API timeout'));
      }, 12000);

      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        window.clearTimeout(timeout);
        if (typeof prevReady === 'function') prevReady();
        resolve();
      };

      const existingScript = document.querySelector(
        'script[src="https://www.youtube.com/iframe_api"]'
      );
      if (!existingScript) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        tag.async = true;
        tag.onerror = () => {
          window.clearTimeout(timeout);
          this.ytApiPromise = null;
          reject(new Error('Gagal memuat YouTube IFrame API'));
        };
        document.head.appendChild(tag);
      }
    });

    return this.ytApiPromise;
  }

  private async ensureYtPlayer(): Promise<YTPlayer> {
    if (this.ytPlayer) return this.ytPlayer;
    this.ensureYoutubeHostElement();
    await this.loadYouTubeIframeApi();

    return new Promise<YTPlayer>((resolve, reject) => {
      if (!window.YT || !window.YT.Player) {
        reject(new Error('YT.Player tidak tersedia'));
        return;
      }

      const timeout = window.setTimeout(() => {
        reject(new Error('Inisialisasi YouTube Player timeout'));
      }, 12000);

      const player = new window.YT.Player('zen-yt-iframe-mount', {
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 0,
          controls: 0,
          disablekb: 1,
          enablejsapi: 1,
          fs: 0,
          iv_load_policy: 3,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            window.clearTimeout(timeout);
            this.ytPlayer = player;
            player.setVolume(Math.round(this.getEffectiveVolume() * 100));
            resolve(player);
          },
          onStateChange: (ev: { data: number }) => {
            if (this.activeEngine !== 'youtube_iframe' || !window.YT) return;
            const st = window.YT.PlayerState;
            if (ev.data === st.PLAYING) {
              this.userPaused = false;
              this.lastPlayingAt = Date.now();
              this.setStatus('playing');
              this.startProgressLoop();
              const dur = player.getDuration?.() || this.currentTrack?.duration || 0;
              const pos = player.getCurrentTime?.() || 0;
              this.callbacks?.onProgress(pos, dur);
              this.syncMediaSessionState();
            } else if (ev.data === st.PAUSED) {
              if (this.backgroundHandoffInFlight) return;
              // Detect automatic visibility-triggered pause by YouTube IFrame when entering background
              if (
                !this.userPaused &&
                this.backgroundPlaybackEnabled &&
                typeof document !== 'undefined' &&
                document.visibilityState === 'hidden'
              ) {
                void this.handleBackgroundTransition();
                return;
              }
              this.setStatus('paused');
              this.stopProgressLoop();
              this.syncMediaSessionState();
            } else if (ev.data === st.BUFFERING) {
              this.setStatus('buffering');
            } else if (ev.data === st.ENDED) {
              this.stopProgressLoop();
              this.callbacks?.onEnded();
            }
          },
          onError: (ev: { data: number }) => {
            if (this.activeEngine !== 'youtube_iframe') return;
            this.stopProgressLoop();
            const code = ev?.data;
            const message =
              code === 101 || code === 150
                ? 'Lagu ini dibatasi pemilik hak cipta untuk pemutaran tersemat.'
                : 'Gagal memutar media dari YouTube.';
            this.setStatus('error', message);
          },
        },
      });
    });
  }

  async loadTrack(track: Track, options: LoadTrackOptions = {}): Promise<void> {
    const seq = ++this.loadSequenceId;
    const autoplay = options.autoplay ?? true;
    const startSec = Math.max(0, options.startSeconds ?? 0);

    this.currentTrack = track;
    this.userPaused = !autoplay;
    if (options.queue && options.queue.length > 0) {
      this.latestQueue = options.queue;
      this.latestQueueIndex =
        typeof options.queueIndex === 'number'
          ? options.queueIndex
          : Math.max(0, options.queue.findIndex((t) => t.id === track.id));
    } else if (this.latestQueue.length === 0) {
      this.latestQueue = [track];
      this.latestQueueIndex = 0;
    }
    if (typeof options.shuffle === 'boolean') this.latestShuffle = options.shuffle;
    if (options.repeatMode) this.latestRepeatMode = options.repeatMode;

    // Prefetch upcoming track stream URLs in the background so transitions start instantly
    this.prefetchUpcomingStreams();

    this.stopProgressLoop();
    this.pauseWebEnginesSilently();

    this.setStatus(autoplay ? 'loading' : 'paused');
    this.updateMediaSessionMetadata(track);

    const shouldTryDirectAudio =
      this.enginePreference === 'hybrid' && !options.forceYoutubeVideo;

    // Tier 1: Android Native Foreground Service + Jetpack Media3 ExoPlayer (100% screen-off proof)
    if (Capacitor.isNativePlatform() && shouldTryDirectAudio) {
      await zenMediaBridge.abandonAudioFocus();
      await zenMediaBridge.setWebViewBackgroundActive(false);

      const queueToLoad = this.latestQueue.length > 0 ? this.latestQueue : [track];
      const safeIndex = Math.max(
        0,
        Math.min(this.latestQueueIndex, queueToLoad.length - 1)
      );
      const started = await zenMediaBridge.loadQueue({
        tracks: queueToLoad.map(toNativeTrack),
        startIndex: safeIndex,
        startPositionMs: Math.round(startSec * 1000),
        autoplay,
        shuffle: this.latestShuffle,
        repeatMode: this.latestRepeatMode,
        volume: this.getEffectiveVolume(),
        pauseOnDisconnect: this.pauseOnDisconnect,
        autoplayRadio: this.autoplayRadioEnabled,
        backgroundPlayback: this.backgroundPlaybackEnabled,
      });

      if (seq !== this.loadSequenceId) return;
      if (started) {
        this.activeEngine = 'native_exo';
        this.nativePosSec = startSec;
        this.nativeDurSec = track.duration || 0;
        this.callbacks?.onEngineResolved('native_exo');
        return;
      }
    }

    // If switching away from native_exo on Android (e.g., Video tab or youtube_official mode), stop native ExoPlayer
    if (Capacitor.isNativePlatform()) {
      await zenMediaBridge.stopNativePlayer();
      await zenMediaBridge.setWebViewBackgroundActive(
        this.backgroundPlaybackEnabled && autoplay
      );
      if (autoplay) {
        await zenMediaBridge.requestAudioFocus(this.duckingEnabled);
      }
    }

    // Tier 2: HTML5 <audio> Direct Stream (background-tab & mobile lock-screen capable)
    if (shouldTryDirectAudio) {
      const candidates = await getPrefetchedOrResolveAudioStream(track.id);
      if (seq !== this.loadSequenceId) return;

      for (const streamUrl of candidates) {
        const audioPlayed = await this.tryLoadHtmlAudio(streamUrl, startSec, autoplay, seq);
        if (seq !== this.loadSequenceId) return;
        if (audioPlayed) {
          this.activeEngine = 'musicmu_audio';
          this.callbacks?.onEngineResolved('musicmu_audio');
          return;
        }
      }

      // Secondary browser fallback via Piped audio stream if direct endpoint rejected foreign origin
      const pipedUrl = await resolvePipedAudioStreamUrl(track.id);
      if (seq !== this.loadSequenceId) return;
      if (pipedUrl) {
        const pipedPlayed = await this.tryLoadHtmlAudio(pipedUrl, startSec, autoplay, seq);
        if (seq !== this.loadSequenceId) return;
        if (pipedPlayed) {
          this.activeEngine = 'musicmu_audio';
          this.callbacks?.onEngineResolved('musicmu_audio');
          return;
        }
      }
    }

    // Tier 3: Official YouTube IFrame Player
    if (seq !== this.loadSequenceId) return;
    await this.loadIntoYouTubeEngine(track.id, startSec, autoplay, seq);
  }

  async switchActiveEngineMode(forceVideo: boolean): Promise<void> {
    if (!this.currentTrack) return;
    if (forceVideo && this.activeEngine !== 'youtube_iframe') {
      const pos = this.getCurrentPositionSec();
      const wasPlaying =
        this.status === 'playing' || this.status === 'loading' || this.status === 'buffering';
      await this.loadTrack(this.currentTrack, {
        autoplay: wasPlaying,
        startSeconds: pos,
        forceYoutubeVideo: true,
        queue: this.latestQueue,
        queueIndex: this.latestQueueIndex,
        shuffle: this.latestShuffle,
        repeatMode: this.latestRepeatMode,
      });
    } else if (
      !forceVideo &&
      this.activeEngine === 'youtube_iframe' &&
      this.enginePreference === 'hybrid' &&
      Capacitor.isNativePlatform()
    ) {
      // Return seamlessly to Native ExoPlayer when leaving Video tab on Android
      const pos = this.getCurrentPositionSec();
      const wasPlaying =
        this.status === 'playing' || this.status === 'loading' || this.status === 'buffering';
      await this.loadTrack(this.currentTrack, {
        autoplay: wasPlaying,
        startSeconds: pos,
        forceYoutubeVideo: false,
        queue: this.latestQueue,
        queueIndex: this.latestQueueIndex,
        shuffle: this.latestShuffle,
        repeatMode: this.latestRepeatMode,
      });
    }
  }

  private tryLoadHtmlAudio(
    streamUrl: string,
    startSec: number,
    autoplay: boolean,
    seq: number
  ): Promise<boolean> {
    const audio = this.ensureAudioElement();
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(ok);
      };

      const timer = window.setTimeout(() => done(false), 5500);

      const applySeekIfNeeded = () => {
        if (startSec > 0) {
          try {
            audio.currentTime = startSec;
          } catch {
            // Seek will be retried once metadata settles if needed
          }
        }
      };

      const onCanPlay = async () => {
        if (seq !== this.loadSequenceId) {
          done(false);
          return;
        }
        applySeekIfNeeded();
        if (!autoplay) {
          this.setStatus('paused');
          done(true);
          return;
        }
        try {
          await audio.play();
          done(true);
        } catch {
          done(false);
        }
      };

      const onError = () => done(false);

      const cleanup = () => {
        window.clearTimeout(timer);
        audio.removeEventListener('canplay', onCanPlay);
        audio.removeEventListener('error', onError);
      };

      audio.addEventListener('canplay', onCanPlay, { once: true });
      audio.addEventListener('error', onError, { once: true });
      audio.src = streamUrl;
      audio.load();
    });
  }

  private async loadIntoYouTubeEngine(
    videoId: string,
    startSec: number,
    autoplay: boolean,
    seq: number
  ): Promise<void> {
    try {
      const player = await this.ensureYtPlayer();
      if (seq !== this.loadSequenceId) return;

      this.activeEngine = 'youtube_iframe';
      this.callbacks?.onEngineResolved('youtube_iframe');

      if (autoplay) {
        player.loadVideoById({ videoId, startSeconds: startSec });
      } else {
        player.cueVideoById({ videoId, startSeconds: startSec });
        this.setStatus('paused');
        if (startSec > 0) {
          this.callbacks?.onProgress(startSec, this.currentTrack?.duration || 0);
        }
      }
    } catch (err) {
      if (seq !== this.loadSequenceId) return;
      const msg = err instanceof Error ? err.message : 'Gagal menyiapkan YouTube Player';
      this.setStatus('error', msg);
    }
  }

  async play(): Promise<void> {
    if (!this.currentTrack) return;
    this.userPaused = false;

    if (this.activeEngine === 'native_exo' && Capacitor.isNativePlatform()) {
      await zenMediaBridge.controlNative({ play: true });
      this.setStatus('playing');
      return;
    }

    if (Capacitor.isNativePlatform()) {
      await zenMediaBridge.setWebViewBackgroundActive(this.backgroundPlaybackEnabled);
      await zenMediaBridge.requestAudioFocus(this.duckingEnabled);
    }

    if (this.activeEngine === 'musicmu_audio' && this.audioEl) {
      try {
        await this.audioEl.play();
      } catch {
        await this.loadIntoYouTubeEngine(
          this.currentTrack.id,
          this.audioEl.currentTime || 0,
          true,
          ++this.loadSequenceId
        );
      }
      return;
    }

    if (this.ytPlayer) {
      this.ytPlayer.playVideo();
    } else {
      await this.loadTrack(this.currentTrack, {
        autoplay: true,
        queue: this.latestQueue,
        queueIndex: this.latestQueueIndex,
        shuffle: this.latestShuffle,
        repeatMode: this.latestRepeatMode,
      });
    }
  }

  pause(): void {
    this.userPaused = true;
    if (this.activeEngine === 'native_exo' && Capacitor.isNativePlatform()) {
      void zenMediaBridge.controlNative({ play: false });
      this.setStatus('paused');
      return;
    }

    if (this.activeEngine === 'musicmu_audio' && this.audioEl) {
      this.audioEl.pause();
    } else if (this.ytPlayer) {
      this.ytPlayer.pauseVideo();
    }
    void zenMediaBridge.setWebViewBackgroundActive(false);
    this.setStatus('paused');
    this.stopProgressLoop();
    this.syncMediaSessionState();
  }

  seekTo(seconds: number): void {
    const target = Math.max(0, seconds);
    if (this.activeEngine === 'native_exo' && Capacitor.isNativePlatform()) {
      this.nativePosSec = target;
      void zenMediaBridge.controlNative({ seekToMs: Math.round(target * 1000) });
      const dur = this.getDurationSec();
      this.callbacks?.onProgress(target, dur);
      return;
    }

    if (this.activeEngine === 'musicmu_audio' && this.audioEl) {
      try {
        this.audioEl.currentTime = target;
      } catch {
        // ignore
      }
    } else if (this.ytPlayer) {
      this.ytPlayer.seekTo(target, true);
    }
    const dur = this.getDurationSec();
    this.callbacks?.onProgress(target, dur);
    this.syncMediaSessionState();
  }

  setVolume(volume: number, muted = false): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.muted = muted;
    this.applyEffectiveVolume();
  }

  setShuffleAndRepeat(shuffle: boolean, repeatMode: RepeatMode): void {
    this.latestShuffle = shuffle;
    this.latestRepeatMode = repeatMode;
    if (this.activeEngine === 'native_exo' && Capacitor.isNativePlatform()) {
      void zenMediaBridge.controlNative({ shuffle, repeatMode });
    }
  }

  isUsingNativeQueue(): boolean {
    return this.activeEngine === 'native_exo' && Capacitor.isNativePlatform();
  }

  private getEffectiveVolume(): number {
    return this.muted ? 0 : this.isDucked ? this.volume * 0.25 : this.volume;
  }

  private applyEffectiveVolume(): void {
    const effective = this.getEffectiveVolume();
    if (this.activeEngine === 'native_exo' && Capacitor.isNativePlatform()) {
      void zenMediaBridge.controlNative({ volume: effective });
    }
    if (this.audioEl) {
      this.audioEl.volume = effective;
    }
    if (this.ytPlayer) {
      if (this.muted) {
        this.ytPlayer.mute();
      } else {
        this.ytPlayer.unMute();
        this.ytPlayer.setVolume(Math.round(effective * 100));
      }
    }
  }

  getCurrentPositionSec(): number {
    if (this.activeEngine === 'native_exo') {
      return this.nativePosSec;
    }
    if (this.activeEngine === 'musicmu_audio' && this.audioEl) {
      return Number.isFinite(this.audioEl.currentTime) ? this.audioEl.currentTime : 0;
    }
    if (this.ytPlayer && typeof this.ytPlayer.getCurrentTime === 'function') {
      const val = this.ytPlayer.getCurrentTime();
      return Number.isFinite(val) ? val : 0;
    }
    return 0;
  }

  getDurationSec(): number {
    if (this.activeEngine === 'native_exo') {
      return this.nativeDurSec > 0 ? this.nativeDurSec : this.currentTrack?.duration || 0;
    }
    if (this.activeEngine === 'musicmu_audio' && this.audioEl) {
      const d = this.audioEl.duration;
      if (Number.isFinite(d) && d > 0) return d;
    }
    if (this.ytPlayer && typeof this.ytPlayer.getDuration === 'function') {
      const d = this.ytPlayer.getDuration();
      if (Number.isFinite(d) && d > 0) return d;
    }
    return this.currentTrack?.duration || 0;
  }

  private pauseWebEnginesSilently(): void {
    if (this.audioEl && (this.audioEl.getAttribute('src') || !this.audioEl.paused)) {
      try {
        this.audioEl.pause();
        this.audioEl.removeAttribute('src');
        this.audioEl.load();
      } catch {
        // ignore
      }
    }
    if (this.ytPlayer && typeof this.ytPlayer.pauseVideo === 'function') {
      try {
        this.ytPlayer.pauseVideo();
      } catch {
        // ignore
      }
    }
  }

  private prefetchUpcomingStreams(): void {
    const queue = this.latestQueue;
    if (!queue || queue.length < 2) return;
    // Prefetch the next 3 upcoming tracks' stream URLs in the background.
    const start = Math.min(this.latestQueueIndex + 1, queue.length - 1);
    const end = Math.min(start + 3, queue.length);
    for (let i = start; i < end; i++) {
      const t = queue[i];
      if (t && t.id) prefetchAudioStream(t.id);
    }
  }

  private setStatus(status: PlaybackStatus, errorMessage?: string): void {
    this.status = status;
    if (status === 'playing') {
      this.lastPlayingAt = Date.now();
    }
    this.callbacks?.onStatusChange(status, errorMessage);
  }

  private startProgressLoop(): void {
    this.stopProgressLoop();
    if (this.activeEngine === 'native_exo') return;
    this.progressTimer = window.setInterval(() => {
      const pos = this.getCurrentPositionSec();
      const dur = this.getDurationSec();
      this.callbacks?.onProgress(pos, dur);
      this.syncPositionStateOnly(pos, dur);
    }, 250);
  }

  private stopProgressLoop(): void {
    if (this.progressTimer !== null) {
      window.clearInterval(this.progressTimer);
      this.progressTimer = null;
    }
  }

  /**
   * Ensures playback continues uninterrupted when the app enters the background or the screen locks:
   * - If backgroundPlayback is disabled by the user in Settings, pauses cleanly.
   * - If playing via YouTube IFrame (e.g. user was watching the Video tab), seamlessly hands off
   *   at the exact timestamp to Native ExoPlayer (on Android) or Direct HTML5 <audio> (on Web).
   * - On wake/resume, syncs UI state with the native foreground service snapshot.
   */
  private setupBackgroundLifecycleHandlers(): void {
    if (this.lifecycleAttached || typeof document === 'undefined') return;
    this.lifecycleAttached = true;

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        void this.handleBackgroundTransition();
      } else if (document.visibilityState === 'visible') {
        void this.syncFromNativeSnapshot();
      }
    });

    // Capacitor Android Cordova-bridge lifecycle events (fired even when ZenBackgroundWebView keeps visibility VISIBLE)
    document.addEventListener('pause', () => {
      void this.handleBackgroundTransition();
    });
    document.addEventListener('resume', () => {
      void this.syncFromNativeSnapshot();
    });
  }

  private async handleBackgroundTransition(): Promise<void> {
    if (!this.currentTrack) return;

    if (!this.backgroundPlaybackEnabled) {
      if (this.status === 'playing' || this.status === 'loading' || this.status === 'buffering') {
        this.pause();
      }
      return;
    }

    // Native ExoPlayer and HTML5 <audio> already run natively in the background
    if (this.activeEngine === 'native_exo' || this.activeEngine === 'musicmu_audio') {
      return;
    }

    // Currently on youtube_iframe: check if actively playing (or auto-paused within last 1.2s by visibilitychange)
    const recentlyPlaying =
      !this.userPaused &&
      (this.status === 'playing' ||
        this.status === 'loading' ||
        this.status === 'buffering' ||
        Date.now() - this.lastPlayingAt < 1200);

    if (!recentlyPlaying || this.backgroundHandoffInFlight) return;

    this.backgroundHandoffInFlight = true;
    const resumePos = this.getCurrentPositionSec();
    const track = this.currentTrack;

    try {
      if (Capacitor.isNativePlatform()) {
        if (this.enginePreference === 'hybrid') {
          this.pauseWebEnginesSilently();
          await zenMediaBridge.abandonAudioFocus();
          const queueToLoad = this.latestQueue.length > 0 ? this.latestQueue : [track];
          const safeIndex = Math.max(
            0,
            Math.min(this.latestQueueIndex, queueToLoad.length - 1)
          );
          const started = await zenMediaBridge.loadQueue({
            tracks: queueToLoad.map(toNativeTrack),
            startIndex: safeIndex,
            startPositionMs: Math.round(resumePos * 1000),
            autoplay: true,
            shuffle: this.latestShuffle,
            repeatMode: this.latestRepeatMode,
            volume: this.getEffectiveVolume(),
            pauseOnDisconnect: this.pauseOnDisconnect,
            autoplayRadio: this.autoplayRadioEnabled,
            backgroundPlayback: true,
          });
          if (started) {
            this.activeEngine = 'native_exo';
            this.nativePosSec = resumePos;
            this.callbacks?.onEngineResolved('native_exo');
            return;
          }
        }
        // Fallback on Android: keep ZenBackgroundWebView + Foreground Service notification alive
        await zenMediaBridge.setWebViewBackgroundActive(true);
        this.ytPlayer?.playVideo();
        return;
      }

      // Web / Mobile Browser: try seamless handoff from YouTube IFrame to direct <audio> stream
      const seq = ++this.loadSequenceId;
      const candidates = await getPrefetchedOrResolveAudioStream(track.id);
      for (const url of candidates) {
        const ok = await this.tryLoadHtmlAudio(url, resumePos, true, seq);
        if (ok) {
          if (this.ytPlayer) {
            try {
              this.ytPlayer.pauseVideo();
            } catch {
              // ignore
            }
          }
          this.activeEngine = 'musicmu_audio';
          this.callbacks?.onEngineResolved('musicmu_audio');
          return;
        }
      }

      const pipedUrl = await resolvePipedAudioStreamUrl(track.id);
      if (pipedUrl) {
        const ok = await this.tryLoadHtmlAudio(pipedUrl, resumePos, true, seq);
        if (ok) {
          if (this.ytPlayer) {
            try {
              this.ytPlayer.pauseVideo();
            } catch {
              // ignore
            }
          }
          this.activeEngine = 'musicmu_audio';
          this.callbacks?.onEngineResolved('musicmu_audio');
          return;
        }
      }
    } finally {
      this.backgroundHandoffInFlight = false;
    }
  }

  async syncFromNativeSnapshot(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    const snap = await zenMediaBridge.getPlaybackSnapshot();
    if (!snap || !snap.active) return;

    // Adopt the native engine even if the web engine state was reset (e.g. after the
    // app process was killed and restarted by the system while playback continued).
    this.activeEngine = 'native_exo';

    this.nativePosSec = Math.max(0, (snap.positionMs || 0) / 1000);
    this.nativeDurSec = Math.max(0, (snap.durationMs || 0) / 1000);
    this.status = snap.status;

    const syncedTracks = Array.isArray(snap.tracks)
      ? snap.tracks.map(fromNativeTrack)
      : undefined;

    this.callbacks?.onNativeWakeSync?.({
      trackId: snap.trackId,
      queueIndex: snap.queueIndex,
      positionSec: this.nativePosSec,
      durationSec: this.nativeDurSec,
      status: snap.status,
      tracks: syncedTracks,
    });
  }

  private setupMediaSessionHandlers(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Unsupported action in current browser/WebView
      }
    };

    safeSet('play', () => this.callbacks?.onRemoteTogglePlay(true));
    safeSet('pause', () => this.callbacks?.onRemoteTogglePlay(false));
    safeSet('previoustrack', () => this.callbacks?.onRemotePrevious());
    safeSet('nexttrack', () => this.callbacks?.onRemoteNext());
    safeSet('seekbackward', (details) => {
      const offset = details.seekOffset || 10;
      this.seekTo(this.getCurrentPositionSec() - offset);
    });
    safeSet('seekforward', (details) => {
      const offset = details.seekOffset || 10;
      this.seekTo(this.getCurrentPositionSec() + offset);
    });
    safeSet('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        this.seekTo(details.seekTime);
      }
    });
  }

  private updateMediaSessionMetadata(track: Track): void {
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator && 'MediaMetadata' in window) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist,
          album: track.albumTitle || 'Zen-Music',
          artwork: [
            {
              src: upgradeThumbnailUrl(track.thumbnail, track.id, 'low'),
              sizes: '180x180',
              type: 'image/jpeg',
            },
            {
              src: upgradeThumbnailUrl(track.thumbnail, track.id, 'medium'),
              sizes: '320x320',
              type: 'image/jpeg',
            },
            {
              src: upgradeThumbnailUrl(track.thumbnail, track.id, 'high'),
              sizes: '544x544',
              type: 'image/jpeg',
            },
          ],
        });
      } catch {
        // Ignore MediaMetadata errors
      }
    }
    if (this.activeEngine !== 'native_exo') {
      this.syncMediaSessionState();
    }
  }

  private syncMediaSessionState(): void {
    const pos = this.getCurrentPositionSec();
    const dur = this.getDurationSec();

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState =
          this.status === 'playing' ? 'playing' : 'paused';
      } catch {
        // ignore
      }
      this.syncPositionStateOnly(pos, dur);
    }

    // Only manually push notification when NOT using native_exo (native_exo manages its own Foreground Notification directly)
    if (this.currentTrack && this.activeEngine !== 'native_exo') {
      void zenMediaBridge.updateNotification({
        title: this.currentTrack.title,
        artist: this.currentTrack.artist,
        artwork: upgradeThumbnailUrl(this.currentTrack.thumbnail, this.currentTrack.id, 'high'),
        isPlaying: this.status === 'playing',
        durationMs: Math.round(dur * 1000),
        positionMs: Math.round(pos * 1000),
      });
    }
  }

  private syncPositionStateOnly(pos: number, dur: number): void {
    if (
      typeof navigator !== 'undefined' &&
      'mediaSession' in navigator &&
      typeof navigator.mediaSession.setPositionState === 'function' &&
      dur > 0 &&
      pos >= 0 &&
      pos <= dur
    ) {
      try {
        navigator.mediaSession.setPositionState({
          duration: dur,
          playbackRate: 1,
          position: pos,
        });
      } catch {
        // ignore
      }
    }
  }

  private setupAudioOutputDisconnectWatcher(): void {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    const refreshCount = async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        return devices.filter((d) => d.kind === 'audiooutput').length;
      } catch {
        return null;
      }
    };

    void refreshCount().then((c) => {
      this.lastAudioDeviceCount = c;
    });

    navigator.mediaDevices.addEventListener?.('devicechange', async () => {
      const nextCount = await refreshCount();
      if (
        this.activeEngine !== 'native_exo' &&
        this.pauseOnDisconnect &&
        this.lastAudioDeviceCount !== null &&
        nextCount !== null &&
        nextCount < this.lastAudioDeviceCount &&
        this.status === 'playing'
      ) {
        this.pause();
      }
      this.lastAudioDeviceCount = nextCount;
    });
  }

  private async setupNativeBridgeListener(): Promise<void> {
    if (this.removeNativeListener) return;
    this.removeNativeListener = await zenMediaBridge.onMediaAction((ev) => {
      switch (ev.action) {
        case 'nativeState': {
          if (this.activeEngine !== 'native_exo') return;
          if (typeof ev.positionMs === 'number') {
            this.nativePosSec = Math.max(0, ev.positionMs / 1000);
          }
          if (typeof ev.durationMs === 'number' && ev.durationMs > 0) {
            this.nativeDurSec = ev.durationMs / 1000;
          }
          if (ev.status) {
            this.setStatus(ev.status, ev.errorMessage);
          }
          this.callbacks?.onProgress(this.nativePosSec, this.getDurationSec());
          this.syncPositionStateOnly(this.nativePosSec, this.getDurationSec());
          break;
        }
        case 'nativeTrackChanged': {
          if (this.activeEngine !== 'native_exo' || !ev.trackId) return;
          this.nativePosSec = 0;
          this.nativeDurSec =
            typeof ev.durationMs === 'number' && ev.durationMs > 0
              ? ev.durationMs / 1000
              : 0;
          const match = this.latestQueue.find((t) => t.id === ev.trackId);
          if (match) {
            this.currentTrack = match;
            this.updateMediaSessionMetadata(match);
          }
          this.callbacks?.onNativeTrackTransition?.(
            ev.trackId,
            typeof ev.queueIndex === 'number' ? ev.queueIndex : 0,
            this.nativeDurSec
          );
          break;
        }
        case 'nativeQueueExtended': {
          if (Array.isArray(ev.addedTracks) && ev.addedTracks.length > 0) {
            const mapped = ev.addedTracks.map(fromNativeTrack);
            this.latestQueue = [...this.latestQueue, ...mapped];
            this.callbacks?.onNativeQueueExtended?.(mapped);
          }
          break;
        }
        case 'nativeStreamError': {
          if (this.activeEngine !== 'native_exo') return;
          // If app is visible in foreground and native stream failed, fall back seamlessly to YouTube IFrame
          if (
            this.currentTrack &&
            typeof document !== 'undefined' &&
            document.visibilityState === 'visible' &&
            ev.isForeground !== false
          ) {
            void zenMediaBridge.stopNativePlayer();
            void zenMediaBridge.setWebViewBackgroundActive(this.backgroundPlaybackEnabled);
            void this.loadIntoYouTubeEngine(
              this.currentTrack.id,
              this.nativePosSec,
              !this.userPaused,
              ++this.loadSequenceId
            );
          } else {
            this.setStatus('error', ev.errorMessage || 'Gagal memuat stream latar belakang.');
          }
          break;
        }
        case 'nativeSleepTimerFired': {
          this.userPaused = true;
          this.setStatus('paused');
          this.callbacks?.onNativeSleepTimerFired?.();
          break;
        }
        case 'play':
          if (this.activeEngine === 'native_exo') return;
          this.callbacks?.onRemoteTogglePlay(true);
          break;
        case 'pause':
        case 'audioFocusLoss':
        case 'audioFocusLossTransient':
        case 'becomingNoisy':
          if (this.activeEngine === 'native_exo') return;
          if (ev.action === 'becomingNoisy' && !this.pauseOnDisconnect) return;
          this.callbacks?.onRemoteTogglePlay(false);
          break;
        case 'audioFocusDuck':
          if (this.activeEngine === 'native_exo') return;
          if (this.duckingEnabled) {
            this.isDucked = true;
            this.applyEffectiveVolume();
          }
          break;
        case 'audioFocusGain':
          if (this.activeEngine === 'native_exo') return;
          if (this.isDucked) {
            this.isDucked = false;
            this.applyEffectiveVolume();
          }
          break;
        case 'next':
          if (this.activeEngine === 'native_exo') return;
          this.callbacks?.onRemoteNext();
          break;
        case 'previous':
          if (this.activeEngine === 'native_exo') return;
          this.callbacks?.onRemotePrevious();
          break;
        case 'seekTo':
          if (this.activeEngine === 'native_exo') return;
          if (typeof ev.positionMs === 'number') {
            this.seekTo(ev.positionMs / 1000);
          }
          break;
        case 'stop':
          this.pause();
          void zenMediaBridge.dismissNotification();
          break;
      }
    });
  }

  destroy(): void {
    this.stopProgressLoop();
    this.pauseWebEnginesSilently();
    if (this.removeNativeListener) {
      this.removeNativeListener();
      this.removeNativeListener = null;
    }
    void zenMediaBridge.stopNativePlayer();
    void zenMediaBridge.setWebViewBackgroundActive(false);
    void zenMediaBridge.abandonAudioFocus();
    void zenMediaBridge.dismissNotification();
  }
}

export const hybridPlayerEngine = new HybridPlayerEngine();
