import { describe, expect, it } from "vitest";
import { answers, callFor, dataOf, fails, noteOf, OPEN, portsWith, validSet } from "../../../../test/chat-reads";
import { runCall } from "../registry";
import type { ChatReads } from "../tool";
import { MADE_UP_ROWS, madeUpTable } from "./made-up-rows";

// The rows of a lookup follow the data choice of the person (slice 13 Task 49). state.hide is true with "Hide personal data"
// and with no choice yet (tool.ts). Each value is made up. MARK is in each cell, so a test can find each cell that goes out.

const MARK = "ZQMARK";
const COLUMNS = ["Trade", "Code", "Rate", "From"];
const ROWS = Array.from({ length: 12 }, (_, n) => [`${MARK} trade number ${n}`, `${MARK}${n}`, `${n + 1}.25`, `2026-01-${String(n + 10)}`]);
const rowsOf = (rows: (string | null)[][], columns = COLUMNS): ChatReads["getLookupRows"] => async (_id, skip, size) =>
  ({ ok: true, data: { dataLookupId: 71, displayName: "Made-up trades", columns, rows: rows.slice(skip, skip + size), rowCount: rows.length } }) as const;
const run = (name: string, args: unknown, reads: Partial<ChatReads>, hide = true) => runCall(callFor(name, args), { ...OPEN, hide }, portsWith(reads));

type Shape = { lookup: { columns: { name: string; form: string }[]; rowCount: number }; madeUpRows: (string | null)[][] };

describe("read_lookups with hidden personal data", () => {
  it("gives the names of the columns, the number of rows, and made-up rows, and no real cell", async () => {
    const outcome = await run("read_lookups", { lookupId: 71 }, { getLookupRows: rowsOf(ROWS) });
    expect(outcome.state).toBe("done");
    expect(JSON.stringify(outcome)).not.toContain(MARK);
    const data = dataOf<Shape>(outcome.text);
    expect(data).not.toHaveProperty("rows");
    expect(data.lookup.columns).toEqual([
      { name: "Trade", form: "text" },
      { name: "Code", form: "code of letters and digits" },
      { name: "Rate", form: "number with decimals" },
      { name: "From", form: "date" },
    ]);
    expect(data.lookup.rowCount).toBe(12);
    expect(data.madeUpRows).toHaveLength(MADE_UP_ROWS);
    const real = new Set(ROWS.flat());
    expect(data.madeUpRows.flat().filter((cell) => cell !== null && real.has(cell))).toEqual([]);
    expect(noteOf(outcome.text)).toContain("Code made up the rows in madeUpRows. They are not in the lookup.");
    expect(outcome.line).toBe("Read the columns of lookup Made-up trades, with made-up rows");
  });

  it("gives the same answer for each from, so the model cannot find a row by its place", async () => {
    const texts = await Promise.all([1, 5, 900].map(async (from) => (await run("read_lookups", { lookupId: 71, from }, { getLookupRows: rowsOf(ROWS) })).text));
    expect(new Set(texts).size).toBe(1);
  });

  it("gives the rows with real data, and marks them so that they leave the conversation after a change to hidden data", async () => {
    const outcome = await run("read_lookups", { lookupId: 71 }, { getLookupRows: rowsOf(ROWS) }, false);
    expect(dataOf<{ rows: unknown[] }>(outcome.text).rows).toHaveLength(12);
    expect(outcome).toMatchObject({ state: "done", personal: { complete: false } });
  });

  it("refuses an unknown lookup, and says when the read is not whole", async () => {
    expect(await run("read_lookups", { lookupId: 7 }, { getLookupRows: fails("http", 404) })).toMatchObject({ state: "refused", line: "Found no lookup 7" });
    const short: ChatReads["getLookupRows"] = async () => ({ ok: true, data: { dataLookupId: 71, displayName: "Short", columns: ["A"], rows: [[MARK]], rowCount: 3 } });
    const outcome = await run("read_lookups", { lookupId: 71 }, { getLookupRows: short });
    expect(outcome).toMatchObject({ state: "failed", failure: { kind: "incomplete" } });
    expect(outcome.text).not.toContain(MARK);
  });
});

