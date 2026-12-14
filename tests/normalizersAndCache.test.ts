import { describe, expect, it, vi } from 'vitest';
import { LruTtlCache } from '../src/data/cache/lruCache';
import {
  normalizeHomeFeed,
  normalizeSearchResults,
  normalizeTrack,
} from '../src/data/api/normalizers';

describe('LRU Cache & Upstream Musicmu Normalizers', () => {
  it('deduplicates concurrent inflight requests and evicts LRU entries', async () => {
    const cache = new LruTtlCache<string>(2, 10_000);
    const spy = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 15));
      return 'resolved-value';
    });

    const [a, b] = await Promise.all([
      cache.getOrFetch('same-key', spy),
      cache.getOrFetch('same-key', spy),
    ]);
    expect(a).toBe('resolved-value');
    expect(b).toBe('resolved-value');
    expect(spy).toHaveBeenCalledTimes(1);

    cache.set('k2', 'v2');
    cache.set('k3', 'v3');
    expect(cache.get('same-key')).toBeUndefined();
    expect(cache.get('k2')).toBe('v2');
  });

  it('fixes ytsearch.top.songs quirk where artist field holds duration string', () => {
    const track = normalizeTrack(
      {
        id: '5F28ye50-Kc',
        title: 'Teh Hijau',
        artist: '3:33',
        dur: 213,
        thumb: 'https://i.ytimg.com/vi/5F28ye50-Kc/hqdefault.jpg',
      },
      'Tulus'
    );
    expect(track).not.toBeNull();
    expect(track?.artist).toBe('Tulus');
    expect(track?.duration).toBe(213);
  });

  it('normalizes ythome chips, playlist cards, and trending song lists', () => {
    const feed = normalizeHomeFeed(
      {
        chips: [{ t: 'Relax', p: 'chip_relax', s: 1 }],
        secs: [
          {
            kind: 'cards',
            title: 'Hits 2026',
            label: 'TOP',
            items: [{ k: 'pl', b: 'VL123', title: 'Pop Hits', sub: 'Various', thumb: '' }],
          },
        ],
      },
      [
        {
          title: 'Lagu Trending',
          items: [{ id: '5F28ye50-Kc', title: 'Teh Hijau', artist: 'Tulus', dur: 213, thumb: '' }],
        },
      ],
      'musicmu_server'
    );

    expect(feed.chips).toHaveLength(1);
    expect(feed.chips[0].selected).toBe(true);
    expect(feed.sections).toHaveLength(2);
    expect(feed.trendingTracks[0].title).toBe('Teh Hijau');
  });

  it('normalizes full ytsearch payload including topArtist, songs, artists, and playlists', () => {
    const res = normalizeSearchResults(
      'Tulus',
      {
        top: {
          k: 'ar',
          b: 'UC_DHlXllTSMB8pTC38_leFg',
          title: 'Tulus',
          sub: '54.8M monthly audience',
          thumb: '',
          songs: [{ id: '5F28ye50-Kc', title: 'Teh Hijau', artist: '3:33', dur: 213, thumb: '' }],
        },
        secs: [
          {
            kind: 'playlists',
            title: 'Playlist',
            items: [{ k: 'pl', b: 'VL_TULUS', title: 'Presenting Tulus', sub: 'YT', thumb: '' }],
          },
        ],
      },
      null,
      'musicmu_server'
    );

    expect(res.topArtist?.title).toBe('Tulus');
    expect(res.topArtist?.topSongs[0].artist).toBe('Tulus');
    expect(res.songs).toHaveLength(1);
    expect(res.playlists).toHaveLength(1);
  });
});
