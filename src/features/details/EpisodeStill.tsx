import { Play } from "lucide-react";
import { useState } from "react";

export function EpisodeStill({ number, src }: { number: number; src?: string }) {
  const [failed, setFailed] = useState<string>();
  return <div className="episode-still">
    {src && src !== failed
      ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(src)} />
      : <Play size={30} aria-hidden="true" />}
    <span>{number}</span>
  </div>;
}
