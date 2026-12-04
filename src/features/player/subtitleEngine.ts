export interface SubtitleCue {
  startSeconds: number;
  endSeconds: number;
  text: string;
}

export interface SubtitleStyleSettings {
  fontSizePct: number;
  textColor: string;
  bgOpacityPct: number;
  bottomMarginPct: number;
}

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyleSettings = {
  fontSizePct: 100,
  textColor: '#ffffff',
  bgOpacityPct: 75,
  bottomMarginPct: 6,
};

function parseTimestampSeconds(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  const [hms, msRaw = '0'] = cleaned.split('.');
  const parts = hms.split(':').map((p) => Number(p.trim()));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;

  let base = 0;
  if (parts.length === 2) {
    base = parts[0] * 60 + parts[1];
  } else if (parts.length === 3) {
    base = parts[0] * 3600 + parts[1] * 60 + parts[2];
  } else {
    return null;
  }

  const msDigits = msRaw.replace(/[^0-9]/g, '').slice(0, 3).padEnd(3, '0');
  const ms = Number(msDigits);
  return base + (Number.isFinite(ms) ? ms / 1000 : 0);
}

function cleanCueText(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<\/?(?:i|b|u|s|em|strong|c|v|ruby|rt|rp|lang|font|span|div|br)\b[^>]*>/gi, (tag) =>
      tag.toLowerCase().startsWith('<br') ? '\n' : '',
    )
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .trim();
}

export function parseVttOrSrtCues(rawText: string): SubtitleCue[] {
  const norm = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const blocks = norm.split(/\n[ \t]*\n+/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    const tsIdx = lines.findIndex((l) => l.includes('-->'));
    if (tsIdx < 0) continue;

    const line = lines[tsIdx];
    const [startRaw, restRaw] = line.split('-->');
    if (!startRaw || !restRaw) continue;
    const endRaw = restRaw.trim().split(/\s+/)[0];
    const startSeconds = parseTimestampSeconds(startRaw);
    const endSeconds = parseTimestampSeconds(endRaw);
    if (startSeconds === null || endSeconds === null || endSeconds <= startSeconds) continue;

    const text = cleanCueText(lines.slice(tsIdx + 1).join('\n'));
    if (!text) continue;
    cues.push({ startSeconds, endSeconds, text });
  }

  cues.sort((a, b) => a.startSeconds - b.startSeconds);
  return cues;
}

/**
 * Returns cues visible at `currentTimeSeconds` shifted by `offsetMs`.
 * Negative offset shows cues earlier; positive offset delays cues later.
 */
export function getActiveCues(
  cues: SubtitleCue[],
  currentTimeSeconds: number,
  offsetMs: number,
): SubtitleCue[] {
  if (cues.length === 0 || !Number.isFinite(currentTimeSeconds)) return [];
  const lookup = currentTimeSeconds - offsetMs / 1000;
  return cues.filter((c) => lookup >= c.startSeconds && lookup <= c.endSeconds);
}

export function formatOffsetLabel(offsetMs: number): string {
  if (offsetMs === 0) return '0 ms';
  return offsetMs > 0 ? `+${offsetMs} ms` : `${offsetMs} ms`;
}

export function formatVttTime(sec: number): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const ms = totalMs % 1000;
  const total = Math.floor(totalMs / 1000);
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export function convertClientSrtFallbackToVtt(rawText: string): string {
  const norm = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  const cues = parseVttOrSrtCues(norm);
  return (
    'WEBVTT\n\n' +
    cues.map((c) => `${formatVttTime(c.startSeconds)} --> ${formatVttTime(c.endSeconds)}\n${c.text}`).join('\n\n')
  );
}

export function convertClientAssFallbackToVtt(rawText: string): string {
  const norm = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  let inEvents = false;
  let cols = ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
  const cues: SubtitleCue[] = [];

  for (const line of norm.split('\n')) {
    const t = line.trim();
    if (t.startsWith('[') && t.endsWith(']')) {
      inEvents = t.toLowerCase() === '[events]';
      continue;
    }
    if (!inEvents) continue;
    if (t.toLowerCase().startsWith('format:')) {
      cols = t
        .slice(7)
        .split(',')
        .map((c) => c.trim().toLowerCase());
      continue;
    }
    if (t.toLowerCase().startsWith('dialogue:')) {
      const rest = t.slice(9);
      const colCount = Math.max(1, cols.length);
      const parts: string[] = [];
      let rem = rest;
      for (let i = 0; i < colCount - 1; i += 1) {
        const comma = rem.indexOf(',');
        if (comma < 0) break;
        parts.push(rem.slice(0, comma));
        rem = rem.slice(comma + 1);
      }
      parts.push(rem);
      if (parts.length < colCount) continue;

      const sIdx = Math.max(0, cols.indexOf('start'));
      const eIdx = Math.max(0, cols.indexOf('end'));
      const tIdx = cols.indexOf('text') >= 0 ? cols.indexOf('text') : colCount - 1;
      const startSeconds = parseTimestampSeconds(parts[sIdx]);
      const endSeconds = parseTimestampSeconds(parts[eIdx]);
      if (startSeconds === null || endSeconds === null || endSeconds <= startSeconds) continue;

      const text = cleanCueText(
        parts[tIdx]
          .replace(/\{[^}]*\}/g, '')
          .replace(/\\N/g, '\n')
          .replace(/\\n/g, '\n')
          .replace(/\\h/g, ' '),
      );
      if (!text) continue;
      cues.push({ startSeconds, endSeconds, text });
    }
  }
  cues.sort((a, b) => a.startSeconds - b.startSeconds);
  return (
    'WEBVTT\n\n' +
    cues.map((c) => `${formatVttTime(c.startSeconds)} --> ${formatVttTime(c.endSeconds)}\n${c.text}`).join('\n\n')
  );
}
