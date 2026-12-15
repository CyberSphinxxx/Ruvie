import { animeQuery } from "../discovery/anilist";
import { metadataIdentity, publicMetadata } from "../discovery/titleMetadata";
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { TitleSections } from './TitleSections';
import { browserPlatformAdapter } from '../../platform/browser/adapter';
import { setPlatformAdapterForTesting, type MediaDetails, type StreamOptions } from '../../platform';
vi.mock("../discovery/anilist", async importOriginal => ({
  ...await importOriginal<typeof import("../discovery/anilist")>(), animeQuery: vi.fn(),
}));
vi.mock('../discovery/titleMetadata', () => ({ metadataIdentity: vi.fn(), publicMetadata: vi.fn(async () => ({ episodes: [], cast: [], results: [] })) }));
vi.mock('../content/sources/hianime', () => ({
  getLocalHiAnimeEpisodes: async () => [{ epNumber: 1, title: 'Arrival' }, { epNumber: 2, title: 'Departure' }],
}));
afterEach(() => setPlatformAdapterForTesting(null));
const details = { item: { id: 'season-test', kind: 'series', title: 'Series' }, externalRefs: [{provider:'tmdb',externalId:'123'}], episodes: [], sources: [] } as unknown as MediaDetails;
it('opens movie cast and keeps keyboard navigation between the remaining tabs', async () => {
  render(<MemoryRouter><TitleSections details={{ ...details, item: { ...details.item, kind: 'movie' } }} /></MemoryRouter>);
  const cast = screen.getByRole('tab', { name: 'Cast' });
  expect(cast).toHaveAttribute('aria-selected', 'true');
  expect(screen.queryByRole('tab', { name: 'Details' })).not.toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: 'Episodes' })).not.toBeInTheDocument();
  fireEvent.keyDown(cast, { key: 'End' });
  expect(screen.getByRole('tab', { name: 'More like this' })).toHaveFocus();
  fireEvent.keyDown(screen.getByRole('tab', { name: 'More like this' }), { key: 'ArrowRight' });
  expect(cast).toHaveFocus();
  await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'false'));
});
it('opens anime episodes immediately while sources load', () => {
  render(<MemoryRouter><TitleSections sourcesPending details={{ ...details, item: { ...details.item, kind: 'anime' } }} /></MemoryRouter>);
  expect(screen.queryByRole('tab', { name: 'Details' })).toBeNull();
  expect(screen.getByRole('tab', { name: 'Episodes' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy', 'true');
});
const options = (season: number): StreamOptions => ({ seasons: [1,2,3].map(n => ({seasonNumber:n,name:`Season ${n}`,episodeCount:1})), episodes: [{episodeNumber:1,title:`Season ${season} story`}] });
it('retains committed episode links while loading and rejects a late season response', async () => {
  let resolveB!: (value: StreamOptions) => void, resolveC!: (value: StreamOptions) => void;
  const load = vi.fn((_id: string, season: number) => season === 1 ? Promise.resolve(options(1)) : new Promise<StreamOptions>(resolve => { if (season === 2) resolveB = resolve; else resolveC = resolve; }));
  setPlatformAdapterForTesting({...browserPlatformAdapter, getStreamOptions:load});
  render(<MemoryRouter><TitleSections details={details} /></MemoryRouter>);
  expect(screen.getByRole("tab", { name: "Episodes" })).toHaveAttribute("aria-selected", "true");
  await screen.findByRole('link',{name:/Season 1 story/});
  fireEvent.click(screen.getByRole('combobox',{name:'Season'})); fireEvent.mouseDown(screen.getByRole('option',{name:'Season 2'}),{button:0});
  expect(screen.getByRole('link',{name:/Season 1 story/})).toHaveAttribute('href','/stream/season-test?season=1&episode=1');
  expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy','true');
  fireEvent.click(screen.getByRole('combobox',{name:'Season'})); fireEvent.mouseDown(screen.getByRole('option',{name:'Season 3'}),{button:0});
  await waitFor(() => expect(load).toHaveBeenLastCalledWith("123", 3));
  await act(async () => resolveC(options(3)));
  expect(await screen.findByRole('link',{name:/Season 3 story/})).toHaveAttribute('href','/stream/season-test?season=3&episode=1');
  await act(async () => resolveB(options(2)));
  expect(screen.queryByText('Season 2 story')).not.toBeInTheDocument();
  expect(screen.getByRole('link',{name:/Season 3 story/})).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-busy','false'));
});

it("uses the saved episode offline and resolves each selected TV season independently", async () => {
  const getStreamOptions = vi.fn(async () => ({ seasons: [{seasonNumber:1,name:"Season 1",episodeCount:2},{seasonNumber:2,name:"Season 2",episodeCount:2}], episodes: [{episodeNumber:1,title:"First episode"},{episodeNumber:2,title:"Second episode"}] }));
  setPlatformAdapterForTesting({...browserPlatformAdapter,getStreamOptions});
  const details = {
    item: {id:"show",kind:"series",title:"A real series",genres:[]},
    externalRefs:[{provider:"tmdb",externalId:"123",namespace:"tv"}],
    episodes:[{id:"ep1",seasonNumber:1,episodeNumber:1}],
    sources:[{id:"offline-ep1",episodeId:"ep1",allowPlay:true,fileMissing:false}],chapters:[],
  } as unknown as MediaDetails;
  render(<MemoryRouter><TitleSections details={details} /></MemoryRouter>);
  expect(screen.getByRole("tab", { name: "Episodes" })).toHaveAttribute("aria-selected", "true");
  expect(await screen.findByRole("link",{name:/First episode/})).toHaveAttribute("href","/player/offline-ep1");
  expect(screen.getByRole("link",{name:/Second episode/})).toHaveAttribute("href","/stream/show?season=1&episode=2");
  fireEvent.click(screen.getByRole("combobox",{name:"Season"}));
  fireEvent.mouseDown(screen.getByRole("option",{name:"Season 2"}),{button:0});
  await waitFor(() => expect(getStreamOptions).toHaveBeenLastCalledWith("123",2));
  await waitFor(() => expect(screen.getByRole("link",{name:/First episode/})).toHaveAttribute("href","/stream/show?season=2&episode=1"));
});

it("opens local series on attached episode cards without an online lookup", () => {
  const local = {
    ...details, externalRefs: [],
    episodes: [{id:"local", displayLabel:"S01E01", title:"The arrival"}, {id:"missing", displayLabel:"S01E02"}],
    sources: [{id:"file", episodeId:"local", allowPlay:true, fileMissing:false}],
  } as unknown as MediaDetails;
  render(<MemoryRouter><TitleSections details={local} /></MemoryRouter>);
  expect(screen.getByRole("link", { name: /The arrival/ })).toHaveAttribute("href", "/player/file");
  expect(screen.getByText("No file attached")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("shows anime cards without expanding secondary controls and keeps episode links when sorted", async () => {
  const anime = { ...details, item: { ...details.item, kind: 'anime' as const } };
  render(<MemoryRouter><TitleSections details={anime} /></MemoryRouter>);
  const first = await screen.findByRole("link", { name: /Arrival/ });
  expect(first).toHaveAttribute("href", "/anime/watch/season-test?episode=1");
  expect(screen.queryByRole("button", { name: "Download batch" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Oldest first" }));
  expect(screen.getAllByRole("link")[0]).toHaveAttribute("href", "/anime/watch/season-test?episode=2");
  fireEvent.click(screen.getByRole("button", { name: "Episode options" }));
  expect(screen.getByRole("button", { name: "Download batch" })).toBeVisible();
});

it("keeps anime images matched through sorting, search and missing metadata", async () => {
  const first = "https://img1.ak.crunchyroll.com/i/first.jpg";
  const second = "https://image.tmdb.org/t/p/w500/second.jpg";
  vi.mocked(animeQuery).mockResolvedValueOnce({ data: { Page: { media: [{
    id: 99, title: {}, genres: [], episodes: 2, streamingEpisodes: [{ title: "Episode 1 - Arrival", thumbnail: first }],
  }] } } });
  vi.mocked(metadataIdentity).mockResolvedValueOnce({ type: "tv", id: "403" });
  vi.mocked(publicMetadata).mockResolvedValueOnce({ episodes: [
    { episode_number: 1, still_path: "/replace.jpg" }, { episode_number: 2, still_path: "/second.jpg" },
  ] });
  const anime = { ...details, item: { ...details.item, kind: "anime" as const },
    externalRefs: [{ provider: "anilist", namespace: "anime", externalId: "99" }] } as MediaDetails;
  render(<MemoryRouter><TitleSections details={anime} /></MemoryRouter>);
  const card = (name: RegExp) => screen.getByRole("link", { name });
  await waitFor(() => expect(card(/Departure/).querySelector("img")).toHaveAttribute("src", second));
  fireEvent.click(screen.getByRole("button", { name: "Oldest first" }));
  expect(card(/Arrival/).querySelector("img")).toHaveAttribute("src", first);
  fireEvent.change(screen.getByRole("textbox", { name: "Search episodes" }), { target: { value: "Departure" } });
  expect(card(/Departure/).querySelector("img")).toHaveAttribute("src", second);
  fireEvent.error(card(/Departure/).querySelector("img")!);
  expect(card(/Departure/).querySelector("img")).toBeNull();
  expect(card(/Departure/)).toHaveAttribute("href", "/anime/watch/season-test?episode=2");
});
