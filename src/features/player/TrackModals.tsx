import React, { useState } from 'react';
import {
  Check,
  ExternalLink,
  Heart,
  ListEnd,
  ListMusic,
  ListStart,
  Play,
  Plus,
  Radio,
  User,
  X,
} from 'lucide-react';
import { catalogRepository } from '../../data/repositories/catalogRepository';
import { libraryActions, useLibraryStore } from '../../store/libraryStore';
import { navigationActions, useNavigationStore } from '../../store/navigationStore';
import { playerActions } from '../../store/playerStore';
import { ArtworkImage } from '../../components/ArtworkImage';

export const TrackActionSheet: React.FC = () => {
  const track = useNavigationStore((s) => s.actionSheetTrack);
  const isLiked = useLibraryStore((s) =>
    track ? s.likedSongs.some((t) => t.id === track.id) : false
  );

  if (!track) return null;

  const close = () => navigationActions.openTrackActionSheet(null);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Opsi untuk ${track.title}`}
      onClick={close}
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#13131A] border border-white/10 shadow-glass overflow-hidden pb-[env(safe-area-inset-bottom)]"
      >
        {/* Track Header */}
        <div className="flex items-center gap-3.5 p-4 border-b border-white/[0.07]">
          <ArtworkImage
            src={track.thumbnail}
            videoId={track.id}
            alt={track.title}
            quality="low"
            className="w-12 h-12 shrink-0"
            roundedClassName="rounded-xl"
          />
          <div className="flex-1 min-w-0">
            <h3 className="text-sm font-bold text-white truncate">{track.title}</h3>
            <p className="text-xs text-zinc-400 truncate">{track.artist}</p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Tutup menu opsi"
            className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Actions */}
        <div className="p-2 space-y-0.5">
          <SheetButton
            icon={<Play className="w-4 h-4 text-crimson-400" />}
            label="Putar Sekarang"
            onClick={() => {
              close();
              void playerActions.playTrack(track);
            }}
          />
          <SheetButton
            icon={<ListStart className="w-4 h-4 text-zinc-300" />}
            label="Putar Berikutnya"
            onClick={() => {
              close();
              playerActions.playNextInQueue(track);
            }}
          />
          <SheetButton
            icon={<ListEnd className="w-4 h-4 text-zinc-300" />}
            label="Tambahkan ke Antrean"
            onClick={() => {
              close();
              playerActions.addToQueue(track);
            }}
          />
          <SheetButton
            icon={
              <Heart
                className={`w-4 h-4 ${
                  isLiked ? 'text-crimson-500 fill-crimson-500' : 'text-zinc-300'
                }`}
              />
            }
            label={isLiked ? 'Hapus dari Lagu Disukai' : 'Simpan ke Lagu Disukai'}
            onClick={() => {
              const liked = libraryActions.toggleLike(track);
              close();
              navigationActions.showToast(
                liked ? 'Disimpan ke Lagu Disukai' : 'Dihapus dari Lagu Disukai'
              );
            }}
          />
          <SheetButton
            icon={<ListMusic className="w-4 h-4 text-zinc-300" />}
            label="Tambahkan ke Playlist..."
            onClick={() => {
              navigationActions.openPlaylistPicker(track);
            }}
          />
          <SheetButton
            icon={<Radio className="w-4 h-4 text-crimson-400" />}
            label="Mulai Radio Lagu Ini"
            onClick={async () => {
              close();
              navigationActions.showToast('Memuat Radio Lagu...');
              const radio = await catalogRepository.getRadioQueue(track.id);
              void playerActions.playCollection(radio.length > 0 ? radio : [track], false);
            }}
          />
          <SheetButton
            icon={<User className="w-4 h-4 text-zinc-300" />}
            label={`Lihat Artis (${track.artist})`}
            onClick={() => {
              close();
              navigationActions.setFullPlayerOpen(false);
              if (track.artistBrowseId) {
                navigationActions.openArtist(
                  track.artistBrowseId,
                  track.artist,
                  track.thumbnail
                );
              } else {
                navigationActions.openSearchWithQuery(track.artist);
              }
            }}
          />
          <a
            href={`https://www.youtube.com/watch?v=${encodeURIComponent(track.id)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={close}
            className="flex items-center gap-3.5 w-full px-4 py-3 rounded-xl hover:bg-white/[0.06] text-sm font-medium text-zinc-200 transition-colors"
          >
            <ExternalLink className="w-4 h-4 text-zinc-400" />
            Buka di YouTube Resmi
          </a>
        </div>
      </div>
    </div>
  );
};

