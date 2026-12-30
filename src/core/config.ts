/**
 * Build-time feature flags.
 *
 * `ENABLE_SPOTIFY_IMPORT` controls whether the Spotify import source is
 * available. It defaults to true (full app), but the standalone web build is
 * produced with `VITE_ENABLE_SPOTIFY=false` to ship a single-file web version
 * that does not require Spotify OAuth / a registered redirect URI (which only
 * works reliably in the native Android app).
 */
export const ENABLE_SPOTIFY_IMPORT: boolean =
  import.meta.env.VITE_ENABLE_SPOTIFY !== 'false';

export const APP_VERSION = '1.0.0';
