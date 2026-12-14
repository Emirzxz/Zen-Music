import { Capacitor, CapacitorHttp } from '@capacitor/core';
import type { DataSourceKind } from '../../core/types';

const MUSICMU_DIRECT_URL = 'https://www.musicmu.my.id/api/a';

const PIPED_FALLBACK_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://api.piped.private.coffee',
];

interface UpstreamResponse {
  data: unknown;
  source: DataSourceKind;
}

let serverProxyBlockedUntil = 0;
let serverHealthCheckedAt = 0;
let directBrowserBlockedUntil = 0;
let lastDetectedSource: DataSourceKind = Capacitor.isNativePlatform()
  ? 'capacitor_native'
  : 'musicmu_server';

const pipedAudioUrlCache = new Map<string, { url: string; expiresAt: number }>();

export function getLastDetectedSource(): DataSourceKind {
  return lastDetectedSource;
}

export function resetNetworkCircuitBreakers(): void {
  serverProxyBlockedUntil = 0;
  serverHealthCheckedAt = 0;
  directBrowserBlockedUntil = 0;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 5500
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Multi-tier transport matching musicmu-scrape.js operations:
 * 1. Android Native (CapacitorHttp): Direct native HttpURLConnection to musicmu.my.id with Referer header.
 * 2. Server Proxy (/api/musicmu/*): Executes musicmu-scrape.js directly on the Node server.
 * 3. Direct Browser Fetch (https://www.musicmu.my.id/api/a): Used if browser CORS permits.
 */
export async function requestMusicmuOp(
  serverEndpoint: string,
  op: string,
  params: Record<string, string> = {},
  options: { method?: 'GET' | 'POST'; body?: Record<string, unknown>; timeoutMs?: number } = {}
): Promise<UpstreamResponse> {
  const method = options.method || 'GET';
  const timeoutMs = options.timeoutMs || 6000;

  // Tier 1: Native Android CapacitorHttp (zero WebView CORS restrictions)
  if (Capacitor.isNativePlatform()) {
    try {
      const response = await CapacitorHttp.request({
        url: MUSICMU_DIRECT_URL,
        method,
        params: method === 'POST' ? { op } : { op, ...params },
        data: method === 'POST' ? options.body : undefined,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Linux; Android 14; Zen-Music) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
          Referer: 'https://www.musicmu.my.id/',
          Accept: 'application/json',
        },
      });

      if (response.status >= 200 && response.status < 300 && response.data !== undefined) {
        const parsed =
          typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
        lastDetectedSource = 'capacitor_native';
        return { data: parsed, source: 'capacitor_native' };
      }
    } catch {
      // Fall through to secondary tiers
    }
  }

  // Tier 2: Relative Server Proxy (/api/musicmu/...) backed by musicmu-scrape.js
  if (Date.now() >= serverProxyBlockedUntil) {
    try {
      const qs = new URLSearchParams(params).toString();
      const relUrl = `/api/musicmu/${serverEndpoint}${qs && method === 'GET' ? `?${qs}` : ''}`;
      const res = await fetchWithTimeout(
        relUrl,
        method === 'POST'
          ? {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(options.body || params),
            }
          : { method: 'GET' },
        timeoutMs
      );

      if (res.ok) {
        const json = (await res.json()) as { status?: boolean; result?: unknown };
        if (json && json.status && json.result !== undefined) {
          lastDetectedSource = 'musicmu_server';
          return { data: json.result, source: 'musicmu_server' };
        }
      } else if (res.status === 503) {
        serverProxyBlockedUntil = Date.now() + 45_000;
      }
    } catch {
      serverProxyBlockedUntil = Date.now() + 30_000;
    }
  }

  // Tier 3: Direct Browser Fetch to https://www.musicmu.my.id/api/a
  if (Date.now() >= directBrowserBlockedUntil) {
    try {
      const directParams = new URLSearchParams(
        method === 'POST' ? { op } : { op, ...params }
      ).toString();
      const res = await fetchWithTimeout(
        `${MUSICMU_DIRECT_URL}?${directParams}`,
        method === 'POST'
          ? {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(options.body || params),
            }
          : { method: 'GET' },
        timeoutMs
      );
      if (res.ok) {
        const json = await res.json();
        lastDetectedSource = 'musicmu_direct';
        return { data: json, source: 'musicmu_direct' };
      }
    } catch {
      directBrowserBlockedUntil = Date.now() + 60_000;
    }
  }

  throw new Error('UPSTREAM_MUSICMU_UNAVAILABLE');
}

