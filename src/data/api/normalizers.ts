import type {
  ArtistDetail,
  CatalogCardItem,
  CatalogCardKind,
  DataSourceKind,
  HomeFeed,
  HomeMoodChip,
  HomeSection,
  LyricsData,
  RemotePlaylistDetail,
  SearchResults,
  Track,
} from '../../core/types';
import { parseDurationValue, upgradeThumbnailUrl } from '../../core/formatters';
import { parseSyncedLyrics } from '../../core/lrcParser';

type RawObj = Record<string, unknown>;

function str(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val.trim() : fallback;
}

export function normalizeTrack(raw: unknown, fallbackArtist = ''): Track | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as RawObj;
  const id = str(r.id || r.videoId);
  const title = str(r.title);
  if (!id || !title) return null;

  let artist = str(r.artist || r.author || r.sub);
  // Handle upstream quirk in ytsearch.top.songs where artist field holds duration string (e.g. "3:33")
  if ((!artist || /^\d{1,2}:\d{2}(:\d{2})?$/.test(artist)) && fallbackArtist) {
    artist = fallbackArtist;
  }
  if (!artist) {
    artist = 'YouTube Music';
  }

  const duration = parseDurationValue(r.dur ?? r.duration);
  const thumbnail = upgradeThumbnailUrl(str(r.thumb || r.thumbnail), id, 'medium');
  const artistBrowseId = str(r.artistId || r.ch) || undefined;
  const views = str(r.vw || r.views || r.watching) || undefined;

  return {
    id,
    title,
    artist,
    artistBrowseId,
    duration,
    thumbnail,
    views,
  };
}

function mapCardKind(k: string): CatalogCardKind {
  switch (k) {
    case 'ar':
      return 'artist';
    case 'al':
      return 'album';
    case 'po':
      return 'podcast';
    case 'pr':
      return 'profile';
    case 'pl':
    default:
      return 'playlist';
  }
}

export function normalizeCardItem(raw: unknown, forcedKind?: CatalogCardKind): CatalogCardItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as RawObj;
  const browseId = str(r.b || r.browseId || r.id);
  const title = str(r.title);
  if (!browseId || !title) return null;

  const kind = forcedKind || mapCardKind(str(r.k));
  const subtitle = str(r.sub || r.author || r.ty);
  const thumbnail = upgradeThumbnailUrl(str(r.thumb), undefined, 'high');

  return {
    kind,
    browseId,
    title,
    subtitle,
    thumbnail,
  };
}

export function normalizeHomeFeed(
  rawHome: unknown,
  rawTrending: unknown,
  source: DataSourceKind
): HomeFeed {
  const chips: HomeMoodChip[] = [];
  const sections: HomeSection[] = [];
  const trendingTracks: Track[] = [];

  if (rawHome && typeof rawHome === 'object') {
    const h = rawHome as RawObj;
    if (Array.isArray(h.chips)) {
      for (const c of h.chips) {
        if (c && typeof c === 'object') {
          const co = c as RawObj;
          const title = str(co.t);
          const param = str(co.p);
          if (title && param) {
            chips.push({ title, param, selected: Boolean(co.s) });
          }
        }
      }
    }

    if (Array.isArray(h.secs)) {
      h.secs.forEach((sec, idx) => {
        if (!sec || typeof sec !== 'object') return;
        const s = sec as RawObj;
        const title = str(s.title) || `Rekomendasi ${idx + 1}`;
        const label = str(s.label) || undefined;
        const rawItems = Array.isArray(s.items) ? s.items : [];

        const tracks: Track[] = [];
        const cards: CatalogCardItem[] = [];

        for (const item of rawItems) {
          if (!item || typeof item !== 'object') continue;
          const io = item as RawObj;
          if (io.b || io.k) {
            const card = normalizeCardItem(io);
            if (card) cards.push(card);
          } else if (io.id) {
            const track = normalizeTrack(io);
            if (track) tracks.push(track);
          }
        }

        if (cards.length > 0) {
          sections.push({
            id: `home-cards-${idx}-${title}`,
            kind: 'cards',
            title,
            label,
            cards,
          });
        } else if (tracks.length > 0) {
          sections.push({
            id: `home-songs-${idx}-${title}`,
            kind: 'songs',
            title,
            label,
            tracks,
          });
        }
      });
    }
  }

  if (Array.isArray(rawTrending)) {
    rawTrending.forEach((group, idx) => {
      if (!group || typeof group !== 'object') return;
      const g = group as RawObj;
      const groupTitle = str(g.title) || 'Trending Sekarang';
      const items = Array.isArray(g.items) ? g.items : [];
      const parsed = items.map((i) => normalizeTrack(i)).filter((t): t is Track => t !== null);
      for (const t of parsed) {
        if (!trendingTracks.some((existing) => existing.id === t.id)) {
          trendingTracks.push(t);
        }
      }
      if (parsed.length > 0 && !sections.some((s) => s.title.toLowerCase() === groupTitle.toLowerCase())) {
        sections.push({
          id: `trending-${idx}-${groupTitle}`,
          kind: 'songs',
          title: groupTitle,
          label: 'TRENDING YOUTUBE MUSIC',
          tracks: parsed,
        });
      }
    });
  }

  return {
    chips,
    sections,
    trendingTracks,
    source,
  };
}

