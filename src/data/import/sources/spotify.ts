import { Capacitor } from '@capacitor/core';
import type { PlaylistImportSource, ImportedPlaylist, ImportedSong } from '../types';
import { localPersistence } from '../../storage/localPersistence';

/**
 * Spotify source
 *
 * Imports public playlists and playlists of the connected account via the
 * Spotify Web API using the Authorization Code + PKCE flow. Audio is never
 * fetched or downloaded — only metadata (title, artist, album, artwork,
 * duration) is imported and matched against the Zen-Music catalog.
 *
 * No API credentials are hardcoded: the user supplies their own Spotify
 * Client ID (configured in-app). Tokens are stored locally and refreshed
 * transparently. Large playlists are paginated and fetched asynchronously
 * with retry/backoff.
 *
 * Required Spotify dashboard setup:
 *  - Create an app, copy the Client ID.
 *  - Add the Redirect URI:  zenmusic://oauth-callback
 *  - The scopes below are requested automatically.
 *
 * NOTE: this sandbox has no egress to accounts.spotify.com / api.spotify.com,
 * so live verification must be done on a device with the user's Client ID and
 * a registered redirect URI. The network logic is fully implemented and
 * unit-tested against mocked fetch responses.
 */

const SPOTIFY_AUTH_BASE = 'https://accounts.spotify.com';
const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';
const REDIRECT_SCHEME = 'zenmusic';

export const SPOTIFY_REDIRECT_URI = `${REDIRECT_SCHEME}://oauth-callback`;

/**
 * Scopes required for playlist import. `playlist-read-private` covers the
 * connected user's private playlists; `playlist-read-public` covers public
 * playlists (including ones owned by other users); `user-read-private` is used
 * for owner display names.
 */
export const SPOTIFY_SCOPES = [
  'playlist-read-private',
  'playlist-read-public',
  'user-read-private',
].join(' ');

const TOKEN_STORAGE_KEY = 'zen_music_spotify_tokens_v1';
const PKCE_STORAGE_KEY = 'zen_music_spotify_pkce_v1';

interface SpotifyTokens {
  access_token: string;
  refresh_token?: string;
  expires_at: number; // epoch ms
  scope: string;
}

export class SpotifyError extends Error {
  code: string;
  status?: number;
  constructor(message: string, code = 'SPOTIFY_ERROR', status?: number) {
    super(message);
    this.code = code;
    this.status = status;
    this.name = 'SpotifyError';
  }
}

/** Parse Spotify's standard error envelope into a human-readable message. */
async function readSpotifyError(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    const err = data?.error;
    if (err && typeof err === 'object') {
      const msg = err.message || err.error;
      if (msg) return `${fallback}: ${msg} (${err.status || res.status})`;
    }
    if (typeof data?.error === 'string') return `${fallback}: ${data.error}`;
  } catch {
    // body not JSON
  }
  return `${fallback} (HTTP ${res.status})`;
}

/** Cryptographically-random URL-safe string (PKCE code_verifier). */
function randomString(length = 64): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ('0' + b.toString(16)).slice(-2)).join('').slice(0, length);
}

async function base64UrlSha256(input: string): Promise<string> {
  if (!crypto.subtle) {
    throw new SpotifyError(
      'Kripto tidak tersedia di WebView (crypto.subtle hilang). Pastikan app dijalankan di konteks aman.',
      'NO_CRYPTO'
    );
  }
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore quota errors
  }
}

function removeStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function getSpotifyClientId(): string {
  return localPersistence.getSettings().spotifyClientId || '';
}

export function setSpotifyClientId(clientId: string): void {
  localPersistence.saveSettings({ ...localPersistence.getSettings(), spotifyClientId: clientId.trim() });
}

export function getStoredSpotifyTokens(): SpotifyTokens | null {
  const raw = readStorage(TOKEN_STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SpotifyTokens;
  } catch {
    return null;
  }
}

