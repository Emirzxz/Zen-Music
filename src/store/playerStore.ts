import { Capacitor } from '@capacitor/core';
import type {
  ActiveStreamEngine,
  LyricsData,
  PersistedPlaybackSnapshot,
  PlaybackStatus,
  PlayerVisualTab,
  RepeatMode,
  Track,
} from '../core/types';
import { catalogRepository } from '../data/repositories/catalogRepository';
import { localPersistence } from '../data/storage/localPersistence';
import { hybridPlayerEngine } from '../services/player/hybridPlayerEngine';
import { createStore, useStoreSelector } from './createStore';
import { libraryActions, libraryStore } from './libraryStore';
import { navigationActions } from './navigationStore';

export interface PlayerState {
  currentTrack: Track | null;
  queue: Track[];
  queueIndex: number;
  status: PlaybackStatus;
  errorMessage: string | null;
  positionSec: number;
  durationSec: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  volume: number;
  muted: boolean;
  activeEngine: ActiveStreamEngine;
  visualTab: PlayerVisualTab;
  lyrics: LyricsData | null;
  lyricsLoading: boolean;
  sleepTimerTargetMs: number | null;
  sleepAtEndOfTrack: boolean;
}

const initialPlayerState: PlayerState = {
  currentTrack: null,
  queue: [],
  queueIndex: -1,
  status: 'idle',
  errorMessage: null,
  positionSec: 0,
  durationSec: 0,
  shuffle: false,
  repeatMode: 'off',
  volume: 0.9,
  muted: false,
  activeEngine: Capacitor.isNativePlatform() ? 'native_exo' : 'youtube_iframe',
  visualTab: 'artwork',
  lyrics: null,
  lyricsLoading: false,
  sleepTimerTargetMs: null,
  sleepAtEndOfTrack: false,
};

export const playerStore = createStore<PlayerState>(initialPlayerState);

export function usePlayerStore<U>(selector: (state: PlayerState) => U): U {
  return useStoreSelector(playerStore, selector);
}

let engineInitialized = false;
let lastPersistedAt = 0;
let sleepTimerInterval: number | null = null;
let radioFetchInflightForId: string | null = null;

function persistSnapshotNow(force = false): void {
  const now = Date.now();
  if (!force && now - lastPersistedAt < 2500) return;
  lastPersistedAt = now;

  const s = playerStore.getState();
  const snap: PersistedPlaybackSnapshot = {
    version: 1,
    currentTrack: s.currentTrack,
    queue: s.queue.slice(0, 100),
    queueIndex: s.queueIndex,
    positionSec: s.positionSec,
    shuffle: s.shuffle,
    repeatMode: s.repeatMode,
    volume: s.volume,
    muted: s.muted,
    savedAt: now,
  };
  localPersistence.savePlaybackSnapshot(snap);
}

function syncEngineQueueState(): void {
  const s = playerStore.getState();
  hybridPlayerEngine.syncQueueMetadata({
    queue: s.queue,
    queueIndex: s.queueIndex,
    shuffle: s.shuffle,
    repeatMode: s.repeatMode,
  });
}

async function fetchLyricsForCurrentTrack(track: Track): Promise<void> {
  playerStore.setState({ lyrics: null, lyricsLoading: true });
  const data = await catalogRepository.getLyrics(track.title, track.artist);
  if (playerStore.getState().currentTrack?.id === track.id) {
    playerStore.setState({ lyrics: data, lyricsLoading: false });
  }
}

async function maybeExtendQueueWithRadio(seedTrack: Track): Promise<void> {
  const settings = libraryStore.getState().settings;
  if (!settings.autoplayRadio) return;
  if (radioFetchInflightForId === seedTrack.id) return;

  const state = playerStore.getState();
  const remaining = state.queue.length - 1 - state.queueIndex;
  if (remaining > 2) return;

  radioFetchInflightForId = seedTrack.id;
  try {
    const radioTracks = await catalogRepository.getRadioQueue(seedTrack.id);
    const latest = playerStore.getState();
    if (!latest.currentTrack) return;

    const existingIds = new Set(latest.queue.map((t) => t.id));
    const additions = radioTracks.filter((t) => !existingIds.has(t.id)).slice(0, 15);
    if (additions.length > 0) {
      playerStore.setState({ queue: [...latest.queue, ...additions] });
      syncEngineQueueState();
      persistSnapshotNow(true);
    }
  } finally {
    radioFetchInflightForId = null;
  }
}

