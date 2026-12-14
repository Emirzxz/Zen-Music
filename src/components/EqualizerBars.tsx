import React from 'react';

interface EqualizerBarsProps {
  playing: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

export const EqualizerBars: React.FC<EqualizerBarsProps> = React.memo(
  ({ playing, size = 'sm', className = '' }) => {
    const heightClass = size === 'md' ? 'h-4' : 'h-3.5';
    const barWidth = size === 'md' ? 'w-[3px]' : 'w-[2.5px]';

    return (
      <div
        aria-label={playing ? 'Sedang diputar' : 'Dijeda'}
        className={`inline-flex items-end gap-[2.5px] ${heightClass} ${className}`}
      >
        <span
          className={`${barWidth} h-full rounded-full bg-crimson-500 origin-bottom transition-transform ${
            playing ? 'animate-eq-1' : 'scale-y-[0.3]'
          }`}
        />
        <span
          className={`${barWidth} h-full rounded-full bg-crimson-400 origin-bottom transition-transform ${
            playing ? 'animate-eq-2' : 'scale-y-[0.55]'
          }`}
        />
        <span
          className={`${barWidth} h-full rounded-full bg-crimson-500 origin-bottom transition-transform ${
            playing ? 'animate-eq-3' : 'scale-y-[0.4]'
          }`}
        />
        <span
          className={`${barWidth} h-full rounded-full bg-crimson-400 origin-bottom transition-transform ${
            playing ? 'animate-eq-4' : 'scale-y-[0.28]'
          }`}
        />
      </div>
    );
  }
);

EqualizerBars.displayName = 'EqualizerBars';
