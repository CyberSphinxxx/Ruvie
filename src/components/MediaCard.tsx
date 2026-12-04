import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, BookOpen, Film, Play, Tv } from 'lucide-react';
import { AnimeCelIcon, ICON_STROKE } from './Icons';
import { formatMediaKind } from '../lib/humanize';
import type { MediaItem } from '../platform';

interface MediaCardProps {
  item: MediaItem;
}

const KIND_ICON = {
  movie: Film,
  series: Tv,
  anime: AnimeCelIcon,
  manga: BookOpen,
} as const;

function titleMonogram(title: string): string {
  const words = title
    .trim()
    .split(/\s+/)
    .filter((w) => /[A-Za-z0-9]/.test(w));
  if (words.length === 0) return 'R';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export const MediaCard: React.FC<MediaCardProps> = ({ item }) => {
  const Icon = KIND_ICON[item.kind] ?? Film;
  const kindLabel = formatMediaKind(item.kind);
  const metaParts: string[] = [];
  if (item.releaseYear) metaParts.push(String(item.releaseYear));
  metaParts.push(kindLabel);
  if (item.genres[0]) metaParts.push(item.genres[0]);

  return (
    <Link to={`/details/${item.id}`} className="media-card">
      <div className="media-card-poster">
        {item.posterUrl ? (
          <img src={item.posterUrl} alt="" loading="lazy" />
        ) : (
          <div className="media-card-plate" aria-hidden="true">
            <div className="media-card-plate-top">
              <Icon size={16} strokeWidth={ICON_STROKE} />
              <span>{item.releaseYear ?? kindLabel}</span>
            </div>
            <div className="media-card-plate-monogram">{titleMonogram(item.title)}</div>
            <div className="media-card-plate-foot">
              {item.genres.slice(0, 2).join(' · ') || kindLabel}
            </div>
          </div>
        )}

        <div className="media-card-hover-scrim" aria-hidden="true">
          <span className="media-card-hover-cta">
            {item.hasPlayableSource || item.hasOfflineCopy ? (
              item.kind === 'manga' ? (
                <BookOpen size={15} strokeWidth={ICON_STROKE} />
              ) : (
                <Play size={15} strokeWidth={ICON_STROKE} fill="currentColor" />
              )
            ) : (
              <ArrowUpRight size={15} strokeWidth={ICON_STROKE} />
            )}
          </span>
        </div>
      </div>

      <div className="media-card-body">
        <h3 className="media-card-title" title={item.title}>
          {item.title}
        </h3>
        <div className="media-card-meta">
          <span>{metaParts.join(' · ')}</span>
        </div>
        <div className="media-card-status">
          {item.hasOfflineCopy ? (
            <span className="status-label tone-positive">
              <span className="status-dot" aria-hidden="true" />
              Ready offline
            </span>
          ) : item.hasPlayableSource ? (
            <span className="status-label tone-accent">
              <span className="status-dot" aria-hidden="true" />
              {item.kind === 'manga' ? 'Ready to read' : 'Ready to play'}
            </span>
          ) : (
            <span className="status-label">
              <span className="status-dot" aria-hidden="true" />
              Info only
            </span>
          )}
        </div>
      </div>
    </Link>
  );
};
