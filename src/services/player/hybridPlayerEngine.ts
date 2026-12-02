import type {
  ActiveStreamEngine,
  PlaybackEnginePreference,
  PlaybackStatus,
  Track,
} from '../../core/types';
import { upgradeThumbnailUrl } from '../../core/formatters';
import { resolveMusicmuAudioStreamUrl } from '../../data/api/musicmuClient';
import { zenMediaBridge } from '../../plugins/zenMediaPlugin';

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
}

class HybridPlayerEngine {
  private callbacks: EngineCallbacks | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private ytPlayer: YTPlayer | null = null;
  private ytApiPromise: Promise<void> | null = null;
  private ytHostEl: HTMLDivElement | null = null;
  private activeEngine: ActiveStreamEngine = 'youtube_iframe';
  private enginePreference: PlaybackEnginePreference = 'hybrid';
  private currentTrack: Track | null = null;
  private status: PlaybackStatus = 'idle';
  private volume = 0.9;
  private muted = false;
  private isDucked = false;
  private duckingEnabled = true;
  private pauseOnDisconnect = true;
  private progressTimer: number | null = null;
  private loadSequenceId = 0;
  private lastAudioDeviceCount: number | null = null;
  private removeNativeListener: (() => void) | null = null;

  init(callbacks: EngineCallbacks): void {
    this.callbacks = callbacks;
    this.ensureAudioElement();
    this.ensureYoutubeHostElement();
    this.setupMediaSessionHandlers();
    this.setupAudioOutputDisconnectWatcher();
    void this.setupNativeBridgeListener();
  }

  configurePreferences(opts: {
    enginePreference: PlaybackEnginePreference;
    duckingEnabled: boolean;
    pauseOnDisconnect: boolean;
  }): void {
    this.enginePreference = opts.enginePreference;
    this.duckingEnabled = opts.duckingEnabled;
    this.pauseOnDisconnect = opts.pauseOnDisconnect;
  }

