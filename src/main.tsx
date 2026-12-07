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
import { App } from "./app/App";
import { maybeRunNativeSmokeChecks } from "./app/smokeRunner";

void maybeRunNativeSmokeChecks();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
