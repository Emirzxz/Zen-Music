import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  Search,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import type { Track } from '../../core/types';
import type { ImportPreview, MatchStatus } from '../../data/import/types';
import { assignManualMatch } from '../../data/import/orchestrator';
import { catalogRepository } from '../../data/repositories/catalogRepository';
import { useImportStore, importActions } from '../../store/importStore';
import { libraryStore, libraryActions } from '../../store/libraryStore';
import { navigationActions } from '../../store/navigationStore';
import { ArtworkImage } from '../../components/ArtworkImage';
import { formatDuration } from '../../core/formatters';

const STATUS_META: Record<
  MatchStatus,
  { label: string; cls: string; icon: React.ReactNode }
> = {
  exact: { label: 'Cocok Sempurna', cls: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/20', icon: <Check className="w-3 h-3" /> },
  high_confidence: { label: 'Kepercayaan Tinggi', cls: 'text-sky-300 bg-sky-500/10 border-sky-500/20', icon: <Sparkles className="w-3 h-3" /> },
  possible: { label: 'Mungkin Cocok', cls: 'text-amber-300 bg-amber-500/10 border-amber-500/20', icon: <Search className="w-3 h-3" /> },
  not_found: { label: 'Tidak Teremukan', cls: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/20', icon: <AlertTriangle className="w-3 h-3" /> },
};

interface ManualMatchPanelProps {
  preview: ImportPreview;
  sourceId: string;
  onAssign: (track: Track) => void;
  onCancel: () => void;
}

const ManualMatchPanel: React.FC<ManualMatchPanelProps> = ({ preview, sourceId, onAssign, onCancel }) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);

  const song = preview.unmatched.find((m) => m.sourceId === sourceId);
  if (!song) return null;

  const runSearch = async () => {
    setSearching(true);
    try {
      const q = `${query || song.title} ${song.artist}`.trim();
      const res = await catalogRepository.searchCatalog(q);
      setResults([...res.songs, ...res.videos].slice(0, 12));
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="mt-3 p-3 rounded-xl bg-obsidian-800/70 border border-white/[0.07]">
      <p className="text-xs font-semibold text-zinc-300 mb-2">Pencocokan manual — {song.title}</p>
      <div className="flex gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void runSearch()}
          placeholder="Cari di katalog Zen-Music…"
          className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-obsidian-900 text-sm text-white placeholder-zinc-500 outline-none border border-white/[0.07] focus:border-crimson-500"
        />
        <button
          type="button"
          onClick={() => void runSearch()}
          disabled={searching}
          className="px-3 py-2 rounded-lg bg-crimson-600 hover:bg-crimson-500 text-white text-sm font-semibold disabled:opacity-50"
        >
          {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
        </button>
      </div>
      {results.length > 0 && (
        <ul className="mt-2 space-y-1 max-h-52 overflow-y-auto">
          {results.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => onAssign(t)}
                className="w-full flex items-center gap-3 p-2 rounded-lg hover:bg-obsidian-700 text-left transition-colors"
              >
                <ArtworkImage src={t.thumbnail} alt={t.title} className="w-9 h-9 rounded-md" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-white truncate">{t.title}</p>
                  <p className="text-xs text-zinc-400 truncate">{t.artist}</p>
                </div>
                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        onClick={onCancel}
        className="mt-2 text-xs text-zinc-400 hover:text-zinc-200 underline"
      >
        Lewati lagu ini
      </button>
    </div>
  );
};

interface ImportPreviewModalProps {
  preview: ImportPreview;
  onClose: () => void;
}

export const ImportPreviewModal: React.FC<ImportPreviewModalProps> = ({ preview, onClose }) => {
  const progress = useImportStore((s) => s.progress);
  const isBusy = useImportStore((s) => s.isBusy);
  const error = useImportStore((s) => s.error);

  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(preview.matched.map((m) => m.sourceId))
  );
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'keep'>('keep');
  const [mergeIntoExisting, setMergeIntoExisting] = useState(false);
  const [playlistName, setPlaylistName] = useState(preview.playlist.name);
  const [manualSource, setManualSource] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<'matched' | 'unmatched' | 'duplicates' | null>('matched');

  const allMatched = useMemo(() => preview.matched.map((m) => m.sourceId), [preview.matched]);

  const toggle = (sourceId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(sourceId)) next.delete(sourceId);
      else next.add(sourceId);
      return next;
    });
  };

  const selectAllMatched = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of allMatched) next.add(id);
      return next;
    });
  };

  const deselectAll = () => setSelected(new Set());

  const handleManualAssign = (track: Track) => {
    if (!manualSource) return;
    const next = assignManualMatch(preview, manualSource, track);
    importActions.setPreview(next);
    setSelected((prev) => {
      const nextSel = new Set(prev);
      nextSel.add(manualSource);
      return nextSel;
    });
    setManualSource(null);
  };

  const handleImport = async () => {
    importActions.setBusy(true);
    importActions.setError(null);
    importActions.setProgress({ phase: 'importing', message: 'Menyimpan playlist…', percent: 60 });

    try {
      const { performImport } = await import('../../data/import/orchestrator');
      const userPlaylists = libraryStore.getState().userPlaylists;

      const result = await performImport({
        source: { kind: preview.playlist.source } as never,
        playlist: preview.playlist,
        matched: preview.matched,
        options: {
          playlistName,
          selectedSourceIds: [...selected],
          duplicateMode,
          mergeIntoExisting,
        },
        userPlaylists,
        onProgress: (message, percent) =>
          importActions.setProgress({ phase: 'importing', message, percent }),
      });

      if (!result.ok) {
        importActions.setError(result.error || 'Import gagal');
        importActions.setProgress({ phase: 'error', message: result.error || 'Import gagal', percent: 100 });
        return;
      }

      // Persist via library store.
      let targetId = result.playlistId;
      if (!targetId) {
        const created = libraryActions.createPlaylist(
          playlistName,
          preview.playlist.description,
          preview.matched.map((m) => m.match.track!).filter(Boolean)
        );
        targetId = created.id;
      } else if (mergeIntoExisting) {
        // merge: add non-duplicate tracks
        const pl = libraryActions.createPlaylist; // placeholder to keep tree-shaking aware
        void pl;
        const existingTracks = new Set(
          libraryStore.getState().userPlaylists.find((p) => p.id === targetId)?.tracks.map((t) => t.id) || []
        );
        for (const m of preview.matched) {
          if (m.match.track && !existingTracks.has(m.match.track.id)) {
            libraryActions.addTrackToPlaylist(targetId!, m.match.track);
          }
        }
      }

      libraryActions.reloadFromStorage();
      importActions.setProgress({ phase: 'done', message: 'Import selesai', percent: 100 });
      navigationActions.showToast(`${result.importedCount} lagu diimpor`);
      onClose();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Import gagal';
      importActions.setError(msg);
      importActions.setProgress({ phase: 'error', message: msg, percent: 100 });
    } finally {
      importActions.setBusy(false);
    }
  };

  const summary = preview.summary;
  const sourceLabel =
    preview.playlist.source === 'spotify'
      ? 'Spotify'
      : preview.playlist.source === 'youtube_music'
        ? 'YouTube Music'
        : 'Backup Lokal';

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-obsidian-900 border border-white/[0.08] shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 p-5 bg-obsidian-900/95 backdrop-blur-xl border-b border-white/[0.07]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-crimson-500 to-crimson-800 flex items-center justify-center shrink-0">
              <Sparkles className="w-6 h-6 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white truncate">Pratinjau Impor</h2>
              <p className="text-xs text-zinc-400">{sourceLabel} · {summary.total} lagu</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-obsidian-800 hover:bg-obsidian-700 text-zinc-300 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {error && (
          <div className="m-4 p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-sm text-red-300">
            {error}
          </div>
        )}

        {/* Summary */}
        <div className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Total Lagu', value: summary.total, cls: 'text-white' },
            { label: 'Cocok', value: summary.matched, cls: 'text-emerald-300' },
            { label: 'Tidak Cocok', value: summary.unmatched, cls: 'text-amber-300' },
            { label: 'Duplikat', value: summary.duplicate, cls: 'text-sky-300' },
          ].map((s) => (
            <div key={s.label} className={`p-3 rounded-2xl bg-obsidian-800/60 border border-white/[0.06]`}>
              <p className={`text-2xl font-bold sm:text-xl ${s.cls}`}>{s.value}</p>
              <p className="text-[11px] text-zinc-400 mt-0.5">{s.label}</p>
            </div>
          ))}
        </div>

        {/* Duplicate warning */}
        {preview.duplicates.isDuplicatePlaylist && (
          <div className="px-5 pb-2 flex items-center gap-2 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl p-3">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Playlist <strong>{preview.duplicates.existingPlaylistName}</strong> sudah ada. Pilih
              skip, replace, atau merge.
            </span>
          </div>
        )}

        {/* Selection controls */}
        <div className="px-5 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <button type="button" onClick={selectAllMatched} className="text-crimson-400 hover:text-crimson-300 font-semibold">
              Pilih semua cocok
            </button>
            <button type="button" onClick={deselectAll} className="text-zinc-400 hover:text-zinc-200">
              Bersihkan
            </button>
          </div>
          <span className="text-[11px] text-zinc-500">{selected.size} dipilih</span>
        </div>

        {/* Sections */}
        <div className="px-5 pb-4 space-y-3">
          <PreviewSection
            title={`Lagu Cocok (${preview.matched.length})`}
            expanded={expanded === 'matched'}
            onToggle={() => setExpanded(expanded === 'matched' ? null : 'matched')}
          >
            {preview.matched.length === 0 ? (
              <p className="text-sm text-zinc-500 py-2">Tidak ada lagu yang cocok.</p>
            ) : (
              preview.matched.map((m) => (
                <MatchRow
                  key={m.sourceId}
                  song={m}
                  checked={selected.has(m.sourceId)}
                  onToggle={() => toggle(m.sourceId)}
                />
              ))
            )}
          </PreviewSection>

          {preview.unmatched.length > 0 && (
            <PreviewSection
              title={`Tidak Teremukan (${preview.unmatched.length})`}
              expanded={expanded === 'unmatched'}
              onToggle={() => setExpanded(expanded === 'unmatched' ? null : 'unmatched')}
              defaultOpen
            >
              {preview.unmatched.map((m) => (
                <div key={m.sourceId}>
                  <MatchRow
                    song={m}
                    checked={selected.has(m.sourceId)}
                    onToggle={() => toggle(m.sourceId)}
                  />
                  {manualSource === m.sourceId ? (
                    <ManualMatchPanel
                      preview={preview}
                      sourceId={m.sourceId}
                      onAssign={handleManualAssign}
                      onCancel={() => setManualSource(null)}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setManualSource(m.sourceId)}
                      className="mt-2 ml-4 text-xs text-crimson-400 hover:text-crimson-300 font-semibold"
                    >
                      Pencocokan manual
                    </button>
                  )}
                </div>
              ))}
            </PreviewSection>
          )}

          {preview.duplicates.songDuplicates.length > 0 && (
            <PreviewSection
              title={`Duplikat (${preview.duplicates.songDuplicates.length})`}
              expanded={expanded === 'duplicates'}
              onToggle={() => setExpanded(expanded === 'duplicates' ? null : 'duplicates')}
            >
              <ul className="space-y-1.5">
                {preview.duplicates.songDuplicates.map((d) => (
                  <li
                    key={d.sourceId}
                    className="flex items-center gap-2 text-xs text-zinc-300 bg-obsidian-800/50 rounded-lg p-2"
                  >
                    <SkipForward className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span className="flex-1 truncate">{d.title} — {d.artist}</span>
                  </li>
                ))}
              </ul>
            </PreviewSection>
          )}
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 p-5 bg-obsidian-900/95 backdrop-blur-xl border-t border-white/[0.07] space-y-3">
          <input
            value={playlistName}
            onChange={(e) => setPlaylistName(e.target.value)}
            placeholder="Nama playlist"
            className="w-full px-3.5 py-2.5 rounded-xl bg-obsidian-800 text-sm text-white placeholder-zinc-500 outline-none border border-white/[0.07] focus:border-crimson-500"
          />
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={duplicateMode}
              onChange={(e) => setDuplicateMode(e.target.value as 'skip' | 'keep')}
              className="px-3 py-2 rounded-lg bg-obsidian-800 text-sm text-zinc-200 outline-none border border-white/[0.07]"
            >
              <option value="keep">Pertahankan duplikat</option>
              <option value="skip">Skip duplikat</option>
            </select>
            <label className="flex items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={mergeIntoExisting}
                onChange={(e) => setMergeIntoExisting(e.target.checked)}
                className="accent-crimson-500"
              />
              Merge ke playlist ada
            </label>
          </div>
          {progress.phase !== 'idle' && (
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              {progress.phase === 'importing' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {progress.message}
            </div>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2.5 rounded-xl bg-obsidian-800 hover:bg-obsidian-700 text-sm font-semibold text-zinc-200"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => void handleImport()}
              disabled={isBusy || selected.size === 0}
              className="flex-1 px-4 py-2.5 rounded-xl bg-crimson-600 hover:bg-crimson-500 text-sm font-semibold text-white shadow-crimson disabled:opacity-50"
            >
              {isBusy ? <Loader2 className="w-4 h-4 animate-spin inline mr-1" /> : null}
              Impor {selected.size} lagu
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const PreviewSection: React.FC<{
  title: string;
  expanded: boolean;
  onToggle: () => void;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ title, expanded, onToggle, children }) => (
  <section className="rounded-2xl bg-obsidian-800/50 border border-white/[0.06] overflow-hidden">
    <button
      type="button"
      onClick={onToggle}
      className="w-full flex items-center justify-between px-4 py-3 text-left"
    >
      <span className="text-sm font-semibold text-white">{title}</span>
      {expanded ? <ChevronUp className="w-4 h-4 text-zinc-400" /> : <ChevronDown className="w-4 h-4 text-zinc-400" />}
    </button>
    {expanded && <div className="px-3 pb-3 space-y-1">{children}</div>}
  </section>
);

const MatchRow: React.FC<{
  song: { sourceId: string; title: string; artist: string; durationSec?: number; match: { status: MatchStatus } };
  checked: boolean;
  onToggle: () => void;
}> = ({ song, checked, onToggle }) => {
  const meta = STATUS_META[song.match.status];
  return (
    <div className="flex items-center gap-3 p-2 rounded-lg hover:bg-obsidian-700/50">
      <button
        type="button"
        onClick={onToggle}
        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
          checked ? 'bg-crimson-600 border-crimson-600 text-white' : 'bg-transparent border-zinc-600'
        }`}
      >
        {checked && <Check className="w-3.5 h-3.5" />}
      </button>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-white truncate">{song.title}</p>
        <p className="text-xs text-zinc-400 truncate">{song.artist}</p>
      </div>
      <span className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${meta.cls}`}>
        {meta.icon}
        {meta.label}
      </span>
      {song.durationSec ? (
        <span className="text-[11px] text-zinc-500 shrink-0">{formatDuration(song.durationSec)}</span>
      ) : null}
    </div>
  );
};
