import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TitleLogo } from './TitleLogo';
import { clearTitlePresentations, peekTitlePresentation, titlePresentation } from '../features/discovery/titleMetadata';
import type { MediaItem } from '../platform';
const item = { id:'tmdb:movie:123', kind:'movie', title:'Known title',origin:'tmdb' } as MediaItem;
const metadata = vi.fn<typeof browserPlatformAdapter.catalogMetadata>();
beforeEach(() => {
  clearTitlePresentations();
  metadata.mockReset().mockImplementation(async request => request.op === "title" && request.panel === "images"
    ? {logos:[{file_path:'/known.png',iso_639_1:'en'}]} : {vote_average:8.3});
  vi.spyOn(browserPlatformAdapter, "catalogMetadata").mockImplementation(metadata);
  Object.defineProperty(Image.prototype, 'decode', { configurable: true, value: vi.fn().mockResolvedValue(undefined) });
});
afterEach(() => { vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();clearTitlePresentations(); });
it('renders a decoded warm logo on the first render and deduplicates metadata/decode', async () => {
  await titlePresentation(item); const calls = metadata.mock.calls.length;
  const view=render(<TitleLogo item={item}/>);expect(view.container.querySelector('img')).toHaveAttribute('src','https://image.tmdb.org/t/p/w500/known.png');
  expect(screen.queryByText('Known title',{selector:'.title-text'})).not.toBeInTheDocument();view.unmount();
  const second=render(<TitleLogo item={item}/>);expect(second.container.querySelector('img')).not.toBeNull();
  expect(metadata.mock.calls).toHaveLength(calls);expect(Image.prototype.decode).toHaveBeenCalledTimes(1);
});
it('shows cold text immediately without a placeholder and saves a decoded logo for the next visit', async () => {
  vi.useFakeTimers();let done!:()=>void; vi.spyOn(Image.prototype,'decode').mockImplementation(() => new Promise<void>(resolve=>{done=resolve;}));
  const view=render(<TitleLogo item={item}/>);
  expect(view.container.querySelector('.title-text')).toHaveTextContent('Known title');
  expect(view.container.querySelector('.title-logo-skeleton')).toBeNull();
  await act(async()=>{await Promise.resolve();await Promise.resolve();});
  await act(async()=>vi.advanceTimersByTimeAsync(900));
  expect(view.container.querySelector('.title-text')).toHaveTextContent('Known title');
  await act(async()=>done());expect(view.container.querySelector('img')).toBeNull();expect(peekTitlePresentation(item)?.logo).toBeTruthy();
  const text = view.container.querySelector('.title-text');
  view.rerender(<TitleLogo item={{...item}}/>);expect(view.container.querySelector('.title-text')).toBe(text);
  view.unmount();const next=render(<TitleLogo item={item}/>);expect(next.container.querySelector('img')).not.toBeNull();vi.useRealTimers();
});
it('rejects an old privacy-scope response and backs off after a failed request', async () => {
  metadata.mockRejectedValue(new Error("429"));
  await expect(titlePresentation(item)).rejects.toThrow('429');await expect(titlePresentation(item)).rejects.toThrow('429');expect(metadata).toHaveBeenCalledTimes(1);
  clearTitlePresentations();expect(peekTitlePresentation(item)).toBeUndefined();
});
it('discards an in-flight result after a privacy epoch changes', async () => {
  let finish!: (value: unknown) => void;
  metadata.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const request = titlePresentation(item); const rejected = expect(request).rejects.toThrow('scope changed');
  await Promise.resolve(); clearTitlePresentations(); finish({logos:[]}); await rejected;
  expect(peekTitlePresentation(item)).toBeUndefined(); expect(Image.prototype.decode).not.toHaveBeenCalled();
});
it('bounds resolved records and separates media kinds with the same public id', async () => {
  await titlePresentation(item); const other = {...item,kind:'series'} as MediaItem; await titlePresentation(other);
  expect(peekTitlePresentation(item)).toBeDefined();expect(peekTitlePresentation(other)).toBeDefined();
  for(let id=1000;id<1201;id++) await titlePresentation({...item,id:`tmdb:movie:${id}`});
  expect(peekTitlePresentation(item)).toBeUndefined();expect(peekTitlePresentation({...item,id:'tmdb:movie:1200'})).toBeDefined();
});
import { setPlatformAdapterForTesting } from '../platform';
import { browserPlatformAdapter } from '../platform/browser/adapter';
it("uses the exact TMDB reference for native UUIDs without searching by title", async () => {
  const movie = { ...item, id: "desktop-uuid" };
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, getMediaDetails: vi.fn().mockResolvedValue({
    item: movie, externalRefs: [{ provider: "tmdb", namespace: "movie", externalId: "123" }],
  }) });
  try {
    await titlePresentation(movie);
    expect(metadata).toHaveBeenCalledWith({ op: "title", kind: "movie", id: "123", panel: "images" });
    expect(metadata).not.toHaveBeenCalledWith(expect.objectContaining({ op: "search" }));
  } finally { setPlatformAdapterForTesting(null); }
});
it('uses canonical AniList episode and score facts instead of a matched TV franchise total', async () => {
  const anime = {...item,id:'canonical-anime',kind:'anime'} as MediaItem;
  setPlatformAdapterForTesting({...browserPlatformAdapter,getMediaDetails:vi.fn().mockResolvedValue({item:anime,externalRefs:[{provider:'anilist',namespace:'anime',externalId:'16498'}]})});
  metadata.mockImplementation(async r => r.op === 'search' ? {results:[{id:99,name:'Known title'}]} : {logos:[], number_of_episodes:87,vote_average:8.7});
  vi.stubGlobal('fetch',vi.fn(async () => Response.json({data:{Page:{media:[{id:16498,type:'ANIME',averageScore:85,episodes:25}]}}})));
  const value = await titlePresentation(anime);expect(value.episodes).toBe(25);expect(value.score).toBe(8.5);expect(value.seasons).toBeUndefined();
  setPlatformAdapterForTesting(null);
});

it('remembers a displayed image failure briefly so a remount starts with settled text', async () => {
  await titlePresentation(item);
  const view=render(<TitleLogo item={item}/>);fireEvent.error(view.container.querySelector('img')!);
  expect(view.container.querySelector('.title-text')).toHaveTextContent(item.title);view.unmount();
  const revisit=render(<TitleLogo item={item}/>);expect(revisit.container.querySelector('img')).toBeNull();expect(revisit.container.querySelector('.title-text')).toHaveTextContent(item.title);
});

it('retains a stale ready logo when a background refresh fails', async () => {
  await titlePresentation(item); const future = Date.now() + 8 * 86400000;
  vi.spyOn(Date, 'now').mockReturnValue(future); metadata.mockRejectedValue(new Error('offline'));
  const view=render(<TitleLogo item={item}/>); const image=view.container.querySelector('img');
  await act(async()=>{ await new Promise(resolve=>setTimeout(resolve,0)); });
  expect(view.container.querySelector('img')).toBe(image);expect(image).not.toBeNull();
});
