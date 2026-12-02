import React from 'react';
import { Play } from 'lucide-react';
import type { CatalogCardItem } from '../core/types';
import { navigationActions } from '../store/navigationStore';
import { ArtworkImage } from './ArtworkImage';

interface CatalogCardProps {
  item: CatalogCardItem;
  size?: 'md' | 'lg';
}

export const CatalogCard: React.FC<CatalogCardProps> = React.memo(({ item, size = 'md' }) => {
  const isArtist = item.kind === 'artist' || item.kind === 'profile';

  const handleOpen = () => {
    if (isArtist) {
      navigationActions.openArtist(item.browseId, item.title, item.thumbnail);
    } else {
      navigationActions.openRemotePlaylist(item.browseId, item.title, item.thumbnail);
    }
  };

  const widthClass = size === 'lg' ? 'w-44 sm:w-48' : 'w-36 sm:w-44';

  return (
    <button
      type="button"
      onClick={handleOpen}
      className={`group ${widthClass} shrink-0 text-left focus:outline-none`}
    >
      <div className="relative aspect-square mb-2.5">
        <ArtworkImage
          src={item.thumbnail}
          alt={item.title}
          quality="high"
          className="w-full h-full border border-white/[0.06] shadow-lg transition-transform duration-300 group-hover:scale-[1.02]"
          roundedClassName={isArtist ? 'rounded-full' : 'rounded-2xl'}
        />
        {!isArtist && (
          <span className="absolute bottom-2.5 right-2.5 w-10 h-10 rounded-full bg-crimson-600 text-white flex items-center justify-center shadow-crimson opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200">
            <Play className="w-4 h-4 fill-white ml-0.5" />
          </span>
        )}
      </div>
      <p
        className={`text-sm font-semibold text-zinc-100 truncate group-hover:text-crimson-400 transition-colors ${
          isArtist ? 'text-center' : ''
        }`}
      >
        {item.title}
      </p>
      {item.subtitle && (
        <p
          className={`text-xs text-zinc-400 line-clamp-1 mt-0.5 ${
            isArtist ? 'text-center' : ''
          }`}
        >
          {item.subtitle}
        </p>
      )}
    </button>
  );
});

CatalogCard.displayName = 'CatalogCard';
