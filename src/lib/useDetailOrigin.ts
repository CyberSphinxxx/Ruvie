import { useLocation } from "react-router-dom";

/** Small route presentation state; media, sources and progress stay in their owners. */
export function useDetailOrigin() {
  const location = useLocation();
  const section = location.pathname.split("/")[1];
  const labels: Record<string, string> = { "": "Home", movies: "Movies", series: "Series", anime: "Anime", manga: "Manga", novels: "Light novels", library: "Library", explore: "Explore", search: "Search", details: "title", player: "player", stream: "player" };
  return { originRoute: location.pathname + location.search, originLabel: labels[section] ?? "browse" };
}
