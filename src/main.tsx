import React from "react";
import ReactDOM from "react-dom/client";
import "./styles/tokens.css";
import "./styles/global.css";
import "./styles/cinema.css";
import "./styles/premium.css";
import "./styles/refinements.css";
import "./styles/content.css";
import "./styles/discovery.css";
import "./styles/composition.css";
import "./features/home/home.css";
import "./styles/desktop.css";
import "./styles/media-scene.css";
import { App } from "./app/App";
import "./styles/workspace.css";
import { invoke } from "@tauri-apps/api/core";
import type { SmokeConfig } from "./app/smokeRunner";
import { beginLaunch } from "./app/launch";
import { isTauriRuntime } from "./platform";

const desktop = isTauriRuntime();
beginLaunch(desktop);
if (desktop) {
  // Release builds do not expose the smoke command.
  void invoke<SmokeConfig>("smoke_get_config").catch(() => null).then(async config => {
    if (config?.active) {
      const { runNativeSmokeChecks } = await import("./app/smokeRunner");
      await runNativeSmokeChecks(config);
    }
  });
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
