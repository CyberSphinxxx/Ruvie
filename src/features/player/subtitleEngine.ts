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
  const rawParts = hms.split(':').map((p) => p.trim());
  if (rawParts.some((p) => !/^\d+$/.test(p))) return null;
  const parts = rawParts.map((p) => Number(p));

  let base = 0;
  if (parts.length === 2) {
    if (parts[0] >= 60 || parts[1] >= 60) return null;
    base = parts[0] * 60 + parts[1];
  } else if (parts.length === 3) {
    if (parts[1] >= 60 || parts[2] >= 60) return null;
    base = parts[0] * 3600 + parts[1] * 60 + parts[2];
  } else {
    return null;
  }

  const msDigits = msRaw.replace(/[^0-9]/g, '').slice(0, 3).padEnd(3, '0');
  const ms = Number(msDigits);
  return base + (Number.isFinite(ms) ? ms / 1000 : 0);
}

function stripTagsAndTimestamps(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<\d{2}:\d{2}(?::\d{2})?\.\d{3}>/g, '')
    .replace(/<\/?(?:i|b|u|s|em|strong|c|v|ruby|rt|rp|lang|font|span|div|br)\b[^>]*>/gi, (tag) =>
      tag.toLowerCase().startsWith('<br') ? '\n' : '',
    )
    .replace(/\n[ \t]*\n+/g, '\n');
}

function unescapeEntitiesOnce(raw: string): string {
  return raw
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .trim();
}

function cleanCueText(raw: string): string {
  return unescapeEntitiesOnce(stripTagsAndTimestamps(raw));
}

export function parseVttOrSrtCues(rawText: string): SubtitleCue[] {
  const norm = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const blocks = norm.split(/\n[ \t]*\n+/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);
    if (lines.length === 0) continue;
    const headUpper = lines[0].trim().toUpperCase();
    if (
      headUpper === 'NOTE' ||
      headUpper.startsWith('NOTE ') ||
      headUpper.startsWith('NOTE\t') ||
      headUpper === 'STYLE' ||
      headUpper.startsWith('STYLE ') ||
      headUpper === 'REGION' ||
      headUpper.startsWith('REGION ') ||
      headUpper === 'WEBVTT' ||
      headUpper.startsWith('WEBVTT ') ||
      headUpper.startsWith('WEBVTT\t')
    ) {
      continue;
    }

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
  return cues.filter((c) => lookup >= c.startSeconds && lookup < c.endSeconds);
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

function escapeVttCueBody(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n{2,}/g, '\n');
}

export function convertClientSrtFallbackToVtt(rawText: string): string {
  const norm = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  const cues = parseVttOrSrtCues(norm);
  return (
    'WEBVTT\n\n' +
    cues
      .map(
        (c) =>
          `${formatVttTime(c.startSeconds)} --> ${formatVttTime(c.endSeconds)}\n${escapeVttCueBody(c.text)}`,
      )
      .join('\n\n')
  );
}

function stripAssTagsAndDrawings(raw: string): string {
  let out = '';
  let inBraces = false;
  let drawing = false;
  let tagBuf = '';
  for (const ch of raw) {
    if (ch === '{' && !inBraces) {
      inBraces = true;
      tagBuf = '';
    } else if (ch === '}' && inBraces) {
      inBraces = false;
      const matches = tagBuf.match(/\\[pP](\d+)/g);
      if (matches && matches.length > 0) {
        const last = matches[matches.length - 1];
        drawing = last.slice(2) !== '0';
      }
      tagBuf = '';
    } else if (inBraces) {
      tagBuf += ch;
    } else if (!drawing) {
      out += ch;
    }
  }
  return out;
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

      const stripped = stripAssTagsAndDrawings(parts[tIdx])
        .replace(/\\N/g, '\n')
        .replace(/\\n/g, '\n')
        .replace(/\\h/g, ' ');
      const text = cleanCueText(stripped).replace(/\n{2,}/g, '\n').trim();
      if (!text) continue;
      cues.push({ startSeconds, endSeconds, text });
    }
  }
  cues.sort((a, b) => a.startSeconds - b.startSeconds);
  return (
    'WEBVTT\n\n' +
    cues
      .map(
        (c) =>
          `${formatVttTime(c.startSeconds)} --> ${formatVttTime(c.endSeconds)}\n${escapeVttCueBody(c.text)}`,
      )
      .join('\n\n')
  );
}
