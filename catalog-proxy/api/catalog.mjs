// Only public catalog reads are exposed. The application token stays on the server.
const routes = [
  /^\/(search\/(movie|tv|multi)|discover\/(movie|tv))$/,
  /^\/(movie|tv)\/[1-9]\d*(\/(images|credits|recommendations|external_ids))?$/,
  /^\/tv\/[1-9]\d*\/season\/\d+$/,
  /^\/collection\/[1-9]\d*$/,
];
const parameters = new Set([
  'language', 'include_image_language', 'query', 'page', 'include_adult',
  'sort_by', 'with_genres', 'with_original_language', 'vote_count.gte',
  'with_runtime.lte', 'with_runtime.gte', 'first_air_date.gte',
  'first_air_date.lte', 'primary_release_date.gte', 'primary_release_date.lte',
]);
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
};
const failure = (status, message) => new Response(JSON.stringify({ message }), {
  status, headers: { ...headers, 'Cache-Control': 'no-store' },
});

export async function catalogRequest(request, token, fetcher = fetch) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'GET') return failure(405, 'Only catalog reads are supported.');
  const input = new URL(request.url);
  const path = '/' + (input.searchParams.get('path') ?? '').replace(/^\/+/, '');
  if (!routes.some((route) => route.test(path))) return failure(404, 'Unknown catalog route.');
  const upstream = new URL('https://api.themoviedb.org/3' + path);
  for (const [key, value] of input.searchParams) {
    if (key === 'path') continue;
    if (!parameters.has(key) || value.length > 300 || /[\u0000-\u001f]/.test(value))
      return failure(400, 'Invalid catalog parameters.');
    upstream.searchParams.set(key, value);
  }
  const page = Number(upstream.searchParams.get('page') ?? 1);
  if (!Number.isInteger(page) || page < 1 || page > 500)
    return failure(400, 'Invalid catalog page.');
  upstream.searchParams.set('include_adult', 'false');
  if (!token?.trim()) return failure(503, 'The catalog service is being configured. Try again later.');
  try {
    const result = await fetcher(upstream, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token.trim()}` },
      redirect: 'error', signal: AbortSignal.timeout(15000),
    });
    if (result.status === 429) return failure(429, 'The catalog is busy. Try again shortly.');
    if (!result.ok) return failure(result.status === 404 ? 404 : 502, 'The catalog could not load this title.');
    // Bound the response even if the origin omits Content-Length.
    const reader = result.body?.getReader();
    if (!reader) return failure(502, 'The catalog returned an empty response.');
    const chunks = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 4 * 1024 * 1024) {
        await reader.cancel();
        return failure(502, 'The catalog response was too large.');
      }
      chunks.push(value);
    }
    return new Response(new Blob(chunks), { headers: {
      ...headers,
      'Cache-Control': 'public, max-age=300',
      'CDN-Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    } });
  } catch {
    return failure(502, 'The catalog is temporarily unavailable. Try again later.');
  }
}

export default async function handler(req, res) {
  // Never forward incoming cookies, authorization, or arbitrary destinations.
  const result = await catalogRequest(new Request(new URL(req.url, 'https://ruvie.invalid'), {
    method: req.method,
  }), process.env.TMDB_READ_ACCESS_TOKEN);
  res.statusCode = result.status;
  result.headers.forEach((value, name) => res.setHeader(name, value));
  res.end(Buffer.from(await result.arrayBuffer()));
}