function storeTokens(tokens: SpotifyTokens): void {
  writeStorage(TOKEN_STORAGE_KEY, JSON.stringify(tokens));
}

export function clearSpotifyTokens(): void {
  removeStorage(TOKEN_STORAGE_KEY);
}

/**
 * Connected = we hold a refresh token (we can always mint a fresh access
 * token), or a still-valid access token. Expired access tokens alone do NOT
 * disconnect the user — they trigger a transparent refresh.
 */
export function isSpotifyConnected(): boolean {
  const tokens = getStoredSpotifyTokens();
  if (!tokens) return false;
  if (tokens.refresh_token) return true;
  return tokens.expires_at > Date.now() + 30_000;
}

function buildAuthorizeUrl(clientId: string, codeChallenge: string, state: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: SPOTIFY_REDIRECT_URI,
    code_challenge_method: 'S256',
    code_challenge: codeChallenge,
    state,
    scope: SPOTIFY_SCOPES,
  });
  return `${SPOTIFY_AUTH_BASE}/authorize?${params.toString()}`;
}

/**
 * Begin the PKCE OAuth flow. Opens the system browser on native (with the
 * zenmusic:// redirect scheme) or a new tab in the browser. Returns the
 * authorize URL. The redirect callback is delivered via a custom event the
 * native layer / page listens for.
 */
export async function startSpotifyOAuth(): Promise<string> {
  const clientId = getSpotifyClientId();
  if (!clientId) {
    throw new SpotifyError('Client ID Spotify belum diatur', 'NO_CLIENT_ID');
  }

  const codeVerifier = randomString(64);
  const codeChallenge = await base64UrlSha256(codeVerifier);
  const state = randomString(16);

  // Persist the verifier until the callback returns.
  writeStorage(PKCE_STORAGE_KEY, JSON.stringify({ codeVerifier, state }));

  const url = buildAuthorizeUrl(clientId, codeChallenge, state);

  if (Capacitor.isNativePlatform()) {
    try {
      const { Browser } = await import('@capacitor/browser');
      await Browser.open({ url });
    } catch {
      // Fall back to a webview open if the browser plugin is unavailable.
      window.open(url, '_blank');
    }
  } else {
    window.open(url, '_blank');
  }

  return url;
}

async function exchangeCodeForTokens(code: string): Promise<SpotifyTokens> {
  const pkceRaw = readStorage(PKCE_STORAGE_KEY);
  if (!pkceRaw) throw new SpotifyError('Data OAuth hilang, mulai lagi authorisasi', 'NO_PKCE');
  const { codeVerifier } = JSON.parse(pkceRaw) as { codeVerifier: string; state: string };

  const clientId = getSpotifyClientId();
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: SPOTIFY_REDIRECT_URI,
    client_id: clientId,
    code_verifier: codeVerifier,
  });

  const res = await fetch(`${SPOTIFY_AUTH_BASE}/api/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!res.ok) {
    throw new SpotifyError(
      await readSpotifyError(res, 'Penukaran kode OAuth gagal'),
      'OAUTH_EXCHANGE_FAILED',
      res.status
    );
  }
  const data = await res.json();
  if (!data.access_token) {
    throw new SpotifyError('Token akses tidak returned oleh Spotify', 'NO_ACCESS_TOKEN', res.status);
  }
  const tokens: SpotifyTokens = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Date.now() + (data.expires_in ? data.expires_in * 1000 : 3600_000),
    scope: data.scope || SPOTIFY_SCOPES,
  };
  storeTokens(tokens);
  removeStorage(PKCE_STORAGE_KEY);
  return tokens;
}

async function refreshSpotifyTokens(): Promise<SpotifyTokens> {
  const current = getStoredSpotifyTokens();
  if (!current?.refresh_token) {
    throw new SpotifyError('Sesi Spotify habis, sambungkan ulang', 'NO_REFRESH_TOKEN');
  }
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: current.refresh_token,
    client_id: getSpotifyClientId(),
  });
  const res = await fetch(`${SPOTIFY_AUTH_BASE}/api/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) {
    const msg = await readSpotifyError(res, 'Penyegaran token Spotify gagal');
    clearSpotifyTokens();
    throw new SpotifyError(`${msg}, sambungkan ulang`, 'REFRESH_FAILED', res.status);
  }
  const data = await res.json();
  if (!data.access_token) {
    clearSpotifyTokens();
    throw new SpotifyError('Token akses baru tidak returned', 'REFRESH_NO_TOKEN', res.status);
  }
  const tokens: SpotifyTokens = {
    access_token: data.access_token,
    refresh_token: current.refresh_token,
    expires_at: Date.now() + (data.expires_in ? data.expires_in * 1000 : 3600_000),
    scope: data.scope || current.scope,
  };
  storeTokens(tokens);
  return tokens;
}

