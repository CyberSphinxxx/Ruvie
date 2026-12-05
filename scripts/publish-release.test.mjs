import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const { verifySignature, findUpdaterAsset } = createRequire(import.meta.url)('./publish-release.cjs');
// Public fixture signed by the official Tauri CLI with a disposable test key.
// Its private key was deleted immediately after generation.
const fixture = JSON.parse(fs.readFileSync(new URL('../fixtures/updater-signature.json', import.meta.url), 'utf8'));

test('matches a draft asset to its future canonical download URL without accepting another repository or tag', () => {
  const repo = { owner: 'acme', repo: 'ruvie' };
  const asset = { name: 'Ruvie_1.0.0_x64-setup.exe', size: 123,
    browser_download_url: 'https://github.com/acme/ruvie/releases/download/untagged-example/Ruvie_1.0.0_x64-setup.exe' };
  const url = 'https://github.com/acme/ruvie/releases/download/v1.0.0/Ruvie_1.0.0_x64-setup.exe';
  assert.equal(findUpdaterAsset([asset], url, repo, 'v1.0.0'), asset);
  assert.throws(() => findUpdaterAsset([asset], url.replace('/acme/', '/other/'), repo, 'v1.0.0'), /Invalid updater download URL/);
  assert.throws(() => findUpdaterAsset([asset], url, repo, 'v1.0.1'), /Invalid updater download URL/);
  assert.throws(() => findUpdaterAsset([], url, repo, 'v1.0.0'), /missing or empty/);
});

test('accepts a prehashed signature produced by the official updater signer', () => {
  assert.doesNotThrow(() => verifySignature(Buffer.from(fixture.payload, 'base64'), fixture.signature, fixture.publicKey));
});

test('rejects modified installer bytes', () => {
  const bytes = Buffer.from(fixture.payload, 'base64');
  bytes[0] ^= 1;
  assert.throws(() => verifySignature(bytes, fixture.signature, fixture.publicKey), /verification failed/);
});

test('rejects modified trusted metadata', () => {
  const lines = Buffer.from(fixture.signature, 'base64').toString().split(/\r?\n/);
  lines[2] += ' modified';
  const modified = Buffer.from(lines.join('\n')).toString('base64');
  assert.throws(() => verifySignature(Buffer.from(fixture.payload, 'base64'), modified, fixture.publicKey), /verification failed/);
});

test('rejects a different signing key and malformed signatures', () => {
  const lines = Buffer.from(fixture.publicKey, 'base64').toString().trim().split(/\r?\n/);
  const publicBytes = Buffer.from(lines.at(-1), 'base64');
  publicBytes[2] ^= 1;
  lines[lines.length - 1] = publicBytes.toString('base64');
  const wrongKey = Buffer.from(lines.join('\n')).toString('base64');
  assert.throws(() => verifySignature(Buffer.from(fixture.payload, 'base64'), fixture.signature, wrongKey), /signing key ID/);
  assert.throws(() => verifySignature(Buffer.from(fixture.payload, 'base64'), 'invalid', fixture.publicKey));
});
