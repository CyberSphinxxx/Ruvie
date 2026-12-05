import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import { Dialog } from '../../components/Dialog';
import { Select } from '../../components/Select';
import { getPlatform, type MediaSource, type PlayerDownloadRequest } from '../../platform';
import { humanizeError } from '../../lib/humanize';

interface DownloadButtonProps {
  mediaItemId?: string;
  episodeId?: string | null;
  title?: string;
  label?: string;
  onQueued?: () => void;
  player?: () => PlayerDownloadRequest;
}

export function DownloadButton(props: DownloadButtonProps) {
  const [open, setOpen] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extractionError, setExtractionError] = useState<string | null>(null);
  const [playerQueued, setPlayerQueued] = useState(false);
  const extractionPending = useRef(false);
  const platform = getPlatform();
  return <>
    <button type="button" className="btn btn-sm" disabled={!platform.supportsNativeFeatures || extracting}
      title={!platform.supportsNativeFeatures ? 'Downloads are available in the desktop app' : undefined}
      onClick={async () => {
        if (!props.player) { setOpen(true); return; }
        if (extractionPending.current) return;
        extractionPending.current = true;
        setExtracting(true);
        setExtractionError(null);
        try {
          await platform.downloadPlayerMedia(props.player());
          setPlayerQueued(true);
          props.onQueued?.();
        } catch (error) { setExtractionError(humanizeError(error).message); }
        finally { extractionPending.current = false; setExtracting(false); }
      }}>
      <Download size={15} aria-hidden="true" />{extracting ? 'Finding video...' : props.label ?? 'Download'}
    </button>
    {playerQueued && <Link className="btn btn-sm" to="/downloads">View download</Link>}
    {extractionError && <p className="notice-bar tone-danger" role="alert">{extractionError}</p>}
    {open && <DownloadForm {...props} onDismiss={() => setOpen(false)} />}
  </>;
}

function DownloadForm({ mediaItemId, episodeId, title = '', onQueued, onDismiss }: DownloadButtonProps & { onDismiss: () => void }) {
  const platform = getPlatform();
  const [sources, setSources] = useState<MediaSource[]>([]);
  const [sourceId, setSourceId] = useState('');
  const [loading, setLoading] = useState(Boolean(mediaItemId));
  const [name, setName] = useState(title);
  const [url, setUrl] = useState('');
  const [format, setFormat] = useState('authorized_https_video');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [queued, setQueued] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitted = useRef(false);
  const registeredSource = useRef<{ url: string; format: string; id: string } | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!mediaItemId) return;
    let active = true;
    void platform.getMediaDetails(mediaItemId).then((details) => {
      if (!active) return;
      const available = details.sources.filter((source) => source.allowDownload &&
        (source.sourceKind === 'authorized_https_video' || source.sourceKind === 'authorized_https_hls') &&
        (source.episodeId ?? null) === (episodeId ?? null));
      setSources(available);
      setSourceId(available[0]?.id ?? '');
    }).catch((err) => {
      if (active) setError(humanizeError(err).message);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [mediaItemId, episodeId, platform]);

  return <Dialog label="Download for offline viewing" onDismiss={() => { if (!submitted.current) onDismiss(); }} className="download-dialog">
    <h2>Save offline</h2>
    {queued ? <div role="status">
      <p>Added to your download queue. You can pause, resume, and play the saved copy from Downloads.</p>
      <Link to="/downloads" className="btn btn-primary" onClick={onDismiss}>View downloads</Link>
    </div> : <form onSubmit={async (event) => {
      event.preventDefault();
      if (submitted.current || loading) return;
      if (!sourceId && !confirmed) { setError('Confirm permission to save this video.'); return; }
      submitted.current = true;
      setBusy(true);
      setError(null);
      try {
        let id = sourceId;
        if (!id) {
          const cleanUrl = url.trim();
          const parsed = new URL(cleanUrl);
          if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('Enter a direct HTTPS video or HLS link without login credentials.');
          const existing = registeredSource.current;
          if (existing?.url === cleanUrl && existing.format === format) id = existing.id;
          else {
            const result = await platform.addAuthorizedSource({
              mediaItemId, episodeId: episodeId ?? undefined,
              title: name.trim() || undefined, kind: mediaItemId ? undefined : 'movie',
              url: cleanUrl, sourceKind: format as 'authorized_https_video' | 'authorized_https_hls',
              allowPlay: true, allowDownload: true, rightsConfirmed: confirmed,
            });
            id = result.source.id;
            registeredSource.current = { url: cleanUrl, format, id };
          }
        }
        await platform.enqueueDownload(id);
        onQueued?.();
        if (mounted.current) setQueued(true);
      } catch (err) {
        if (mounted.current) setError(humanizeError(err).message);
      } finally {
        submitted.current = false;
        if (mounted.current) setBusy(false);
      }
    }}>
      {title && <p>{title}</p>}
      {loading ? <p role="status">Checking download sources...</p> : <>
        {sources.length > 0 && <div className="form-field">
          <label htmlFor="download-source">Video source</label>
          <Select id="download-source" ariaLabel="Download source" value={sourceId} disabled={busy}
            options={[...sources.map((source) => ({ value: source.id, label: source.label ?? (source.sourceKind === 'authorized_https_hls' ? 'HLS video' : 'Video file') })), { value: '', label: 'Use another link' }]}
            onChange={setSourceId} />
        </div>}
        {!sourceId && <>
          <p className="muted-copy">Use a direct video file or HLS link. Embedded players such as VidSrc do not provide a download link to Ruvie.</p>
          {!mediaItemId && <label className="form-field">Title<input required value={name} disabled={busy} maxLength={200} onChange={(event) => setName(event.target.value)} /></label>}
          <div className="form-field"><label htmlFor="download-format">Format</label>
            <Select id="download-format" ariaLabel="Download format" value={format} disabled={busy}
              options={[{ value: 'authorized_https_video', label: 'Video file (MP4 or WebM)' }, { value: 'authorized_https_hls', label: 'HLS video (.m3u8)' }]}
              onChange={setFormat} />
          </div>
          <label className="form-field">Video link<input type="url" required value={url} disabled={busy} placeholder="https://example.com/video.mp4" onChange={(event) => setUrl(event.target.value)} /></label>
          <label className="checkbox-row"><input type="checkbox" checked={confirmed} disabled={busy} onChange={(event) => setConfirmed(event.target.checked)} />I have permission to save an offline copy of this video</label>
        </>}
      </>}
      {error && <p className="notice-bar tone-danger" role="alert">{error}</p>}
      <div className="modal-actions"><button type="button" className="btn" disabled={busy} onClick={onDismiss}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={busy || loading}>{busy ? 'Adding download...' : 'Start download'}</button>
      </div>
    </form>}
  </Dialog>;
}
