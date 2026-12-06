import { useState } from "react";
import { FolderOpen } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "../platform";
export function DownloadFolderButton({ mediaId }: { mediaId?: string }) {
  const [error, setError] = useState("");
  return <><button className="btn btn-icon" aria-label="Open downloads folder" disabled={!isTauriRuntime()} onClick={() => {
    setError("");
    void invoke("downloads_open_folder", { mediaItemId: mediaId ?? null }).catch(() => setError("The downloads folder could not be opened."));
  }}><FolderOpen size={18} /></button>{error && <p role="alert">{error}</p>}</>;
}
