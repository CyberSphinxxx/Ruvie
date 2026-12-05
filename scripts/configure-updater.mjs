#!/usr/bin/env node
/**
 * One-command helper to configure Ruvie's GitHub Releases auto-updater.
 *
 * Generates an Ed25519 minisign keypair OUTSIDE the repository (in ~/.tauri/ruvie.key),
 * writes the public key and GitHub Releases `latest.json` endpoint into
 * `src-tauri/tauri.conf.json`, and prints the exact GitHub Actions Secrets to configure.
 *
 * Usage:
 *   npm run updater:setup -- --repo <github-owner>/<repo-name>
 *   npm run updater:setup -- --repo <github-owner>/<repo-name> --pubkey <existing-pubkey>
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const tauriConfPath = path.join(rootDir, 'src-tauri', 'tauri.conf.json');
const capabilitiesPath = path.join(rootDir, 'src-tauri', 'capabilities', 'default.json');

function parseArgs(argv) {
  const args = { repo: null, pubkey: null, keyPath: null };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--repo' && argv[i + 1]) {
      args.repo = argv[++i].trim();
    } else if (token === '--pubkey' && argv[i + 1]) {
      args.pubkey = argv[++i].trim();
    } else if (token === '--key-path' && argv[i + 1]) {
      args.keyPath = argv[++i].trim();
    }
  }
  return args;
}

function detectGitHubRepo() {
  const res = spawnSync('git', ['remote', 'get-url', 'origin'], {
    cwd: rootDir,
    encoding: 'utf8',
  });
  if (res.status !== 0) return null;
  const raw = (res.stdout || '').trim();
  const match = raw.match(/github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i);
  if (!match) return null;
  return `${match[1]}/${match[2]}`;
}

const args = parseArgs(process.argv.slice(2));
const repoSlug = args.repo || detectGitHubRepo();

if (!repoSlug || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repoSlug)) {
  console.error(
    'Usage: npm run updater:setup -- --repo <github-owner>/<repo-name> [--pubkey <existing-pubkey>]',
  );
  console.error('Example: npm run updater:setup -- --repo yourname/RuvieMoviePlayer');
  process.exit(1);
}

let pubkey = args.pubkey;
let generatedKeyPath = null;

if (pubkey !== null && (!pubkey || !/^[\x21-\x7e]+$/.test(pubkey))) {
  console.error(
    'Invalid --pubkey value: expected a non-empty printable ASCII key without whitespace.',
  );
  process.exit(1);
}

if (!pubkey) {
  const defaultKeyDir = path.join(os.homedir(), '.tauri');
  generatedKeyPath = args.keyPath ? path.resolve(args.keyPath) : path.join(defaultKeyDir, 'ruvie.key');
  const relativeKeyPath = path.relative(rootDir, generatedKeyPath);
  if (!relativeKeyPath.startsWith(`..${path.sep}`) && relativeKeyPath !== '..' && !path.isAbsolute(relativeKeyPath)) {
    console.error('Signing private keys must be stored outside the repository.');
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(generatedKeyPath), { recursive: true });

  if (fs.existsSync(`${generatedKeyPath}.pub`)) {
    pubkey = fs.readFileSync(`${generatedKeyPath}.pub`, 'utf8').trim();
    console.log(`Reusing existing public key from ${generatedKeyPath}.pub`);
  } else {
    if (fs.existsSync(generatedKeyPath)) {
      console.error('A private key already exists without its public key. Restore its matching public key; do not overwrite it.');
      process.exit(1);
    }
    console.log(`Generating new Tauri minisign keypair at ${generatedKeyPath} (outside repo)...`);
    const gen = spawnSync(
      process.execPath,
      [path.join(__dirname, 'run-with-rust.mjs'), 'npx', 'tauri', 'signer', 'generate', '-w', generatedKeyPath],
      { cwd: rootDir, stdio: 'inherit' },
    );
    if (gen.status !== 0) {
      console.error('Failed to generate Tauri signing keys.');
      process.exit(gen.status || 1);
    }
    if (!fs.existsSync(`${generatedKeyPath}.pub`)) {
      console.error(`Expected public key file at ${generatedKeyPath}.pub was not created.`);
      process.exit(1);
    }
    pubkey = fs.readFileSync(`${generatedKeyPath}.pub`, 'utf8').trim();
  }
}

const endpoint = `https://github.com/${repoSlug}/releases/latest/download/latest.json`;

// Update src-tauri/tauri.conf.json
const tauriConf = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
if (tauriConf.plugins?.updater?.pubkey && tauriConf.plugins.updater.pubkey !== pubkey) {
  console.error('This app already trusts a different signing key. Restore the matching private key instead of rotating it.');
  process.exit(1);
}
tauriConf.plugins = tauriConf.plugins || {};
tauriConf.plugins.updater = {
  ...(tauriConf.plugins.updater || {}),
  pubkey,
  endpoints: [endpoint],
  windows: {
    ...(tauriConf.plugins.updater?.windows || {}),
    installMode: 'passive',
  },
};
fs.writeFileSync(tauriConfPath, `${JSON.stringify(tauriConf, null, 2)}\n`, 'utf8');

// Allow opening the repo's GitHub Releases page via opener plugin
if (fs.existsSync(capabilitiesPath)) {
  const cap = JSON.parse(fs.readFileSync(capabilitiesPath, 'utf8'));
  const openerPerm = (cap.permissions || []).find(
    (p) => typeof p === 'object' && p && p.identifier === 'opener:allow-open-url',
  );
  const releasePattern = `https://github.com/${repoSlug}/releases/**`;
  if (openerPerm && Array.isArray(openerPerm.allow)) {
    if (!openerPerm.allow.some((entry) => entry.url === releasePattern)) {
      openerPerm.allow.push({ url: releasePattern });
      fs.writeFileSync(capabilitiesPath, `${JSON.stringify(cap, null, 2)}\n`, 'utf8');
    }
  }
}

console.log('\nRuvie GitHub Releases Auto-Updater configured!');
console.log(`  Release feed: ${endpoint}`);
console.log(`  Updated:      src-tauri/tauri.conf.json`);
console.log('\nNext steps to enable automatic updates on every GitHub Release:');
console.log(`  1. Open https://github.com/${repoSlug}/settings/secrets/actions`);
console.log(
  `  2. Add secret TAURI_SIGNING_PRIVATE_KEY with the contents of ${generatedKeyPath || 'your private key file'}`,
);
console.log(
  '  3. If you set a key password, add secret TAURI_SIGNING_PRIVATE_KEY_PASSWORD as well.',
);
console.log('  4. Commit src-tauri/tauri.conf.json (the public key is safe to commit; NEVER commit the private key).');
console.log('  5. Ask your agent to make a release, or follow docs/agent-releases.md.');
