import type {
  ArtistDetail,
  HomeFeed,
  LyricsData,
  RemotePlaylistDetail,
  SearchResults,
  Track,
} from '../../core/types';
import { LruTtlCache } from '../cache/lruCache';
import { requestMusicmuOp, resetNetworkCircuitBreakers } from '../api/musicmuClient';
import { searchYouTube, toSearchResults } from '../api/youtubeSearch';
import {
  normalizeArtistDetail,
  normalizeHomeFeed,
  normalizeLyrics,
  normalizeRemotePlaylistDetail,
  normalizeSearchResults,
  normalizeTrack,
} from '../api/normalizers';
import {
  fetchFallbackLyrics,
  getResilientArtistDetail,
  getResilientHomeFeed,
  getResilientPlaylistDetail,
  getResilientRadioTracks,
  getResilientSearchResults,
  getResilientSuggestions,
} from '../api/resilientCatalog';

const homeCache = new LruTtlCache<HomeFeed>(16, 4 * 60 * 1000);
const searchCache = new LruTtlCache<SearchResults>(40, 4 * 60 * 1000);
const suggestCache = new LruTtlCache<string[]>(60, 3 * 60 * 1000);
const artistCache = new LruTtlCache<ArtistDetail>(30, 8 * 60 * 1000);
const playlistCache = new LruTtlCache<RemotePlaylistDetail>(30, 8 * 60 * 1000);
const radioCache = new LruTtlCache<Track[]>(30, 6 * 60 * 1000);
const lyricsCache = new LruTtlCache<LyricsData | null>(50, 15 * 60 * 1000);

