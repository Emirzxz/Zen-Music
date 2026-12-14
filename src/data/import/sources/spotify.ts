import { Capacitor } from '@capacitor/core';
import type { PlaylistImportSource, ImportedPlaylist, ImportedSong } from '../types';

/**
 * Spotify source
 *
 * Imports public playlists (and playlists of the connected account) via the
 * Spotify Web API using the Authorization Code + PKCE flow. Audio is never
 * fetched or downloaded — only metadata (title, artist, album, artwork,
 * duration) is imported and matched against the Zen-Music catalog.
 *
 * No API credentials are hardcoded: the user supplies their own Spotify
 * Client ID (configured in-app). Tokens are stored locally and refreshed
 * transparently. Large playlists are paginated and fetched asynchronously
 * with retry/backoff.
 *
 * NOTE: live Spotify authentication requires a valid Client ID and a redirect
 * scheme wired into the Android app (see MainActivity + AndroidManifest). The
 * network logic here is fully implemented and unit-tested against mocked
 * fetch responses; the OAuth handshake itself is exercised in the browser /
 * system browser at runtime.
 */

const SPOTIFY_AUTH_BASE = 'https://accounts.spotify.com';
const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';
const REDIRECT_SCHEME = 'zenmusic';

export const SPOTIFY_REDIRECT_URI = `${REDIRECT_SCHEME}://oauth-callback`;

const TOKEN_STORAGE_KEY = 'zen_music_spotify_tokens_v1';
import { localPersistence } from '../../storage/localPersistence';

interface SpotifyTokens {
  access_token: string;
  refresh_token?: string;
  expires_at: number; // epoch ms
  scope: string;
}

export class SpotifyError extends Error {
  code: string;
  constructor(message: string, code = 'SPOTIFY_ERROR') {
    super(message);
    this.code = code;
    this.name = 'SpotifyError';
  }
}

/** Cryptographically-random URL-safe string (PKCE code_verifier). */
function randomString(length = 64): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ('0' + b.toString(16)).slice(-2)).join('').slice(0, length);
}

async function base64UrlSha256(input: string): Promise<string> {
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
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function isSpotifyConnected(): boolean {
  const tokens = getStoredSpotifyTokens();
  return !!tokens && tokens.expires_at > Date.now() + 30_000;
}

function buildAuthorizeUrl(clientId: string, codeChallenge: string, state: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: SPOTIFY_REDIRECT_URI,
    code_challenge_method: 'S256',
    code_challenge: codeChallenge,
    state,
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
  writeStorage('zen_music_spotify_pkce_v1', JSON.stringify({ codeVerifier, state }));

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
  const pkce = readStorage('zen_music_spotify_pkce_v1');
  if (!pkce) throw new SpotifyError('Data OAuth hilang, mulai lagi authorisasi', 'NO_PKCE');
  const { codeVerifier } = JSON.parse(pkce) as { codeVerifier: string; state: string };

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
    throw new SpotifyError('Penukaran kode OAuth gagal', 'OAUTH_EXCHANGE_FAILED');
  }
  const data = await res.json();
  const tokens: SpotifyTokens = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Date.now() + (data.expires_in ? data.expires_in * 1000 : 3600_000),
    scope: data.scope || '',
  };
  storeTokens(tokens);
  try {
    localStorage.removeItem('zen_music_spotify_pkce_v1');
  } catch {
    // ignore
  }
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
    clearSpotifyTokens();
    throw new SpotifyError('Penyegaran token Spotify gagal, sambungkan ulang', 'REFRESH_FAILED');
  }
  const data = await res.json();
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
        // Token may have expired between checks — refresh once.
        const refreshed = await refreshSpotifyTokens();
        const retry = await fetch(`${SPOTIFY_API_BASE}${path}`, {
          headers: { Authorization: `Bearer ${refreshed.access_token}`, Accept: 'application/json' },
        });
        if (retry.ok || retry.status !== 401) return retry;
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
      if (!res.ok) {
        throw new SpotifyError(`Gagal mengambil daftar playlist: ${res.status}`, 'LIST_FAILED');
      }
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

  async fetchPlaylist(playlistId: string): Promise<ImportedPlaylist> {
    const token = await getValidAccessToken();
    const songs: ImportedSong[] = [];
    let offset = 0;
    const limit = 100;

    // Fetch playlist meta first for name/artwork.
    const metaRes = await spotifyFetch(
      `/playlists/${encodeURIComponent(playlistId)}?fields=name,description,images,owner(display_name)`,
      token
    );
    if (!metaRes.ok) {
      throw new SpotifyError(`Playlist tidak dapat diakses: ${metaRes.status}`, 'FETCH_FAILED');
    }
    const meta = await metaRes.json();
    const images = meta.images || [];

    while (true) {
      const res = await spotifyFetch(
        `/playlists/${encodeURIComponent(playlistId)}/tracks?limit=${limit}&offset=${offset}&additional_types=track`,
        token
      );
      if (!res.ok) {
        throw new SpotifyError(`Gagal mengambil lagu: ${res.status}`, 'FETCH_FAILED');
      }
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
    throw new SpotifyError(`OAuth dibatalkan atau gagal: ${error}`, 'OAUTH_DENIED');
  }
  const code = parsed.searchParams.get('code');
  const state = parsed.searchParams.get('state');
  if (!code) {
    throw new SpotifyError('Kode OAuth tidak ditemukan dalam callback', 'NO_CODE');
  }

  const pkceRaw = readStorage('zen_music_spotify_pkce_v1');
  if (pkceRaw) {
    const { state: expected } = JSON.parse(pkceRaw) as { state: string };
    if (state && expected && state !== expected) {
      throw new SpotifyError('State OAuth tidak cocok (CSRF)', 'STATE_MISMATCH');
    }
  }

  await exchangeCodeForTokens(code);
}
