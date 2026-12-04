import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const localCargoHome = path.join(rootDir, '.toolchains', 'cargo');
const localRustupHome = path.join(rootDir, '.toolchains', 'rustup');
const localCargoBin = path.join(localCargoHome, 'bin');

const env = { ...process.env };
if (fs.existsSync(localCargoBin)) {
  env.CARGO_HOME = env.CARGO_HOME || localCargoHome;
  env.RUSTUP_HOME = env.RUSTUP_HOME || localRustupHome;
  env.PATH = `${localCargoBin}${path.delimiter}${env.PATH || ''}`;
}

const [, , cmd, ...args] = process.argv;
if (!cmd) {
  console.error('Usage: node scripts/run-with-rust.mjs <command> [...args]');
  process.exit(1);
}

// Invoke the project's installed Tauri CLI directly. This also works on Windows
// hosts where npm is available but npx.cmd is not on the child process PATH.
const isLocalTauri = cmd === 'npx' && args[0] === 'tauri';
const executable = isLocalTauri ? process.execPath : cmd;
const commandArgs = isLocalTauri
  ? [path.join(rootDir, 'node_modules', '@tauri-apps', 'cli', 'tauri.js'), ...args.slice(1)]
  : args;

const child = spawn(executable, commandArgs, {
  stdio: 'inherit',
  shell: process.platform === 'win32' && /\.(cmd|bat)$/i.test(executable),
  cwd: rootDir,
  env,
});

child.on('exit', (code) => {
  process.exit(code ?? 1);
});
