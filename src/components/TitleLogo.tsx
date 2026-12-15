import { useEffect, useState } from "react";
import { holdLaunch, launching } from "../app/launch";
import type { MediaItem } from "../platform";
import { peekTitlePresentation, reportTitleImageFailure, titlePresentation } from "../features/discovery/titleMetadata";

export function TitleLogo({ item }: { item: MediaItem }) {
  return <TitleSnapshot key={JSON.stringify([item.origin, item.kind, item.id])} item={item} />;
}

function TitleSnapshot({ item }: { item: MediaItem }) {
  // Choose once for this visit: a decoded warm logo or the actual title text.
  const [presentation, setPresentation] = useState(() => peekTitlePresentation(item));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    holdLaunch(titlePresentation(item).then(value => {
      if (active && launching()) setPresentation(value);
    }).catch(() => {}));
    return () => { active = false; };
  }, [item]);
  const logo = presentation?.logo;
  return logo && !failed
    ? <><img draggable={false} className="title-logo" src={logo} alt="" onError={() => { reportTitleImageFailure(item, logo); setFailed(true); }} /><span className="sr-only">{item.title}</span></>
    : <span className="title-text">{item.title}</span>;
}
