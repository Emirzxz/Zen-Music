import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Disc3,
  Film,
  Heart,
  Languages,
  ListMusic,
  Loader2,
  Mic2,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  PlusCircle,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatDuration } from '../../core/formatters';
import { findActiveLyricIndex } from '../../core/lrcParser';
import { catalogRepository } from '../../data/repositories/catalogRepository';
import { hybridPlayerEngine } from '../../services/player/hybridPlayerEngine';
import { libraryActions, useLibraryStore } from '../../store/libraryStore';
import { navigationActions, useNavigationStore } from '../../store/navigationStore';
import { playerActions, usePlayerStore } from '../../store/playerStore';
import { ArtworkImage } from '../../components/ArtworkImage';
import { EqualizerBars } from '../../components/EqualizerBars';

const InteractiveSeekBar: React.FC = () => {
  const positionSec = usePlayerStore((s) => s.positionSec);
  const durationSec = usePlayerStore((s) => s.durationSec);
  const [draggingValue, setDraggingValue] = useState<number | null>(null);

  const effectiveMax = durationSec > 0 ? durationSec : 100;
  const displayPos = draggingValue !== null ? draggingValue : Math.min(positionSec, effectiveMax);
  const pct = durationSec > 0 ? Math.min(100, Math.max(0, (displayPos / durationSec) * 100)) : 0;

  return (
    <div className="space-y-2">
      <div className="relative flex items-center h-5">
        <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden pointer-events-none">
          <div
            className="h-full bg-gradient-to-r from-crimson-600 to-crimson-400 rounded-full"
            style={{ width: `${pct}%` }}
          />
        </div>
        <input
          type="range"
          min={0}
          max={effectiveMax}
          step={0.5}
          disabled={durationSec <= 0}
          value={displayPos}
          aria-label="Posisi pemutaran lagu"
          onChange={(e) => setDraggingValue(Number(e.target.value))}
          onMouseUp={(e) => {
            const val = Number((e.target as HTMLInputElement).value);
            setDraggingValue(null);
            playerActions.seekTo(val);
          }}
          onTouchEnd={(e) => {
            const val = Number((e.target as HTMLInputElement).value);
            setDraggingValue(null);
            playerActions.seekTo(val);
          }}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
        />
        <div
          className="w-3.5 h-3.5 rounded-full bg-white shadow-md border-2 border-crimson-500 pointer-events-none absolute -ml-1.5 transition-[left] duration-75"
          style={{ left: `${pct}%` }}
        />
      </div>

      <div className="flex items-center justify-between text-xs font-mono tabular-nums text-zinc-400">
        <span>{formatDuration(displayPos)}</span>
        <span>{durationSec > 0 ? formatDuration(durationSec) : '--:--'}</span>
      </div>
    </div>
  );
};

