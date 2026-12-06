import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogRequest } from './api/catalog.mjs';
const request = (query, method = 'GET') => new Request(`https://ruvie.invalid/api/catalog?${query}`, { method });
test('public callers get metadata without receiving or supplying the application token', async () => {
  const response = await catalogRequest(request('path=tv/123/season/2&language=en-US'), 'synthetic-test-token', async (url, options) => {
    assert.equal(url.origin, 'https://api.themoviedb.org');
    assert.equal(url.pathname, '/3/tv/123/season/2');
    assert.equal(options.headers.Authorization, 'Bearer synthetic-test-token');
    assert.equal(options.redirect, 'error');
    return Response.json({ episodes: [] });
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { episodes: [] });
  assert.match(response.headers.get('CDN-Cache-Control'), /s-maxage/);
  assert.equal(response.headers.get('Authorization'), null);
});
test('rejects mutations, arbitrary paths, token overrides, traversal, and invalid pagination', async () => {
  for (const query of ['path=account/1', 'path=https://evil.invalid', 'path=movie/1/../2', 'path=movie/1&api_key=secret', 'path=movie/1&page=99999']) {
    const result = await catalogRequest(request(query), 'test', () => { throw new Error('must not fetch'); });
    assert.ok([400, 404].includes(result.status));
  }
  assert.equal((await catalogRequest(request('path=movie/1', 'POST'), 'test')).status, 405);
});
test('upstream errors never expose origin headers, tokens, or bodies', async () => {
  const result = await catalogRequest(request('path=movie/1'), 'test', async () => new Response('sensitive origin failure', { status: 401 }));
  assert.equal(result.status, 502);
  assert.doesNotMatch(await result.text(), /sensitive/);
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
});
