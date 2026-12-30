import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { applyStoredTheme } from "./theme";
import "./tokens.css";
import "./shell.css";
import "./layout.css";
import "./parts.css";
import "./rules/rules.css";
import "./rules/rule-words.css";
import "./rules/rules-view.css";
import "./rules/rule-test.css";
import "./notes/notes.css";
import "./case/case.css";
import "./ingest/ingest.css";
import "./bundle/export.css";
import "./usage/usage.css";

// The Worker's CSP blocks inline scripts, so the stored theme applies here, before React renders.
applyStoredTheme();

const root = document.getElementById("root");
if (!root) throw new Error("The page has no #root element.");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