export const playerActions = {
  initialize(): void {
    if (engineInitialized) return;
    engineInitialized = true;

    const settings = libraryStore.getState().settings;
    hybridPlayerEngine.configurePreferences({
      enginePreference: settings.playbackEngine,
      backgroundPlayback: settings.backgroundPlayback,
      autoplayRadio: settings.autoplayRadio,
      duckingEnabled: settings.audioFocusDucking,
      pauseOnDisconnect: settings.pauseOnHeadsetDisconnect,
    });

    libraryStore.subscribe(() => {
      const latestSettings = libraryStore.getState().settings;
      hybridPlayerEngine.configurePreferences({
        enginePreference: latestSettings.playbackEngine,
        backgroundPlayback: latestSettings.backgroundPlayback,
        autoplayRadio: latestSettings.autoplayRadio,
        duckingEnabled: latestSettings.audioFocusDucking,
        pauseOnDisconnect: latestSettings.pauseOnHeadsetDisconnect,
      });
    });

    hybridPlayerEngine.init({
      onStatusChange: (status, errorMessage) => {
        playerStore.setState({
          status,
          errorMessage: errorMessage ?? null,
        });
        if (status === 'paused') {
          persistSnapshotNow(true);
        }
      },
      onProgress: (positionSec, durationSec) => {
        const prev = playerStore.getState();
        const effectiveDur = durationSec > 0 ? durationSec : prev.currentTrack?.duration || 0;
        playerStore.setState({
          positionSec,
          durationSec: effectiveDur,
        });
        persistSnapshotNow(false);
      },
      onEngineResolved: (activeEngine) => {
        playerStore.setState({ activeEngine });
      },
      onEnded: () => {
        const st = playerStore.getState();
        if (st.sleepAtEndOfTrack) {
          playerStore.setState({ sleepAtEndOfTrack: false, status: 'paused' });
          hybridPlayerEngine.syncSleepTimer(null, false);
          navigationActions.showToast('Sleep timer selesai — pemutaran dihentikan');
          return;
        }
        void playerActions.playNext(true);
      },
      onRemoteNext: () => {
        void playerActions.playNext(false);
      },
      onRemotePrevious: () => {
        void playerActions.playPrevious();
      },
      onRemoteTogglePlay: (shouldPlay) => {
        const curStatus = playerStore.getState().status;
        if (shouldPlay === true && curStatus !== 'playing') {
          void hybridPlayerEngine.play();
        } else if (shouldPlay === false && curStatus === 'playing') {
          hybridPlayerEngine.pause();
        } else if (shouldPlay === undefined) {
          void playerActions.togglePlayPause();
        }
      },
      onNativeTrackTransition: (trackId, queueIndex, durationSec) => {
        const st = playerStore.getState();
        const resolvedIdx =
          queueIndex >= 0 && queueIndex < st.queue.length && st.queue[queueIndex]?.id === trackId
            ? queueIndex
            : st.queue.findIndex((t) => t.id === trackId);
        if (resolvedIdx === -1) return;

        const nextTrack = st.queue[resolvedIdx];
        if (!nextTrack || st.currentTrack?.id === nextTrack.id) return;

        playerStore.setState({
          currentTrack: nextTrack,
          queueIndex: resolvedIdx,
          positionSec: 0,
          durationSec: durationSec > 0 ? durationSec : nextTrack.duration || 0,
          errorMessage: null,
        });

        libraryActions.recordRecentlyPlayed(nextTrack);
        persistSnapshotNow(true);
        void fetchLyricsForCurrentTrack(nextTrack);
        void maybeExtendQueueWithRadio(nextTrack);
      },
      onNativeQueueExtended: (addedTracks) => {
        const st = playerStore.getState();
        const existingIds = new Set(st.queue.map((t) => t.id));
        const unique = addedTracks.filter((t) => !existingIds.has(t.id));
        if (unique.length === 0) return;
        playerStore.setState({ queue: [...st.queue, ...unique] });
        persistSnapshotNow(true);
      },
      onNativeSleepTimerFired: () => {
        if (sleepTimerInterval !== null) {
          window.clearInterval(sleepTimerInterval);
          sleepTimerInterval = null;
        }
        playerStore.setState({
          sleepTimerTargetMs: null,
          sleepAtEndOfTrack: false,
          status: 'paused',
        });
        persistSnapshotNow(true);
        navigationActions.showToast('Sleep timer selesai — selamat beristirahat');
      },
      onNativeWakeSync: (snap) => {
        const st = playerStore.getState();
        const updatedQueue = snap.tracks && snap.tracks.length > 0 ? snap.tracks : st.queue;
        let nextIdx = st.queueIndex;
        let nextTrack = st.currentTrack;

        if (snap.trackId) {
          const foundIdx =
            snap.queueIndex >= 0 &&
            snap.queueIndex < updatedQueue.length &&
            updatedQueue[snap.queueIndex]?.id === snap.trackId
              ? snap.queueIndex
              : updatedQueue.findIndex((t) => t.id === snap.trackId);
          if (foundIdx !== -1) {
            nextIdx = foundIdx;
            nextTrack = updatedQueue[foundIdx];
          }
        }

        const trackChanged = Boolean(nextTrack && nextTrack.id !== st.currentTrack?.id);
        playerStore.setState({
          queue: updatedQueue,
          queueIndex: nextIdx,
          currentTrack: nextTrack,
          positionSec: snap.positionSec,
          durationSec:
            snap.durationSec > 0 ? snap.durationSec : nextTrack?.duration || st.durationSec,
          status: snap.status,
        });

        if (trackChanged && nextTrack) {
          libraryActions.recordRecentlyPlayed(nextTrack);
          void fetchLyricsForCurrentTrack(nextTrack);
        }
        persistSnapshotNow(true);
      },
    });

    // Restore persisted playback state without unexpected autoplay
    const snap = localPersistence.getPlaybackSnapshot();
    if (snap && snap.currentTrack && snap.queue.length > 0) {
      const safeIndex = Math.min(Math.max(0, snap.queueIndex), snap.queue.length - 1);
      const track = snap.queue[safeIndex] || snap.currentTrack;
      playerStore.setState({
        currentTrack: track,
        queue: snap.queue,
        queueIndex: safeIndex,
        positionSec: snap.positionSec || 0,
        durationSec: track.duration || 0,
        shuffle: Boolean(snap.shuffle),
        repeatMode: snap.repeatMode || 'off',
        volume: typeof snap.volume === 'number' ? snap.volume : 0.9,
        muted: Boolean(snap.muted),
        status: 'paused',
      });
      hybridPlayerEngine.setVolume(snap.volume ?? 0.9, Boolean(snap.muted));
      void fetchLyricsForCurrentTrack(track);
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          persistSnapshotNow(true);
        }
      });
      document.addEventListener('pause', () => persistSnapshotNow(true));
      window.addEventListener('pagehide', () => persistSnapshotNow(true));
    }
  },

  async playTrack(track: Track, contextQueue?: Track[], explicitIndex?: number): Promise<void> {
    let nextQueue = contextQueue && contextQueue.length > 0 ? [...contextQueue] : [track];
    let nextIndex =
      typeof explicitIndex === 'number' && explicitIndex >= 0 && explicitIndex < nextQueue.length
        ? explicitIndex
        : nextQueue.findIndex((t) => t.id === track.id);

    if (nextIndex === -1) {
      nextQueue = [track, ...nextQueue];
      nextIndex = 0;
    }

    const settings = libraryStore.getState().settings;
    const prevState = playerStore.getState();
    const prevTab = prevState.visualTab;
    const nextTab: PlayerVisualTab =
      prevTab === 'lyrics'
        ? 'lyrics'
        : settings.preferVideoInFullscreen || prevTab === 'video'
          ? 'video'
          : 'artwork';

    playerStore.setState({
      currentTrack: track,
      queue: nextQueue,
      queueIndex: nextIndex,
      positionSec: 0,
      durationSec: track.duration || 0,
      status: 'loading',
      errorMessage: null,
      visualTab: nextTab,
    });

    libraryActions.recordRecentlyPlayed(track);
    persistSnapshotNow(true);
    void fetchLyricsForCurrentTrack(track);

    await hybridPlayerEngine.loadTrack(track, {
      autoplay: true,
      startSeconds: 0,
      forceYoutubeVideo: nextTab === 'video',
      queue: nextQueue,
      queueIndex: nextIndex,
      shuffle: prevState.shuffle,
      repeatMode: prevState.repeatMode,
    });

    void maybeExtendQueueWithRadio(track);
  },

  async playCollection(tracks: Track[], shuffleStart = false): Promise<void> {
    if (tracks.length === 0) return;
    const list = [...tracks];
    if (shuffleStart && list.length > 1) {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      playerStore.setState({ shuffle: true });
    }
    await this.playTrack(list[0], list, 0);
  },

  async togglePlayPause(): Promise<void> {
    const st = playerStore.getState();
    if (!st.currentTrack) return;

    if (st.status === 'playing' || st.status === 'loading' || st.status === 'buffering') {
      hybridPlayerEngine.pause();
      return;
    }

    // If restored from snapshot and engine hasn't loaded media yet
    if (
      st.positionSec > 0 &&
      hybridPlayerEngine.getCurrentPositionSec() === 0 &&
      st.status === 'paused'
    ) {
      await hybridPlayerEngine.loadTrack(st.currentTrack, {
        autoplay: true,
        startSeconds: st.positionSec,
        forceYoutubeVideo: st.visualTab === 'video',
        queue: st.queue,
        queueIndex: st.queueIndex,
        shuffle: st.shuffle,
        repeatMode: st.repeatMode,
      });
      return;
    }

    await hybridPlayerEngine.play();
  },

  async playNext(fromAutoAdvance = false): Promise<void> {
    const st = playerStore.getState();
    if (!st.currentTrack || st.queue.length === 0) return;

    if (fromAutoAdvance && st.repeatMode === 'one') {
      hybridPlayerEngine.seekTo(0);
      await hybridPlayerEngine.play();
      return;
    }

    let targetIndex = -1;
    if (st.shuffle && st.queue.length > 1) {
      const candidates = st.queue
        .map((_, idx) => idx)
        .filter((idx) => idx !== st.queueIndex);
      targetIndex = candidates[Math.floor(Math.random() * candidates.length)];
    } else if (st.queueIndex + 1 < st.queue.length) {
      targetIndex = st.queueIndex + 1;
    } else if (st.repeatMode === 'all') {
      targetIndex = 0;
    }

    if (targetIndex === -1) {
      if (libraryStore.getState().settings.autoplayRadio) {
        await maybeExtendQueueWithRadio(st.currentTrack);
        const refreshed = playerStore.getState();
        if (refreshed.queueIndex + 1 < refreshed.queue.length) {
          targetIndex = refreshed.queueIndex + 1;
        }
      }
    }

    if (targetIndex === -1) {
      hybridPlayerEngine.pause();
      hybridPlayerEngine.seekTo(0);
      return;
    }

    const nextTrack = playerStore.getState().queue[targetIndex];
    if (nextTrack) {
      await this.playTrack(nextTrack, playerStore.getState().queue, targetIndex);
    }
  },

  async playPrevious(): Promise<void> {
    const st = playerStore.getState();
    if (!st.currentTrack || st.queue.length === 0) return;

    if (st.positionSec > 3.5) {
      hybridPlayerEngine.seekTo(0);
      return;
    }

    let prevIndex = st.queueIndex - 1;
    if (prevIndex < 0) {
      prevIndex = st.repeatMode === 'all' ? st.queue.length - 1 : 0;
    }
    const prevTrack = st.queue[prevIndex];
    if (prevTrack) {
      await this.playTrack(prevTrack, st.queue, prevIndex);
    }
  },

  seekTo(seconds: number): void {
    hybridPlayerEngine.seekTo(seconds);
    persistSnapshotNow(true);
  },

  toggleShuffle(): void {
    const st = playerStore.getState();
    const next = !st.shuffle;
    playerStore.setState({ shuffle: next });
    hybridPlayerEngine.setShuffleAndRepeat(next, st.repeatMode);
    persistSnapshotNow(true);
    navigationActions.showToast(next ? 'Mode acak diaktifkan' : 'Mode acak dinonaktifkan');
  },

  cycleRepeatMode(): void {
    const st = playerStore.getState();
    const cur = st.repeatMode;
    const next: RepeatMode = cur === 'off' ? 'all' : cur === 'all' ? 'one' : 'off';
    playerStore.setState({ repeatMode: next });
    hybridPlayerEngine.setShuffleAndRepeat(st.shuffle, next);
    persistSnapshotNow(true);
    const label =
      next === 'off' ? 'Ulangi: Mati' : next === 'all' ? 'Ulangi Semua Antrean' : 'Ulangi Satu Lagu';
    navigationActions.showToast(label);
  },

  setVolume(volume: number, muted = false): void {
    playerStore.setState({ volume, muted });
    hybridPlayerEngine.setVolume(volume, muted);
    persistSnapshotNow(false);
  },

  toggleMute(): void {
    const st = playerStore.getState();
    this.setVolume(st.volume, !st.muted);
  },

  async setVisualTab(tab: PlayerVisualTab): Promise<void> {
    playerStore.setState({ visualTab: tab });
    await hybridPlayerEngine.switchActiveEngineMode(tab === 'video');
  },

  playNextInQueue(track: Track): void {
    const st = playerStore.getState();
    if (!st.currentTrack) {
      void this.playTrack(track, [track], 0);
      return;
    }
    const copy = [...st.queue];
    const insertAt = Math.min(st.queueIndex + 1, copy.length);
    const existingAhead = copy.findIndex((t, idx) => idx > st.queueIndex && t.id === track.id);
    if (existingAhead !== -1) {
      copy.splice(existingAhead, 1);
    }
    copy.splice(insertAt, 0, track);
    playerStore.setState({ queue: copy });
    syncEngineQueueState();
    persistSnapshotNow(true);
    navigationActions.showToast(`"${track.title}" diputar berikutnya`);
  },

  addToQueue(track: Track): void {
    const st = playerStore.getState();
    if (!st.currentTrack) {
      void this.playTrack(track, [track], 0);
      return;
    }
    if (st.queue.some((t, idx) => idx > st.queueIndex && t.id === track.id)) {
      navigationActions.showToast('Lagu sudah ada di antrean berikutnya');
      return;
    }
    const nextQueue = [...st.queue, track];
    playerStore.setState({ queue: nextQueue });
    syncEngineQueueState();
    persistSnapshotNow(true);
    navigationActions.showToast('Ditambahkan ke antrean');
  },

  removeFromQueue(index: number): void {
    const st = playerStore.getState();
    if (index < 0 || index >= st.queue.length) return;
    if (index === st.queueIndex) {
      if (st.queue.length === 1) return;
      const copy = st.queue.filter((_, idx) => idx !== index);
      const nextIdx = Math.min(index, copy.length - 1);
      void this.playTrack(copy[nextIdx], copy, nextIdx);
      return;
    }
    const copy = st.queue.filter((_, idx) => idx !== index);
    const nextQueueIndex = index < st.queueIndex ? st.queueIndex - 1 : st.queueIndex;
    playerStore.setState({ queue: copy, queueIndex: nextQueueIndex });
    syncEngineQueueState();
    persistSnapshotNow(true);
  },

  moveQueueItem(fromIndex: number, toIndex: number): void {
    const st = playerStore.getState();
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= st.queue.length ||
      toIndex >= st.queue.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    const copy = [...st.queue];
    const [moved] = copy.splice(fromIndex, 1);
    copy.splice(toIndex, 0, moved);

    let nextActive = st.queueIndex;
    if (fromIndex === st.queueIndex) {
      nextActive = toIndex;
    } else if (fromIndex < st.queueIndex && toIndex >= st.queueIndex) {
      nextActive -= 1;
    } else if (fromIndex > st.queueIndex && toIndex <= st.queueIndex) {
      nextActive += 1;
    }

    playerStore.setState({ queue: copy, queueIndex: nextActive });
    syncEngineQueueState();
    persistSnapshotNow(true);
  },

  clearUpcomingQueue(): void {
    const st = playerStore.getState();
    if (!st.currentTrack) return;
    playerStore.setState({
      queue: [st.currentTrack],
      queueIndex: 0,
    });
    syncEngineQueueState();
    persistSnapshotNow(true);
    navigationActions.showToast('Antrean berikutnya dibersihkan');
  },

  setSleepTimer(option: number | 'end_of_track' | null): void {
    if (sleepTimerInterval !== null) {
      window.clearInterval(sleepTimerInterval);
      sleepTimerInterval = null;
    }

    if (option === null) {
      playerStore.setState({ sleepTimerTargetMs: null, sleepAtEndOfTrack: false });
      hybridPlayerEngine.syncSleepTimer(null, false);
      navigationActions.showToast('Sleep timer dimatikan');
      return;
    }

    if (option === 'end_of_track') {
      playerStore.setState({ sleepTimerTargetMs: null, sleepAtEndOfTrack: true });
      hybridPlayerEngine.syncSleepTimer(null, true);
      navigationActions.showToast('Pemutaran akan berhenti di akhir lagu ini');
      return;
    }

    const targetMs = Date.now() + option * 60 * 1000;
    playerStore.setState({ sleepTimerTargetMs: targetMs, sleepAtEndOfTrack: false });
    hybridPlayerEngine.syncSleepTimer(targetMs, false);
    navigationActions.showToast(`Sleep timer disetel ${option} menit`);

    sleepTimerInterval = window.setInterval(() => {
      const target = playerStore.getState().sleepTimerTargetMs;
      if (!target) {
        if (sleepTimerInterval !== null) window.clearInterval(sleepTimerInterval);
        sleepTimerInterval = null;
        return;
      }
      if (Date.now() >= target) {
        if (sleepTimerInterval !== null) window.clearInterval(sleepTimerInterval);
        sleepTimerInterval = null;
        hybridPlayerEngine.pause();
        playerStore.setState({ sleepTimerTargetMs: null });
        hybridPlayerEngine.syncSleepTimer(null, false);
        navigationActions.showToast('Sleep timer selesai — selamat beristirahat');
      }
    }, 1000);
  },
};
