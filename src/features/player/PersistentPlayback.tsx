import { PlaybackPresentation } from "./PlaybackPresentation";
import { useEffect, useLayoutEffect, useState } from "react";
import {
  Link,
  Route,
  Routes,
  useLocation,
  type Location,
} from "react-router-dom";
import { Maximize2, X } from "lucide-react";
import type { AppSettings } from "../../platform";
import { StreamPage } from "../streaming/StreamPage";
import { PlayerPage } from "./PlayerPage";
import { AnimePlayer } from "../content/AnimePlayer";
export function PersistentPlayback({ settings }: { settings: AppSettings }) {
  const location = useLocation();
  const [nativePip, setNativePip] = useState(Boolean(document.pictureInPictureElement));
  useEffect(() => {
    const sync = () => setNativePip(Boolean(document.pictureInPictureElement));
    document.addEventListener("enterpictureinpicture", sync, true);
    document.addEventListener("leavepictureinpicture", sync, true);
    return () => { document.removeEventListener("enterpictureinpicture", sync, true); document.removeEventListener("leavepictureinpicture", sync, true); };
  }, []);
  const playing = /^\/(?:stream(?:\/|$)|player\/|anime\/watch\/)/.test(
    location.pathname,
  );
  const [saved, setSaved] = useState<Location | null>(
    playing ? location : null,
  );
  useLayoutEffect(() => {
    if (playing) setSaved(location);
  }, [location, playing]);
  const target = playing ? location : saved;
  if (!target) return null;
  return (
    <PlaybackPresentation.Provider value={playing ? "full" : "mini"}><div
      className={`persistent-playback${playing ? "" : " is-mini"}${nativePip ? " is-native-pip" : ""}`}
      aria-label={playing ? "Player" : "Mini player"}
    >
      {!playing && (
        <div className="mini-player-heading">
          <span>Continue watching</span>
          <Link
            className="btn btn-ghost btn-icon"
            to={target.pathname + target.search}
            aria-label="Return to player"
            onClick={() => { if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => {}); }}
          >
            <Maximize2 size={16} />
          </Link>
          <button
            className="btn btn-ghost btn-icon"
            aria-label="Close mini player"
            onClick={() => setSaved(null)}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {!playing && nativePip && <div className="mini-native-pip" role="status">Playing in picture in picture</div>}
      <Routes location={target}>
        <Route
          path="/stream"
          element={
            <StreamPage
              settings={settings}
              autoPlayNext={settings.playerAutoPlayNext ?? true}
              autoPictureInPicture={playing && (settings.autoPictureInPicture ?? true)}
            />
          }
        />
        <Route
          path="/stream/:id"
          element={
            <StreamPage
              settings={settings}
              autoPlayNext={settings.playerAutoPlayNext ?? true}
              autoPictureInPicture={playing && (settings.autoPictureInPicture ?? true)}
            />
          }
        />
        <Route
          path="/player/:sourceId"
          element={<PlayerPage settings={settings} />}
        />
        <Route
          path="/anime/watch/:id"
          element={<AnimePlayer settings={settings} />}
        />
      </Routes>
    </div></PlaybackPresentation.Provider>
  );
}
