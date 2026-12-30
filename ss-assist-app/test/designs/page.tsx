import { screen } from "@testing-library/dom";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CHAT_META_NAME, CHAT_META_ON } from "../../src/domain/chat/flag";
import type { EnvironmentName } from "../../src/domain/environments";
import { App } from "../../src/ui/App";
import { fakeAccessToken, fakeFetch, json } from "../fake-fetch";
import { BOARDS } from "./index";
import { ACCOUNT_ID } from "./scheme";
import "../../src/ui/tokens.css";
import "../../src/ui/shell.css";
import "../../src/ui/layout.css";
import "../../src/ui/parts.css";
import "../../src/ui/rules/rules.css";
import "../../src/ui/rules/rule-words.css";
import "../../src/ui/rules/rules-view.css";
import "../../src/ui/rules/rule-test.css";
import "../../src/ui/notes/notes.css";
import "../../src/ui/case/case.css";
import "../../src/ui/ingest/ingest.css";
import "../../src/ui/bundle/export.css";
import "../../src/ui/usage/usage.css";

// The page that `pnpm designs` opens (scripts/designs.mjs). It shows the whole App, with the styles in the order of
// src/ui/main.tsx. A fake fetch answers each call, so no call leaves the page.

const HOSTS: Record<EnvironmentName, string> = {
  dev: "harbourline.dev.schemeserve.com",
  labs: "harbourline.labs.schemeserve.com",
  beta: "harbourline.beta.schemeserve.com",
  live: "harbourline.schemeserve.com",
};

// Only this group can import the settings of a scheme, so E13 needs it.
const ACCESS_GROUP = "AdmSuperUsers";

// `unanswered` has each call that the state gives no answer for. The state is then not complete.
export type Shown = { unanswered: string[]; close: () => void };

export async function showBoard(root: HTMLElement, id: string): Promise<Shown> {
  const board = BOARDS[id];
  if (!board) throw new Error(`No state for ${id}.`);
  localStorage.clear();
  sessionStorage.clear();
  document.querySelector(`meta[name="${CHAT_META_NAME}"]`)?.remove();
  // Only dev has the chat (wrangler.toml).
  if (board.environment === "dev") {
    const meta = document.head.appendChild(document.createElement("meta"));
    meta.name = CHAT_META_NAME;
    meta.content = CHAT_META_ON;
  }
  const unanswered: string[] = [];
  const answers: typeof board.answers = {
    "GET /apps/assist/api/session": () => json(200, { environment: board.environment, accessGroup: ACCESS_GROUP, userId: 42 }),
    "POST /apps/assist/api/usage": () => new Response(null, { status: 204 }),
    "GET /users/self": () => json(200, { firstname: "Priya", surname: "Nair" }),
    ...board.answers,
  };
  const api = fakeFetch((url, init) => {
    const key = `${(init.method ?? "GET").toUpperCase()} ${new URL(url, "https://assist.invalid").pathname}`;
    const answer = answers[key];
    if (answer) return answer(url, init);
    unanswered.push(key);
    return json(404, { error: "not_found" });
  });
  const token = fakeAccessToken({ MasterAccountId: String(ACCOUNT_ID), AccessGroup: ACCESS_GROUP });
  const react = createRoot(root);
  react.render(
    <StrictMode>
      <App fetch={api.fetch} page={{ cookie: `ss_access=${token}`, hostname: HOSTS[board.environment] }} />
    </StrictMode>,
  );
  await screen.findByText("Priya Nair");
  await board.steps();
  return { unanswered, close: () => react.unmount() };
}
