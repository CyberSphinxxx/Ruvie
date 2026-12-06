import { useEffect, useState } from "react";
import type { MediaItem } from "../platform";
import { titlePresentation } from "../features/discovery/titleMetadata";

export function TitleLogo({ item }: { item: MediaItem }) {
  const [image, setImage] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    let active = true;
    void titlePresentation(item).then((value) => {
      if (active && value.logo) setImage({ id: item.id, url: value.logo });
    }).catch(() => {});
    return () => { active = false; };
  }, [item]);
  return image?.id === item.id
    ? <><img className="title-logo" src={image.url} alt="" onError={() => setImage(null)} /><span className="sr-only">{item.title}</span></>
    : <>{item.title}</>;
}
