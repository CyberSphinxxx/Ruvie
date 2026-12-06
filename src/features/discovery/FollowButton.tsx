import { useEffect, useState, useSyncExternalStore } from "react";
import { Bell, BellOff } from "lucide-react";
import {
  loadFollowing,
  subscribeFollowing,
  followingSnapshot,
  toggleFollow,
  type FollowedTitle,
} from "./following";
export function FollowButton({
  title,
}: {
  title: Omit<FollowedTitle, "lastChecked">;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const data = useSyncExternalStore(subscribeFollowing, followingSnapshot);
  useEffect(() => {
    void loadFollowing().catch(() => {});
  }, []);
  const followed = data.titles.some((t) => t.id === title.id);
  return (
    <>
      <button
        className="btn btn-sm"
        aria-pressed={followed}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await toggleFollow(title);
          } catch {
            setError("Could not save follow preferences. Try again.");
          } finally {
            setBusy(false);
          }
        }}
      >
        {followed ? <BellOff size={15} /> : <Bell size={15} />}{" "}
        {followed ? "Following updates" : "Follow updates"}
      </button>
      {error && <span role="alert">{error}</span>}
    </>
  );
}
