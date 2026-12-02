import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

export const SectionSkeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Memuat konten">
    <div className="flex gap-3 overflow-hidden">
      {[1, 2, 3, 4].map((n) => (
        <div key={n} className="w-36 sm:w-44 shrink-0 space-y-2.5">
          <div className="aspect-square rounded-2xl bg-obsidian-700/80" />
          <div className="h-3.5 w-3/4 rounded bg-obsidian-700/80" />
          <div className="h-3 w-1/2 rounded bg-obsidian-800" />
        </div>
      ))}
    </div>
    <div className="space-y-2.5">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-3.5 p-2.5 rounded-xl bg-obsidian-800/60"
        >
          <div className="w-12 h-12 rounded-xl bg-obsidian-700 shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-2/5 rounded bg-obsidian-700" />
            <div className="h-3 w-1/4 rounded bg-obsidian-700/60" />
          </div>
          <div className="w-9 h-3 rounded bg-obsidian-700/50" />
        </div>
      ))}
    </div>
  </div>
);

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}) => (
  <div className="flex flex-col items-center justify-center text-center py-14 px-6 rounded-2xl border border-white/[0.06] bg-obsidian-800/40">
    <div className="w-14 h-14 rounded-2xl bg-obsidian-700/80 border border-white/[0.07] flex items-center justify-center text-crimson-500 mb-4">
      {icon}
    </div>
    <h3 className="text-base font-semibold text-zinc-100 mb-1.5">{title}</h3>
    <p className="text-sm text-zinc-400 max-w-xs leading-relaxed">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-5 px-5 py-2.5 rounded-full bg-crimson-600 hover:bg-crimson-500 active:scale-[0.98] text-sm font-semibold text-white transition-all shadow-crimson"
      >
        {actionLabel}
      </button>
    )}
  </div>
);

interface ErrorStateProps {
  message: string;
  onRetry?: () => void;
}

export const ErrorState: React.FC<ErrorStateProps> = ({ message, onRetry }) => (
  <div className="flex flex-col items-center justify-center text-center py-12 px-6 rounded-2xl border border-crimson-600/25 bg-crimson-950/15">
    <AlertCircle className="w-10 h-10 text-crimson-500 mb-3" />
    <h3 className="text-base font-semibold text-zinc-100 mb-1">Terjadi Kendala</h3>
    <p className="text-sm text-zinc-400 max-w-sm mb-5">{message}</p>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-obsidian-700 hover:bg-obsidian-600 border border-white/10 text-sm font-medium text-zinc-100 transition-colors"
      >
        <RefreshCw className="w-4 h-4" />
        Coba Lagi
      </button>
    )}
  </div>
);
