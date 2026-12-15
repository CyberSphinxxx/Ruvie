import { useEffect, useRef, useState } from "react";
import { Artwork, wideArtwork } from "./Artwork";
import { holdLaunch } from "../app/launch";

interface SceneImage { key: string; src: string | null; attemptedSrc?: string | null; title: string; portrait: boolean; }

/** Two bounded layers; decode the next bitmap before replacing the visible scene. */
export function SceneBackdrop({ mediaKey, image, title, portrait = false, onDisplay, frozen = false }: {
  mediaKey: string; image: string | null; title: string; portrait?: boolean; onDisplay?: (key: string) => void; frozen?: boolean;
}) {
  const src = wideArtwork(image, "original") ?? null;
  const [visible, setVisible] = useState<SceneImage>({ key: mediaKey, src: null, title, portrait });
  const [outgoing, setOutgoing] = useState<SceneImage | null>(null);
  const version = useRef(0);
  const startedFrozen = useRef(frozen).current;
  useEffect(() => {
    const request = ++version.current;
    // Public lists ship a portrait first. Upgrade once, after a wide image
    // decodes, but keep the current bitmap pinned during a detail entrance.
    const upgrade = visible.key === mediaKey && visible.portrait && !portrait && !!src && !frozen;
    if (visible.key === mediaKey && ((visible.src && !upgrade) || visible.src === src || visible.attemptedSrc === src || (frozen && (!startedFrozen || visible.attemptedSrc !== undefined)))) return;
    let cancelled = false;
    const next = { key: mediaKey, src, attemptedSrc: src, title, portrait };
    const commit = (ready: boolean) => {
      if (cancelled || request !== version.current) return;
      if (!ready && upgrade && visible.src) {
        setVisible({ ...visible, attemptedSrc: src });
        return;
      }
      setOutgoing(frozen ? null : visible);
      setVisible(ready ? next : { ...next, src: null });
      onDisplay?.(mediaKey);
    };
    if (!src) commit(true);
    else {
      const candidate = new Image();
      candidate.src = src;
      if (typeof candidate.decode === "function") holdLaunch(candidate.decode().then(() => commit(true), () => commit(false)));
      else {
        candidate.onload = () => commit(true);
        candidate.onerror = () => commit(false);
        if (candidate.complete) commit(candidate.naturalWidth > 0);
      }
    }
    return () => { cancelled = true; };
  }, [mediaKey, src, title, portrait, visible, onDisplay, frozen, startedFrozen]);
  useEffect(() => {
    if (!outgoing || frozen) return;
    const timeout = window.setTimeout(() => setOutgoing(null), 300);
    return () => clearTimeout(timeout);
  }, [outgoing, frozen]);
  return <>
    <div className={`scene-backdrop${frozen ? " is-frozen" : ""}`} aria-hidden="true" data-media-key={visible.key}>
      {outgoing && <div className={`scene-image is-outgoing${outgoing.portrait ? " is-portrait" : ""}`} key={`old:${outgoing.key}`}>
        <Artwork src={outgoing.src} title={outgoing.title} eager className="feature-art" responsive={false} showFallback={false} />
      </div>}
      <div className={`scene-image${visible.portrait ? " is-portrait" : ""}${outgoing ? " is-incoming" : ""}`} key={visible.key}
        onAnimationEnd={() => setOutgoing(null)}>
        <Artwork src={visible.src} title={visible.title} eager className="feature-art" responsive={false} showFallback={false} />
      </div>
    </div>
    {visible.src && <div className="scene-light" aria-hidden="true">
      {outgoing?.src && <img key={`old:${outgoing.key}`} src={outgoing.src} alt="" />}
      <img key={visible.key} src={visible.src} alt="" className={outgoing ? "is-incoming" : undefined} />
    </div>}
  </>;
}