export function normalizeSearchResults(
  query: string,
  rawYtSearch: unknown,
  rawSimpleSearch: unknown,
  source: DataSourceKind
): SearchResults {
  const songs: Track[] = [];
  const videos: Track[] = [];
  const artists: CatalogCardItem[] = [];
  const albums: CatalogCardItem[] = [];
  const playlists: CatalogCardItem[] = [];
  let topArtist: SearchResults['topArtist'];

  const seenSongs = new Set<string>();
  const pushSong = (t: Track | null) => {
    if (t && !seenSongs.has(t.id)) {
      seenSongs.add(t.id);
      songs.push(t);
    }
  };

  if (Array.isArray(rawSimpleSearch)) {
    for (const item of rawSimpleSearch) {
      pushSong(normalizeTrack(item));
    }
  }

  if (rawYtSearch && typeof rawYtSearch === 'object') {
    const y = rawYtSearch as RawObj;

    if (y.top && typeof y.top === 'object') {
      const topObj = y.top as RawObj;
      const card = normalizeCardItem(topObj);
      if (card && card.kind === 'artist') {
        const rawTopSongs = Array.isArray(topObj.songs) ? topObj.songs : [];
        const parsedTopSongs = rawTopSongs
          .map((s) => normalizeTrack(s, card.title))
          .filter((t): t is Track => t !== null);
        topArtist = {
          ...card,
          topSongs: parsedTopSongs,
        };
        for (const s of parsedTopSongs) pushSong(s);
      } else if (topObj.id) {
        pushSong(normalizeTrack(topObj));
      }
    }

    if (Array.isArray(y.secs)) {
      for (const sec of y.secs) {
        if (!sec || typeof sec !== 'object') continue;
        const s = sec as RawObj;
        const kind = str(s.kind).toLowerCase();
        const items = Array.isArray(s.items) ? s.items : [];

        if (kind === 'songs') {
          for (const item of items) pushSong(normalizeTrack(item));
        } else if (kind === 'videos') {
          for (const item of items) {
            const v = normalizeTrack(item);
            if (v && !videos.some((x) => x.id === v.id)) videos.push(v);
          }
        } else if (kind === 'artists') {
          for (const item of items) {
            const ar = normalizeCardItem(item, 'artist');
            if (ar && !artists.some((x) => x.browseId === ar.browseId)) artists.push(ar);
          }
        } else if (kind === 'albums') {
          for (const item of items) {
            const al = normalizeCardItem(item, 'album');
            if (al && !albums.some((x) => x.browseId === al.browseId)) albums.push(al);
          }
        } else if (kind === 'playlists') {
          for (const item of items) {
            const pl = normalizeCardItem(item, 'playlist');
            if (pl && !playlists.some((x) => x.browseId === pl.browseId)) playlists.push(pl);
          }
        }
      }
    }
  }

  return {
    query,
    topArtist,
    songs,
    videos,
    artists,
    albums,
    playlists,
    source,
  };
}

export function normalizeArtistDetail(
  browseId: string,
  raw: unknown,
  source: DataSourceKind
): ArtistDetail | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as RawObj;
  const name = str(r.title) || 'Artis';
  const songsRaw = Array.isArray(r.songs) ? r.songs : [];
  const songs = songsRaw
    .map((s) => normalizeTrack(s, name))
    .filter((t): t is Track => t !== null);

  return {
    browseId,
    name,
    subtitle: str(r.sub) || 'Artis YouTube Music',
    bannerUrl: upgradeThumbnailUrl(str(r.thumb), songs[0]?.id, 'high'),
    description: str(r.desc),
    songs,
    source,
  };
}

export function normalizeRemotePlaylistDetail(
  browseId: string,
  raw: unknown,
  source: DataSourceKind
): RemotePlaylistDetail | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as RawObj;
  const title = str(r.title) || 'Playlist';
  const tracksRaw = Array.isArray(r.tracks) ? r.tracks : Array.isArray(r.items) ? r.items : [];
  const tracks = tracksRaw
    .map((t) => normalizeTrack(t))
    .filter((t): t is Track => t !== null);

  return {
    browseId,
    title,
    author: str(r.author || r.sub) || 'YouTube Music',
    description: str(r.desc),
    thumbnail: upgradeThumbnailUrl(str(r.thumb), tracks[0]?.id, 'high'),
    tracks,
    source,
  };
}

export function normalizeLyrics(raw: unknown): LyricsData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as RawObj;
  const syncedRaw = str(r.synced || r.syncedLyrics);
  const plainRaw = str(r.plain || r.plainLyrics);
  const syncedLines = parseSyncedLyrics(syncedRaw);
  const plainText =
    plainRaw ||
    (syncedLines.length > 0 ? syncedLines.map((l) => l.text).join('\n') : '');

  if (syncedLines.length === 0 && !plainText) return null;

  return {
    syncedLines,
    plainText,
    duration: parseDurationValue(r.dur ?? r.duration) || undefined,
  };
}
