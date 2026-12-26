import { describe, expect, it } from "vitest";
import { answers, callFor, dataOf, fails, noteOf, OPEN, portsWith, rulesOf, validSet } from "../../../../test/chat-reads";
import { answerIs, DECLINE, formulaIs, REFER, schemeRule } from "../../../../test/outcome-scheme";
import { col, page, q, rule, setOf, yesNo } from "../../../../test/property-owners-set";
import { makeSets, readGenerator } from "../../synthetic/make-sets";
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

// Slice 13 Task 28.
it.each([true, false])("says that the notes are not an ordinary lookup, with hidden personal data: %s", async (hide) => {
  const outcome = await run("read_lookups", { lookupId: 71 }, { getLookupRows: fails("notes-lookup") }, hide);
  expect(outcome.state).toBe("refused");
  expect(outcome.text).toContain("The notes of a scheme are not an ordinary lookup");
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

describe("a search of the rows with real data", () => {
  const set = validSet() as { questionPages: { questions: Record<string, unknown>[] }[] };
  set.questionPages[0].questions[0].fileLookup = "71";
  const reads = { getQuestionSet: answers(set), listLookups: answers([{ dataLookupId: 71, displayName: "Made-up trades" }]), getLookupRows: rowsOf(ROWS) };

  // A hit, and also no hit, says something about a cell.
  it("leaves the conversation after a change to hidden data, with a hit and with none", async () => {
    for (const text of [`${MARK} trade number 3`, "no such text"]) expect(await run("search_scheme", { text, source: "lookups" }, reads, false)).toMatchObject({ state: "done", personal: { complete: false } });
  });

  it("stays when the search read no row", async () => {
    expect(await run("search_scheme", { text: "rate", source: "lookups" }, reads, true)).not.toMatchObject({ personal: { complete: false } });
    expect(await run("search_scheme", { text: "rate", source: "lookups" }, { ...reads, getLookupRows: fails("http", 500) }, false)).not.toMatchObject({ personal: { complete: false } });
  });
});

// A made-up answer of a lookup question is a real cell of the lookup.
describe("make_answer_sets with hidden personal data", () => {
  const OPTIONS = Array.from({ length: 40 }, (_, n) => `${MARK} trade ${n}`);
  const SET = setOf([
    page(
      "Page1",
      [
        q("Trade", "FileLookup", { required: true, fileLookup: "71" }),
        q("Checked", "TextValidationFromLookup", { required: true, fileLookup: "71" }),
        q("Typed", "Text", { required: true }),
        q("Kind", "Radio", { required: true, options: yesNo() }),
        q("Stock", "TableControl", { required: true, columns: [col("Goods", "FileLookup", { required: true, fileLookup: "71" }), col("Count", "Number", { required: true })] }),
      ],
      [],
      { validators: [{ rules: [{ ...rule("Typed", "IN_LOOKUP", "Lookup", "", "71") }] }] },
    ),
  ]);
  const RULES = [
    schemeRule(11, [answerIs("Trade", OPTIONS[7]!)], [REFER]),
    schemeRule(12, [formulaIs(`[Trade] = "${OPTIONS[9]}"`)], [REFER]),
    schemeRule(13, [answerIs("Trade", OPTIONS[3]!), answerIs("Trade", OPTIONS[4]!)], [DECLINE]),
    schemeRule(14, [formulaIs(`[Kind_Cover] = "${OPTIONS[5]}"`)], [{ type: "Set Fee" }]),
    schemeRule(15, [answerIs("Kind", "Yes")], [REFER]),
  ];
  const reads: Partial<ChatReads> = { getQuestionSet: answers(SET), loadRules: answers({ ...rulesOf([]), rules: RULES, total: RULES.length }), getLookupRows: rowsOf(OPTIONS.map((cell) => [cell]), ["Trade"]) };
  const NAMES = /^(?:Trade|Checked|Typed|Stock_Goods_Row#\d+)$/;
  type Made = { sets: { answers: { name: string; value?: string; withheld?: true }[]; rulesThatFire: { id: number; summary: string }[] }[] };

  it("gives no row in any text, over each outcome and several seeds", { timeout: 30_000 }, async () => {
    for (const args of [{ outcome: "clean" }, { outcome: "refer" }, { outcome: "decline" }, { outcome: "rule", ruleId: 11 }, { outcome: "rule", ruleId: 12 }, { outcome: "rule", ruleId: 13 }]) {
      for (const seed of ["1", "2", "3", "4"]) {
        const outcome = await run("make_answer_sets", { ...args, count: 2, seed }, reads);
        expect(outcome.state).toBe("done");
        expect(JSON.stringify(outcome)).not.toContain(MARK);
        for (const { answers: made } of dataOf<Made>(outcome.text).sets) {
          expect(made.filter(({ name }) => NAMES.test(name)).length).toBeGreaterThan(2);
          for (const item of made) expect(item).toEqual(NAMES.test(item.name) ? { name: item.name, withheld: true } : { name: item.name, value: expect.any(String) });
        }
      }
    }
  });

  // A cell such as "101" is in many normal texts, so code cannot know it by its text. It knows the question by its validator.
  it("gives no short number of a lookup that a validator reads", async () => {
    const codes = Array.from({ length: 40 }, (_, n) => String(101 + n));
    const short = { ...reads, loadRules: answers({ ...rulesOf([]), rules: [], total: 0 }), getLookupRows: rowsOf(codes.map((cell) => [cell]), ["Trade"]) };
    for (const seed of ["1", "2", "3", "4"]) {
      const real = dataOf<Made>((await run("make_answer_sets", { outcome: "clean", seed }, short, false)).text).sets[0]!.answers;
      expect(codes).toContain(real.find(({ name }) => name === "Typed")!.value);
      const hidden = dataOf<Made>((await run("make_answer_sets", { outcome: "clean", seed }, short)).text).sets[0]!.answers;
      expect(hidden.find(({ name }) => name === "Typed")).toEqual({ name: "Typed", withheld: true });
    }
  });

  it("gives no short number of a lookup when the validator names only the column of a table", async () => {
    const codes = Array.from({ length: 40 }, (_, n) => String(101 + n));
    const table = q("Stock", "TableControl", { required: true, columns: [col("Code", "Text", { required: true })] });
    const set = setOf([page("Page1", [q("Trade", "FileLookup", { required: true, fileLookup: "71" }), table], [], { validators: [{ rules: [{ ...rule("Code", "IN_LOOKUP", "Lookup", "", "71") }] }] })]);
    const short = { ...reads, getQuestionSet: answers(set), loadRules: answers({ ...rulesOf([]), rules: [], total: 0 }), getLookupRows: rowsOf(codes.map((cell) => [cell]), ["Trade"]) };
    const cellOf = async (hide: boolean) => dataOf<Made>((await run("make_answer_sets", { outcome: "clean" }, short, hide)).text).sets[0]!.answers.find(({ name }) => name.startsWith("Stock_Code"));
    expect(codes).toContain((await cellOf(false))!.value);
    expect(await cellOf(true)).toEqual({ name: expect.stringMatching(/^Stock_Code/), withheld: true });
  });

  // Each cell is a short number or "Yes". A rule text with such a value tells the model the answer, because the rule fires or stops.
  describe("a rule on the answer of a lookup question, with short cells", () => {
    const codes = ["Yes", ...Array.from({ length: 40 }, (_, n) => String(101 + n))];
    const goodsIs = (test: string) => ({ type: "Get Table Column (by name)", values: { QuestionName: "Stock", ColumnName: "Goods" }, test });
    const rules = [
      schemeRule(21, [answerIs("Trade", "101")], [REFER]),
      schemeRule(22, [answerIs("Trade", "Yes")], [REFER]),
      schemeRule(23, [formulaIs('[Trade_Value] = "102"')], [REFER]),
      schemeRule(24, [formulaIs("[Trade_Value] = 103")], [REFER]),
      schemeRule(25, [goodsIs("104")], [REFER]),
      schemeRule(26, [answerIs("Typed", "105")], [REFER]),
      schemeRule(27, [answerIs("Trade", "106"), answerIs("Trade", "107")], [REFER]),
      schemeRule(28, [formulaIs('[Trade_Value] > "A"')], [REFER]),
      schemeRule(29, [answerIs("Kind", "Yes")], [REFER, { type: "Set Answer", values: { QuestionName: "Trade", AnswerValue: "108" } }]),
      schemeRule(30, [formulaIs("[Trade_Value]", "109")], [REFER]),
      schemeRule(31, [answerIs("Kind", "No")], [REFER]),
    ];
    const short = { ...reads, loadRules: answers({ ...rulesOf([]), rules, total: rules.length }), getLookupRows: rowsOf(codes.map((cell) => [cell]), ["Trade"]) };
    const textsOf = async (ruleId: number, hide: boolean, seed = "1") => {
      const { sets } = dataOf<{ sets: (Made["sets"][number] & { stoppedBy: string[]; rulesNotEvaluated: { id: number; reason: string }[] })[] }>((await run("make_answer_sets", { outcome: "rule", ruleId, seed }, short, hide)).text);
      return sets.flatMap(({ stoppedBy, rulesThatFire, rulesNotEvaluated }) => [...stoppedBy, ...rulesThatFire.map(({ id, summary }) => `${id}: ${summary}`), ...rulesNotEvaluated.map(({ id, reason }) => `${id}: ${reason}`)]);
    };
    const CELL = /(?<!\d)1[0-4]\d(?!\d)/;

    it.each(rules.map(({ ruleId }) => ruleId))("gives no cell in a text, when the outcome is rule %i", async (ruleId) => {
      for (const seed of ["1", "2"]) {
        const texts = await textsOf(ruleId, true, seed);
        expect(texts.length).toBeGreaterThan(0);
        for (const item of texts) {
          expect(item).not.toMatch(CELL);
          if (!/^(?:29|31):|rule (?:29|31)\b/i.test(item)) expect(item).not.toMatch(/\bYes\b/);
        }
      }
    });

    it("keeps the name of the question, and each value of a question with no lookup", async () => {
      expect(await textsOf(21, false)).toContainEqual(expect.stringMatching(/^21: .*101/));
      expect(await textsOf(21, true)).toContainEqual(expect.stringMatching(/^21: Refers when the answer to .*Trade.* is .*withheld/));
      expect(await textsOf(31, true)).toContainEqual(expect.stringMatching(/^31: .*No/));
    });
  });

  it("says why, and still gives the text of a rule with no row", async () => {
    const { text } = await run("make_answer_sets", { outcome: "rule", ruleId: 15 }, reads);
    expect(noteOf(text)).toContain('The person did not choose "Use real data", so an answer from a lookup is withheld.');
    expect(dataOf<Made>(text).sets[0]!.rulesThatFire.find(({ id }) => id === 15)!.summary).toContain("Yes");
  });

  it("keeps the real option in the set of the panel, and in the result with real data, which leaves the conversation after a change", async () => {
    const outcome = await run("make_answer_sets", { outcome: "clean" }, reads, false);
    expect(dataOf<Made>(outcome.text).sets[0]!.answers.find(({ name }) => name === "Trade")!.value).toContain(MARK);
    expect(outcome).toMatchObject({ personal: { complete: false } });
    const { reads: ports, work } = portsWith(reads);
    const read = await readGenerator(OPEN.scheme!, ports, () => false);
    if (!read.ok) throw new Error("The read failed.");
    await run("make_answer_sets", { outcome: "clean" }, reads);
    const { sets } = await makeSets(read.data, OPEN.scheme!, "dev", { outcome: { kind: "clean" }, count: 1, quoteType: "FirstPremium", status: "Quotation", insurerId: null, instructions: "", seed: "1", today: work.today() }, work);
    expect(sets[0]!.answers.answers.find(({ questionName }) => questionName === "Trade")!.value).toContain(MARK);
  });

  it("keeps the result when the scheme has no lookup", async () => {
    const plain = { ...reads, getQuestionSet: answers(setOf([page("Page1", [q("Kind", "Radio", { required: true, options: yesNo() })])])) };
    expect(await run("make_answer_sets", { outcome: "clean" }, plain, false)).toMatchObject({ personal: { complete: true } });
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

  // A column of dense numbers makes code jump many times. The work must grow with the rows, and not with the rows times the jumps.
  it.each<[string, (n: number) => string]>([["a whole number", (n) => String(n + 1000)], ["a decimal", (n) => `${n + 1000}.25`], ["an amount", (n) => `£${n + 1000}`], ["a percentage", (n) => `${n}%`], ["a code", (n) => `XX${n + 100}`]])("reads each cell a few times only, for %s", (_name, cell) => {
    const rows = Array.from({ length: 3000 }, (_, n) => [cell(n)]);
    const { replaceAll } = String.prototype;
    let work = 0;
    // It stops the test at the limit, because the old code did 9 million reads here.
    String.prototype.replaceAll = function (this: string, ...args: Parameters<typeof replaceAll>) {
      work += 1;
      if (work > 10 * rows.length) throw new Error("Too much work.");
      return replaceAll.apply(this, args);
    } as typeof replaceAll;
    let table: ReturnType<typeof cellsOf>;
    try {
      table = cellsOf(rows);
    } finally {
      String.prototype.replaceAll = replaceAll;
    }
    expect(table.rows).toHaveLength(MADE_UP_ROWS);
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
