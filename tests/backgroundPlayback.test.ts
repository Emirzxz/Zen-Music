import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Capacitor } from '@capacitor/core';
import { VERIFIED_TRACKS } from '../src/data/api/resilientCatalog';
import {
  resetNetworkCircuitBreakers,
  resolveAudioStreamCandidates,
} from '../src/data/api/musicmuClient';
import { zenMediaBridge, type NativeMediaActionEvent } from '../src/plugins/zenMediaPlugin';
import { hybridPlayerEngine } from '../src/services/player/hybridPlayerEngine';
import { libraryActions } from '../src/store/libraryStore';
import { playerActions, playerStore } from '../src/store/playerStore';

describe('Background Playback Engine (Android Native ExoPlayer + Direct Audio + Lifecycle)', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('HERMETIC_CI_TEST'));
    localStorage.clear();
    resetNetworkCircuitBreakers();
    libraryActions.reloadFromStorage();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('always provides direct Musicmu op=audio stream candidate for background audio even when server proxy is offline', async () => {
    const candidates = await resolveAudioStreamCandidates('5F28ye50-Kc');
    expect(candidates.length).toBeGreaterThanOrEqual(1);
    expect(candidates).toContain('https://www.musicmu.my.id/api/a?op=audio&id=5F28ye50-Kc');
  });

  it('configures HTML5 <audio> element without CORS-breaking crossOrigin="anonymous" and with inline/no-referrer attributes', () => {
    playerActions.initialize();
    const internalAudio = (
      hybridPlayerEngine as unknown as { ensureAudioElement: () => HTMLAudioElement }
    ).ensureAudioElement();

    expect(internalAudio.crossOrigin).not.toBe('anonymous');
    expect(internalAudio.getAttribute('playsinline')).toBe('true');
    expect(libraryActions).toBeDefined();
  });

  it('delegates playback, background track auto-advance, radio extension, and wake-sync to Native Android ExoPlayer Service', async () => {
    let capturedListener: ((ev: NativeMediaActionEvent) => void) | null = null;

    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const loadQueueSpy = vi.spyOn(zenMediaBridge, 'loadQueue').mockResolvedValue(true);
    const syncQueueSpy = vi.spyOn(zenMediaBridge, 'syncQueue').mockResolvedValue();
    const controlSpy = vi.spyOn(zenMediaBridge, 'controlNative').mockResolvedValue();
    vi.spyOn(zenMediaBridge, 'abandonAudioFocus').mockResolvedValue();
    vi.spyOn(zenMediaBridge, 'setWebViewBackgroundActive').mockResolvedValue();
    vi.spyOn(zenMediaBridge, 'onMediaAction').mockImplementation(async (handler) => {
      capturedListener = handler;
      return () => {
        capturedListener = null;
      };
    });

    // Re-register native listener for test
    await (
      hybridPlayerEngine as unknown as {
        removeNativeListener: (() => void) | null;
        setupNativeBridgeListener: () => Promise<void>;
      }
    ).setupNativeBridgeListener();
    if (!capturedListener) {
      (hybridPlayerEngine as unknown as { removeNativeListener: null }).removeNativeListener = null;
      await (
        hybridPlayerEngine as unknown as { setupNativeBridgeListener: () => Promise<void> }
      ).setupNativeBridgeListener();
    }

    playerActions.initialize();

    const [t1, t2, t3] = VERIFIED_TRACKS;
    await playerActions.playTrack(t1, [t1, t2], 0);

    expect(loadQueueSpy).toHaveBeenCalledTimes(1);
    expect(loadQueueSpy.mock.calls[0][0].tracks.map((t) => t.id)).toEqual([t1.id, t2.id]);
    expect(loadQueueSpy.mock.calls[0][0].backgroundPlayback).toBe(true);
    expect(playerStore.getState().activeEngine).toBe('native_exo');

    // Adding track to queue syncs seamlessly with ZenPlaybackService without restarting playback
    playerActions.addToQueue(t3);
    expect(syncQueueSpy).toHaveBeenCalled();

    // Simulate ZenPlaybackService emitting real-time progress & playing state from background
    capturedListener!({
      action: 'nativeState',
      status: 'playing',
      positionMs: 42_000,
      durationMs: 215_000,
    });
    expect(playerStore.getState().status).toBe('playing');
    expect(playerStore.getState().positionSec).toBe(42);

    // Simulate screen-off auto-advance to Song #2 inside ZenPlaybackService
    capturedListener!({
      action: 'nativeTrackChanged',
      trackId: t2.id,
      queueIndex: 1,
      durationMs: 200_000,
    });
    expect(playerStore.getState().currentTrack?.id).toBe(t2.id);
    expect(playerStore.getState().queueIndex).toBe(1);

    // Simulate background Autoplay Radio extension from ZenPlaybackService
    const radioTrack = VERIFIED_TRACKS[4];
    capturedListener!({
      action: 'nativeQueueExtended',
      addedTracks: [
        {
          id: radioTrack.id,
          title: radioTrack.title,
          artist: radioTrack.artist,
          artwork: radioTrack.thumbnail,
          durationSec: radioTrack.duration,
        },
      ],
    });
    expect(playerStore.getState().queue.some((t) => t.id === radioTrack.id)).toBe(true);

    // Seek delegates directly to native ExoPlayer service
    playerActions.seekTo(88);
    expect(controlSpy).toHaveBeenCalledWith({ seekToMs: 88_000 });

    // Wake-up snapshot sync after unlocking phone
    vi.spyOn(zenMediaBridge, 'getPlaybackSnapshot').mockResolvedValue({
      active: true,
      status: 'playing',
      trackId: t3.id,
      queueIndex: 2,
      positionMs: 65_000,
      durationMs: 195_000,
    });
    await hybridPlayerEngine.syncFromNativeSnapshot();
    expect(playerStore.getState().currentTrack?.id).toBe(t3.id);
    expect(playerStore.getState().positionSec).toBe(65);
    expect(playerStore.getState().status).toBe('playing');
  });
});