const SheetButton: React.FC<{
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}> = ({ icon, label, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="flex items-center gap-3.5 w-full px-4 py-3 rounded-xl hover:bg-white/[0.06] active:bg-white/[0.1] text-sm font-medium text-zinc-200 text-left transition-colors"
  >
    {icon}
    <span>{label}</span>
  </button>
);

export const PlaylistPickerModal: React.FC = () => {
  const track = useNavigationStore((s) => s.playlistPickerTrack);
  const playlists = useLibraryStore((s) => s.userPlaylists);
  const [newName, setNewName] = useState('');

  if (!track) return null;

  const close = () => {
    setNewName('');
    navigationActions.openPlaylistPicker(null);
  };

  const handleQuickCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const created = libraryActions.createPlaylist(newName, '', [track]);
    close();
    navigationActions.showToast(`Ditambahkan ke playlist baru "${created.name}"`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pilih Playlist"
      onClick={close}
      className="fixed inset-0 z-[75] bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#13131A] border border-white/10 shadow-glass overflow-hidden flex flex-col max-h-[80vh]"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.07]">
          <div>
            <h3 className="text-base font-bold text-white">Simpan ke Playlist</h3>
            <p className="text-xs text-zinc-400 truncate max-w-[260px]">{track.title}</p>
          </div>
          <button
            type="button"
            onClick={close}
            className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleQuickCreate} className="p-4 border-b border-white/[0.06] flex gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Buat playlist baru..."
            className="flex-1 px-3.5 py-2 rounded-xl bg-obsidian-900 border border-white/10 focus:border-crimson-500 focus:outline-none text-xs text-white"
          />
          <button
            type="submit"
            disabled={!newName.trim()}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-crimson-600 disabled:opacity-40 text-xs font-semibold text-white"
          >
            <Plus className="w-3.5 h-3.5" />
            Buat
          </button>
        </form>

        <div className="flex-1 overflow-y-auto p-3 space-y-1">
          {playlists.length === 0 ? (
            <p className="text-xs text-zinc-500 text-center py-6">
              Belum ada playlist. Ketik nama di atas untuk membuat dan langsung menyimpan lagu ini.
            </p>
          ) : (
            playlists.map((pl) => {
              const alreadyInside = pl.tracks.some((t) => t.id === track.id);
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => {
                    if (alreadyInside) {
                      libraryActions.removeTrackFromPlaylist(pl.id, track.id);
                      navigationActions.showToast(`Dihapus dari "${pl.name}"`);
                    } else {
                      libraryActions.addTrackToPlaylist(pl.id, track);
                      navigationActions.showToast(`Ditambahkan ke "${pl.name}"`);
                    }
                    close();
                  }}
                  className="flex items-center justify-between w-full p-2.5 rounded-xl hover:bg-white/[0.06] text-left transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      style={{ backgroundColor: pl.coverAccent }}
                      className="w-10 h-10 rounded-lg flex items-center justify-center text-white shrink-0"
                    >
                      <ListMusic className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
                      <p className="text-xs text-zinc-400">{pl.tracks.length} lagu</p>
                    </div>
                  </div>
                  {alreadyInside && <Check className="w-4 h-4 text-crimson-400 shrink-0" />}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
