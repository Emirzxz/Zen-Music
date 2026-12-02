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
    | 'becomingNoisy';
  positionMs?: number;
};

export interface ZenMediaPluginContract {
  updateNotification(payload: MediaNotificationPayload): Promise<void>;
  dismissNotification(): Promise<void>;
  requestAudioFocus(options: { ducking: boolean }): Promise<{ granted: boolean }>;
  abandonAudioFocus(): Promise<void>;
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
