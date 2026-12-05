import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareRelease, validateRelease, validateNotes } from './release.mjs';

const notes = "Enjoy a calmer movie night with Ruvie.\n\n## What's new\n- See what changed in each release from Settings.\n\n## Improvements and fixes\n- Updates wait until you finish watching or reading.\n";

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruvie-release-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'src-tauri'));
  const files = {
    'package.json': JSON.stringify({ version: '0.1.0' }),
    'package-lock.json': JSON.stringify({ version: '0.1.0', packages: { '': { version: '0.1.0' } } }),
    'Cargo.toml': '[workspace.package]\nversion = "0.1.0"\n',
    'Cargo.lock': '[[package]]\nname = "ruvie"\nversion = "0.1.0"\n\n[[package]]\nname = "ruvie-core"\nversion = "0.1.0"\n',
    'src-tauri/tauri.conf.json': JSON.stringify({ version: '0.1.0', plugins: { updater: { pubkey: '', endpoints: ['https://github.com/acme/ruvie/releases/latest/download/latest.json'] } } }),
    'notes.md': notes,
  };
  for (const [file, content] of Object.entries(files)) fs.writeFileSync(path.join(root, file), content);
  return root;
}

test('prepares matching versions and locks and preserves user-facing notes', (t) => {
  const root = fixture(t);
  prepareRelease(root, '0.2.0', 'notes.md');
  assert.equal(validateRelease(root, { tag: 'v0.2.0', requireSigning: false }).version, '0.2.0');
  assert.equal(fs.readFileSync(path.join(root, 'releases/v0.2.0.md'), 'utf8'), notes);
  assert.throws(() => validateRelease(root, { tag: 'v0.3.0', requireSigning: false }), /Tag/);
  assert.throws(() => validateRelease(root, { repository: 'acme/ruvie' }), /signing public key/);
  assert.throws(() => validateRelease(root, { repository: 'different/repository' }), /feed must point/);
  const pkg = path.join(root, 'package.json');
  fs.writeFileSync(pkg, '{"version":"0.3.0"}');
  assert.throws(() => validateRelease(root, { requireSigning: false }), /versions must match/);
});

test('rejects lower, equal, prerelease, and malformed versions before editing files', (t) => {
  const root = fixture(t);
  for (const version of ['0.0.9', '0.1.0', '0.2.0-beta.1', '01.2.3', '../../bad']) {
    assert.throws(() => prepareRelease(root, version, 'notes.md'));
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'package.json'))).version, '0.1.0');
  }
});

test('rejects placeholders and incomplete notes', () => {
  assert.throws(() => validateNotes('Automatic signed desktop release.'));
  assert.throws(() => validateNotes(`${notes}\nTODO`));
});