const SyncedLyricsPane: React.FC = () => {
  const lyrics = usePlayerStore((s) => s.lyrics);
  const lyricsLoading = usePlayerStore((s) => s.lyricsLoading);
  const positionSec = usePlayerStore((s) => s.positionSec);

  const [translatedLines, setTranslatedLines] = useState<string[] | null>(null);
  const [translating, setTranslating] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setTranslatedLines(null);
  }, [lyrics]);

  const activeIdx =
    lyrics && lyrics.syncedLines.length > 0
      ? findActiveLyricIndex(lyrics.syncedLines, positionSec)
      : -1;

  useEffect(() => {
    if (activeLineRef.current && containerRef.current) {
      activeLineRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeIdx]);

  const handleTranslate = async () => {
    if (!lyrics) return;
    if (translatedLines) {
      setTranslatedLines(null);
      return;
    }
    setTranslating(true);
    const sourceText =
      lyrics.syncedLines.length > 0
        ? lyrics.syncedLines.map((l) => l.text).join('\n')
        : lyrics.plainText;
    const translated = await catalogRepository.translateLyrics(sourceText, 'id');
    setTranslating(false);
    if (translated) {
      setTranslatedLines(translated.split(/\r?\n/));
    } else {
      navigationActions.showToast('Terjemahan lirik belum tersedia saat ini');
    }
  };

  if (lyricsLoading) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center text-zinc-400 gap-2">
        <Loader2 className="w-6 h-6 animate-spin text-crimson-500" />
        <span className="text-xs">Memuat lirik lagu...</span>
      </div>
    );
  }

  if (!lyrics) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center text-center px-6">
        <Mic2 className="w-8 h-8 text-zinc-600 mb-2" />
        <p className="text-sm font-semibold text-zinc-300">Lirik Tidak Tersedia</p>
        <p className="text-xs text-zinc-500 mt-1">
          Lirik untuk lagu ini belum ditemukan di katalog.
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full flex flex-col rounded-3xl bg-obsidian-900/75 border border-white/[0.08] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.06] bg-obsidian-800/60">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-crimson-400">
          {lyrics.syncedLines.length > 0 ? 'Lirik Sinkron Real-Time' : 'Lirik Lagu'}
        </span>
        <button
          type="button"
          onClick={() => void handleTranslate()}
          disabled={translating}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
            translatedLines
              ? 'bg-crimson-600 text-white'
              : 'bg-white/[0.07] text-zinc-300 hover:text-white'
          }`}
        >
          <Languages className="w-3.5 h-3.5" />
          {translating ? 'Menerjemahkan...' : translatedLines ? 'ID Aktif' : 'Terjemahan ID'}
        </button>
      </div>

      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto px-5 py-6 space-y-4 scroll-smooth"
      >
        {lyrics.syncedLines.length > 0 ? (
          lyrics.syncedLines.map((line, idx) => {
            const isActive = idx === activeIdx;
            return (
              <button
                key={`${line.timeSec}-${idx}`}
                ref={isActive ? activeLineRef : null}
                type="button"
                onClick={() => playerActions.seekTo(line.timeSec)}
                className={`block w-full text-left transition-all duration-200 ${
                  isActive
                    ? 'text-lg sm:text-xl font-extrabold text-white scale-[1.01]'
                    : idx < activeIdx
                      ? 'text-sm sm:text-base font-semibold text-zinc-500 hover:text-zinc-300'
                      : 'text-sm sm:text-base font-semibold text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <span className="block">{line.text}</span>
                {translatedLines && translatedLines[idx] && (
                  <span className="block text-xs font-normal text-crimson-300/90 mt-0.5">
                    {translatedLines[idx]}
                  </span>
                )}
              </button>
            );
          })
        ) : (
          <p className="text-sm text-zinc-200 whitespace-pre-line leading-relaxed">
            {translatedLines ? translatedLines.join('\n') : lyrics.plainText}
          </p>
        )}
      </div>
    </div>
  );
};

