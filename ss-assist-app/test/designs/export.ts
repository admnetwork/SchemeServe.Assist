import { json } from "../fake-fetch";
import type { BoardState } from "./board";
import { SCHEME_ID, SCHEME_NAME, schemeAnswers } from "./scheme";
import { openScheme, press, proposal, tick, type } from "./steps";

// The export panel on live.

async function openExport() {
  await openScheme(SCHEME_NAME, SCHEME_ID);
  await press("Export");
  await proposal().findByRole("heading", { name: `Export ${SCHEME_NAME}` });
}

// The kinds, the cleared lookup, and the batch limit of E03. Rules also chooses Endorsements and Lookups.
async function read() {
  await tick("Rules", proposal());
  await press("Read", proposal());
  await tick(/^Lookup Flood areas 2024/, proposal());
  await type("Rules in a batch", "25", proposal());
  await press("Apply limits", proposal());
  await proposal().findByRole("cell", { name: /^rules-6\.json/ });
}

async function download() {
  // The browser has no place for the file, so the click of the link does nothing.
  HTMLAnchorElement.prototype.click = () => {};
  URL.createObjectURL = () => "blob:made-up";
  URL.revokeObjectURL = () => {};
  await press("Download", proposal());
  await proposal().findByText(/^Assist made /);
}

// A read of the rules that waits after a 429, as in E02.
async function readAndWait() {
  await tick("Rules", proposal());
  await press("Read", proposal());
  await proposal().findByText(/^SchemeServe asked Assist to send fewer reads\./);
}

// The limits that split a lookup in three parts, and that the question set is over, as in E04.
async function readLarge() {
  await tick("Rules", proposal());
  await press("Read", proposal());
  await type("Rules in a batch", "50", proposal());
  await type("Megabytes in a batch", "0.03", proposal());
  await press("Apply limits", proposal());
  await proposal().findByRole("cell", { name: /^lookups-4\.json/ });
}

// One rule in a batch gives more than 200 batch files. Then a limit that Assist refuses, as in the second panel of E05.
async function readMany() {
  await tick("Rules", proposal());
  await press("Read", proposal());
  await type("Rules in a batch", "1", proposal());
  await press("Apply limits", proposal());
  await proposal().findByText(/^The plan gives \d+ batch files\./);
  await type("Rules in a batch", "0", proposal());
  await press("Apply limits", proposal());
  await proposal().findByText(/^Enter a whole number of rules from 1/);
}

const live = { environment: "live" as const, answers: schemeAnswers() };

export const EXPORT_BOARDS: Record<string, BoardState> = {
  E01: { ...live, at: "2026-11-25T09:00:00Z", steps: [openExport] },
  E02: {
    environment: "live",
    answers: { ...schemeAnswers(), "GET /rules/48050": () => json(429, {}) },
    at: "2026-11-25T09:09:00Z",
    steps: [openExport, readAndWait],
  },
  E03: { ...live, at: "2026-11-25T09:20:00Z", steps: [openExport, read] },
  E04: { environment: "live", answers: schemeAnswers({ floodRows: 2000 }), at: "2026-11-25T09:20:00Z", steps: [openExport, readLarge] },
  E05: { environment: "live", answers: schemeAnswers({ ruleCount: 220 }), at: "2026-11-25T09:20:00Z", steps: [openExport, readMany] },
  E06: { ...live, at: "2026-11-25T09:25:00Z", steps: [openExport, read, download] },
  E18a: { ...live, at: "2026-11-25T09:20:00Z", steps: [openExport, read] },
  E19a: { ...live, at: "2026-11-25T09:20:00Z", steps: [openExport, read] },
};
