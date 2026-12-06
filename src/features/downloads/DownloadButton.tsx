import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Download } from "lucide-react";
import { getPlatform, type PlayerDownloadRequest } from "../../platform";
import { humanizeError } from "../../lib/humanize";
interface Props {
  mediaItemId?: string;
  episodeId?: string | null;
  title?: string;
  label?: string;
  sourceId?: string;
  onQueued?: () => void;
  player?: () => PlayerDownloadRequest;
  autoStart?: boolean;
}
export function DownloadButton(props: Props) {
  const platform = getPlatform();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [queued, setQueued] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(true);
  const automatic = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const start = async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (props.player) await platform.downloadPlayerMedia(props.player());
      else if (props.sourceId) await platform.enqueueDownload(props.sourceId);
      else if (props.mediaItemId) {
        const details = await platform.getMediaDetails(props.mediaItemId);
        const source = details.sources.find(
          (source) =>
            source.allowDownload &&
            (source.episodeId ?? null) === (props.episodeId ?? null),
        );
        if (source) await platform.enqueueDownload(source.id);
        else {
          navigate(
            `/stream/${encodeURIComponent(props.mediaItemId)}?download=1`,
          );
          return;
        }
      } else {
        navigate("/movies");
        return;
      }
      if (mounted.current) setQueued(true);
      props.onQueued?.();
    } catch (err) {
      if (mounted.current) setError(humanizeError(err).message);
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => {
    if (props.autoStart && !automatic.current) {
      automatic.current = true;
      void startRef.current();
    }
  }, [props.autoStart]);
  return (
    <>
      <button
        type="button"
        className="btn btn-sm"
        disabled={!platform.supportsNativeFeatures || busy}
        data-tooltip={
          !platform.supportsNativeFeatures
            ? "Downloads are available in the desktop app"
            : undefined
        }
        onClick={() => void start()}
      >
        <Download size={15} aria-hidden="true" />
        {busy ? "Finding video..." : (props.label ?? "Download")}
      </button>
      {queued && (
        <Link className="btn btn-sm" to="/downloads">
          View download
        </Link>
      )}
      {error && (
        <p className="notice-bar tone-danger" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