async function getValidAccessToken(): Promise<string> {
  const current = getStoredSpotifyTokens();
  if (!current) throw new SpotifyError('Spotify belum terhubung', 'NOT_CONNECTED');
  if (current.expires_at > Date.now() + 30_000) return current.access_token;
  const refreshed = await refreshSpotifyTokens();
  return refreshed.access_token;
}

async function spotifyFetch(path: string, token: string, retries = 3): Promise<Response> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      const res = await fetch(`${SPOTIFY_API_BASE}${path}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get('Retry-After') || '1');
        await new Promise((r) => setTimeout(r, Math.min(retryAfter, 8) * 1000));
        continue;
      }
      if (res.status === 401) {
        // Token expired between checks — refresh once and retry this call.
        const refreshed = await refreshSpotifyTokens();
        const retry = await fetch(`${SPOTIFY_API_BASE}${path}`, {
          headers: { Authorization: `Bearer ${refreshed.access_token}`, Accept: 'application/json' },
        });
        return retry;
      }
      return res;
    } catch (err) {
      lastError = err as Error;
      // Network interruption — backoff and retry.
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  throw new SpotifyError(`Gagal menghubungi API Spotify: ${lastError?.message || 'network'}`, 'NETWORK');
}

/** Throw a descriptive SpotifyError when the response is not OK. */
async function ensureOk(res: Response, fallback: string, code: string): Promise<void> {
  if (res.ok) return;
  throw new SpotifyError(await readSpotifyError(res, fallback), code, res.status);
}

/**
 * Extract a Spotify playlist id from a URL or raw id.
 * Handles open.spotify.com/playlist/<id>, /intl-xx/playlist/<id>,
 * spotify:playlist:<id>, and bare ids.
 */
export function parseSpotifyPlaylistRef(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;

  // spotify:playlist:<id>
  const schemeMatch = raw.match(/^spotify:playlist:([A-Za-z0-9]+)$/);
  if (schemeMatch) return schemeMatch[1];

  // Bare id (base62, typical length 22).
  if (/^[A-Za-z0-9]{16,}$/.test(raw) && !raw.includes('/')) return raw;

  try {
    const url = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    const parts = url.pathname.split('/').filter(Boolean);
    const idx = parts.findIndex((p) => p === 'playlist');
    if (idx >= 0 && parts[idx + 1]) return parts[idx + 1];
  } catch {
    return null;
  }
  return null;
}

function mapSpotifyTrack(item: any, index: number): ImportedSong {
  const track = item.track || item;
  const artists = (track.artists || []).map((a: any) => a.name).join(', ');
  const album = track.album || {};
  const images = album.images || [];
  return {
    sourceId: track.id || `sp:${index}`,
    title: track.name || 'Lagu tanpa judul',
    artist: artists || 'Unknown artist',
    album: album.name,
    durationSec: typeof track.duration_ms === 'number' ? Math.round(track.duration_ms / 1000) : undefined,
    originalIndex: index + 1,
    artwork: images.length > 0 ? images[images.length - 1].url : undefined,
  };
}

export class SpotifySource implements PlaylistImportSource {
  readonly kind = 'spotify' as const;
  readonly label = 'Spotify';

  async isAvailable(): Promise<boolean> {
    return !!getSpotifyClientId();
  }

  async listPlaylists(): Promise<ImportedPlaylist[]> {
    const token = await getValidAccessToken();
    const playlists: ImportedPlaylist[] = [];
    let offset = 0;
    const limit = 50;

    while (true) {
      const res = await spotifyFetch(
        `/me/playlists?limit=${limit}&offset=${offset}&fields=items(id,name,description,images,tracks.total,owner(display_name))`,
        token
      );
      await ensureOk(res, 'Gagal mengambil daftar playlist', 'LIST_FAILED');
      const data = await res.json();
      const items = data.items || [];
      for (const item of items) {
        const images = item.images || [];
        playlists.push({
          id: item.id,
          name: item.name || 'Playlist tanpa nama',
          description: item.description || '',
          artwork: images.length > 0 ? images[0].url : undefined,
          source: 'spotify',
          songs: [],
          meta: { owner: item.owner?.display_name, total: item.tracks?.total },
        });
      }
      if (!data.next) break;
      offset += limit;
    }
    return playlists;
  }

  async fetchPlaylist(playlistRef: string): Promise<ImportedPlaylist> {
    const playlistId = parseSpotifyPlaylistRef(playlistRef);
    if (!playlistId) {
      throw new SpotifyError('URL/ID playlist Spotify tidak valid', 'INVALID_PLAYLIST_REF');
    }
    const token = await getValidAccessToken();
    const songs: ImportedSong[] = [];
    let offset = 0;
    const limit = 100;

    // Fetch playlist meta first for name/artwork.
    const metaRes = await spotifyFetch(
      `/playlists/${encodeURIComponent(playlistId)}?fields=name,description,images,owner(display_name)`,
      token
    );
    await ensureOk(metaRes, 'Playlist tidak dapat diakses', 'FETCH_FAILED');
    const meta = await metaRes.json();
    const images = meta.images || [];

    while (true) {
      const res = await spotifyFetch(
        `/playlists/${encodeURIComponent(playlistId)}/tracks?limit=${limit}&offset=${offset}&additional_types=track`,
        token
      );
      await ensureOk(res, 'Gagal mengambil lagu', 'FETCH_FAILED');
      const data = await res.json();
      const items = data.items || [];
      for (const item of items) {
        if (!item.track) continue;
        songs.push(mapSpotifyTrack(item, songs.length));
      }
      if (!data.next) break;
      offset += limit;
    }

    return {
      id: `sp:${playlistId}`,
      name: meta.name || 'Playlist Spotify',
      description: meta.description || '',
      artwork: images.length > 0 ? images[0].url : undefined,
      source: 'spotify',
      songs,
      meta: { owner: meta.owner?.display_name },
    };
  }
}

export const spotifySource = new SpotifySource();

/**
 * Handle the OAuth redirect callback (delivered by the native layer / page).
 * Exchanges the returned code for tokens.
 */
export async function handleSpotifyCallback(url: string): Promise<void> {
  const parsed = new URL(url);
  const error = parsed.searchParams.get('error');
  if (error) {
    const desc = parsed.searchParams.get('error_description');
    throw new SpotifyError(
      `OAuth dibatalkan atau gagal: ${error}${desc ? ` — ${desc}` : ''}`,
      'OAUTH_DENIED'
    );
  }
  const code = parsed.searchParams.get('code');
  const state = parsed.searchParams.get('state');
  if (!code) {
    throw new SpotifyError('Kode OAuth tidak ditemukan dalam callback', 'NO_CODE');
  }

  const pkceRaw = readStorage(PKCE_STORAGE_KEY);
  if (pkceRaw) {
    const { state: expected } = JSON.parse(pkceRaw) as { state: string };
    if (state && expected && state !== expected) {
      throw new SpotifyError('State OAuth tidak cocok (CSRF)', 'STATE_MISMATCH');
    }
  }

  await exchangeCodeForTokens(code);
}