describe("search_scheme with hidden personal data", () => {
  const set = validSet() as { questionPages: { questions: Record<string, unknown>[] }[] };
  set.questionPages[0].questions[0].fileLookup = "71";
  const reads = { getQuestionSet: answers(set), listLookups: answers([{ dataLookupId: 71, displayName: "Made-up trades" }]), getLookupRows: rowsOf(ROWS) };

  // A hit in a row says that the lookup has the text, so the model could find each cell by trial.
  it("does not search the rows, and says so", async () => {
    const outcome = await run("search_scheme", { text: `${MARK} trade number 3`, source: "lookups" }, reads);
    expect(dataOf<{ hits: unknown[] }>(outcome.text).hits).toEqual([]);
    expect(noteOf(outcome.text)).toContain('It did not search the rows of the lookups, because the person did not choose "Use real data".');
    expect(noteOf(outcome.text)).toContain("Say which sources were not searched in full: lookups.");
    expect(dataOf<{ hits: unknown[] }>((await run("search_scheme", { text: `${MARK} trade number 3`, source: "lookups" }, reads, false)).text).hits).toHaveLength(1);
  });

  it("still finds the name of a lookup and of a column", async () => {
    for (const text of ["made-up trades", "rate"]) expect(dataOf<{ hits: unknown[] }>((await run("search_scheme", { text, source: "lookups" }, reads)).text).hits).toHaveLength(1);
  });
});

describe("madeUpTable", () => {
  const cellsOf = (rows: (string | null)[][]) => madeUpTable(["A"], rows, true);

  it.each<[string, (string | null)[], RegExp]>([
    ["whole number", ["101", "202"], /^\d{3}$/],
    ["number with decimals", ["1,250.5", "3"], /^\d+\.\d+$/],
    ["amount of money", ["£1,200", "£3.50"], /^£\d+$/],
    ["percentage", ["5%", "7.5 %"], /^\d+%$/],
    ["date", ["01/02/2026", "3/4/2025"], /^\d{2}\/\d{2}\/\d{4}$/],
    ["date", ["2026-02-01"], /^\d{4}-\d{2}-\d{2}$/],
    ["yes or no", ["Yes", "No"], /^Made-up answer \d+$/],
    ["one word", ["Florist", "Bakery"], /^Madeup\d+$/],
    ["text", ["Fish and chip shop", "Bakery"], /^Made-up text \d+$/],
  ])("gives the form %s", (form, cells, made) => {
    const table = cellsOf(cells.map((cell) => [cell]));
    expect(table.columns).toEqual([{ name: "A", form }]);
    expect(table.rows).toHaveLength(Math.min(MADE_UP_ROWS, cells.length));
    for (const [cell] of table.rows) expect(cell).toMatch(made);
  });

  it("jumps over each number that the lookup has, also in another writing or another column", () => {
    const taken = Array.from({ length: 9 }, (_, n) => [String(n + 1), `${n + 10}.00`, `£${n + 19}`]);
    const { rows } = madeUpTable(["A", "B", "C"], taken, true);
    const real = new Set(taken.flat().map((cell) => Number(cell.replace("£", ""))));
    expect(rows.map(([cell]) => Number(cell)).filter((value) => real.has(value))).toEqual([]);
    expect(new Set(rows.map(([cell]) => cell)).size).toBe(rows.length);
  });

  it("jumps over a real text that looks made up, with no regard to case", () => {
    const { rows } = cellsOf([["MADE-UP  TEXT 1"], ["Made-up text 3"], ["Any other text"]]);
    expect(rows.flat()).toEqual(["Made-up text 2", "Made-up text 4", "Made-up text 5"]);
  });

  it("gives words in place of numbers when code did not read each row, because a number can then be real", () => {
    const table = madeUpTable(["A", "B"], [["101", "2026-01-01"], ["102", "2026-01-02"]], false);
    expect(table.columns.map(({ form }) => form)).toEqual(["whole number", "date"]);
    for (const cell of table.rows.flat()) expect(cell).toMatch(/^Made-up (?:whole number|date) \d+$/);
  });

  it("gives no row for an empty lookup, and an empty cell for an empty column", () => {
    expect(madeUpTable(["A"], [], true)).toEqual({ columns: [{ name: "A", form: "empty" }], rows: [] });
    expect(cellsOf([[null], [""]])).toEqual({ columns: [{ name: "A", form: "empty" }], rows: [[null], [null]] });
  });
});