async function isServerStreamProxyHealthy(): Promise<boolean> {
  if (Capacitor.isNativePlatform()) return false;
  if (Date.now() < serverProxyBlockedUntil) return false;
  if (Date.now() - serverHealthCheckedAt < 30_000) return true;

  try {
    const res = await fetchWithTimeout('/api/musicmu/health', { method: 'GET' }, 2000);
    if (!res.ok) {
      serverProxyBlockedUntil = Date.now() + 30_000;
      return false;
    }
    const data = (await res.json()) as { circuitOpen?: boolean };
    if (data?.circuitOpen) {
      serverProxyBlockedUntil = Date.now() + 45_000;
      return false;
    }
    serverHealthCheckedAt = Date.now();
    return true;
  } catch {
    serverProxyBlockedUntil = Date.now() + 30_000;
    return false;
  }
}

/**
 * Resolves a fallback CORS-friendly direct audio stream URL via public Piped audio streams
 * when running in a browser where cross-origin Referer headers cannot be customized.
 */
export async function resolvePipedAudioStreamUrl(videoId: string): Promise<string | null> {
  if (!videoId) return null;
  const cached = pipedAudioUrlCache.get(videoId);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.url;
  }

  for (const base of PIPED_FALLBACK_INSTANCES) {
    try {
      const res = await fetchWithTimeout(
        `${base}/streams/${encodeURIComponent(videoId)}`,
        { method: 'GET' },
        3500
      );
      if (!res.ok) continue;
      const json = (await res.json()) as {
        audioStreams?: Array<{ url?: string; mimeType?: string; bitrate?: number }>;
      };
      if (!Array.isArray(json?.audioStreams) || json.audioStreams.length === 0) continue;

      const sorted = [...json.audioStreams]
        .filter((s) => typeof s.url === 'string' && s.url.startsWith('http'))
        .sort((a, b) => {
          const aM4a = a.mimeType?.includes('mp4') ? 1 : 0;
          const bM4a = b.mimeType?.includes('mp4') ? 1 : 0;
          if (aM4a !== bM4a) return bM4a - aM4a;
          return (b.bitrate || 0) - (a.bitrate || 0);
        });

      const best = sorted[0]?.url;
      if (best) {
        pipedAudioUrlCache.set(videoId, { url: best, expiresAt: Date.now() + 10 * 60 * 1000 });
        return best;
      }
    } catch {
      // Try next instance
    }
  }
  return null;
}

/**
 * Returns ordered candidate URLs for HTML5 <audio> background playback without
 * buffering the entire binary stream into memory first.
 */
export async function resolveAudioStreamCandidates(videoId: string): Promise<string[]> {
  if (!videoId) return [];
  const candidates: string[] = [];

  if (await isServerStreamProxyHealthy()) {
    candidates.push(`/api/musicmu/stream/${encodeURIComponent(videoId)}`);
  }

  // Direct Musicmu op=audio binary/redirect endpoint (played with no-cors <audio>)
  candidates.push(`${MUSICMU_DIRECT_URL}?op=audio&id=${encodeURIComponent(videoId)}`);

  return candidates;
}

/**
 * Resolves the primary playable direct audio stream URL for Hybrid Mode (`op=audio`).
 */
export async function resolveMusicmuAudioStreamUrl(videoId: string): Promise<string | null> {
  const candidates = await resolveAudioStreamCandidates(videoId);
  return candidates[0] ?? null;
}

const streamPrefetchCache = new Map<string, Promise<string[] | null>>();

/**
 * Resolves and caches audio stream candidates for a videoId in the background so
 * that the next track transition starts instantly without a fresh network round-trip.
 * Failures are swallowed — on-demand resolution will retry later.
 */
export function prefetchAudioStream(videoId: string): void {
  if (!videoId) return;
  if (streamPrefetchCache.has(videoId)) return;
  const p = resolveAudioStreamCandidates(videoId)
    .then((urls) => (urls.length > 0 ? urls : null))
    .catch(() => null)
    .finally(() => {
      // Drop the entry after resolution so a later request can retry if it failed
      streamPrefetchCache.delete(videoId);
    });
  streamPrefetchCache.set(videoId, p);
}

/**
 * Returns a prefetched candidate list if available, otherwise resolves on demand.
 */
export async function getPrefetchedOrResolveAudioStream(
  videoId: string
): Promise<string[]> {
  const cached = streamPrefetchCache.get(videoId);
  if (cached) {
    const urls = await cached;
    if (urls && urls.length > 0) return urls;
  }
  return resolveAudioStreamCandidates(videoId);
}