export const catalogRepository = {
  async getHomeFeed(moodParam?: string, forceRefresh = false): Promise<HomeFeed> {
    const cacheKey = `home:${moodParam || 'all'}`;
    if (forceRefresh) {
      resetNetworkCircuitBreakers();
      homeCache.clear();
    }

    return homeCache.getOrFetch(cacheKey, async () => {
      try {
        const [homeRes, trendingRes] = await Promise.all([
          requestMusicmuOp(
            'home',
            'ythome',
            moodParam ? { v: '3', p: moodParam } : { v: '3' }
          ),
          moodParam
            ? Promise.resolve({ data: [], source: 'musicmu_server' as const })
            : requestMusicmuOp('trending', 'trending').catch(() => ({
                data: [],
                source: 'musicmu_server' as const,
              })),
        ]);

        const normalized = normalizeHomeFeed(
          homeRes.data,
          trendingRes.data,
          homeRes.source
        );
        if (normalized.sections.length > 0) {
          return normalized;
        }
      } catch {
        // Fallback to verified resilient catalog when upstream is unreachable
      }

      return getResilientHomeFeed(moodParam);
    });
  },

  async searchCatalog(query: string): Promise<SearchResults> {
    const clean = query.trim();
    if (!clean) {
      return {
        query: '',
        songs: [],
        videos: [],
        artists: [],
        albums: [],
        playlists: [],
        source: 'resilient_catalog',
      };
    }

    const key = `q:${clean.toLowerCase()}`;
    return searchCache.getOrFetch(key, async () => {
      try {
        const [ytRes, simpleRes] = await Promise.allSettled([
          requestMusicmuOp('ytsearch', 'ytsearch', { q: clean }),
          requestMusicmuOp('search', 'search', { q: clean }),
        ]);

        const ytData = ytRes.status === 'fulfilled' ? ytRes.value.data : null;
        const simpleData = simpleRes.status === 'fulfilled' ? simpleRes.value.data : null;
        const source =
          ytRes.status === 'fulfilled'
            ? ytRes.value.source
            : simpleRes.status === 'fulfilled'
              ? simpleRes.value.source
              : null;

        if (source) {
          const parsed = normalizeSearchResults(clean, ytData, simpleData, source);
          if (
            parsed.songs.length > 0 ||
            parsed.artists.length > 0 ||
            parsed.playlists.length > 0 ||
            parsed.videos.length > 0
          ) {
            return parsed;
          }
        }
      } catch {
        // Fallback below
      }

      // Real browser-side YouTube search. The standalone web build has no
      // Musicmu server proxy and direct fetch to musicmu.my.id is CORS-blocked,
      // so fall back to a genuine YouTube Innertube search (no API key, CORS
      // friendly) instead of the static recommendation list.
      try {
        const ytOutcome = await searchYouTube(clean);
        if (
          ytOutcome.songs.length > 0 ||
          ytOutcome.artists.length > 0 ||
          ytOutcome.playlists.length > 0
        ) {
          return toSearchResults(clean, ytOutcome);
        }
      } catch {
        // YouTube search unavailable — fall through to resilient catalog
      }

      return getResilientSearchResults(clean);
    });
  },

  async getSuggestions(query: string): Promise<string[]> {
    const clean = query.trim();
    if (clean.length < 2) return [];

    return suggestCache.getOrFetch(`sug:${clean.toLowerCase()}`, async () => {
      try {
        const res = await requestMusicmuOp(
          'suggest',
          'suggest',
          { q: clean },
          { timeoutMs: 3500 }
        );
        if (Array.isArray(res.data)) {
          return res.data
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .slice(0, 8);
        }
      } catch {
        // Fallback below
      }
      return getResilientSuggestions(clean);
    });
  },

  async getArtistDetail(browseId: string, fallbackName?: string): Promise<ArtistDetail> {
    return artistCache.getOrFetch(`art:${browseId}`, async () => {
      if (!browseId.startsWith('artist:')) {
        try {
          const res = await requestMusicmuOp('artist', 'ytart', { b: browseId });
          const detail = normalizeArtistDetail(browseId, res.data, res.source);
          if (detail && detail.songs.length > 0) {
            return detail;
          }
        } catch {
          // Try search by fallbackName if browseId lookup failed
        }
      }

      if (fallbackName) {
        try {
          const searchRes = await requestMusicmuOp('search', 'search', { q: fallbackName });
          if (Array.isArray(searchRes.data) && searchRes.data.length > 0) {
            const songs = searchRes.data
              .map((item) => normalizeTrack(item, fallbackName))
              .filter((t): t is Track => t !== null);
            if (songs.length > 0) {
              return {
                browseId,
                name: fallbackName,
                subtitle: 'Artis YouTube Music',
                bannerUrl: songs[0].thumbnail,
                description: '',
                songs,
                source: searchRes.source,
              };
            }
          }
        } catch {
          // Fallback below
        }
      }

      return getResilientArtistDetail(browseId, fallbackName);
    });
  },

  async getRemotePlaylistDetail(
    browseId: string,
    fallbackTitle?: string
  ): Promise<RemotePlaylistDetail> {
    return playlistCache.getOrFetch(`pl:${browseId}`, async () => {
      if (!browseId.startsWith('zen-')) {
        try {
          const res = await requestMusicmuOp('playlist', 'ytlist', { b: browseId });
          const detail = normalizeRemotePlaylistDetail(browseId, res.data, res.source);
          if (detail && detail.tracks.length > 0) {
            return detail;
          }
        } catch {
          // Fallback below
        }
      }
      return getResilientPlaylistDetail(browseId, fallbackTitle);
    });
  },

  async getRadioQueue(videoId: string): Promise<Track[]> {
    if (!videoId) return [];
    return radioCache.getOrFetch(`radio:${videoId}`, async () => {
      try {
        const res = await requestMusicmuOp('radio', 'radio', { id: videoId });
        if (Array.isArray(res.data)) {
          const tracks = res.data
            .map((item) => normalizeTrack(item))
            .filter((t): t is Track => t !== null);
          if (tracks.length > 0) return tracks;
        }
      } catch {
        // Fallback below
      }
      return getResilientRadioTracks(videoId);
    });
  },

  async getLyrics(title: string, artist: string): Promise<LyricsData | null> {
    const cleanTitle = title.trim();
    const cleanArtist = artist.trim();
    if (!cleanTitle) return null;

    return lyricsCache.getOrFetch(
      `lyr:${cleanTitle.toLowerCase()}::${cleanArtist.toLowerCase()}`,
      async () => {
        try {
          const res = await requestMusicmuOp('lyrics', 'lyrics', {
            title: cleanTitle,
            artist: cleanArtist,
          });
          const parsed = normalizeLyrics(res.data);
          if (parsed) return parsed;
        } catch {
          // Fallback below
        }
        return fetchFallbackLyrics(cleanTitle, cleanArtist);
      }
    );
  },

  async translateLyrics(text: string, to = 'id'): Promise<string | null> {
    if (!text.trim()) return null;
    try {
      const res = await requestMusicmuOp(
        'translate',
        'translate',
        { to },
        { method: 'POST', body: { text, to }, timeoutMs: 8000 }
      );
      if (typeof res.data === 'string') return res.data;
      if (res.data && typeof res.data === 'object') {
        const obj = res.data as Record<string, unknown>;
        const candidate = obj.translated || obj.text || obj.result;
        if (typeof candidate === 'string') return candidate;
      }
    } catch {
      return null;
    }
    return null;
  },

  clearAllCaches(): void {
    homeCache.clear();
    searchCache.clear();
    suggestCache.clear();
    artistCache.clear();
    playlistCache.clear();
    radioCache.clear();
    lyricsCache.clear();
    resetNetworkCircuitBreakers();
  },

  getCacheStats() {
    return {
      home: homeCache.size,
      search: searchCache.size,
      suggestions: suggestCache.size,
      artists: artistCache.size,
      playlists: playlistCache.size,
      radio: radioCache.size,
      lyrics: lyricsCache.size,
    };
  },
};
