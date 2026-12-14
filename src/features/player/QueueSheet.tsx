import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  FolderPlus,
  ListMusic,
  Radio,
  Trash2,
  X,
} from 'lucide-react';
import { libraryActions, useLibraryStore } from '../../store/libraryStore';
import { navigationActions, useNavigationStore } from '../../store/navigationStore';
import { playerActions, usePlayerStore } from '../../store/playerStore';
import { ArtworkImage } from '../../components/ArtworkImage';
import { EqualizerBars } from '../../components/EqualizerBars';

export const QueueSheet: React.FC = () => {
  const isOpen = useNavigationStore((s) => s.isQueueSheetOpen);
  const queue = usePlayerStore((s) => s.queue);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const status = usePlayerStore((s) => s.status);
  const autoplayRadio = useLibraryStore((s) => s.settings.autoplayRadio);

  if (!isOpen) return null;

  const isPlaying = status === 'playing' || status === 'loading';
  const currentTrack = queue[queueIndex];

  const handleSaveQueueAsPlaylist = () => {
    if (queue.length === 0) return;
    const pl = libraryActions.createPlaylist(
      `Mix Antrean ${new Date().toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
      })}`,
      'Disimpan dari antrean pemutaran',
      queue
    );
    navigationActions.showToast(`Antrean disimpan ke "${pl.name}"`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Antrean Pemutaran"
      onClick={() => navigationActions.setQueueSheetOpen(false)}
      className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[85vh] rounded-t-3xl sm:rounded-3xl bg-[#111117] border border-white/10 shadow-glass flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.07]">
          <div className="flex items-center gap-2.5">
            <ListMusic className="w-5 h-5 text-crimson-500" />
            <div>
              <h2 className="text-base font-bold text-white">Antrean Pemutaran</h2>
              <p className="text-xs text-zinc-400">{queue.length} lagu dalam daftar</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {queue.length > 0 && (
              <button
                type="button"
                onClick={handleSaveQueueAsPlaylist}
                title="Simpan antrean sebagai playlist"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-zinc-200"
              >
                <FolderPlus className="w-3.5 h-3.5 text-crimson-400" />
                Simpan
              </button>
            )}
            {queue.length > 1 && (
              <button
                type="button"
                onClick={() => playerActions.clearUpcomingQueue()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-zinc-300"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Bersihkan
              </button>
            )}
            <button
              type="button"
              onClick={() => navigationActions.setQueueSheetOpen(false)}
              aria-label="Tutup antrean"
              className="p-2 rounded-full text-zinc-400 hover:text-white hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Autoplay Radio Toggle Banner */}
        <div className="flex items-center justify-between px-5 py-2.5 bg-obsidian-800/70 border-b border-white/[0.05]">
          <div className="flex items-center gap-2 text-xs text-zinc-300">
            <Radio className="w-3.5 h-3.5 text-crimson-400" />
            <span>Autoplay Radio serupa saat antrean habis</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoplayRadio}
            onClick={() => libraryActions.updateSettings({ autoplayRadio: !autoplayRadio })}
            className={`relative w-9 h-5 rounded-full transition-colors ${
              autoplayRadio ? 'bg-crimson-600' : 'bg-obsidian-600'
            }`}
          >
            <span
              className={`block w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                autoplayRadio ? 'translate-x-4' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        {/* Queue List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {currentTrack && (
            <div className="space-y-1.5">
              <p className="px-2 text-[11px] font-bold uppercase tracking-widest text-crimson-400">
                Sedang Diputar
              </p>
              <div className="flex items-center gap-3 p-2.5 rounded-2xl bg-crimson-600/15 border border-crimson-500/30">
                <ArtworkImage
                  src={currentTrack.thumbnail}
                  videoId={currentTrack.id}
                  alt={currentTrack.title}
                  quality="low"
                  className="w-12 h-12 shrink-0"
                  roundedClassName="rounded-xl"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-white truncate">{currentTrack.title}</p>
                  <p className="text-xs text-zinc-300 truncate">{currentTrack.artist}</p>
                </div>
                <EqualizerBars playing={isPlaying} size="md" className="mr-2" />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <p className="px-2 text-[11px] font-bold uppercase tracking-widest text-zinc-400">
              Daftar Antrean
            </p>
            {queue.map((track, idx) => {
              if (idx === queueIndex) return null;
              return (
                <div
                  key={`${track.id}-${idx}`}
                  className="flex items-center gap-3 p-2 rounded-xl hover:bg-white/[0.05] transition-colors"
                >
                  <span className="w-6 text-center text-xs font-mono text-zinc-500 shrink-0">
                    {idx + 1}
                  </span>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => void playerActions.playTrack(track, queue, idx)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void playerActions.playTrack(track, queue, idx);
                    }}
                    className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer"
                  >
                    <ArtworkImage
                      src={track.thumbnail}
                      videoId={track.id}
                      alt={track.title}
                      quality="low"
                      className="w-10 h-10 shrink-0"
                      roundedClassName="rounded-lg"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs sm:text-sm font-semibold text-zinc-100 truncate">
                        {track.title}
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate">{track.artist}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => playerActions.moveQueueItem(idx, idx - 1)}
                        aria-label="Naikkan urutan"
                        className="p-1.5 rounded-full text-zinc-500 hover:text-zinc-200"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {idx < queue.length - 1 && (
                      <button
                        type="button"
                        onClick={() => playerActions.moveQueueItem(idx, idx + 1)}
                        aria-label="Turunkan urutan"
                        className="p-1.5 rounded-full text-zinc-500 hover:text-zinc-200"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => playerActions.removeFromQueue(idx)}
                      aria-label="Hapus dari antrean"
                      className="p-1.5 rounded-full text-zinc-500 hover:text-crimson-400"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
            {queue.length <= 1 && (
              <p className="text-xs text-zinc-500 text-center py-8">
                Belum ada lagu berikutnya di antrean. Tambahkan lagu melalui menu ⋮ pada lagu mana pun.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
