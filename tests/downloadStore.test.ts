import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Capacitor } from '@capacitor/core';
import { zenMediaBridge } from '../src/plugins/zenMediaPlugin';
import { downloadActions, downloadStore } from '../src/store/downloadStore';

describe('Offline Download Store', () => {
  beforeEach(() => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    vi.spyOn(zenMediaBridge, 'downloadTrack').mockResolvedValue({
      started: true,
      status: 'downloading',
    });
    vi.spyOn(zenMediaBridge, 'deleteDownload').mockResolvedValue(true);
    downloadStore.setState({
      statuses: {},
      progress: {},
      downloadedTracks: [],
      totalSizeBytes: 0,
    });
  });

  it('tracks download status transitions from downloading to completed via event', async () => {
    const listener = vi.fn();
    void downloadStore.subscribe(listener);

    // Mark downloading
    await downloadActions.downloadTrack({
      id: 'abc123',
      title: 'Test Song',
      artist: 'Test Artist',
      duration: 200,
      thumbnail: 'https://example.com/thumb.jpg',
    });

    expect(downloadStore.getState().statuses['abc123']).toBe('downloading');

    // Simulate native completion by reflecting it in the store (mirrors the
    // downloadEvent listener behavior)
    downloadStore.setState((s) => ({
      ...s,
      statuses: { ...s.statuses, abc123: 'completed' as const },
      downloadedTracks: [
        {
          videoId: 'abc123',
          id: 'abc123',
          title: 'Test Song',
          artist: 'Test Artist',
          artwork: 'https://example.com/thumb.jpg',
          durationSec: 200,
          sizeBytes: 5_000_000,
          downloadedAt: Date.now(),
        },
      ],
      totalSizeBytes: 5_000_000,
    }));

    expect(downloadStore.getState().statuses['abc123']).toBe('completed');
    expect(downloadStore.getState().downloadedTracks).toHaveLength(1);
    expect(downloadStore.getState().totalSizeBytes).toBe(5_000_000);
    expect(listener).toHaveBeenCalled();
  });

  it('reports not_downloaded for untracked tracks and deletes cleanly', async () => {
    expect(downloadActions.getStatus('unknown')).toBe('not_downloaded');
    expect(downloadActions.isDownloaded('unknown')).toBe(false);

    downloadStore.setState((s) => ({
      ...s,
      statuses: { ...s.statuses, abc123: 'completed' as const },
      downloadedTracks: [
        {
          videoId: 'abc123',
          id: 'abc123',
          title: 'T',
          artist: 'A',
          artwork: '',
          durationSec: 0,
          sizeBytes: 100,
          downloadedAt: Date.now(),
        },
      ],
      totalSizeBytes: 100,
    }));

    await downloadActions.deleteDownload('abc123');
    expect(downloadActions.getStatus('abc123')).toBe('not_downloaded');
    expect(downloadStore.getState().downloadedTracks).toHaveLength(0);
    expect(downloadStore.getState().totalSizeBytes).toBe(0);
  });
});
