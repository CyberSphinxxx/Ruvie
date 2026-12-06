import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TitleSections } from "./TitleSections";
import { setPlatformAdapterForTesting, type MediaDetails } from "../../platform";
import { browserPlatformAdapter } from "../../platform/browser/adapter";
vi.mock("../discovery/titleMetadata", () => ({ publicMetadata: vi.fn(async () => ({ episodes: [] })), metadataIdentity: vi.fn(async () => null) }));
afterEach(() => setPlatformAdapterForTesting(null));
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
  expect(await screen.findByRole("link",{name:/First episode/})).toHaveAttribute("href","/player/offline-ep1");
  expect(screen.getByRole("link",{name:/Second episode/})).toHaveAttribute("href","/stream/show?season=1&episode=2");
  fireEvent.click(screen.getByRole("combobox",{name:"Season"}));
  fireEvent.mouseDown(screen.getByRole("option",{name:"Season 2"}),{button:0});
  await waitFor(() => expect(getStreamOptions).toHaveBeenLastCalledWith("123",2));
  expect(await screen.findByRole("link",{name:/First episode/})).toHaveAttribute("href","/stream/show?season=2&episode=1");
});
