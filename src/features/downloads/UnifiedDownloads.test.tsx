import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { DownloadsPage } from "./DownloadsPage";
import { browserPlatformAdapter } from "../../platform/browser/adapter";
import { setPlatformAdapterForTesting } from "../../platform";

vi.mock("../content/storage", () => ({
  listOfflineChapters: async () => ["manga", "novel"].map(kind => ({
    key: kind, title: `Saved ${kind}`, chapter: "Chapter 1", kind, path: "/library", bytes: 1024, savedAt: "",
  })),
  contentGet: async () => undefined,
  contentKeys: async () => new Set(),
  contentPut: async () => {},
  contentDelete: async () => {},
}));
afterEach(() => setPlatformAdapterForTesting(null));
it("counts only matching media and lists native manga beside saved reading chapters", async () => {
  setPlatformAdapterForTesting({ ...browserPlatformAdapter, listDownloads: vi.fn().mockResolvedValue([
    { id: "chapter", jobKind: "manga_chapter", state: "completed", title: "Native chapter", receivedBytes: 512 },
    { id: "video", jobKind: "hls_vod", state: "failed", title: "Interrupted show", receivedBytes: 0 },
  ]) });
  render(<MemoryRouter><DownloadsPage /></MemoryRouter>);
  await screen.findByText("Native chapter");
  await screen.findByRole("link", { name: "Read offline Saved manga Chapter 1" });
  fireEvent.click(screen.getByRole("button", { name: "Manga" }));
  expect(screen.getByRole("tab", { name: "Completed 2" })).toBeVisible();
  expect(screen.getByRole("tab", { name: "Issues" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Read offline Native chapter" })).toBeVisible();
  expect(screen.queryByText("Interrupted show")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Videos" }));
  expect(screen.getByRole("tab", { name: "Issues 1" })).toBeVisible();
  expect(screen.queryByText("Native chapter")).not.toBeInTheDocument();
  expect(screen.getByText("Interrupted show")).toBeVisible();
});

it("filters saved manga and novels through the same status and media controls", async () => {
  setPlatformAdapterForTesting({ ...browserPlatformAdapter });
  render(<MemoryRouter><DownloadsPage /></MemoryRouter>);
  expect(await screen.findByRole("link", { name: "Read offline Saved manga Chapter 1" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Read offline Saved novel Chapter 1" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "Active" }));
  expect(screen.queryByRole("link", { name: /Read offline/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Show all downloads" }));
  expect(screen.getByRole("link", { name: "Read offline Saved manga Chapter 1" })).toBeVisible();
  fireEvent.click(screen.getByRole("tab", { name: /Completed/ }));
  fireEvent.click(screen.getByRole("button", { name: "Novels" }));
  expect(screen.getByRole("link", { name: "Read offline Saved novel Chapter 1" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Read offline Saved manga Chapter 1" })).not.toBeInTheDocument();
});
