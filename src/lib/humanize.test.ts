import { describe, expect, it } from 'vitest';
import { humanizeError, sanitizeFilename } from './humanize';

describe('humanizeError and sanitizeFilename', () => {
  it('scopes locate-file guidance to local missing files and leaves non-local SOURCE_UNAVAILABLE clear', () => {
    const missingFile = humanizeError({
      code: 'SOURCE_UNAVAILABLE',
      message: 'Local file is missing on disk',
    });
    expect(missingFile.title).toBe('File or link unavailable');
    expect(missingFile.message).toMatch(/Locate file/i);

    const genericUnavailable = humanizeError({
      code: 'SOURCE_UNAVAILABLE',
      message: 'Playlist was deleted on another device',
    });
    expect(genericUnavailable.title).toBe('Unavailable');
    expect(genericUnavailable.message).toBe('Playlist was deleted on another device');
    expect(genericUnavailable.message).not.toMatch(/Locate file/i);
  });

  it('replaces "an HTTPS" cleanly in INVALID_INPUT and handles empty fallback', () => {
    const res = humanizeError({
      code: 'INVALID_INPUT',
      message: 'Please enter an HTTPS link.',
    });
    expect(res.message).toBe('Please enter a web link.');

    const empty = humanizeError({
      code: 'INVALID_INPUT',
      message: '   ',
    });
    expect(empty.message).toBe('Please check your entry and try again.');
  });

  it('strips 0x7f, truncates before trimming trailing dots, and neutralizes Windows reserved names', () => {
    expect(sanitizeFilename('Demo\x7f\u0007Film')).toBe('Demo Film');
    expect(sanitizeFilename('Title ' + '.'.repeat(120))).toBe('Title');
    expect(sanitizeFilename('CON')).toBe('_CON');
    expect(sanitizeFilename('lpt1.txt')).toBe('_lpt1.txt');
    expect(sanitizeFilename('...   ', 'fallback-name')).toBe('fallback-name');
  });
});