export const FullScreenPlayer: React.FC = () => {
  const isOpen = useNavigationStore((s) => s.isFullPlayerOpen);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const status = usePlayerStore((s) => s.status);
  const errorMessage = usePlayerStore((s) => s.errorMessage);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const visualTab = usePlayerStore((s) => s.visualTab);
  const activeEngine = usePlayerStore((s) => s.activeEngine);
  const queueLength = usePlayerStore((s) => s.queue.length);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const sleepTimerTargetMs = usePlayerStore((s) => s.sleepTimerTargetMs);
  const sleepAtEndOfTrack = usePlayerStore((s) => s.sleepAtEndOfTrack);

  const isLiked = useLibraryStore((s) =>
    currentTrack ? s.likedSongs.some((t) => t.id === currentTrack.id) : false
  );

  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const [showVolumeBar, setShowVolumeBar] = useState(false);
  const videoSlotRef = useRef<HTMLDivElement | null>(null);

  // Sync persistent YouTube singleton iframe over videoSlotRef when FullScreen + Video tab is active
  useEffect(() => {
    if (!isOpen || visualTab !== 'video' || !videoSlotRef.current) {
      hybridPlayerEngine.dockVideoToRect(null);
      return;
    }

    const syncRect = () => {
      if (videoSlotRef.current) {
        hybridPlayerEngine.dockVideoToRect(videoSlotRef.current.getBoundingClientRect());
      }
    };

    const raf = window.requestAnimationFrame(syncRect);
    const timer = window.setTimeout(syncRect, 260);
    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncRect) : null;
    if (ro && videoSlotRef.current) ro.observe(videoSlotRef.current);
    window.addEventListener('resize', syncRect);

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      ro?.disconnect();
      window.removeEventListener('resize', syncRect);
      hybridPlayerEngine.dockVideoToRect(null);
    };
  }, [isOpen, visualTab, currentTrack?.id]);

  if (!isOpen || !currentTrack) return null;

  const isPlaying = status === 'playing';
  const isLoading = status === 'loading' || status === 'buffering';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pemutar Musik Layar Penuh"
      className="fixed inset-0 z-50 bg-[#07070A] flex flex-col overflow-y-auto"
    >
      {/* Subtle Ambient Glow */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className={`absolute -top-24 left-1/2 -translate-x-1/2 w-[28rem] h-[28rem] rounded-full bg-crimson-700/20 blur-[110px] transition-opacity duration-700 ${
            isPlaying ? 'opacity-100' : 'opacity-45'
          }`}
        />
      </div>

      <div className="relative flex-1 w-full max-w-xl mx-auto px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] flex flex-col justify-between gap-5">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigationActions.setFullPlayerOpen(false)}
            aria-label="Tutup pemutar layar penuh"
            className="p-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 transition-colors"
          >
            <ChevronDown className="w-5 h-5" />
          </button>

          {/* Visual Mode Switcher */}
          <div className="inline-flex items-center p-1 rounded-full bg-obsidian-800 border border-white/[0.08]">
            {(
              [
                ['artwork', 'Sampul', Disc3],
                ['video', 'Video', Film],
                ['lyrics', 'Lirik', Mic2],
              ] as const
            ).map(([tabId, label, Icon]) => {
              const active = visualTab === tabId;
              return (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => void playerActions.setVisualTab(tabId)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
                    active
                      ? 'bg-crimson-600 text-white shadow-crimson'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => navigationActions.openTrackActionSheet(currentTrack)}
            aria-label="Menu lagu"
            className="p-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 transition-colors"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>
        </div>

        {/* Center Stage: Artwork / Video / Lyrics */}
        <div className="w-full aspect-square max-h-[44vh] mx-auto flex items-center justify-center">
          {visualTab === 'artwork' && (
            <div className="relative w-full h-full max-w-[340px] max-h-[340px] flex items-center justify-center">
              <div
                className={`w-full h-full transition-transform duration-500 ease-out ${
                  isPlaying ? 'scale-100' : 'scale-[0.93] opacity-90'
                }`}
              >
                <ArtworkImage
                  src={currentTrack.thumbnail}
                  videoId={currentTrack.id}
                  alt={currentTrack.title}
                  quality="high"
                  eager
                  className="w-full h-full shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85)] border border-white/10"
                  roundedClassName="rounded-3xl"
                />
              </div>
            </div>
          )}

          {visualTab === 'video' && (
            <div
              ref={videoSlotRef}
              className="w-full h-full rounded-2xl bg-black border border-white/10 flex items-center justify-center text-xs text-zinc-500 overflow-hidden"
            >
              <span>Memuat tampilan video YouTube...</span>
            </div>
          )}

          {visualTab === 'lyrics' && <SyncedLyricsPane />}
        </div>

        {/* Track Metadata + Like */}
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 mb-1">
                <EqualizerBars playing={isPlaying} size="sm" />
                <span className="text-[10px] font-bold uppercase tracking-widest text-crimson-400">
                  {activeEngine === 'native_exo'
                    ? 'Android Native Audio • Background Aktif'
                    : activeEngine === 'musicmu_audio'
                      ? 'Audio Stream • Background Aktif'
                      : 'YouTube Official Player'}
                </span>
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-white truncate">
                {currentTrack.title}
              </h2>
              <button
                type="button"
                onClick={() => {
                  navigationActions.setFullPlayerOpen(false);
                  if (currentTrack.artistBrowseId) {
                    navigationActions.openArtist(
                      currentTrack.artistBrowseId,
                      currentTrack.artist,
                      currentTrack.thumbnail
                    );
                  } else {
                    navigationActions.openSearchWithQuery(currentTrack.artist);
                  }
                }}
                className="text-sm font-medium text-zinc-400 hover:text-crimson-400 truncate block text-left mt-0.5 transition-colors"
              >
                {currentTrack.artist}
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                const liked = libraryActions.toggleLike(currentTrack);
                navigationActions.showToast(
                  liked ? 'Ditambahkan ke Lagu Disukai' : 'Dihapus dari Lagu Disukai'
                );
              }}
              aria-label={isLiked ? 'Batal sukai' : 'Sukai lagu'}
              className={`p-3 rounded-full border transition-all shrink-0 ${
                isLiked
                  ? 'bg-crimson-500/15 border-crimson-500/40 text-crimson-500'
                  : 'bg-white/[0.05] border-white/10 text-zinc-300 hover:text-white'
              }`}
            >
              <Heart className={`w-5 h-5 ${isLiked ? 'fill-crimson-500' : ''}`} />
            </button>
          </div>

          {errorMessage && (
            <div className="px-3.5 py-2 rounded-xl bg-crimson-950/60 border border-crimson-500/40 text-xs text-crimson-200 flex items-center justify-between gap-2">
              <span className="truncate">{errorMessage}</span>
              <button
                type="button"
                onClick={() => void playerActions.playNext(false)}
                className="font-semibold text-white underline shrink-0"
              >
                Lewati
              </button>
            </div>
          )}

          {/* Seek Bar */}
          <InteractiveSeekBar />

          {/* Main Transport Controls */}
          <div className="flex items-center justify-between px-1 py-1">
            <button
              type="button"
              onClick={() => playerActions.toggleShuffle()}
              aria-label="Mode acak"
              className={`p-2.5 rounded-full transition-colors ${
                shuffle ? 'text-crimson-500 bg-crimson-500/10' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Shuffle className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => void playerActions.playPrevious()}
              aria-label="Lagu sebelumnya"
              className="p-3 rounded-full text-zinc-100 hover:bg-white/10 active:scale-95 transition-all"
            >
              <SkipBack className="w-7 h-7 fill-current" />
            </button>

            <button
              type="button"
              onClick={() => void playerActions.togglePlayPause()}
              aria-label={isPlaying ? 'Jeda' : 'Putar'}
              className="w-16 h-16 rounded-full bg-crimson-600 hover:bg-crimson-500 active:scale-95 text-white flex items-center justify-center shadow-crimson transition-all"
            >
              {isLoading ? (
                <Loader2 className="w-7 h-7 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-7 h-7 fill-white" />
              ) : (
                <Play className="w-7 h-7 fill-white ml-1" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void playerActions.playNext(false)}
              aria-label="Lagu berikutnya"
              className="p-3 rounded-full text-zinc-100 hover:bg-white/10 active:scale-95 transition-all"
            >
              <SkipForward className="w-7 h-7 fill-current" />
            </button>

            <button
              type="button"
              onClick={() => playerActions.cycleRepeatMode()}
              aria-label="Mode ulangi"
              className={`p-2.5 rounded-full transition-colors ${
                repeatMode !== 'off'
                  ? 'text-crimson-500 bg-crimson-500/10'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="w-5 h-5" />
              ) : (
                <Repeat className="w-5 h-5" />
              )}
            </button>
          </div>

          {/* Bottom Utility Bar */}
          <div className="flex items-center justify-between pt-1 border-t border-white/[0.06]">
            <div className="relative flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowVolumeBar((v) => !v)}
                aria-label="Pengaturan volume"
                className="p-2.5 rounded-full text-zinc-400 hover:text-white"
              >
                {muted || volume === 0 ? (
                  <VolumeX className="w-4 h-4 text-crimson-400" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              {showVolumeBar && (
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => playerActions.setVolume(Number(e.target.value), false)}
                  aria-label="Slider volume"
                  className="w-24 accent-crimson-600 cursor-pointer"
                />
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowSleepMenu((v) => !v)}
                aria-label="Sleep timer"
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium transition-colors ${
                  sleepTimerTargetMs || sleepAtEndOfTrack
                    ? 'text-crimson-400 bg-crimson-500/10'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Moon className="w-4 h-4" />
                <span className="hidden sm:inline">Timer</span>
              </button>
              {showSleepMenu && (
                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-40 rounded-2xl bg-obsidian-800 border border-white/10 shadow-glass p-1.5 z-50">
                  {[
                    { label: 'Matikan Timer', val: null as null },
                    { label: '15 Menit', val: 15 },
                    { label: '30 Menit', val: 30 },
                    { label: '60 Menit', val: 60 },
                    { label: 'Akhir Lagu Ini', val: 'end_of_track' as const },
                  ].map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        playerActions.setSleepTimer(item.val);
                        setShowSleepMenu(false);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-xs text-zinc-200 hover:bg-white/10"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => navigationActions.openPlaylistPicker(currentTrack)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium text-zinc-400 hover:text-white"
            >
              <PlusCircle className="w-4 h-4" />
              <span className="hidden sm:inline">Simpan</span>
            </button>

            <button
              type="button"
              onClick={() => navigationActions.setQueueSheetOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.12] text-xs font-semibold text-zinc-100"
            >
              <ListMusic className="w-4 h-4 text-crimson-400" />
              Antrean ({queueLength})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
