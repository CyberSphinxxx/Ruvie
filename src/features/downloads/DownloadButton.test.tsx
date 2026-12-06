import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { DownloadButton } from "./DownloadButton";
import { browserPlatformAdapter } from "../../platform/browser/adapter";
import { setPlatformAdapterForTesting } from "../../platform";

vi.mock("../../components/Dialog", () => ({
  Dialog: ({ children, label }: { children: ReactNode; label: string }) => (
    <div role="dialog" aria-label={label}>
      {children}
    </div>
  ),
}));
afterEach(() => {
  cleanup();
  setPlatformAdapterForTesting(null);
});

describe("download entry points", () => {
  it("downloads the selected episode source without taking a different episode", async () => {
    const enqueueDownload = vi.fn().mockResolvedValue({ id: "job" });
    const addAuthorizedSource = vi.fn();
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      supportsNativeFeatures: true,
      getMediaDetails: vi.fn().mockResolvedValue({
        sources: [
          {
            id: "wrong",
            episodeId: "ep1",
            allowDownload: true,
            sourceKind: "authorized_https_video",
            label: "Episode 1",
          },
          {
            id: "right",
            episodeId: "ep2",
            allowDownload: true,
            sourceKind: "authorized_https_hls",
            label: "Episode 2",
          },
        ],
      }),
      enqueueDownload,
      addAuthorizedSource,
    });
    render(
      <MemoryRouter>
        <DownloadButton
          mediaItemId="show"
          episodeId="ep2"
          title="Series - S1 E2"
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    await screen.findByRole("link", { name: "View download" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(enqueueDownload).toHaveBeenCalledWith("right");
    expect(addAuthorizedSource).not.toHaveBeenCalled();
  });

  it("retries a failed player download without registering an expiring source", async () => {
    const request = {
      mediaItemId: "film",
      embedUrl: "https://vidsrc.sh/embed/movie/603",
      expectedDuration: 1200,
    };
    const downloadPlayerMedia = vi
      .fn()
      .mockRejectedValueOnce(new Error("Source unavailable"))
      .mockResolvedValue({ id: "job" });
    const addAuthorizedSource = vi.fn();
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      supportsNativeFeatures: true,
      downloadPlayerMedia,
      addAuthorizedSource,
    });
    render(
      <MemoryRouter>
        <DownloadButton player={() => request} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    await screen.findByRole("link", { name: "View download" });
    expect(downloadPlayerMedia).toHaveBeenCalledTimes(2);
    expect(addAuthorizedSource).not.toHaveBeenCalled();
  });

  it("automatically extracts and queues the active player without opening a link form", async () => {
    const request = {
      mediaItemId: "show",
      season: 2,
      episode: 3,
      embedUrl: "https://vidsrc.sh/embed/tv/1399/2/3",
      expectedDuration: 2400,
    };
    const downloadPlayerMedia = vi.fn().mockResolvedValue({ id: "job" });
    const addAuthorizedSource = vi.fn();
    setPlatformAdapterForTesting({
      ...browserPlatformAdapter,
      supportsNativeFeatures: true,
      downloadPlayerMedia,
      addAuthorizedSource,
    });
    render(
      <MemoryRouter>
        <DownloadButton player={() => request} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    expect(
      await screen.findByRole("link", { name: "View download" }),
    ).toHaveAttribute("href", "/downloads");
    expect(downloadPlayerMedia).toHaveBeenCalledWith(request);
    expect(addAuthorizedSource).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Video link")).not.toBeInTheDocument();
  });

  it("does not advertise native downloads as working in a browser-only session", () => {
    render(
      <MemoryRouter>
        <DownloadButton />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: "Download" })).toBeDisabled();
  });
});
