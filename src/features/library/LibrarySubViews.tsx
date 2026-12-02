import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Clock,
  Edit3,
  Heart,
  ListMusic,
  Play,
  Shuffle,
  Trash2,
} from 'lucide-react';
import { formatDuration, formatRelativeTime } from '../../core/formatters';
import { libraryActions, useLibraryStore } from '../../store/libraryStore';
import { navigationActions } from '../../store/navigationStore';
import { playerActions } from '../../store/playerStore';
import { ArtworkImage } from '../../components/ArtworkImage';
import { TrackRow } from '../../components/TrackRow';
import { EmptyState } from '../../components/StateFeedback';

export const LikedSongsView: React.FC = () => {
  const likedSongs = useLibraryStore((s) => s.likedSongs);
  const totalDur = likedSongs.reduce((acc, t) => acc + (t.duration || 0), 0);

  return (
    <div className="space-y-6 pb-8">
      <button
        type="button"
        onClick={() => navigationActions.popSubView()}
        className="inline-flex items-center gap-2 text-sm font-medium text-zinc-300 hover:text-white"
      >
        <ArrowLeft className="w-4 h-4" />
        Kembali
      </button>

      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 p-5 rounded-3xl bg-gradient-to-br from-crimson-900/45 via-obsidian-800 to-obsidian-900 border border-crimson-500/25">
        <div className="w-28 h-28 rounded-2xl bg-gradient-to-br from-crimson-500 to-crimson-900 flex items-center justify-center text-white shadow-crimson shrink-0">
          <Heart className="w-12 h-12 fill-white" />
        </div>
        <div className="flex-1 min-w-0 space-y-2">
          <span className="text-[11px] font-bold uppercase tracking-widest text-crimson-400">
            Koleksi Otomatis
          </span>
          <h1 className="text-2xl font-extrabold text-white">Lagu Disukai</h1>
          <p className="text-xs text-zinc-300">
            {likedSongs.length} lagu
            {totalDur > 0 ? ` • Durasi ${formatDuration(totalDur)}` : ''}
          </p>
          {likedSongs.length > 0 && (
            <div className="flex flex-wrap gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => void playerActions.playCollection(likedSongs, false)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-crimson-600 hover:bg-crimson-500 text-xs font-semibold text-white shadow-crimson"
              >
                <Play className="w-4 h-4 fill-white" />
                Putar Semua
              </button>
              <button
                type="button"
                onClick={() => void playerActions.playCollection(likedSongs, true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white"
              >
                <Shuffle className="w-4 h-4" />
                Acak
              </button>
            </div>
          )}
        </div>
      </div>

      {likedSongs.length === 0 ? (
        <EmptyState
          icon={<Heart className="w-6 h-6" />}
          title="Belum Ada Lagu Disukai"
          description="Ketuk ikon hati pada lagu mana pun untuk menyimpannya ke daftar favoritmu."
          actionLabel="Cari Musik"
          onAction={() => navigationActions.setTab('search')}
        />
      ) : (
        <div className="space-y-1 rounded-2xl bg-obsidian-800/45 border border-white/[0.05] p-1.5 sm:p-2">
          {likedSongs.map((track, idx) => (
            <TrackRow
              key={track.id}
              track={track}
              contextQueue={likedSongs}
              index={idx}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const RecentlyPlayedView: React.FC = () => {
  const recentTracks = useLibraryStore((s) => s.recentTracks);
  const tracksOnly = recentTracks.map((r) => r.track);

  return (
    <div className="space-y-6 pb-8">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigationActions.popSubView()}
          className="inline-flex items-center gap-2 text-sm font-medium text-zinc-300 hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          Kembali
        </button>
        {recentTracks.length > 0 && (
          <button
            type="button"
            onClick={() => {
              libraryActions.clearRecentlyPlayed();
              navigationActions.showToast('Riwayat pemutaran dibersihkan');
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-crimson-400"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Hapus Riwayat
          </button>
        )}
      </div>

      <div className="flex items-center gap-4 p-5 rounded-3xl bg-obsidian-800/80 border border-white/[0.07]">
        <div className="w-16 h-16 rounded-2xl bg-obsidian-700 flex items-center justify-center text-crimson-400 shrink-0">
          <Clock className="w-8 h-8" />
        </div>
        <div className="flex-1">
          <h1 className="text-xl font-bold text-white">Baru Diputar</h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            {recentTracks.length} lagu terakhir yang kamu dengarkan
          </p>
        </div>
        {tracksOnly.length > 0 && (
          <button
            type="button"
            onClick={() => void playerActions.playCollection(tracksOnly, false)}
            className="px-4 py-2 rounded-full bg-crimson-600 hover:bg-crimson-500 text-xs font-semibold text-white shadow-crimson"
          >
            Putar Semua
          </button>
        )}
      </div>

      {recentTracks.length === 0 ? (
        <EmptyState
          icon={<Clock className="w-6 h-6" />}
          title="Riwayat Pemutaran Kosong"
          description="Putar lagu dari Beranda atau Pencarian untuk mulai mencatat riwayat mendengarkan."
        />
      ) : (
        <div className="space-y-1 rounded-2xl bg-obsidian-800/45 border border-white/[0.05] p-1.5 sm:p-2">
          {recentTracks.map((entry, idx) => (
            <TrackRow
              key={entry.track.id}
              track={entry.track}
              contextQueue={tracksOnly}
              index={idx}
              subtitleExtra={`${formatRelativeTime(entry.playedAt)} • ${entry.playCount}x diputar`}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export const UserPlaylistView: React.FC<{ playlistId: string }> = ({ playlistId }) => {
  const playlist = useLibraryStore((s) => s.userPlaylists.find((p) => p.id === playlistId));
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');

  if (!playlist) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigationActions.popSubView()}
          className="inline-flex items-center gap-2 text-sm font-medium text-zinc-300 hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          Kembali
        </button>
        <EmptyState
          icon={<ListMusic className="w-6 h-6" />}
          title="Playlist Tidak Ditemukan"
          description="Playlist ini mungkin telah dihapus."
        />
      </div>
    );
  }

  const startEdit = () => {
    setEditName(playlist.name);
    setEditDesc(playlist.description);
    setEditing(true);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    libraryActions.updatePlaylistMeta(playlist.id, editName, editDesc);
    setEditing(false);
    navigationActions.showToast('Playlist diperbarui');
  };

  const handleDelete = () => {
    libraryActions.deletePlaylist(playlist.id);
    navigationActions.popSubView();
    navigationActions.showToast(`Playlist "${playlist.name}" dihapus`);
  };

  return (
    <div className="space-y-6 pb-8">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigationActions.popSubView()}
          className="inline-flex items-center gap-2 text-sm font-medium text-zinc-300 hover:text-white"
        >
          <ArrowLeft className="w-4 h-4" />
          Kembali ke Pustaka
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={startEdit}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-obsidian-800 hover:bg-obsidian-700 border border-white/10 text-xs text-zinc-200"
          >
            <Edit3 className="w-3.5 h-3.5" />
            Ubah
          </button>
          <button
            type="button"
            onClick={handleDelete}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-crimson-950/50 hover:bg-crimson-900/60 border border-crimson-500/30 text-xs text-crimson-300"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Hapus
          </button>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 p-5 rounded-3xl bg-obsidian-800/80 border border-white/[0.07]">
        {playlist.tracks[0] ? (
          <ArtworkImage
            src={playlist.tracks[0].thumbnail}
            videoId={playlist.tracks[0].id}
            alt={playlist.name}
            quality="high"
            className="w-28 h-28 shrink-0 shadow-xl"
            roundedClassName="rounded-2xl"
          />
        ) : (
          <div
            style={{ backgroundColor: playlist.coverAccent }}
            className="w-28 h-28 rounded-2xl flex items-center justify-center text-white shrink-0"
          >
            <ListMusic className="w-12 h-12" />
          </div>
        )}

        <div className="flex-1 min-w-0 space-y-2">
          <span className="text-[11px] font-bold uppercase tracking-widest text-crimson-400">
            Playlist Pribadi
          </span>
          {editing ? (
            <form onSubmit={handleSaveEdit} className="space-y-2.5 max-w-md">
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl bg-obsidian-900 border border-white/15 text-sm font-bold text-white"
              />
              <input
                type="text"
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                placeholder="Deskripsi playlist"
                className="w-full px-3 py-2 rounded-xl bg-obsidian-900 border border-white/15 text-xs text-zinc-200"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-full bg-crimson-600 text-xs font-semibold text-white"
                >
                  Simpan
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-3 py-1.5 rounded-full bg-white/10 text-xs text-zinc-300"
                >
                  Batal
                </button>
              </div>
            </form>
          ) : (
            <>
              <h1 className="text-2xl font-extrabold text-white truncate">{playlist.name}</h1>
              {playlist.description && (
                <p className="text-sm text-zinc-300">{playlist.description}</p>
              )}
              <p className="text-xs text-zinc-400">{playlist.tracks.length} lagu</p>
            </>
          )}

          {playlist.tracks.length > 0 && !editing && (
            <div className="flex flex-wrap gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => void playerActions.playCollection(playlist.tracks, false)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-crimson-600 hover:bg-crimson-500 text-xs font-semibold text-white shadow-crimson"
              >
                <Play className="w-4 h-4 fill-white" />
                Putar Semua
              </button>
              <button
                type="button"
                onClick={() => void playerActions.playCollection(playlist.tracks, true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white"
              >
                <Shuffle className="w-4 h-4" />
                Acak
              </button>
            </div>
          )}
        </div>
      </div>

      {playlist.tracks.length === 0 ? (
        <EmptyState
          icon={<ListMusic className="w-6 h-6" />}
          title="Playlist Masih Kosong"
          description="Tambahkan lagu dari menu titik tiga (⋮) pada lagu mana pun di Beranda atau Pencarian."
          actionLabel="Cari Lagu"
          onAction={() => navigationActions.setTab('search')}
        />
      ) : (
        <div className="space-y-1 rounded-2xl bg-obsidian-800/45 border border-white/[0.05] p-1.5 sm:p-2">
          {playlist.tracks.map((track, idx) => (
            <TrackRow
              key={track.id}
              track={track}
              contextQueue={playlist.tracks}
              index={idx}
              rightSlot={
                <div className="flex items-center gap-0.5 shrink-0">
                  {idx > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        libraryActions.moveTrackInPlaylist(playlist.id, idx, idx - 1);
                      }}
                      aria-label="Pindahkan ke atas"
                      className="p-1.5 rounded-full text-zinc-500 hover:text-zinc-200"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {idx < playlist.tracks.length - 1 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        libraryActions.moveTrackInPlaylist(playlist.id, idx, idx + 1);
                      }}
                      aria-label="Pindahkan ke bawah"
                      className="p-1.5 rounded-full text-zinc-500 hover:text-zinc-200"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      libraryActions.removeTrackFromPlaylist(playlist.id, track.id);
                      navigationActions.showToast('Lagu dihapus dari playlist');
                    }}
                    aria-label="Hapus dari playlist"
                    className="p-1.5 rounded-full text-zinc-500 hover:text-crimson-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              }
            />
          ))}
        </div>
      )}
    </div>
  );
};
