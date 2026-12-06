import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { gunzipSync } from 'node:zlib';
const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const target = process.argv[2];
if (!target || !/^(x86_64|aarch64)-(pc-windows-msvc|apple-darwin|unknown-linux-gnu)$/.test(target)) throw new Error('A supported Rust target is required.');
const platform = target.includes('windows') ? 'win32' : target.includes('apple') ? 'darwin' : 'linux';
const arch = target.startsWith('aarch64') ? 'arm64' : 'x64';
const binary = path.join(root, 'src-tauri/binaries', `ruvie-ffmpeg-${target}${platform === 'win32' ? '.exe' : ''}`);
const notices = path.join(root, 'src-tauri/resources/ffmpeg');
await fs.mkdir(path.dirname(binary), { recursive: true });
await fs.mkdir(notices, { recursive: true });
if (platform === process.platform && arch === process.arch) {
  const installed = require('ffmpeg-static');
  await fs.copyFile(installed, binary);
  for (const suffix of ['LICENSE', 'README']) await fs.copyFile(`${installed}.${suffix}`, path.join(notices, suffix));
} else {
  // Match the exact binary release pinned by the installed, lockfile-controlled package.
  const release = require('ffmpeg-static/package.json')['ffmpeg-static']['binary-release-tag'];
  const base = `https://github.com/eugeneware/ffmpeg-static/releases/download/${release}`;
  for (const [asset, destination, compressed] of [
    [`ffmpeg-${platform}-${arch}.gz`, binary, true],
    [`${platform}-${arch}.LICENSE`, path.join(notices, 'LICENSE'), false],
    [`${platform}-${arch}.README`, path.join(notices, 'README'), false],
  ]) {
    const response = await fetch(`${base}/${asset}`, { signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw new Error(`Could not prepare FFmpeg for ${target}: HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    await fs.writeFile(destination, compressed ? gunzipSync(bytes) : bytes);
  }
}
await fs.chmod(binary, 0o755);
