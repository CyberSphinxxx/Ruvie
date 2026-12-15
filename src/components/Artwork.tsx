import React, { useState } from "react";
import { Film } from "lucide-react";
export function wideArtwork(
  url: string | null,
  width = "w1280",
): string | undefined {
  return url?.startsWith("https://image.tmdb.org/t/p/")
    ? url.replace(/\/t\/p\/[^/]+\//, `/t/p/${width}/`)
    : (url ?? undefined);
}
export const Artwork: React.FC<{
  src: string | null;
  title: string;
  eager?: boolean;
  className?: string;
  fallbackIcon?: React.ReactNode;
  responsive?: boolean;
  showFallback?: boolean;
}> = ({ src, title, eager, className = "", fallbackIcon, responsive = true, showFallback = true }) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = Boolean(src && failedSrc === src);
  return (
    <div className={`artwork ${className}`}>
      {showFallback && (!src || failed) && <div className="artwork-fallback" aria-hidden="true">
        {fallbackIcon ?? <Film size={28} />}
        <span>{title.slice(0, 2).toUpperCase()}</span>
      </div>}
      {src && !failed && (
        <img
          draggable={false}
          src={src}
          srcSet={
            responsive && className === "feature-art" &&
            src.startsWith("https://image.tmdb.org/t/p/")
              ? `${wideArtwork(src, "w780")} 780w, ${wideArtwork(src, "w1280")} 1280w, ${wideArtwork(src, "original")} 1920w`
              : undefined
          }
          sizes={
            className === "feature-art"
              ? "(max-width: 700px) 100vw, 85vw"
              : undefined
          }
          alt=""
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          onError={() => setFailedSrc(src)}
        />
      )}
    </div>
  );
};
