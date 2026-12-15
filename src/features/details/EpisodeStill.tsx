import { Check, Play } from "lucide-react";
import { useState } from "react";

export function EpisodeStill({ number, src, watched }: { number: number; src?: string; watched?: boolean }) {
  const [failed, setFailed] = useState<string>();
  return <div className="episode-still" data-watched={watched || undefined}>
    {src && src !== failed
      ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(src)} />
      : <Play size={30} aria-hidden="true" />}
    <span>{number}</span>
    {watched && <span className="episode-watched"><Check size={15} aria-hidden="true" /><span className="sr-only">Watched</span></span>}
  </div>;
}
