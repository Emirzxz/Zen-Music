import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';

export interface MediaNotificationPayload {
  title: string;
  artist: string;
  artwork: string;
  isPlaying: boolean;
  durationMs: number;
  positionMs: number;
}

export interface NativeTrackPayload {
  id: string;
  title: string;
  artist: string;
  artwork: string;
  durationSec: number;
}

export interface NativeLoadQueuePayload {
  tracks: NativeTrackPayload[];
  startIndex: number;
  startPositionMs: number;
  autoplay: boolean;
  shuffle: boolean;
  repeatMode: 'off' | 'all' | 'one';
  volume: number;
  pauseOnDisconnect: boolean;
  autoplayRadio: boolean;
  backgroundPlayback: boolean;
}

export interface NativeSyncQueuePayload {
  tracks: NativeTrackPayload[];
  currentIndex: number;
  shuffle: boolean;
  repeatMode: 'off' | 'all' | 'one';
  autoplayRadio: boolean;
}

export interface NativeControlPayload {
  play?: boolean;
  seekToMs?: number;
  volume?: number;
  shuffle?: boolean;
  repeatMode?: 'off' | 'all' | 'one';
  pauseOnDisconnect?: boolean;
  autoplayRadio?: boolean;
  sleepTimerTargetMs?: number | null;
  sleepAtEndOfTrack?: boolean;
  backgroundPlayback?: boolean;
}

export interface NativePlaybackSnapshot {
  active: boolean;
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'error';
  trackId: string | null;
  queueIndex: number;
  positionMs: number;
  durationMs: number;
  tracks?: NativeTrackPayload[];
}

export interface NativeDownloadedTrack {
  videoId: string;
  id: string;
  title: string;
  artist: string;
  artwork: string;
  durationSec: number;
  sizeBytes: number;
  downloadedAt: number;
}

export type NativeMediaActionEvent = {
  action:
    | 'play'
    | 'pause'
    | 'next'
    | 'previous'
    | 'stop'
    | 'seekTo'
    | 'audioFocusLoss'
    | 'audioFocusLossTransient'
    | 'audioFocusDuck'
    | 'audioFocusGain'
    | 'becomingNoisy'
    | 'nativeState'
    | 'nativeTrackChanged'
    | 'nativeQueueExtended'
    | 'nativeStreamError'
    | 'nativeSleepTimerFired'
    | 'downloadEvent';
  positionMs?: number;
  durationMs?: number;
  status?: 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'error';
  trackId?: string;
  queueIndex?: number;
  errorMessage?: string;
  isForeground?: boolean;
  addedTracks?: NativeTrackPayload[];
};

export interface ZenMediaPluginContract {
  loadQueue(payload: NativeLoadQueuePayload): Promise<{ started: boolean }>;
  syncQueue(payload: NativeSyncQueuePayload): Promise<void>;
  controlNative(payload: NativeControlPayload): Promise<void>;
  stopNativePlayer(): Promise<void>;
  getPlaybackSnapshot(): Promise<NativePlaybackSnapshot>;
  updateNotification(payload: MediaNotificationPayload): Promise<void>;
  dismissNotification(): Promise<void>;
  requestAudioFocus(options: { ducking: boolean }): Promise<{ granted: boolean }>;
  abandonAudioFocus(): Promise<void>;
  setWebViewBackgroundActive(options: { active: boolean }): Promise<void>;
  getBatteryOptimizationStatus(): Promise<{ ignoringBatteryOptimizations: boolean }>;
  requestIgnoreBatteryOptimizations(): Promise<{
    requested: boolean;
    ignoringBatteryOptimizations: boolean;
  }>;
  downloadTrack(payload: {
    videoId: string;
    title: string;
    artist: string;
    artwork: string;
    durationSec: number;
  }): Promise<{ started: boolean; status: string; videoId: string }>;
  cancelDownload(payload: { videoId: string }): Promise<{ cancelled: boolean }>;
  deleteDownload(payload: { videoId: string }): Promise<{ deleted: boolean }>;
  getDownloadStatus(payload: { videoId: string }): Promise<{
    status: string;
    downloaded: boolean;
  }>;
  getDownloadedTracks(): Promise<{
    tracks: NativeDownloadedTrack[];
    count: number;
    totalSizeBytes: number;
  }>;
  addListener(
    eventName: 'mediaAction',
    listenerFunc: (event: NativeMediaActionEvent) => void
  ): Promise<PluginListenerHandle>;
}

const NativeZenMedia = registerPlugin<ZenMediaPluginContract>('ZenMedia');

