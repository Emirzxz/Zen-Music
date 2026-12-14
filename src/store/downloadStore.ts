import type { DownloadEvent, DownloadStatus, DownloadedTrack, Track } from '../core/types';
import { zenMediaBridge } from '../plugins/zenMediaPlugin';
import { createStore, useStoreSelector } from './createStore';

export interface DownloadState {
  /** videoId -> status for every track we have tracked */
  statuses: Record<string, DownloadStatus>;
  /** progress 0-100 while downloading */
  progress: Record<string, number>;
  /** completed downloaded tracks (mirrored from native) */
  downloadedTracks: DownloadedTrack[];
  totalSizeBytes: number;
}

const initialState: DownloadState = {
  statuses: {},
  progress: {},
  downloadedTracks: [],
  totalSizeBytes: 0,
};

export const downloadStore = createStore<DownloadState>(initialState);

export function useDownloadStore<U>(selector: (state: DownloadState) => U): U {
  return useStoreSelector(downloadStore, selector);
}

let listenerAttached = false;

/**
 * Attaches the native downloadEvent listener once and refreshes the store.
 * Safe to call multiple times.
 */
export function initDownloadEventListener(): void {
  if (listenerAttached) return;
  listenerAttached = true;
  void zenMediaBridge.onMediaAction((ev) => {
    if (ev.action !== 'downloadEvent') return;
    applyDownloadEvent(ev as unknown as DownloadEvent);
  });
}

function applyDownloadEvent(ev: DownloadEvent): void {
  const videoId = ev.videoId;
  if (!videoId) return;

  const status: DownloadStatus = ev.status;
  downloadStore.setState((s) => {
    const statuses: Record<string, DownloadStatus> = { ...s.statuses, [videoId]: status };
    const progress: Record<string, number> = { ...s.progress };

    if (status === 'downloading') {
      if (typeof ev.progress === 'number') {
        progress[videoId] = ev.progress;
      }
    } else if (status === 'completed') {
      delete progress[videoId];
      const track: DownloadedTrack = {
        videoId,
        id: videoId,
        title: ev.title ?? 'Lagu',
        artist: ev.artist ?? 'Unknown',
        artwork: ev.artwork ?? '',
        durationSec: ev.durationSec ?? 0,
        sizeBytes: ev.sizeBytes ?? 0,
        downloadedAt: Date.now(),
      };
      const exists = s.downloadedTracks.some((t) => t.videoId === videoId);
      const downloadedTracks = exists
        ? s.downloadedTracks.map((t) => (t.videoId === videoId ? track : t))
        : [track, ...s.downloadedTracks];
      const totalSizeBytes = downloadedTracks.reduce((sum, t) => sum + (t.sizeBytes || 0), 0);
      return { statuses, progress, downloadedTracks, totalSizeBytes };
    } else if (status === 'failed') {
      delete progress[videoId];
    }

    return { statuses, progress, downloadedTracks: s.downloadedTracks, totalSizeBytes: s.totalSizeBytes };
  });
}

export const downloadActions = {
  /** Returns true if the track is already downloaded (cached or checked natively). */
  isDownloaded(videoId: string): boolean {
    return downloadStore.getState().statuses[videoId] === 'completed';
  },

  getStatus(videoId: string): DownloadStatus {
    return downloadStore.getState().statuses[videoId] ?? 'not_downloaded';
  },

  getProgress(videoId: string): number {
    return downloadStore.getState().progress[videoId] ?? 0;
  },

  /** Starts downloading a track. Returns the resulting status. */
  async downloadTrack(track: Track): Promise<DownloadStatus> {
    initDownloadEventListener();
    const existing = downloadActions.getStatus(track.id);
    if (existing === 'completed') return 'completed';
    if (existing === 'downloading') return 'downloading';

    downloadStore.setState((s) => {
      const statuses: Record<string, DownloadStatus> = { ...s.statuses, [track.id]: 'downloading' };
      const progress: Record<string, number> = { ...s.progress, [track.id]: 0 };
      return { statuses, progress };
    });

    const res = await zenMediaBridge.downloadTrack({
      videoId: track.id,
      title: track.title,
      artist: track.artist,
      artwork: track.thumbnail,
      durationSec: track.duration,
    });

    // Reflect the immediate result; the downloadEvent listener will update progress/complete.
    if (!res.started && res.status !== 'downloading') {
      const st: DownloadStatus = res.status as DownloadStatus;
      downloadStore.setState((s) => {
        const statuses: Record<string, DownloadStatus> = { ...s.statuses, [track.id]: st };
        return { statuses };
      });
    }
    return res.status as DownloadStatus;
  },

  async cancelDownload(videoId: string): Promise<void> {
    await zenMediaBridge.cancelDownload(videoId);
    downloadStore.setState((s) => {
      const statuses: Record<string, DownloadStatus> = { ...s.statuses, [videoId]: 'not_downloaded' };
      const progress: Record<string, number> = { ...s.progress };
      delete progress[videoId];
      return { statuses, progress };
    });
  },

  async deleteDownload(videoId: string): Promise<void> {
    await zenMediaBridge.deleteDownload(videoId);
    downloadStore.setState((s) => {
      const statuses: Record<string, DownloadStatus> = { ...s.statuses, [videoId]: 'not_downloaded' };
      const progress: Record<string, number> = { ...s.progress };
      delete progress[videoId];
      const downloadedTracks = s.downloadedTracks.filter((t) => t.videoId !== videoId);
      const totalSizeBytes = downloadedTracks.reduce((sum, t) => sum + (t.sizeBytes || 0), 0);
      return { statuses, progress, downloadedTracks, totalSizeBytes };
    });
  },

  /** Refreshes the full downloaded-tracks list from native storage. */
  async refreshDownloadedTracks(): Promise<void> {
    const res = await zenMediaBridge.getDownloadedTracks();
    downloadStore.setState((s) => {
      const downloadedTracks = res.tracks.map((t) => ({
        videoId: t.videoId,
        id: t.id,
        title: t.title,
        artist: t.artist,
        artwork: t.artwork,
        durationSec: t.durationSec,
        sizeBytes: t.sizeBytes,
        downloadedAt: t.downloadedAt,
      }));
      const statuses: Record<string, DownloadStatus> = { ...s.statuses };
      for (const t of downloadedTracks) {
        statuses[t.videoId] = 'completed';
      }
      const totalSizeBytes = downloadedTracks.reduce((sum, t) => sum + (t.sizeBytes || 0), 0);
      return { statuses, downloadedTracks, totalSizeBytes };
    });
  },
};
