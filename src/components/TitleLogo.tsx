import { useEffect, useState } from "react";
import { holdLaunch, launching } from "../app/launch";
import type { MediaItem } from "../platform";
import { peekTitlePresentation, reportTitleImageFailure, titlePresentation } from "../features/discovery/titleMetadata";

interface TitleLogoProps { item: MediaItem; updateOnLoad?: boolean }

export function TitleLogo({ item, updateOnLoad }: TitleLogoProps) {
  return <TitleSnapshot key={JSON.stringify([item.origin, item.kind, item.id])} item={item} updateOnLoad={updateOnLoad} />;
}

function TitleSnapshot({ item, updateOnLoad }: TitleLogoProps) {
  // Keep hero layouts stable. The player reserves space for a late logo.
  const [presentation, setPresentation] = useState(() => peekTitlePresentation(item));
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    holdLaunch(titlePresentation(item).then(value => {
      if (active && (updateOnLoad || launching())) setPresentation(value);
    }).catch(() => {}));
    return () => { active = false; };
  }, [item, updateOnLoad]);
  const logo = presentation?.logo;
  return logo && !failed
    ? <><img draggable={false} className="title-logo" src={logo} alt="" onError={() => { reportTitleImageFailure(item, logo); setFailed(true); }} /><span className="sr-only">{item.title}</span></>
    : <span className="title-text">{item.title}</span>;
}
