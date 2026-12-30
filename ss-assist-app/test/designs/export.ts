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
  await proposal().findByText("rules-6.json");
}

async function download() {
  // The browser has no place for the file, so the click of the link does nothing.
  HTMLAnchorElement.prototype.click = () => {};
  URL.createObjectURL = () => "blob:made-up";
  URL.revokeObjectURL = () => {};
  await press("Download", proposal());
  await proposal().findByText(/^Assist made /);
}

const live = { environment: "live" as const, answers: schemeAnswers() };

export const EXPORT_BOARDS: Record<string, BoardState> = {
  E01: { ...live, at: "2026-11-25T09:00:00Z", steps: [openExport] },
  E03: { ...live, at: "2026-11-25T09:20:00Z", steps: [openExport, read] },
  E06: { ...live, at: "2026-11-25T09:25:00Z", steps: [openExport, read, download] },
  E18a: { ...live, at: "2026-11-25T09:20:00Z", steps: [openExport, read] },
  E19a: { ...live, at: "2026-11-25T09:20:00Z", steps: [openExport, read] },
};
