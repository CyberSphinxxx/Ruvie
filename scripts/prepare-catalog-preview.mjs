// Optional local design preview. The credential is read once from stdin and is
// never stored. Only public catalog metadata is written to the ignored cache.
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readSecret } from "./read-secret.mjs";
export async function prepareCatalog(token) {
  if (!token) throw new Error("A TMDB credential is required.");
  async function get(path) {
    const response = await fetch(`https://api.themoviedb.org/3${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok)
      throw new Error(`TMDB returned status ${response.status}.`);
    return response.json();
  }
  const [movies, series, anime, spotlight] = await Promise.all([
    get(
      "/discover/movie?include_adult=false&language=en-US&sort_by=popularity.desc",
    ),
    get(
      "/discover/tv?include_adult=false&language=en-US&sort_by=popularity.desc",
    ),
    get(
      "/discover/tv?include_adult=false&language=en-US&sort_by=popularity.desc&with_genres=16&with_original_language=ja",
    ),
    get("/movie/693134?language=en-US"),
  ]);
  const lists = {
    movie: movies.results,
    series: series.results,
    anime: anime.results,
  };
  const details = {};
  const selected = [
    ...movies.results.slice(0, 12).map((x) => ["movie", x.id]),
    ...series.results.slice(0, 8).map((x) => ["tv", x.id]),
    ...anime.results.slice(0, 8).map((x) => ["tv", x.id]),
  ];
  // Bounded concurrency and a small preview cache, not a catalog mirror.
  for (let offset = 0; offset < selected.length; offset += 4) {
    await Promise.all(
      selected.slice(offset, offset + 4).map(async ([type, id]) => {
        details[`${type}:${id}`] = await get(`/${type}/${id}?language=en-US`);
      }),
    );
  }
  details["movie:693134"] = spotlight;
  lists.movie = [
    spotlight,
    ...lists.movie.filter((x) => x.id !== spotlight.id),
  ];
  const toolchainsDir = new URL("../.toolchains/", import.meta.url);
  await fs.mkdir(toolchainsDir, { recursive: true });
  await fs.writeFile(
    new URL("./catalog-preview.json", toolchainsDir),
    JSON.stringify({ generatedAt: new Date().toISOString(), lists, details }),
  );
  console.log(
    `Prepared ${Object.values(lists).flat().length} catalog cards for the local preview. No credential was written.`,
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
)
  await prepareCatalog(await readSecret());
