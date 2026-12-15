import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, FileUp, LoaderCircle, Search } from "lucide-react";
import { Select } from "../../components/Select";
import { formatDuration } from "../../lib/humanize";
import {
  findSubtitles, loadSubtitle, readSubtitleFile,
  type SessionTrack, type SubtitleResults, type SubtitleTarget,
} from "./subtitleSources";
import { formatOffsetLabel, type SubtitleCue } from "./subtitleEngine";
import "./subtitles.css";

const common = "en tl ar bn zh zt cs da nl fi fr de el he hi hu id it ja ko ms no fa pl pt pb ro ru es sv ta te th tr uk vi".split(" ");
const names = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["en"], { type: "language" }) : null;
const special: Record<string, string> = {
  pb: "Portuguese (Brazil)", zt: "Traditional Chinese", ea: "Spanish (Latin America)", tl: "Filipino / Tagalog",
};
function languageName(code: string) {
  return special[code] ?? names?.of(code) ?? code.toUpperCase();
}

interface Props {
  target: SubtitleTarget | null;
  duration: number;
  preferredLanguage?: string;
  activeId: string;
  onLoad: (track: SessionTrack) => void;
  onAttach?: () => void;
}

export function SubtitleFinder({ target, duration, preferredLanguage, activeId, onLoad, onAttach }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [language, setLanguage] = useState(() => {
    const code = preferredLanguage?.toLowerCase().split("-")[0];
    return code && /^[a-z]{2,3}$/.test(code) ? code : "en";
  });
  const [query, setQuery] = useState(target?.title ?? "");
  const [results, setResults] = useState<SubtitleResults | null>(null);
  const [busy, setBusy] = useState<"search" | "file" | number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => () => pending.current?.abort(), []);
  function reset() {
    pending.current?.abort();
    setBusy(null);
    setResults(null);
    setError("");
  }
  async function run(action: NonNullable<typeof busy>, task: (signal: AbortSignal) => Promise<SubtitleResults | SessionTrack>) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    const timer = window.setTimeout(() => {
      if (controller.signal.aborted) return;
      controller.abort();
      setBusy(null);
      setError("SubtitleDB took too long. Try again or load a file.");
    }, 20000);
    setBusy(action);
    setError("");
    try {
      const value = await task(controller.signal);
      if (controller.signal.aborted) return;
      if ("matches" in value) setResults(value);
      else onLoad(value);
    } catch {
      if (controller.signal.aborted) return;
      setError(action === "search" ? "Couldn’t reach SubtitleDB. Check your connection or load a file."
        : action === "file" ? "No readable subtitles. Choose an SRT, VTT, ASS or SSA file up to 5 MB."
        : "Couldn’t read that track. Try another version or load a file.");
    } finally {
      window.clearTimeout(timer);
      if (!controller.signal.aborted) setBusy(null);
    }
  }
  const languages = useMemo(() => [...new Set([language, ...common, ...(results?.languages ?? [])])]
    .map(value => ({ value, label: languageName(value) })).sort((a, b) => a.label.localeCompare(b.label)),
    [language, results]);
  const search = (code = language) => {
    if (!target) return;
    setLanguage(code);
    setResults(null);
    void run("search", signal => findSubtitles({ ...target, title: query }, code, duration, signal));
  };

  return (
    <div className="subtitle-finder">
      {target && (
        <>
          {!target.id && (
            <label className="form-field">
              <span>Title to search</span>
              <input value={query} maxLength={180} onChange={e => { reset(); setQuery(e.target.value); }}
                onKeyDown={e => { if (e.key === "Enter" && query.trim() && !busy) search(); }} />
            </label>
          )}
          <div className="subtitle-search">
            <Select size="sm" ariaLabel="Subtitle language" value={language} options={languages}
              onChange={value => { reset(); setLanguage(value); }} />
            <button className="btn btn-primary btn-sm" type="button" onClick={() => search()}
              disabled={busy === "search" || (!target.id && !query.trim())}>
              {busy === "search" ? <LoaderCircle size={15} aria-hidden="true" /> : <Search size={15} aria-hidden="true" />}
              {busy === "search" ? "Searching…" : "Find subtitles"}
            </button>
          </div>
          <p className="subtitle-note">SubtitleDB uses the {target.id ? "title ID" : "title you enter"}
            {target.mediaType === "tv" ? " to find S" + target.season + " E" + target.episode : ""}. No video is uploaded.</p>
        </>
      )}
      <button type="button" className="btn btn-sm subtitle-file" onClick={() => {
        pending.current?.abort();
        setBusy(null);
        setError("");
        if (onAttach) onAttach();
        else input.current?.click();
      }}>
        <FileUp size={15} aria-hidden="true" /> Load subtitle file <small>SRT · VTT · ASS · SSA</small>
      </button>
      {!onAttach && (
        <input hidden type="file" ref={input} aria-label="Choose subtitle file" accept=".srt,.vtt,.ass,.ssa"
          onChange={e => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void run("file", () => readSubtitleFile(file));
          }} />
      )}
      {error && <p className="subtitle-note tone-danger" role="alert">{error}</p>}
      {results && (
        <>
          <p className="subtitle-note" role="status">
            {results.title && <strong>{results.title} · </strong>}
            {results.matches.length
              ? results.matches.length + (results.matches.length === 1 ? " match" : " matches")
              : "No " + languageName(language) + " subtitles found. Try another language or load a file."}
          </p>
          {results.matches.length === 0 && target?.mediaType === "movie" && (
            <div className="subtitle-alternatives">
              {results.languages.filter(code => code !== language).slice(0, 3).map(code => (
                <button key={code} className="btn btn-sm" type="button" onClick={() => search(code)}>
                  Find {languageName(code)}
                </button>
              ))}
            </div>
          )}
          {results.matches.length > 0 && (
            <div role="group" aria-label="Subtitle matches" className="subtitle-results">
              {results.matches.map(match => {
                const selected = activeId === "subtitledb-" + match.id;
                return (
                  <button key={match.id} type="button" aria-pressed={selected} title={match.release}
                    disabled={busy === match.id}
                    onClick={() => void run(match.id, signal => loadSubtitle(match, signal))}>
                    <span>{match.release}</span>
                    <small>{[languageName(match.language), match.sdh && "SDH", match.duration > 0 && formatDuration(match.duration),
                      match.cues > 0 && match.cues + " cues", match.format.toUpperCase()].filter(Boolean).join(" · ")}</small>
                    {busy === match.id ? <LoaderCircle size={16} aria-label="Loading track" /> :
                      selected && <Check size={16} aria-label="Selected" />}
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function SubtitleTiming({ offset, onChange, cues, getTime }: {
  offset: number;
  onChange: (value: number) => void;
  cues?: SubtitleCue[];
  getTime: () => number | null;
}) {
  const [index, setIndex] = useState<number | null>(null);
  const cue = index == null ? undefined : cues?.[index];
  function chooseLine() {
    if (!cues || index !== null) return setIndex(null);
    const time = (getTime() ?? 0) - offset / 1000;
    const next = cues.findIndex(line => line.endSeconds > time);
    setIndex(next < 0 ? cues.length - 1 : next);
  }
  function sync() {
    const time = getTime();
    if (time == null || !cue) return;
    // Round toward the start so the line is visible on this paused frame.
    onChange(Math.floor((time - cue.startSeconds) * 1000));
    setIndex(null);
  }
  return (
    <div className="subtitle-timing">
      <div className="reader-drawer-row">
        <span>Sync offset <strong className="mono">{formatOffsetLabel(offset)}</strong></span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setIndex(null); onChange(0); }}>Reset</button>
      </div>
      {Boolean(cues?.length) && (
        <button type="button" className="btn btn-sm" aria-expanded={Boolean(cue)} onClick={chooseLine}>
          {cue ? "Cancel" : "Sync to dialogue"}
        </button>
      )}
      {cue && cues && index !== null && (
        <div className="subtitle-dialogue">
          <p className="subtitle-note">Pause at the start of a line and find it below.</p>
          <div className="reader-drawer-row">
            <button type="button" className="btn btn-icon" aria-label="Previous subtitle line"
              disabled={index === 0} onClick={() => setIndex(index - 1)}><ChevronLeft size={16} /></button>
            <span aria-live="polite" dir="auto">{cue.text}</span>
            <button type="button" className="btn btn-icon" aria-label="Next subtitle line"
              disabled={index === cues.length - 1} onClick={() => setIndex(index + 1)}><ChevronRight size={16} /></button>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={sync}>Start this line now</button>
        </div>
      )}
      <div role="group" aria-label="Adjust subtitle timing">
        {[-500, -100, 100, 500].map(delta => (
          <button type="button" className="btn btn-sm" key={delta} onClick={() => onChange(offset + delta)}>
            {delta > 0 ? "+" : ""}{Math.abs(delta) === 500 ? delta / 1000 + "s" : delta + "ms"}
          </button>
        ))}
      </div>
    </div>
  );
}
