import { useLayoutEffect, useState } from "react";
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
    <div
      className={`persistent-playback${playing ? "" : " is-mini"}`}
      aria-label={playing ? "Player" : "Mini player"}
    >
      {!playing && (
        <div className="mini-player-heading">
          <span>Continue watching</span>
          <Link
            className="btn btn-ghost btn-icon"
            to={target.pathname + target.search}
            aria-label="Return to player"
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
      <Routes location={target}>
        <Route
          path="/stream"
          element={
            <StreamPage
              autoPlayNext={settings.playerAutoPlayNext ?? true}
              autoPictureInPicture={settings.autoPictureInPicture ?? true}
            />
          }
        />
        <Route
          path="/stream/:id"
          element={
            <StreamPage
              autoPlayNext={settings.playerAutoPlayNext ?? true}
              autoPictureInPicture={settings.autoPictureInPicture ?? true}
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
    </div>
  );
}
