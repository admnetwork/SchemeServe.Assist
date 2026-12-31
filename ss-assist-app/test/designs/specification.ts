import { fireEvent } from "@testing-library/dom";
import { json, type FetchHandler } from "../fake-fetch";
import { MUTUAL } from "../three-insurers";
import type { BoardState } from "./board";
import { ACT, inLooks, keepFiles, never, openShops, settle, shopsAnswers } from "./shops";
import { press, proposal, tick, type } from "./steps";

// The panels "Product specification" and "Export tables" (slice 19 Task 21). The scheme has three made-up insurers.

type Sent = { id: string; kind: string; text: string };
const summary: FetchHandler = (_url, init) => {
  const { items } = JSON.parse(String(init.body)) as { items: Sent[] };
  const idsOf = (kind: string, text = "") => items.filter((item) => item.kind === kind && item.text.includes(text)).map(({ id }) => id);
  const sentences = [
    { part: "covers", text: "The product covers made-up shops.", ids: idsOf("scheme") },
    // A rule refers on the value Retail, so this sentence gets a warning.
    { part: "audience", text: "It is for Retail shops.", ids: idsOf("question", "Retail").slice(0, 1) },
    // This sentence names no item, so Assist refuses it.
    { part: "covers", text: "It covers each risk.", ids: [] },
  ];
  return json(200, { summary: { sentences, groups: [{ subject: "Trade or occupation", ids: idsOf("decision-rule", "Retail") }] }, model: "synthetic", durationMs: 5, issues: [] });
};
const answers = { ...shopsAnswers(), [ACT]: summary };
const waits = { ...answers, [ACT]: never };
const reads = { ...answers, "GET /endorsements/": never };
const gaps = { ...answers, "GET /endorsements/": () => json(403, {}) };

const openPanel = async () => {
  await openShops();
  await press("Product specification");
  await proposal().findByRole("button", { name: "Read the scheme" });
};
const openTables = async () => {
  await openShops();
  await press("Export tables");
  await proposal().findByRole("button", { name: "Read the scheme" });
};
const start = () => press("Read the scheme", proposal());
const read = async () => {
  await start();
  await proposal().findByRole("button", { name: /^Download (Markdown|Excel file)$/ });
  await settle();
};
const cancel = async () => {
  await start();
  await press("Cancel", proposal());
  await proposal().findByText(/^You cancelled the read/);
};
const insurer = async () => {
  fireEvent.click(await proposal().findByRole("radio", { name: "One insurer" }));
  await type("Insurer", String(MUTUAL.insurerId), proposal());
  await proposal().findByRole("button", { name: /^Download (Markdown|Excel file)$/ });
  await settle();
};
const startSummary = () => press("Send the facts and write the summary", proposal());
const writeSummary = async () => {
  await startSummary();
  await proposal().findByRole("heading", { name: "What the summary does not have" });
};
const readAgain = async () => {
  await press("Edit: sentence 1", proposal());
  await type("Text of the sentence", "The product covers small made-up shops.", proposal());
  await press("Read again", proposal());
  await proposal().findByRole("button", { name: "Keep the summary" });
};
const download = async () => {
  keepFiles();
  await press(/^Download (Markdown|Excel file)$/, proposal());
  await proposal().findByText(/^Assist made the file/);
};
const noSheet = async () => {
  for (const box of proposal().getAllByRole("checkbox")) await tick((box.closest("label")?.textContent ?? "").trim(), proposal());
};

export const SPECIFICATION_BOARDS: Record<string, BoardState> = {
  ...inLooks("SpecStart", { answers, steps: [openPanel] }),
  ...inLooks("SpecReading", { answers: reads, steps: [openPanel, start] }),
  ...inLooks("SpecCancelled", { answers: reads, steps: [openPanel, cancel] }),
  ...inLooks("SpecRead", { answers, steps: [openPanel, read] }, { dark: true, narrow: true }),
  ...inLooks("SpecGaps", { answers: gaps, steps: [openPanel, read] }),
  ...inLooks("SpecWriting", { answers: waits, steps: [openPanel, read, startSummary] }),
  ...inLooks("SpecSummary", { answers, steps: [openPanel, read, writeSummary] }),
  ...inLooks("SpecReadAgain", { answers, steps: [openPanel, read, writeSummary, readAgain] }),
  ...inLooks("SpecInsurer", { answers, steps: [openPanel, read, insurer] }, { narrow: true }),
  ...inLooks("SpecDownloaded", { answers, steps: [openPanel, read, download] }),
  ...inLooks("TablesStart", { answers, steps: [openTables] }),
  ...inLooks("TablesRead", { answers, steps: [openTables, read] }, { dark: true, narrow: true }),
  ...inLooks("TablesNoSheet", { answers, steps: [openTables, read, noSheet] }),
  ...inLooks("TablesInsurer", { answers, steps: [openTables, read, insurer] }),
  ...inLooks("TablesDownloaded", { answers, steps: [openTables, read, download] }),
};
