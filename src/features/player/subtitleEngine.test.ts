import { describe, expect, it } from 'vitest';
import {
  convertClientAssFallbackToVtt,
  convertClientSrtFallbackToVtt,
  getActiveCues,
  parseVttOrSrtCues,
} from './subtitleEngine';

describe('subtitleEngine parsing and conversion', () => {
  it('ignores VTT NOTE, STYLE, and REGION blocks while parsing cues accurately', () => {
    const vtt = [
      '\uFEFFWEBVTT',
      '',
      'NOTE comment block with 00:00:01.000 --> 00:00:02.000 example',
      '',
      'STYLE',
      '::cue { color: yellow; }',
      '',
      'REGION',
      'id:top',
      '',
      '00:00:01.500 --> 00:00:04.000 align:middle',
      'First <i>visible</i> line',
    ].join('\n');

    const cues = parseVttOrSrtCues(vtt);
    expect(cues).toHaveLength(1);
    expect(cues[0]).toEqual({
      startSeconds: 1.5,
      endSeconds: 4.0,
      text: 'First visible line',
    });
  });

  it('strips ASS vector drawing commands while preserving spoken dialogue', () => {
    const ass = [
      '[Script Info]',
      'Title: Test',
      '',
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      'Dialogue: 0,0:00:02.00,0:00:05.00,Default,,0,0,0,,{\\pos(10,20)}Spoken{\\p1}m 0 0 l 50 50{\\p0} text\\NSecond',
    ].join('\n');

    const vtt = convertClientAssFallbackToVtt(ass);
    expect(vtt).toContain('00:00:02.000 --> 00:00:05.000');
    expect(vtt).toContain('Spoken text\nSecond');
    expect(vtt).not.toContain('m 0 0 l 50 50');
    expect(vtt).not.toContain('\\pos');
  });

  it('handles overlapping cues with exclusive end boundary and SRT fallback escaping', () => {
    const srt = [
      '1',
      '00:00:01,000 --> 00:00:03,000',
      'Line <A>',
      '',
      '2',
      '00:00:02,000 --> 00:00:04,000',
      'Line & B',
    ].join('\n');

    const vtt = convertClientSrtFallbackToVtt(srt);
    expect(vtt).toContain('Line &lt;A&gt;');
    expect(vtt).toContain('Line &amp; B');

    const cues = parseVttOrSrtCues(srt);
    expect(getActiveCues(cues, 2.5, 0)).toHaveLength(2);
    expect(getActiveCues(cues, 3.0, 0).map((c) => c.text)).toEqual(['Line & B']);
  });
});
