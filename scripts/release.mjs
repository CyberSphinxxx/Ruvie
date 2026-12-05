import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const readJson = (root, file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');
const write = (root, file, content) => fs.writeFileSync(path.join(root, file), content);
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

export function validateNotes(notes) {
  if (notes.trim().length < 80 || !/^## What's new\s*$/m.test(notes) || !/^## Improvements and fixes\s*$/m.test(notes) || /\b(TODO|TBD|PLACEHOLDER)\b/i.test(notes)) {
    throw new Error("Write complete, user-facing notes with ‘## What's new’ and ‘## Improvements and fixes’ headings. No placeholders.");
  }
}

function versions(root) {
  const pkg = readJson(root, 'package.json');
  const config = readJson(root, 'src-tauri/tauri.conf.json');
  const cargo = read(root, 'Cargo.toml');
  const version = cargo.match(/\[workspace\.package\][\s\S]*?version\s*=\s*"([^"]+)"/)?.[1];
  return { pkg, config, cargo, version };
}

export function validateRelease(root, { tag, requireSigning = true, repository = process.env.GITHUB_REPOSITORY } = {}) {
  const { pkg, config, version } = versions(root);
  if (!stableVersion.test(pkg.version) || config.version !== pkg.version || version !== pkg.version) throw new Error('Release versions must match in package.json, Cargo.toml, and tauri.conf.json.');
  if (tag && tag !== `v${version}`) throw new Error(`Tag ${tag} does not match v${version}.`);
  const lock = readJson(root, 'package-lock.json');
  if (lock.version !== version || lock.packages[''].version !== version) throw new Error('package-lock.json version is out of sync.');
  const cargoLock = read(root, 'Cargo.lock').replace(/\r\n/g, '\n');
  for (const name of ['ruvie', 'ruvie-core']) {
    if (!cargoLock.includes(`name = "${name}"\nversion = "${version}"`)) throw new Error(`Cargo.lock version for ${name} is out of sync.`);
  }
  validateNotes(read(root, `releases/v${version}.md`));
  if (requireSigning) {
    const updater = config.plugins?.updater;
    const endpoint = updater?.endpoints?.[0];
    if (!/^https:\/\/github\.com\/(?!OWNER\/)[\w.-]+\/[\w.-]+\/releases\/latest\/download\/latest\.json$/.test(endpoint ?? '')) throw new Error('Configure the GitHub updater feed before releasing.');
    if (repository && endpoint !== `https://github.com/${repository}/releases/latest/download/latest.json`) throw new Error('Updater feed must point to this GitHub repository.');
    if (!Buffer.from(updater.pubkey ?? '', 'base64').toString().startsWith('untrusted comment:')) throw new Error('Updater signing public key is missing or invalid. Run npm run updater:setup first.');
  }
  return { version, notesPath: `releases/v${version}.md` };
}

export function prepareRelease(root, nextVersion, notesFile) {
  if (!stableVersion.test(nextVersion ?? '')) throw new Error('Use a stable version such as 0.2.0.');
  const { pkg, config, cargo } = versions(root);
  const oldParts = pkg.version.split('.').map(Number);
  const nextParts = nextVersion.split('.').map(Number);
  const firstDifference = nextParts.findIndex((part, index) => part !== oldParts[index]);
  if (firstDifference < 0 || nextParts[firstDifference] < oldParts[firstDifference]) throw new Error('The release version must be newer than the current version.');
  if (!notesFile) throw new Error('Supply --notes <path> with the user-facing release notes.');
  const notes = fs.readFileSync(path.resolve(root, notesFile), 'utf8');
  validateNotes(notes);
  const lock = readJson(root, 'package-lock.json');
  const cargoLock = read(root, 'Cargo.lock').replace(/(name = "(?:ruvie|ruvie-core)"\r?\nversion = ")[^"]+/g, `$1${nextVersion}`);
  pkg.version = config.version = lock.version = lock.packages[''].version = nextVersion;
  write(root, 'package.json', json(pkg));
  write(root, 'package-lock.json', json(lock));
  write(root, 'src-tauri/tauri.conf.json', json(config));
  write(root, 'Cargo.toml', cargo.replace(/(\[workspace\.package\][\s\S]*?version\s*=\s*")[^"]+/, `$1${nextVersion}`));
  write(root, 'Cargo.lock', cargoLock);
  fs.mkdirSync(path.join(root, 'releases'), { recursive: true });
  write(root, `releases/v${nextVersion}.md`, `${notes.trim()}\n`);
  return validateRelease(root, { requireSigning: false });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const [command, ...args] = process.argv.slice(2);
    const value = (flag) => args[args.indexOf(flag) + 1];
    const result = command === 'prepare' ? prepareRelease(root, args[0], args.includes('--notes') ? value('--notes') : null)
      : command === 'check' ? validateRelease(root, { tag: args.includes('--tag') ? value('--tag') : undefined })
        : (() => { throw new Error('Usage: release.mjs prepare <version> --notes <path> | check [--tag v<version>]'); })();
    console.log(`Release v${result.version} validated. Notes: ${result.notesPath}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
