import { useEffect, useState } from 'react';
import { getPlatform, type MediaDetails, type MovieCollection } from '../platform';
import { MediaCard } from './MediaCard';
import { MediaRail } from './MediaRail';
import { movieCollection } from '../features/player/playerPrefetch';
import { publicResources } from '../lib/resources';

export function MovieCollectionShelf({ details }: { details: Pick<MediaDetails, "item" | "externalRefs"> | null }) {
  const reference = details?.item.kind === 'movie'
    ? details.externalRefs.find((ref) => ref.provider === 'tmdb' && ref.namespace === 'movie' && /^[1-9]\d{0,11}$/.test(ref.externalId))
    : undefined;
  return reference ? <Collection key={reference.externalId} tmdbId={reference.externalId} currentId={details!.item.id} /> : null;
}

function Collection({ tmdbId, currentId }: { tmdbId: string; currentId: string }) {
  const platform = getPlatform();
  const [collection, setCollection] = useState<MovieCollection | null>(() =>
    publicResources(platform).snapshot<MovieCollection | null>(`collection:${tmdbId}`, 300_000) ?? null);
  useEffect(() => {
    let active = true;
    void movieCollection(platform, tmdbId).then((result) => {
      if (active) setCollection(result);
    }).catch(() => { /* Optional metadata must never prevent playback. */ });
    return () => { active = false; };
  }, [tmdbId, platform]);

  if (!collection?.items.length) return null;
  return (
    <section className="discovery-shelf movie-collection" aria-label={collection.name}>
      <div className="shelf-heading">
        <div>
          <p className="eyebrow">PART OF THE COLLECTION</p>
          <h2>{collection.name}</h2>
          <p className="muted-copy">{collection.items.length} {collection.source === "wikidata" ? "films found in this series · Wikidata" : "films in release order"}</p>
        </div>
      </div>
      <MediaRail label={collection.name}>
        {collection.items.map((item) => (
          <div key={item.id} className="movie-collection-entry" aria-current={item.id === currentId ? 'true' : undefined}>
            <MediaCard item={item} />
            {item.id === currentId && <span className="movie-collection-current">Current title</span>}
          </div>
        ))}
      </MediaRail>
    </section>
  );
}
