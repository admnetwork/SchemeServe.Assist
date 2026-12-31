import { screen } from "@testing-library/dom";
import { json, type FetchHandler } from "../fake-fetch";
import { foundAgent, foundClient, foundRecord, listOf } from "../find-answers";
import type { BoardState } from "./board";
import { SCHEME_ID, SCHEME_NAME, schemeAnswers } from "./scheme";
import { openScheme, press, type } from "./steps";

// "Open or find" over the page (slice 19 Task 30). There is no artboard for it (Nic, 2026-12-31). The picture beside it is that of the
// empty workspace, or of the narrow find panel. Synthetic data only.

const found = (url: string) =>
  url.includes("Clients=")
    ? [foundRecord(918_204, 620_118, { clientId: 72, schemeId: SCHEME_ID, status: "On Cover", totalPremium: 4120.5 }), foundRecord(917_960, 620_118, { clientId: 72, schemeId: SCHEME_ID }), foundRecord(916_031, 619_870, { schemeId: 5120, referred: true })]
    : [foundRecord(918_377, 620_140, { agentId: 61, schemeId: SCHEME_ID, type: "Renewal", totalPremium: 2210 })];

const answers: Record<string, FetchHandler> = {
  ...schemeAnswers(),
  "GET /clients/": () => json(200, listOf([foundClient(71, "Harbour Lane Bakery Ltd"), foundClient(72, "Harbour View Lettings")])),
  "GET /agents/": () => json(200, listOf([foundAgent(61, "Harbour Brokers")])),
  "GET /cases/caserecords/": (url) => json(200, listOf(found(url))),
};
const oneFails: typeof answers = { ...answers, "GET /clients/": () => json(400, {}) };

const open = async () => {
  await press("Open or find");
  await type("Client name", "");
};
const EMPTY = [open];
const search = async () => {
  await type("Client name", "harbour");
  await press("Find");
  await screen.findByRole("button", { name: /case 620140/ });
};
const FOUND = [() => openScheme(SCHEME_NAME, SCHEME_ID), open, search];
const FAILED = [
  ...FOUND,
  async () => {
    await screen.findByRole("button", { name: "Try again" });
  },
];

const at = "2026-12-31T10:00:00Z";
const states = { Empty: { answers, steps: EMPTY }, Results: { answers, steps: FOUND }, Failed: { answers: oneFails, steps: FAILED } };
const looks = { "": { like: "Main" }, Dark: { like: "Main", theme: "dark" }, Narrow: { like: "C10a" } } as const;

// FindEmpty, FindEmptyDark, FindEmptyNarrow, and the same for FindResults and FindFailed.
export const FIND_BOARDS: Record<string, BoardState> = Object.fromEntries(
  Object.entries(states).flatMap(([state, board]) => Object.entries(looks).map(([look, picture]) => [`Find${state}${look}`, { environment: "dev" as const, at, ...board, ...picture }])),
);
