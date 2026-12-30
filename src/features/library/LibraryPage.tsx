import React, { useState } from 'react';
import {
  Bookmark,
  ChevronRight,
  Clock,
  DownloadCloud,
  Heart,
  ListMusic,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { libraryActions, useLibraryStore } from '../../store/libraryStore';
import { downloadActions, initDownloadEventListener, useDownloadStore } from '../../store/downloadStore';
import { navigationActions } from '../../store/navigationStore';
import { ArtworkImage } from '../../components/ArtworkImage';
import { TrackRow } from '../../components/TrackRow';
import { EmptyState } from '../../components/StateFeedback';
import { formatBytes, formatRelativeTime } from '../../core/formatters';
import { ENABLE_SPOTIFY_IMPORT } from '../../core/config';

type LibraryTab = 'all' | 'playlists' | 'saved' | 'recent' | 'downloaded';

export const LibraryPage: React.FC = () => {
  const [tab, setTab] = useState<LibraryTab>('all');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');

  const likedSongs = useLibraryStore((s) => s.likedSongs);
  const recentTracks = useLibraryStore((s) => s.recentTracks);
  const userPlaylists = useLibraryStore((s) => s.userPlaylists);
  const savedCollections = useLibraryStore((s) => s.savedCollections);
  const downloadedTracks = useDownloadStore((s) => s.downloadedTracks);
  const totalDownloadSize = useDownloadStore((s) => s.totalSizeBytes);

  React.useEffect(() => {
    initDownloadEventListener();
    void downloadActions.refreshDownloadedTracks();
  }, []);

  const handleCreatePlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const pl = libraryActions.createPlaylist(newName, newDesc);
    setNewName('');
    setNewDesc('');
    setShowCreateModal(false);
    navigationActions.showToast(`Playlist "${pl.name}" dibuat`);
    navigationActions.openUserPlaylist(pl.id);
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Header */}
      <header className="sticky top-0 z-30 -mx-4 px-4 pt-3 pb-3 bg-[#070709]/90 backdrop-blur-xl border-b border-white/[0.05]">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-widest text-crimson-400 font-semibold">
              Koleksi Pribadi
            </p>
            <h1 className="text-xl font-bold text-white">Pustaka Musik</h1>
          </div>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-crimson-600 hover:bg-crimson-500 text-xs font-semibold text-white shadow-crimson transition-colors"
          >
            <Plus className="w-4 h-4" />
            Playlist Baru
          </button>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-3">
          {(
            [
              ['all', 'Semua'],
              ['playlists', 'Playlist Saya'],
              ['saved', 'Tersimpan'],
              ['recent', 'Baru Diputar'],
              ['downloaded', 'Unduhan'],
            ] as Array<[LibraryTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                tab === id
                  ? 'bg-crimson-600 text-white shadow-crimson'
                  : 'bg-obsidian-800 text-zinc-300 hover:bg-obsidian-700 border border-white/[0.06]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {/* Pinned Smart Collections */}
      {tab === 'all' && (
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => navigationActions.pushSubView({ type: 'liked_songs' })}
            className="flex items-center gap-4 p-4 rounded-2xl bg-gradient-to-br from-crimson-900/50 via-obsidian-800 to-obsidian-800 border border-crimson-500/25 hover:border-crimson-500/45 transition-all text-left"
          >
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-crimson-500 to-crimson-800 flex items-center justify-center text-white shadow-crimson shrink-0">
              <Heart className="w-6 h-6 fill-white" />
            </div>
            <div className="flex-1 min-w-0">
              <h2 className="text-base font-bold text-white">Lagu Disukai</h2>
              <p className="text-xs text-zinc-300 mt-0.5">{likedSongs.length} lagu favorit</p>
            </div>
            <ChevronRight className="w-5 h-5 text-zinc-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => navigationActions.pushSubView({ type: 'recently_played' })}
            className="flex items-center gap-4 p-4 rounded-2xl bg-obsidian-800/85 border border-white/[0.07] hover:border-white/15 transition-all text-left"
          >
            <div className="w-14 h-14 rounded-2xl bg-obsidian-700 border border-white/10 flex items-center justify-center text-crimson-400 shrink-0">
              <Clock className="w-6 h-6" />
            </div>
            <div className="flex-1 min-w-0">
              <h2 className="text-base font-bold text-white">Baru Diputar</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                {recentTracks.length} riwayat pemutaran
              </p>
            </div>
            <ChevronRight className="w-5 h-5 text-zinc-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => navigationActions.openImport()}
            className="flex items-center gap-4 p-4 rounded-2xl bg-gradient-to-br from-emerald-900/40 via-obsidian-800 to-obsidian-800 border border-emerald-500/25 hover:border-emerald-500/45 transition-all text-left"
          >
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-800 flex items-center justify-center text-white shadow-emerald-600 shrink-0">
              <Upload className="w-6 h-6" />
            </div>
            <div className="flex-1 min-w-0">
              <h2 className="text-base font-bold text-white">Impor Playlist</h2>
              <p className="text-xs text-zinc-300 mt-0.5">
                {ENABLE_SPOTIFY_IMPORT ? "Dari Backup Lokal, Spotify, atau YouTube Music" : "Dari Backup Lokal dan YouTube Music"}
              </p>
            </div>
            <ChevronRight className="w-5 h-5 text-zinc-400 shrink-0" />
          </button>
        </section>
      )}

      {/* Custom User Playlists */}
      {(tab === 'all' || tab === 'playlists') && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">Playlist Saya</h2>
            <span className="text-xs text-zinc-500">{userPlaylists.length} playlist</span>
          </div>

          {userPlaylists.length === 0 ? (
            <EmptyState
              icon={<ListMusic className="w-6 h-6" />}
              title="Belum Ada Playlist Pribadi"
              description="Buat playlist sesuai suasana hatimu dan kumpulkan lagu favorit dari YouTube Music."
              actionLabel="Buat Playlist Pertama"
              onAction={() => setShowCreateModal(true)}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {userPlaylists.map((pl) => (
                <div
                  key={pl.id}
                  onClick={() => navigationActions.openUserPlaylist(pl.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') navigationActions.openUserPlaylist(pl.id);
                  }}
                  className="group flex items-center gap-3.5 p-3 rounded-2xl bg-obsidian-800/70 hover:bg-obsidian-700/80 border border-white/[0.06] cursor-pointer transition-colors"
                >
                  {pl.tracks[0] ? (
                    <ArtworkImage
                      src={pl.tracks[0].thumbnail}
                      videoId={pl.tracks[0].id}
                      alt={pl.name}
                      quality="low"
                      className="w-14 h-14 shrink-0"
                      roundedClassName="rounded-xl"
                    />
                  ) : (
                    <div
                      style={{ backgroundColor: pl.coverAccent }}
                      className="w-14 h-14 rounded-xl flex items-center justify-center text-white shrink-0"
                    >
                      <ListMusic className="w-6 h-6" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-bold text-white truncate">{pl.name}</h3>
                    <p className="text-xs text-zinc-400 truncate mt-0.5">
                      {pl.tracks.length} lagu
                      {pl.description ? ` • ${pl.description}` : ''}
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-zinc-500 group-hover:text-zinc-200 shrink-0" />
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Saved Remote Collections */}
      {(tab === 'all' || tab === 'saved') && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">Koleksi YouTube Tersimpan</h2>
            <span className="text-xs text-zinc-500">{savedCollections.length} item</span>
          </div>
          {savedCollections.length === 0 ? (
            <EmptyState
              icon={<Bookmark className="w-6 h-6" />}
              title="Belum Ada Koleksi Tersimpan"
              description="Simpan playlist, album, atau artis dari Beranda maupun Pencarian agar mudah diakses kembali."
              actionLabel="Jelajahi Beranda"
              onAction={() => navigationActions.setTab('home')}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {savedCollections.map((col) => (
                <div
                  key={col.browseId}
                  onClick={() =>
                    col.kind === 'artist'
                      ? navigationActions.openArtist(col.browseId, col.title, col.thumbnail)
                      : navigationActions.openRemotePlaylist(col.browseId, col.title, col.thumbnail)
                  }
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      if (col.kind === 'artist') {
                        navigationActions.openArtist(col.browseId, col.title, col.thumbnail);
                      } else {
                        navigationActions.openRemotePlaylist(
                          col.browseId,
                          col.title,
                          col.thumbnail
                        );
                      }
                    }
                  }}
                  className="flex items-center gap-3.5 p-3 rounded-2xl bg-obsidian-800/70 hover:bg-obsidian-700/80 border border-white/[0.06] cursor-pointer transition-colors"
                >
                  <ArtworkImage
                    src={col.thumbnail}
                    alt={col.title}
                    quality="low"
                    className="w-14 h-14 shrink-0"
                    roundedClassName={col.kind === 'artist' ? 'rounded-full' : 'rounded-xl'}
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-crimson-400">
                      {col.kind === 'artist' ? 'Artis' : col.kind === 'album' ? 'Album' : 'Playlist'}
                    </p>
                    <h3 className="text-sm font-bold text-white truncate">{col.title}</h3>
                    <p className="text-xs text-zinc-400 truncate">{col.subtitle}</p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      libraryActions.toggleSaveCollection(col);
                      navigationActions.showToast('Dihapus dari koleksi tersimpan');
                    }}
                    aria-label="Hapus dari koleksi tersimpan"
                    className="p-2 rounded-full text-zinc-500 hover:text-crimson-400"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Recent Tracks Preview */}
      {(tab === 'all' || tab === 'recent') && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">Baru Saja Diputar</h2>
            {recentTracks.length > 0 && (
              <button
                type="button"
                onClick={() => libraryActions.clearRecentlyPlayed()}
                className="text-xs font-medium text-zinc-400 hover:text-crimson-400"
              >
                Bersihkan
              </button>
            )}
          </div>
          {recentTracks.length === 0 ? (
            <EmptyState
              icon={<Clock className="w-6 h-6" />}
              title="Belum Ada Riwayat Pemutaran"
              description="Lagu yang kamu putar akan muncul secara otomatis di sini."
            />
          ) : (
            <div className="space-y-1 rounded-2xl bg-obsidian-800/45 border border-white/[0.05] p-1.5 sm:p-2">
              {recentTracks
                .slice(0, tab === 'recent' ? 50 : 6)
                .map((entry, idx) => (
                  <TrackRow
                    key={`recent-${entry.track.id}`}
                    track={entry.track}
                    contextQueue={recentTracks.map((r) => r.track)}
                    index={idx}
                    subtitleExtra={`${formatRelativeTime(entry.playedAt)} • ${entry.playCount}x`}
                  />
                ))}
            </div>
          )}
        </section>
      )}

      {/* Downloaded / Offline Tracks */}
      {(tab === 'all' || tab === 'downloaded') && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">Lagu Offline</h2>
            <span className="text-xs text-zinc-500">
              {downloadedTracks.length} lagu • {formatBytes(totalDownloadSize)}
            </span>
          </div>
          {downloadedTracks.length === 0 ? (
            <EmptyState
              icon={<DownloadCloud className="w-6 h-6" />}
              title="Belum Ada Lagu Offline"
              description="Download lagu dari daftar lagu agar dapat diputar kapan saja, bahkan tanpa koneksi internet."
              actionLabel="Cari Lagu"
              onAction={() => navigationActions.setTab('search')}
            />
          ) : (
            <div className="space-y-1 rounded-2xl bg-obsidian-800/45 border border-white/[0.05] p-1.5 sm:p-2">
              {downloadedTracks.map((track, idx) => (
                <TrackRow
                  key={`downloaded-${track.videoId}`}
                  track={{
                    id: track.videoId,
                    title: track.title,
                    artist: track.artist,
                    duration: track.durationSec,
                    thumbnail: track.artwork,
                  }}
                  contextQueue={downloadedTracks.map((t) => ({
                    id: t.videoId,
                    title: t.title,
                    artist: t.artist,
                    duration: t.durationSec,
                    thumbnail: t.artwork,
                  }))}
                  index={idx}
                  subtitleExtra="Offline"
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Create Playlist Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setShowCreateModal(false)}
        >
          <form
            onSubmit={handleCreatePlaylist}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-obsidian-800 border border-white/10 p-6 shadow-glass space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">Buat Playlist Baru</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Nama Playlist
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  maxLength={60}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Contoh: Fokus Malam, Perjalanan Pagi..."
                  className="w-full px-4 py-2.5 rounded-xl bg-obsidian-900 border border-white/10 focus:border-crimson-500 focus:outline-none text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                  Deskripsi (Opsional)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Catatan singkat tentang playlist ini"
                  className="w-full px-4 py-2.5 rounded-xl bg-obsidian-900 border border-white/10 focus:border-crimson-500 focus:outline-none text-sm text-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 rounded-full text-xs font-semibold text-zinc-300 hover:bg-white/5"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-full bg-crimson-600 hover:bg-crimson-500 text-xs font-semibold text-white shadow-crimson"
              >
                Simpan Playlist
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