export const zenMediaBridge = {
  isSupported(): boolean {
    return Capacitor.isNativePlatform();
  },

  async loadQueue(payload: NativeLoadQueuePayload): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) return false;
    try {
      const res = await NativeZenMedia.loadQueue(payload);
      return Boolean(res?.started);
    } catch {
      return false;
    }
  },

  async syncQueue(payload: NativeSyncQueuePayload): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      await NativeZenMedia.syncQueue(payload);
    } catch {
      // ignore
    }
  },

  async controlNative(payload: NativeControlPayload): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      await NativeZenMedia.controlNative(payload);
    } catch {
      // ignore
    }
  },

  async stopNativePlayer(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      await NativeZenMedia.stopNativePlayer();
    } catch {
      // ignore
    }
  },

  async getPlaybackSnapshot(): Promise<NativePlaybackSnapshot | null> {
    if (!Capacitor.isNativePlatform()) return null;
    try {
      return await NativeZenMedia.getPlaybackSnapshot();
    } catch {
      return null;
    }
  },

  async updateNotification(payload: MediaNotificationPayload): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      await NativeZenMedia.updateNotification(payload);
    } catch {
      // Safe fallback when running without custom native plugin
    }
  },

  async dismissNotification(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      await NativeZenMedia.dismissNotification();
    } catch {
      // ignore
    }
  },

  async requestAudioFocus(ducking = true): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) return true;
    try {
      const res = await NativeZenMedia.requestAudioFocus({ ducking });
      return res.granted;
    } catch {
      return true;
    }
  },

  async abandonAudioFocus(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      await NativeZenMedia.abandonAudioFocus();
    } catch {
      // ignore
    }
  },

  async setWebViewBackgroundActive(active: boolean): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      await NativeZenMedia.setWebViewBackgroundActive({ active });
    } catch {
      // ignore
    }
  },

  async getBatteryOptimizationStatus(): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) return true;
    try {
      const res = await NativeZenMedia.getBatteryOptimizationStatus();
      return Boolean(res?.ignoringBatteryOptimizations);
    } catch {
      return false;
    }
  },

  async requestIgnoreBatteryOptimizations(): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) return true;
    try {
      const res = await NativeZenMedia.requestIgnoreBatteryOptimizations();
      return Boolean(res?.ignoringBatteryOptimizations);
    } catch {
      return false;
    }
  },

  async downloadTrack(payload: {
    videoId: string;
    title: string;
    artist: string;
    artwork: string;
    durationSec: number;
  }): Promise<{ started: boolean; status: string }> {
    if (!Capacitor.isNativePlatform()) return { started: false, status: 'not_supported' };
    try {
      const res = await NativeZenMedia.downloadTrack(payload);
      return { started: Boolean(res?.started), status: res?.status ?? 'not_downloaded' };
    } catch {
      return { started: false, status: 'failed' };
    }
  },

  async cancelDownload(videoId: string): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) return false;
    try {
      const res = await NativeZenMedia.cancelDownload({ videoId });
      return Boolean(res?.cancelled);
    } catch {
      return false;
    }
  },

  async deleteDownload(videoId: string): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) return false;
    try {
      const res = await NativeZenMedia.deleteDownload({ videoId });
      return Boolean(res?.deleted);
    } catch {
      return false;
    }
  },

  async getDownloadStatus(videoId: string): Promise<{ status: string; downloaded: boolean }> {
    if (!Capacitor.isNativePlatform()) return { status: 'not_downloaded', downloaded: false };
    try {
      const res = await NativeZenMedia.getDownloadStatus({ videoId });
      return { status: res?.status ?? 'not_downloaded', downloaded: Boolean(res?.downloaded) };
    } catch {
      return { status: 'not_downloaded', downloaded: false };
    }
  },

  async getDownloadedTracks(): Promise<{
    tracks: NativeDownloadedTrack[];
    count: number;
    totalSizeBytes: number;
  }> {
    if (!Capacitor.isNativePlatform()) return { tracks: [], count: 0, totalSizeBytes: 0 };
    try {
      const res = await NativeZenMedia.getDownloadedTracks();
      return {
        tracks: Array.isArray(res?.tracks) ? res.tracks : [],
        count: res?.count ?? 0,
        totalSizeBytes: res?.totalSizeBytes ?? 0,
      };
    } catch {
      return { tracks: [], count: 0, totalSizeBytes: 0 };
    }
  },

  async onMediaAction(
    handler: (event: NativeMediaActionEvent) => void
  ): Promise<(() => void) | null> {
    if (!Capacitor.isNativePlatform()) return null;
    try {
      const handle = await NativeZenMedia.addListener('mediaAction', handler);
      return () => {
        void handle.remove();
      };
    } catch {
      return null;
    }
  },
};
