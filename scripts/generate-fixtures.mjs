/**
 * Generates 100% self-owned synthetic test media fixtures (SMPTE bars + sine tone)
 * using local dev-only `ffmpeg-static`:
 *   - fixtures/video/sample-bars.mp4   (H.264 Baseline + AAC, faststart)
 *   - fixtures/video/sample-bars.webm  (VP8 + Vorbis/Opus)
 *   - fixtures/video/sample-bars.vtt   (WebVTT captions)
 *   - fixtures/hls/sample-vod/index.m3u8 + seg_000.ts..seg_002.ts (Clear HLS VOD)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const videoDir = path.join(rootDir, 'fixtures', 'video');
const hlsDir = path.join(rootDir, 'fixtures', 'hls', 'sample-vod');

fs.mkdirSync(videoDir, { recursive: true });
fs.mkdirSync(hlsDir, { recursive: true });

if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
  console.error('ffmpeg-static binary not found. Run npm install first.');
  process.exit(1);
}

function runFfmpeg(args) {
  execFileSync(ffmpegPath, ['-y', '-hide_banner', '-loglevel', 'error', ...args], {
    stdio: 'inherit',
  });
}

const mp4Path = path.join(videoDir, 'sample-bars.mp4');
console.log('Generating synthetic MP4 fixture:', mp4Path);
runFfmpeg([
  '-f', 'lavfi', '-i', 'smptebars=duration=6:size=640x360:rate=30',
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6',
  '-c:v', 'libx264', '-profile:v', 'baseline', '-level', '3.0', '-pix_fmt', 'yuv420p',
  '-g', '30', '-keyint_min', '30',
  '-c:a', 'aac', '-b:a', '96k',
  '-movflags', '+faststart',
  mp4Path,
]);

const webmPath = path.join(videoDir, 'sample-bars.webm');
console.log('Generating synthetic WebM fixture:', webmPath);
runFfmpeg([
  '-f', 'lavfi', '-i', 'testsrc=duration=6:size=640x360:rate=30',
  '-f', 'lavfi', '-i', 'sine=frequency=523:duration=6',
  '-c:v', 'libvpx', '-b:v', '400k', '-pix_fmt', 'yuv420p',
  '-c:a', 'libopus', '-b:a', '64k',
  webmPath,
]);

const hlsManifest = path.join(hlsDir, 'index.m3u8');
console.log('Generating clear HLS VOD fixture:', hlsManifest);
runFfmpeg([
  '-i', mp4Path,
  '-c:v', 'copy',
  '-c:a', 'copy',
  '-f', 'hls',
  '-hls_time', '2',
  '-hls_playlist_type', 'vod',
  '-hls_segment_filename', path.join(hlsDir, 'seg_%03d.ts'),
  hlsManifest,
]);

const vttPath = path.join(videoDir, 'sample-bars.vtt');
const vttContent = `WEBVTT

00:00:00.200 --> 00:00:02.000
Ruvie Synthetic Test Pattern — Segment 1 (0–2s)

00:00:02.100 --> 00:00:04.000
Seek and Byte-Range Verification — Segment 2 (2–4s)

00:00:04.100 --> 00:00:05.900
Offline Local Playback Proof — Segment 3 (4–6s)
`;
fs.writeFileSync(vttPath, vttContent, 'utf8');
console.log('Generated WebVTT caption fixture:', vttPath);
console.log('All synthetic video fixtures generated successfully.');
