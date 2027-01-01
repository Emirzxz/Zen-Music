import type { CatalogCardItem, SearchResults, Track } from '../../core/types';

/**
 * Browser-side YouTube search via the Innertube `search` endpoint.
 *
 * Why this exists: the Zen-Music catalog normally resolves search through the
 * Musicmu server proxy (`/api/musicmu/*`). The standalone single-file web
 * build has no server, and a direct browser fetch to `musicmu.my.id` is
 * blocked by CORS — so search silently fell back to a static "resilient"
 * recommendation list instead of real results.
 *
 * YouTube's Innertube API (`/youtubei/v1/search`) is served from
 * `youtube.com`, sends permissive CORS headers, and needs no API key when
 * using the web client context. This client performs a REAL YouTube search
 * directly from the browser, returning songs/videos, artists, and playlists.
 */

const INNERTUBE_SEARCH_URL = 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false';

const INNERTUBE_CONTEXT = {
  client: {
    clientName: 'WEB',
    clientVersion: '2.20240701.00.00',
    hl: 'en',
    gl: 'US',
  },
};

interface RawObj {
  [key: string]: unknown;
}

/** Safely cast unknown to an object-like map, or null. */
function asObj(v: unknown): RawObj | null {
  return v && typeof v === 'object' ? (v as RawObj) : null;
}

/** Safely index an object by a key, returning unknown. */
function prop<T = unknown>(obj: RawObj | null | undefined, key: string): T | undefined {
  if (!obj) return undefined;
  return obj[key] as T | undefined;
}

function asArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

/** Extract a human-readable string from a YouTube text node (runs or simpleText). */
function textOf(node: unknown): string {
  const obj = asObj(node);
  if (!obj) return '';
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  const runs = asArr(obj.runs);
  if (runs.length > 0) {
    const first = asObj(runs[0]);
    if (first && typeof first.text === 'string') return first.text;
  }
  return '';
}

/** Parse a YouTube duration like "3:45" or "1:02:03" into seconds. */
export function parseYouTubeDuration(text: string): number {
  if (!text) return 0;
  const parts = text.split(':').map((p) => Number(p.trim()));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  let sec = 0;
  for (const p of parts) sec = sec * 60 + p;
  return sec;
}

/** Best (largest) thumbnail URL from a YouTube thumbnail object. */
function bestThumbnail(node: unknown): string {
  const obj = asObj(node);
  const thumbs = asArr(prop<RawObj>(asObj(prop<RawObj>(obj, 'thumbnail')), 'thumbnails'));
  const urls: { url: string; width: number }[] = [];
  for (const t of thumbs) {
    const to = asObj(t);
    if (to && typeof to.url === 'string') {
      urls.push({ url: to.url, width: Number(to.width) || 0 });
    }
  }
  urls.sort((a, b) => b.width - a.width);
  return urls[0]?.url || '';
}

function parseVideoRenderer(v: RawObj): Track | null {
  const videoId = prop<string>(v, 'videoId') || '';
  if (!videoId) return null;

  const title =
    textOf(prop<RawObj>(v, 'title')) || 'Lagu tanpa judul';
  const ownerObj = asObj(prop<RawObj>(v, 'ownerText'));
  const longBylineObj = asObj(prop<RawObj>(v, 'longBylineText'));
  const shortBylineObj = asObj(prop<RawObj>(v, 'shortBylineText'));
  const channel =
    textOf(prop<RawObj>(ownerObj, 'runs')) ||
    textOf(prop<RawObj>(longBylineObj, 'runs')) ||
    textOf(prop<RawObj>(shortBylineObj, 'runs')) ||
    'Unknown artist';

  const lengthText = prop<string>(asObj(prop<RawObj>(v, 'lengthText')), 'simpleText') || '';
  const duration = parseYouTubeDuration(lengthText);

  // Channel id for artistBrowseId.
  let channelId = '';
  const nav = asObj(prop<RawObj>(ownerObj, 'navigationEndpoint'));
  const browseEndpoint = asObj(prop<RawObj>(nav, 'browseEndpoint'));
  const browseId = prop<string>(browseEndpoint, 'browseId');
  if (browseId) channelId = browseId;

  const thumbnail = bestThumbnail(prop<RawObj>(v, 'thumbnail'));

  return {
    id: videoId,
    title,
    artist: channel,
    artistBrowseId: channelId || undefined,
    duration,
    thumbnail,
  };
}

