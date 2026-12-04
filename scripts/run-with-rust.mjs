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

const child = spawn(cmd, args, {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  cwd: rootDir,
  env,
});

child.on('exit', (code) => {
  process.exit(code ?? 1);
});
