const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function verifySignature(bytes, encodedSignature, encodedPublicKey) {
  const publicLines = Buffer.from(encodedPublicKey, 'base64').toString().trim().split(/\r?\n/);
  const publicBytes = Buffer.from(publicLines.at(-1), 'base64');
  const lines = Buffer.from(encodedSignature, 'base64').toString().trim().split(/\r?\n/);
  const signature = Buffer.from(lines[1] ?? '', 'base64');
  if (publicBytes.length !== 42 || signature.length !== 74 || signature.subarray(0, 2).toString() !== 'ED' ||
      !publicBytes.subarray(2, 10).equals(signature.subarray(2, 10)) || !lines[2]?.startsWith('trusted comment: ')) {
    throw new Error('Invalid updater signature or signing key ID');
  }
  const publicKey = crypto.createPublicKey({
    key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), publicBytes.subarray(10)]),
    format: 'der', type: 'spki',
  });
  const digest = crypto.createHash('blake2b512').update(bytes).digest();
  const metadata = Buffer.concat([signature.subarray(10), Buffer.from(lines[2].slice('trusted comment: '.length))]);
  if (!crypto.verify(null, digest, publicKey, signature.subarray(10)) ||
      !crypto.verify(null, metadata, publicKey, Buffer.from(lines[3] ?? '', 'base64'))) {
    throw new Error('Updater signature verification failed');
  }
}

async function publishRelease({ github, context, core, tag, releaseId, buildRunId, sourceRoot = '.' }) {
  if (!/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag)) throw new Error('Invalid stable release tag');
  const config = JSON.parse(fs.readFileSync(path.join(sourceRoot, 'src-tauri/tauri.conf.json'), 'utf8'));
  if (config.version !== tag.slice(1)) throw new Error('Source version does not match the release tag');
  const notes = fs.readFileSync(path.join(sourceRoot, `releases/${tag}.md`), 'utf8');
  if (buildRunId) {
    let ref = (await github.rest.git.getRef({ ...context.repo, ref: `tags/${tag}` })).data.object;
    for (let depth = 0; ref.type === 'tag' && depth < 8; depth++) {
      ref = (await github.rest.git.getTag({ ...context.repo, tag_sha: ref.sha })).data.object;
    }
    if (ref.type !== 'commit') throw new Error('Release tag must point to a commit');
    const run = (await github.rest.actions.getWorkflowRun({ ...context.repo, run_id: Number(buildRunId) })).data;
    if (run.head_sha !== ref.sha || run.path !== '.github/workflows/release.yml' || run.event !== 'push') {
      throw new Error('Signed build run does not match the immutable release tag');
    }
    const jobs = await github.paginate(github.rest.actions.listJobsForWorkflowRun, {
      ...context.repo, run_id: Number(buildRunId), filter: 'latest',
    });
    for (const name of ['prepare', ...['x86_64-pc-windows-msvc', 'aarch64-apple-darwin', 'x86_64-apple-darwin', 'x86_64-unknown-linux-gnu'].map(target => `Build and sign (${target})`)]) {
      if (!jobs.some(job => job.name === name && job.conclusion === 'success')) throw new Error(`Required signed build did not pass: ${name}`);
    }
  }
  const releases = await github.paginate(github.rest.repos.listReleases, context.repo);
  const release = releases.find(item => item.tag_name === tag);
  if (!release || !release.draft || release.prerelease || (releaseId && release.id !== Number(releaseId))) {
    throw new Error('Expected an unpublished stable release draft');
  }
  for (const previous of releases.filter(item => !item.draft && !item.prerelease && /^v\d+\.\d+\.\d+$/.test(item.tag_name))) {
    const nextParts = config.version.split('.').map(Number);
    const previousParts = previous.tag_name.slice(1).split('.').map(Number);
    const index = nextParts.findIndex((part, i) => part !== previousParts[i]);
    if (index < 0 || nextParts[index] < previousParts[index]) throw new Error(`Release must be newer than ${previous.tag_name}`);
  }
  const assets = await github.paginate(github.rest.repos.listReleaseAssets, { ...context.repo, release_id: release.id });
  const download = async asset => Buffer.from((await github.rest.repos.getReleaseAsset({
    ...context.repo, asset_id: asset.id, headers: { accept: 'application/octet-stream' },
  })).data);
  const manifest = assets.find(asset => asset.name === 'latest.json');
  if (!manifest) throw new Error('Missing latest.json');
  const data = JSON.parse((await download(manifest)).toString());
  if (data.version !== config.version) throw new Error('Updater version does not match the release tag');
  for (const key of ['windows-x86_64', 'darwin-aarch64', 'darwin-x86_64', 'linux-x86_64']) {
    if (!data.platforms?.[key]) throw new Error(`Missing updater platform ${key}`);
  }
  const verified = new Set();
  for (const [key, entry] of Object.entries(data.platforms)) {
    if (!entry.signature) throw new Error(`Missing updater signature for ${key}`);
    const asset = findUpdaterAsset(assets, entry.url, context.repo, tag);
    const identity = `${entry.url}:${entry.signature}`;
    if (!verified.has(identity)) {
      verifySignature(await download(asset), entry.signature, config.plugins.updater.pubkey);
      verified.add(identity);
      core.info(`Verified updater signature for ${key}`);
    }
  }
  data.notes = notes;
  await github.rest.repos.deleteReleaseAsset({ ...context.repo, asset_id: manifest.id });
  const updated = Buffer.from(JSON.stringify(data, null, 2));
  await github.rest.repos.uploadReleaseAsset({
    ...context.repo, release_id: release.id, name: 'latest.json', data: updated,
    headers: { 'content-type': 'application/json', 'content-length': updated.length },
  });
  await github.rest.repos.updateRelease({
    ...context.repo, release_id: release.id, body: notes, draft: false, prerelease: false, make_latest: 'true',
  });
  core.info(`Published ${tag} after verifying ${verified.size} signed updater packages`);
}

function findUpdaterAsset(assets, url, repo, tag) {
  const prefix = `https://github.com/${repo.owner}/${repo.repo}/releases/download/${tag}/`;
  if (typeof url !== 'string' || !url.startsWith(prefix)) throw new Error('Invalid updater download URL');
  // GitHub uses an untagged-* download URL for draft assets. Match the exact
  // canonical filename now; publishing switches that asset to the tag URL.
  const name = decodeURIComponent(url.slice(prefix.length));
  const asset = assets.find(item => item.name === name);
  if (!asset?.size) throw new Error('Updater asset is missing or empty');
  return asset;
}

module.exports = { publishRelease, verifySignature, findUpdaterAsset };