function parseChannelRenderer(c: RawObj): CatalogCardItem | null {
  const channelId = prop<string>(c, 'channelId') || '';
  if (!channelId) return null;
  const title = textOf(prop<RawObj>(c, 'title')) || 'Artis';
  const subtitle =
    prop<string>(asObj(prop<RawObj>(c, 'subscriberCountText')), 'simpleText') || 'Artis YouTube';
  const thumbnail = bestThumbnail(prop<RawObj>(c, 'thumbnail'));
  return {
    kind: 'artist',
    browseId: channelId,
    title,
    subtitle,
    thumbnail,
  };
}

function parsePlaylistRenderer(p: RawObj): CatalogCardItem | null {
  const playlistId = prop<string>(p, 'playlistId') || '';
  if (!playlistId) return null;
  const title = textOf(prop<RawObj>(p, 'title')) || 'Playlist';
  const subtitle =
    prop<string>(asObj(prop<RawObj>(p, 'videoCountText')), 'simpleText') || 'Playlist YouTube';
  const thumbnail = bestThumbnail(prop<RawObj>(p, 'thumbnail'));
  return {
    kind: 'playlist',
    browseId: playlistId,
    title,
    subtitle,
    thumbnail,
  };
}

/**
 * Recursively walk the Innertube response and collect all renderers.
 * Robust against structural changes in the response.
 */
function collectRenderers(
  node: unknown,
  out: { videos: RawObj[]; channels: RawObj[]; playlists: RawObj[] }
): void {
  const obj = asObj(node);
  if (!obj) return;

  const vr = prop<RawObj>(obj, 'videoRenderer');
  if (vr) out.videos.push(vr);
  const cr = prop<RawObj>(obj, 'channelRenderer');
  if (cr) out.channels.push(cr);
  const pr = prop<RawObj>(obj, 'playlistRenderer');
  if (pr) out.playlists.push(pr);
  const lv = prop<RawObj>(obj, 'lockupViewModel');
  if (lv) {
    // Newer "lockup" model — best-effort extraction of a video.
    const contentId = prop<string>(lv, 'contentId') || '';
    if (contentId && contentId.length === 11) {
      const meta = asObj(prop<RawObj>(lv, 'metadata'));
      const mmvm = asObj(prop<RawObj>(meta, 'lockupMetadataViewModel'));
      const titleContent = prop<RawObj>(mmvm, 'title');
      const titleText = textOf(prop<RawObj>(titleContent, 'content'));
      out.videos.push({
        videoId: contentId,
        title: titleText
          ? { runs: [{ text: titleText }] }
          : { simpleText: '' },
      });
    }
  }

  for (const key of Object.keys(obj)) {
    collectRenderers(obj[key], out);
  }
}

export interface YouTubeSearchOutcome {
  songs: Track[];
  videos: Track[];
  artists: CatalogCardItem[];
  playlists: CatalogCardItem[];
}

/**
 * Perform a real YouTube search from the browser. Returns parsed songs,
 * videos, artists, and playlists. Throws on network failure.
 */
export async function searchYouTube(query: string): Promise<YouTubeSearchOutcome> {
  const clean = query.trim();
  if (!clean) {
    return { songs: [], videos: [], artists: [], playlists: [] };
  }

  const res = await fetch(INNERTUBE_SEARCH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ context: INNERTUBE_CONTEXT, query: clean }),
  });

  if (!res.ok) {
    throw new Error(`YouTube search gagal (HTTP ${res.status})`);
  }

  const data = await res.json();
  const collected = { videos: [] as RawObj[], channels: [] as RawObj[], playlists: [] as RawObj[] };
  collectRenderers(data, collected);

  const seen = new Set<string>();
  const songs: Track[] = [];
  const videos: Track[] = [];
  for (const v of collected.videos) {
    const track = parseVideoRenderer(v);
    if (!track || seen.has(track.id)) continue;
    seen.add(track.id);
    songs.push(track);
    videos.push(track);
  }

  const artistSeen = new Set<string>();
  const artists: CatalogCardItem[] = [];
  for (const c of collected.channels) {
    const card = parseChannelRenderer(c);
    if (!card || artistSeen.has(card.browseId)) continue;
    artistSeen.add(card.browseId);
    artists.push(card);
  }

  const playlistSeen = new Set<string>();
  const playlists: CatalogCardItem[] = [];
  for (const p of collected.playlists) {
    const card = parsePlaylistRenderer(p);
    if (!card || playlistSeen.has(card.browseId)) continue;
    playlistSeen.add(card.browseId);
    playlists.push(card);
  }

  return { songs, videos, artists, playlists };
}

/** Build a full SearchResults object from a YouTube search outcome. */
export function toSearchResults(query: string, outcome: YouTubeSearchOutcome): SearchResults {
  return {
    query,
    songs: outcome.songs,
    videos: outcome.videos,
    artists: outcome.artists,
    albums: [],
    playlists: outcome.playlists,
    source: 'youtube_innertube',
  };
}
