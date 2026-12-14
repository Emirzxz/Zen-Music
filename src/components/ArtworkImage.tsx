import React, { useEffect, useState } from 'react';
import { Music } from 'lucide-react';
import { getFallbackYouTubeThumbnail, upgradeThumbnailUrl } from '../core/formatters';

interface ArtworkImageProps {
  src?: string | null;
  videoId?: string;
  alt: string;
  quality?: 'low' | 'medium' | 'high';
  className?: string;
  roundedClassName?: string;
  eager?: boolean;
}

export const ArtworkImage: React.FC<ArtworkImageProps> = React.memo(
  ({
    src,
    videoId,
    alt,
    quality = 'medium',
    className = '',
    roundedClassName = 'rounded-xl',
    eager = false,
  }) => {
    const resolvedPrimary = upgradeThumbnailUrl(src, videoId, quality);
    const [currentSrc, setCurrentSrc] = useState(resolvedPrimary);
    const [loaded, setLoaded] = useState(false);
    const [failedAll, setFailedAll] = useState(false);

    useEffect(() => {
      setCurrentSrc(resolvedPrimary);
      setFailedAll(false);
    }, [resolvedPrimary]);

    const handleError = () => {
      const fallbackYt = getFallbackYouTubeThumbnail(videoId);
      if (currentSrc !== fallbackYt && fallbackYt !== '/zen-icon.svg') {
        setCurrentSrc(fallbackYt);
        return;
      }
      setFailedAll(true);
    };

    return (
      <div
        className={`relative overflow-hidden bg-obsidian-700 select-none ${roundedClassName} ${className}`}
      >
        {failedAll ? (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-obsidian-700 to-obsidian-900 text-zinc-500">
            <Music className="w-1/3 h-1/3 opacity-60 text-crimson-500" />
          </div>
        ) : (
          <img
            src={currentSrc}
            alt={alt}
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            onLoad={() => setLoaded(true)}
            onError={handleError}
            className={`w-full h-full object-cover transition-opacity duration-300 ${
              loaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}
      </div>
    );
  }
);

ArtworkImage.displayName = 'ArtworkImage';