  private ensureAudioElement(): HTMLAudioElement {
    if (this.audioEl) return this.audioEl;
    const audio = new Audio();
    audio.preload = 'auto';
    audio.crossOrigin = 'anonymous';
    audio.volume = this.muted ? 0 : this.volume;

    audio.addEventListener('playing', () => {
      if (this.activeEngine !== 'musicmu_audio') return;
      this.setStatus('playing');
      this.startProgressLoop();
      this.syncMediaSessionState();
    });

    audio.addEventListener('pause', () => {
      if (this.activeEngine !== 'musicmu_audio') return;
      if (!audio.ended && this.status !== 'loading') {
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
            player.setVolume(Math.round((this.muted ? 0 : this.volume) * 100));
            resolve(player);
          },
          onStateChange: (ev: { data: number }) => {
            if (this.activeEngine !== 'youtube_iframe' || !window.YT) return;
            const st = window.YT.PlayerState;
            if (ev.data === st.PLAYING) {
              this.setStatus('playing');
              this.startProgressLoop();
              const dur = player.getDuration?.() || this.currentTrack?.duration || 0;
              const pos = player.getCurrentTime?.() || 0;
              this.callbacks?.onProgress(pos, dur);
              this.syncMediaSessionState();
            } else if (ev.data === st.PAUSED) {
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

  async loadTrack(
    track: Track,
    options: { autoplay?: boolean; startSeconds?: number; forceYoutubeVideo?: boolean } = {}
  ): Promise<void> {
    const seq = ++this.loadSequenceId;
    const autoplay = options.autoplay ?? true;
    const startSec = Math.max(0, options.startSeconds ?? 0);

    this.currentTrack = track;
    this.stopProgressLoop();
    this.pauseBothSilently();

    if (autoplay) {
      await zenMediaBridge.requestAudioFocus(this.duckingEnabled);
    }

    this.setStatus(autoplay ? 'loading' : 'paused');
    this.updateMediaSessionMetadata(track);

    const shouldTryHybridAudio =
      this.enginePreference === 'hybrid' && !options.forceYoutubeVideo;

    if (shouldTryHybridAudio) {
      const streamUrl = await resolveMusicmuAudioStreamUrl(track.id);
      if (seq !== this.loadSequenceId) return;

      if (streamUrl) {
        const audioPlayed = await this.tryLoadHtmlAudio(streamUrl, startSec, autoplay, seq);
        if (seq !== this.loadSequenceId) return;
        if (audioPlayed) {
          this.activeEngine = 'musicmu_audio';
          this.callbacks?.onEngineResolved('musicmu_audio');
          return;
        }
      }
    }

    if (seq !== this.loadSequenceId) return;
    await this.loadIntoYouTubeEngine(track.id, startSec, autoplay, seq);
  }

  async switchActiveEngineMode(forceVideo: boolean): Promise<void> {
    if (!this.currentTrack) return;
    if (forceVideo && this.activeEngine === 'musicmu_audio') {
      const pos = this.getCurrentPositionSec();
      const wasPlaying = this.status === 'playing' || this.status === 'loading';
      await this.loadTrack(this.currentTrack, {
        autoplay: wasPlaying,
        startSeconds: pos,
        forceYoutubeVideo: true,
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

      const timer = window.setTimeout(() => done(false), 6000);

      const onCanPlay = async () => {
        if (seq !== this.loadSequenceId) {
          done(false);
          return;
        }
        if (startSec > 0 && Number.isFinite(audio.duration) && startSec < audio.duration) {
          try {
            audio.currentTime = startSec;
          } catch {
            // ignore seek before ready
          }
        }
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
    await zenMediaBridge.requestAudioFocus(this.duckingEnabled);

    if (this.activeEngine === 'musicmu_audio' && this.audioEl) {
      try {
        await this.audioEl.play();
      } catch {
        // Fallback to YouTube if stream expired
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
      await this.loadTrack(this.currentTrack, { autoplay: true });
    }
  }

  pause(): void {
    if (this.activeEngine === 'musicmu_audio' && this.audioEl) {
      this.audioEl.pause();
    } else if (this.ytPlayer) {
      this.ytPlayer.pauseVideo();
    }
    this.setStatus('paused');
    this.stopProgressLoop();
    this.syncMediaSessionState();
  }

  seekTo(seconds: number): void {
    const target = Math.max(0, seconds);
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

  private applyEffectiveVolume(): void {
    const effective = this.muted ? 0 : this.isDucked ? this.volume * 0.25 : this.volume;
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

  private pauseBothSilently(): void {
    if (this.audioEl) {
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

  private setStatus(status: PlaybackStatus, errorMessage?: string): void {
    this.status = status;
    this.callbacks?.onStatusChange(status, errorMessage);
  }

  private startProgressLoop(): void {
    this.stopProgressLoop();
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
    this.syncMediaSessionState();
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

    if (this.currentTrack) {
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
        case 'play':
          this.callbacks?.onRemoteTogglePlay(true);
          break;
        case 'pause':
        case 'audioFocusLoss':
        case 'audioFocusLossTransient':
        case 'becomingNoisy':
          if (ev.action === 'becomingNoisy' && !this.pauseOnDisconnect) return;
          this.callbacks?.onRemoteTogglePlay(false);
          break;
        case 'audioFocusDuck':
          if (this.duckingEnabled) {
            this.isDucked = true;
            this.applyEffectiveVolume();
          }
          break;
        case 'audioFocusGain':
          if (this.isDucked) {
            this.isDucked = false;
            this.applyEffectiveVolume();
          }
          break;
        case 'next':
          this.callbacks?.onRemoteNext();
          break;
        case 'previous':
          this.callbacks?.onRemotePrevious();
          break;
        case 'seekTo':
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
    this.pauseBothSilently();
    if (this.removeNativeListener) {
      this.removeNativeListener();
      this.removeNativeListener = null;
    }
    void zenMediaBridge.abandonAudioFocus();
    void zenMediaBridge.dismissNotification();
  }
}

export const hybridPlayerEngine = new HybridPlayerEngine();
