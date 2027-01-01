import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArchiveRestore,
  DownloadCloud,
  Loader2,
  Music2,
  Upload,
  X,
} from 'lucide-react';
import type { ImportedPlaylist, ImportSourceKind } from '../../data/import/types';
import { ENABLE_SPOTIFY_IMPORT } from '../../core/config';
import { localBackupSource } from '../../data/import/sources/localBackup';
import { youtubeMusicSource } from '../../data/import/sources/youtubeMusic';
import { buildImportPreview } from '../../data/import/orchestrator';
import { useImportStore, importActions } from '../../store/importStore';
import { useLibraryStore } from '../../store/libraryStore';
import { navigationActions } from '../../store/navigationStore';
import { ImportPreviewModal } from './ImportPreviewModal';

interface SourceCardProps {
  source: ImportSourceKind;
  title: string;
  description: string;
  icon: React.ReactNode;
  accent: string;
  disabled?: boolean;
  onClick: () => void;
  busy?: boolean;
}

const SourceCard: React.FC<SourceCardProps> = ({
  title,
  description,
  icon,
  accent,
  disabled,
  onClick,
  busy,
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className="group relative text-left p-5 rounded-2xl bg-obsidian-800/70 hover:bg-obsidian-700/70 border border-white/[0.07] hover:border-white/20 transition-all overflow-hidden disabled:opacity-50 disabled:cursor-not-allowed"
  >
    <div
      className={`absolute -top-8 -right-8 w-28 h-28 rounded-full blur-2xl opacity-20 ${accent}`}
      aria-hidden
    />
    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center mb-3 ${accent}`}>
      {icon}
    </div>
    <h3 className="text-base font-bold text-white">{title}</h3>
    <p className="text-xs text-zinc-400 mt-1 leading-relaxed">{description}</p>
    {busy && (
      <div className="mt-3 flex items-center gap-1.5 text-xs text-crimson-400">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        Memuat…
      </div>
    )}
  </button>
);

export const ImportPage: React.FC = () => {
  const preview = useImportStore((s) => s.preview);
  const currentPlaylist = useImportStore((s) => s.currentPlaylist);
  const isBusy = useImportStore((s) => s.isBusy);
  const error = useImportStore((s) => s.error);

  const [spotifyClientId, setClientId] = useState('');
  const [spotifyConnected, setSpotifyConnected] = useState(false);
  const [spotifyPlaylists, setSpotifyPlaylists] = useState<ImportedPlaylist[]>([]);
  const [spotifyUrl, setSpotifyUrl] = useState('');
  const [spotifyOpen, setSpotifyOpen] = useState(false);
  const [ytUrl, setYtUrl] = useState('');
  const [localDragging, setLocalDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const likedSongs = useLibraryStore((s) => s.likedSongs);
  const userPlaylists = useLibraryStore((s) => s.userPlaylists);

  // Listen for the Spotify OAuth redirect callback (native deep-link / browser return).
  // Spotify is loaded dynamically so it is fully excluded from builds where
  // ENABLE_SPOTIFY_IMPORT is false (the standalone web version).
  useEffect(() => {
    if (!ENABLE_SPOTIFY_IMPORT) return;
    let mounted = true;
    void (async () => {
      try {
        const spotify = await import('../../data/import/sources/spotify');
        if (!mounted) return;
        setClientId(spotify.getSpotifyClientId());
        setSpotifyConnected(spotify.isSpotifyConnected());
      } catch {
        // ignore init errors
      }
    })();
    const onCallback = async (e: Event) => {
      const detail = (e as CustomEvent<{ url: string }>).detail;
      if (!detail?.url) return;
      try {
        const spotify = await import('../../data/import/sources/spotify');
        await spotify.handleSpotifyCallback(detail.url);
        setSpotifyConnected(true);
        navigationActions.showToast('Spotify terhubung');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'OAuth Spotify gagal';
        importActions.setError(msg);
        navigationActions.showToast(msg);
      }
    };
    window.addEventListener('spotify-oauth-callback', onCallback);
    return () => {
      mounted = false;
      window.removeEventListener('spotify-oauth-callback', onCallback);
    };
  }, []);

  const runPreview = useCallback(
    async (playlist: ImportedPlaylist, source: ImportSourceKind) => {
      importActions.setBusy(true);
      importActions.setError(null);
      importActions.setProgress({ phase: 'matching', message: 'Menyesuaikan lagu…', percent: 40 });
      try {
        const result = await buildImportPreview(playlist, {
          likedSongs,
          userPlaylists,
          searchCatalog: source !== 'local_backup',
        });
        importActions.setCurrentPlaylist(playlist);
        importActions.setPreview(result);
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Gagal membangun pratinjau';
        importActions.setError(msg);
        importActions.setProgress({ phase: 'error', message: msg, percent: 100 });
      } finally {
        importActions.setBusy(false);
      }
    },
    [likedSongs, userPlaylists]
  );

  // --- Local Backup ---
  const handleLocalFile = useCallback(
    (file: File) => {
      setLocalError(null);
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || '');
        const parsed = localBackupSource.importPlaylistFromJson(text);
        if (!parsed.ok) {
          setLocalError(parsed.error);
          importActions.setError(parsed.error);
          return;
        }
        void runPreview(parsed.playlist, 'local_backup');
      };
      reader.onerror = () => setLocalError('Gagal membaca file');
      reader.readAsText(file);
    },
    [runPreview]
  );

  const onLocalDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setLocalDragging(false);
      const file = e.dataTransfer.files?.[0];
      if (file) handleLocalFile(file);
    },
    [handleLocalFile]
  );

  // --- Spotify (dynamically loaded; excluded from web build when disabled) ---
  const handleSpotifyConnect = useCallback(async () => {
    if (!ENABLE_SPOTIFY_IMPORT) return;
    const spotify = await import('../../data/import/sources/spotify');
    spotify.setSpotifyClientId(spotifyClientId);
    try {
      await spotify.startSpotifyOAuth();
      navigationActions.showToast('Buka Spotify untuk otorisasi');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Gagal memulai OAuth Spotify';
      importActions.setError(msg);
      navigationActions.showToast(msg);
    }
  }, [spotifyClientId]);

  const handleSpotifyLoadPlaylists = useCallback(async () => {
    if (!ENABLE_SPOTIFY_IMPORT) return;
    const spotify = await import('../../data/import/sources/spotify');
    if (!spotify.isSpotifyConnected()) {
      importActions.setError('Spotify belum terhubung');
      return;
    }
    try {
      const list = await spotify.spotifySource.listPlaylists();
      setSpotifyPlaylists(list);
      importActions.setAvailablePlaylists(list);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Gagal memuat playlist Spotify';
      importActions.setError(msg);
    }
  }, []);

  const handleSpotifyPlaylist = useCallback(
    async (pl: ImportedPlaylist) => {
      if (!ENABLE_SPOTIFY_IMPORT) return;
      const spotify = await import('../../data/import/sources/spotify');
      try {
        const full = await spotify.spotifySource.fetchPlaylist(pl.id);
        await runPreview(full, 'spotify');
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Gagal mengambil playlist Spotify';
        importActions.setError(msg);
      }
    },
    [runPreview]
  );

  const handleSpotifyUrlImport = useCallback(
    async (ref: string) => {
      if (!ENABLE_SPOTIFY_IMPORT) return;
      if (!ref.trim()) {
        importActions.setError('Masukkan URL atau ID playlist Spotify');
        return;
      }
      const spotify = await import('../../data/import/sources/spotify');
      try {
        const full = await spotify.spotifySource.fetchPlaylist(ref);
        await runPreview(full, 'spotify');
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Gagal mengambil playlist Spotify';
        importActions.setError(msg);
      }
    },
    [runPreview]
  );

  // --- YouTube Music ---
  const handleYtImport = useCallback(async () => {
    if (!ytUrl.trim()) {
      importActions.setError('Masukkan URL playlist YouTube Music');
      return;
    }
    try {
      const playlist = await youtubeMusicSource.fetchPlaylist(ytUrl.trim());
      await runPreview(playlist, 'youtube_music');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Gagal mengambil playlist YouTube Music';
      importActions.setError(msg);
    }
  }, [ytUrl, runPreview]);

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <header className="sticky top-0 z-30 -mx-4 px-4 pt-3 pb-3 bg-[#070709]/90 backdrop-blur-xl border-b border-white/[0.05]">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-widest text-crimson-400 font-semibold">
              Ekspansi Pustaka
            </p>
            <h1 className="text-xl font-bold text-white">Impor Playlist</h1>
          </div>
          <button
            type="button"
            onClick={() => navigationActions.popSubView()}
            className="p-2 rounded-full bg-obsidian-800 hover:bg-obsidian-700 text-zinc-300"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Source cards */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <SourceCard
          source="local_backup"
          title="Backup Lokal"
          description="Impor playlist dari file JSON atau backup Zen-Music sebelumnya."
          icon={<ArchiveRestore className="w-6 h-6 text-white" />}
          accent="bg-gradient-to-br from-emerald-500 to-emerald-800"
          onClick={() => fileInputRef.current?.click()}
        />
        {ENABLE_SPOTIFY_IMPORT && (
          <SourceCard
            source="spotify"
            title="Spotify"
            description="Impor playlist publik via Spotify Web API (OAuth). Hanya metadata, tanpa audio."
            icon={<Music2 className="w-6 h-6 text-white" />}
            accent="bg-gradient-to-br from-emerald-400 to-green-700"
            disabled={!spotifyConnected && !spotifyOpen}
            onClick={() => setSpotifyOpen((v) => !v)}
          />
        )}
        <SourceCard
          source="youtube_music"
          title="YouTube Music"
          description="Impor playlist via URL menggunakan katalog YouTube Music Zen-Music."
          icon={<DownloadCloud className="w-6 h-6 text-white" />}
          accent="bg-gradient-to-br from-crimson-500 to-crimson-800"
          onClick={() => {}}
        />
      </section>

      {/* Local Backup dropzone */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setLocalDragging(true);
        }}
        onDragLeave={() => setLocalDragging(false)}
        onDrop={onLocalDrop}
        className={`rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
          localDragging
            ? 'border-crimson-500 bg-crimson-500/5'
            : 'border-white/[0.1] bg-obsidian-800/40'
        }`}
      >
        <Upload className={`w-8 h-8 mx-auto mb-3 ${localDragging ? 'text-crimson-400' : 'text-zinc-500'}`} />
        <p className="text-sm font-semibold text-white">
          {localDragging ? 'Letakkan file JSON di sini' : 'Drag & drop file backup atau klik untuk memilih'}
        </p>
        <p className="text-xs text-zinc-400 mt-1">Format: backup playlist / backup pustaka Zen-Music (.json)</p>
        {localError && <p className="text-xs text-red-300 mt-2">{localError}</p>}
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleLocalFile(file);
            e.target.value = '';
          }}
        />
      </section>

      {/* Spotify panel */}
      {ENABLE_SPOTIFY_IMPORT && spotifyOpen && (
        <section className="rounded-2xl bg-obsidian-800/50 border border-white/[0.07] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Spotify</h3>
            {spotifyConnected && (
              <button
                type="button"
                onClick={() => {
                  if (!ENABLE_SPOTIFY_IMPORT) return;
                  void import('../../data/import/sources/spotify').then((m) => m.clearSpotifyTokens());
                  setSpotifyConnected(false);
                  setSpotifyPlaylists([]);
                  navigationActions.showToast('Spotify diputus');
                }}
                className="text-xs text-zinc-400 hover:text-red-300"
              >
                Putuskan
              </button>
            )}
          </div>
          <div>
            <label className="text-xs text-zinc-400 block mb-1">Client ID Spotify</label>
            <input
              value={spotifyClientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder="xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
              className="w-full px-3.5 py-2.5 rounded-xl bg-obsidian-900 text-sm text-white placeholder-zinc-500 outline-none border border-white/[0.07] focus:border-emerald-500 font-mono"
            />
            <p className="text-[11px] text-zinc-500 mt-1">
              Buat Client ID di dashboard developer Spotify. Tidak disimpan di server.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!spotifyConnected ? (
              <button
                type="button"
                onClick={() => void handleSpotifyConnect()}
                disabled={!spotifyClientId.trim()}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold disabled:opacity-50"
              >
                Sambungkan Spotify
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSpotifyLoadPlaylists()}
                className="px-4 py-2.5 rounded-xl bg-obsidian-700 hover:bg-obsidian-600 text-white text-sm font-semibold"
              >
                Muat playlist saya
              </button>
            )}
          </div>
          {spotifyPlaylists.length > 0 && (
            <ul className="space-y-1.5 max-h-64 overflow-y-auto">
              {spotifyPlaylists.map((pl) => (
                <li key={pl.id}>
                  <button
                    type="button"
                    onClick={() => void handleSpotifyPlaylist(pl)}
                    className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-obsidian-700 text-left transition-colors"
                  >
                    <div className="w-10 h-10 rounded-lg bg-emerald-800/40 flex items-center justify-center shrink-0">
                      <Music2 className="w-5 h-5 text-emerald-300" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-white truncate">{pl.name}</p>
                      <p className="text-xs text-zinc-400 truncate">
                        {pl.meta?.owner ? `${pl.meta.owner}` : 'Playlist Spotify'}
                      </p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="pt-1 border-t border-white/[0.07]">
            <label className="text-xs text-zinc-400 block mb-1">
              URL / ID playlist publik
            </label>
            <div className="flex gap-2">
              <input
                value={spotifyUrl}
                onChange={(e) => setSpotifyUrl(e.target.value)}
                placeholder="https://open.spotify.com/playlist/…"
                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-obsidian-900 text-sm text-white placeholder-zinc-500 outline-none border border-white/[0.07] focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() => void handleSpotifyUrlImport(spotifyUrl)}
                disabled={!spotifyConnected || !spotifyUrl.trim()}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold disabled:opacity-50 whitespace-nowrap"
              >
                Impor
              </button>
            </div>
            <p className="text-[11px] text-zinc-500 mt-1">
              Playlist publik (milik siapa pun) atau milik akun terhubung. Butuh koneksi Spotify.
            </p>
          </div>
        </section>
      )}

      {/* YouTube Music panel */}
      <section className="rounded-2xl bg-obsidian-800/50 border border-white/[0.07] p-5 space-y-3">
        <h3 className="text-sm font-bold text-white">YouTube Music</h3>
        <div className="flex gap-2">
          <input
            value={ytUrl}
            onChange={(e) => setYtUrl(e.target.value)}
            placeholder="https://music.youtube.com/playlist?list=…"
            className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-obsidian-900 text-sm text-white placeholder-zinc-500 outline-none border border-white/[0.07] focus:border-crimson-500"
          />
          <button
            type="button"
            onClick={() => void handleYtImport()}
            disabled={isBusy || !ytUrl.trim()}
            className="px-4 py-2.5 rounded-xl bg-crimson-600 hover:bg-crimson-500 text-white text-sm font-semibold disabled:opacity-50 whitespace-nowrap"
          >
            Impor
          </button>
        </div>
        <p className="text-[11px] text-zinc-500">
          Playlist publik atau playlist yang Anda miliki aksesnya. Metadata lagu diambil via katalog Zen-Music.
        </p>
      </section>

      {/* Preview modal */}
      {preview && currentPlaylist && (
        <ImportPreviewModal preview={preview} onClose={() => importActions.reset()} />
      )}
    </div>
  );
};
