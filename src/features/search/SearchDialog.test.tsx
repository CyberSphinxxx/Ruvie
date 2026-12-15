import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { browserPlatformAdapter } from "../../platform/browser/adapter";
import { setPlatformAdapterForTesting, type CatalogPage } from "../../platform";
import { SearchDialog } from "./SearchDialog";
import { DiscoverPage } from "../discover/DiscoverPage";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute("open"); };
});
afterEach(() => { cleanup(); setPlatformAdapterForTesting(null); vi.restoreAllMocks(); });

function page(title: string): CatalogPage {
  return { items: [{ id: title, title, kind: "anime", releaseYear: 2026, genres: [], posterUrl: null }], totalResults: 1, totalPages: 1, page: 1 } as unknown as CatalogPage;
}
function mount(onDismiss = vi.fn()) {
  function Search() { const [query, setQuery] = useState(""); return <SearchDialog query={query} onQueryChange={setQuery} onDismiss={onDismiss} />; }
  render(<MemoryRouter><Search /></MemoryRouter>);
  return screen.getByRole("searchbox", { name: "Search titles" });
}

it("focuses the input, waits for a useful query, and supports keyboard results and Escape", async () => {
  const search = vi.fn().mockResolvedValue(page("A quiet story"));
  const dismiss = vi.fn();
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, searchCatalog: search });
  const input = mount(dismiss);
  expect(input).toHaveFocus();
  expect(search).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "quiet" } });
  const link = await screen.findByRole("link", { name: /A quiet story/ });
  expect(link).toHaveAttribute("href", "/details/A%20quiet%20story");
  fireEvent.keyDown(input, { key: "ArrowDown" });
  expect(link).toHaveFocus();
  fireEvent.keyDown(link, { key: "ArrowUp" });
  expect(input).toHaveFocus();
  fireEvent.keyDown(input, { key: "Escape" });
  expect(dismiss).toHaveBeenCalledOnce();
});

it("ignores stale responses and hides old results immediately when the query changes", async () => {
  let finish!: (value: CatalogPage) => void;
  const search = vi.fn().mockImplementation((query: string) => query === "first" ? new Promise<CatalogPage>(resolve => { finish = resolve; }) : Promise.resolve(page("Second story")));
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, searchCatalog: search });
  const input = mount();
  fireEvent.change(input, { target: { value: "first" } });
  await waitFor(() => expect(search).toHaveBeenCalled());
  fireEvent.change(input, { target: { value: "second" } });
  await screen.findByRole("link", { name: /Second story/ });
  await act(async () => finish(page("First story")));
  expect(screen.queryByRole("link", { name: /First story/ })).not.toBeInTheDocument();
  fireEvent.change(input, { target: { value: "s" } });
  expect(screen.queryByRole("link", { name: /Second story/ })).not.toBeInTheDocument();
});

it("keeps the manga scope in the full results link and after clearing the query", async () => {
  const search = vi.fn().mockResolvedValue(page("Manga story"));
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, searchCatalog: search });
  const input = mount();
  fireEvent.click(screen.getByRole("button", { name: "Manga" }));
  fireEvent.change(input, { target: { value: "story" } });
  await screen.findByRole("link", { name: /Manga story/ });
  expect(search).toHaveBeenCalledWith("story", "manga", "anilist", 1);
  expect(screen.getByRole("link", { name: "View all results" })).toHaveAttribute("href", "/search?q=story&catalog=anilist&kind=manga");
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(input).toHaveValue("");
  expect(input).toHaveFocus();
  expect(screen.queryByRole("link", { name: "View all results" })).toBeNull();
  expect(screen.getByRole("button", { name: "Manga", pressed: true })).toBeVisible();
});

it("hides the full results link when there are no matches", async () => {
  const search = vi.fn().mockResolvedValue({ ...page(""), totalResults: 0, items: [] });
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, searchCatalog: search });
  const input = mount();
  fireEvent.change(input, { target: { value: "missing" } });
  expect(await screen.findByText(/No matches/)).toBeVisible();
  expect(screen.queryByRole("link", { name: "View all results" })).toBeNull();
});

it("recovers from a failed search and searches local books through their own adapter", async () => {
  const search = vi.fn().mockRejectedValueOnce(new Error("Search temporarily unavailable")).mockResolvedValue(page("Recovered story"));
  const novels = vi.fn().mockResolvedValue({ books: [{ id: "book-1", title: "Novel story", author: "An author", coverUrl: null, releaseYear: 2025 }], totalResults: 1 });
  const browse = vi.fn().mockResolvedValue(page("Saved story"));
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, searchCatalog: search, searchNovels: novels, browseCatalog: browse });
  const input = mount();
  fireEvent.change(input, { target: { value: "story" } });
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await screen.findByRole("link", { name: /Recovered story/ });
  fireEvent.click(screen.getByRole("button", { name: "My library" }));
  await screen.findByRole("link", { name: /Saved story/ });
  expect(browse).toHaveBeenCalledWith({ query: "story", page: 1, pageSize: 12 }, "local");
  fireEvent.click(screen.getByRole("button", { name: "Light novels" }));
  const book = await screen.findByRole("link", { name: /Novel story/ });
  expect(book).toHaveAttribute("href", "/novels?q=story&book=book-1");
  fireEvent.click(screen.getByRole("button", { name: "My library" }));
  expect(screen.getByRole("link", { name: /Saved story/ })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Light novels" }));
  expect(screen.getByRole("link", { name: /Novel story/ })).toBeVisible();
  expect(browse).toHaveBeenCalledOnce();
  expect(novels).toHaveBeenCalledOnce();
});

it.each(["pending", "ready"])("shares a %s quick search with the full untruncated page", async state => {
  let finish!: (result: CatalogPage) => void;
  const search = vi.fn(() => new Promise<CatalogPage>(resolve => { finish = resolve; }));
  const result = page("First title");
  result.items.push(...Array.from({ length: 8 }, (_, i) => page("Other title " + i).items[0]));
  result.totalResults = result.items.length;
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, searchCatalog: search });
  render(<MemoryRouter><Routes>
    <Route path="/" element={<SearchDialog initialScope="manga" query=" story " onQueryChange={vi.fn()} onDismiss={vi.fn()} />} />
    <Route path="/search" element={<DiscoverPage title="Search" subtitle="" isSearchPage />} />
  </Routes></MemoryRouter>);
  await waitFor(() => expect(search).toHaveBeenCalledWith("story", "manga", "anilist", 1));
  if (state === "ready") {
    await act(async () => finish(result));
    expect(screen.getByText("First title")).toBeVisible();
    expect(screen.getByText("8 of 9 matches")).toBeVisible();
    expect(screen.queryByText("Other title 7")).toBeNull();
  }
  fireEvent.click(screen.getByRole("link", { name: "View all results" }));
  if (state === "pending") await act(async () => finish(result));
  expect(screen.getByText("9 titles")).toBeVisible();
  expect(screen.getByText("Other title 7")).toBeVisible();
  await act(async () => {});
  expect(search).toHaveBeenCalledOnce();
});
