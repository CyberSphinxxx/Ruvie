import { act, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { DEFAULT_APP_SETTINGS } from "../../platform";
import { setIncognito } from "../../lib/privacy";
import { PresenceController, usePresence } from "./presence";
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => "connected"),
}));
function Candidate() {
  usePresence({
    identity: "chapter1",
    title: "A private title",
    kind: "reading",
    state: "Chapter 1",
    active: true,
  });
  return null;
}
afterEach(() => {
  setIncognito(false);
  delete (window as unknown as { __TAURI_INTERNALS__?: unknown })
    .__TAURI_INTERNALS__;
});
it("shares an active chapter only when enabled, then clears it immediately in incognito", async () => {
  (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ =
    {};
  const { unmount } = render(
    <>
      <Candidate />
      <PresenceController
        settings={{ ...DEFAULT_APP_SETTINGS, discordPresenceEnabled: true }}
      />
    </>,
  );
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("discord_presence", {
      input: expect.objectContaining({
        title: "A private title",
        state: "Chapter 1",
      }),
    }),
  );
  act(() => setIncognito(true));
  await waitFor(() =>
    expect(invoke).toHaveBeenLastCalledWith("discord_presence", {
      input: null,
    }),
  );
  unmount();
});
