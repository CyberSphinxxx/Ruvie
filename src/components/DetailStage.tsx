import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { DetailSynopsis } from "./DetailSynopsis";
import { plainSynopsis } from "../lib/text";
import { SceneBackdrop } from "./SceneBackdrop";

/** The heading and cover stay mounted when the carousel changes its controls. */
export function SceneCopy({ title, titleContent, poster, details, live, children }: {
  title: string;
  titleContent?: ReactNode;
  poster?: string | null;
  details?: boolean;
  live?: "off" | "polite";
  children: ReactNode;
}) {
  return <div className="feature-copy" aria-live={live} aria-atomic={live ? true : undefined}>
    {poster && <img key={poster} className="feature-poster" src={poster} alt="" draggable={false}
      onError={event => { event.currentTarget.hidden = true; }} />}
    <h2 key={title} className={details ? "feature-title detail-title" : "feature-title"} aria-level={details ? 1 : undefined} title={title}>
      {titleContent ?? <span className="title-text">{title}</span>}
    </h2>
    {children}
  </div>;
}

export function DetailStage({ id, title, titleContent, image, poster, stageTarget, back, meta, originalTitle, description, genres, children }: {
  id: string;
  title: string;
  titleContent?: ReactNode;
  image: string | null;
  poster: string | null;
  stageTarget?: HTMLElement;
  back?: ReactNode;
  meta: ReactNode;
  originalTitle?: string | null;
  description: string | null;
  genres: string[];
  children: ReactNode;
}) {
  const synopsis = plainSynopsis(description);
  const controls = <div className="details-info">
    <div className="feature-meta">
      {meta}
      {originalTitle && originalTitle !== title && <span className="detail-original-title" title={originalTitle}>{originalTitle}</span>}
    </div>
    <DetailSynopsis key={id} title={title} text={synopsis} genres={genres} compact={Boolean(stageTarget)} expandable />
    <div className="details-toolbar">{children}</div>
  </div>;

  if (stageTarget) return createPortal(controls, stageTarget);
  return <div className="feature-hero spotlight is-details-open">
    <SceneBackdrop mediaKey={id} title={title} image={image ?? poster} portrait={!image} />
    <div className="feature-shade" aria-hidden="true" />
    <div className="spotlight-detail-nav">{back}</div>
    <SceneCopy title={title} titleContent={titleContent} poster={poster} details>
      {controls}
    </SceneCopy>
  </div>;
}
