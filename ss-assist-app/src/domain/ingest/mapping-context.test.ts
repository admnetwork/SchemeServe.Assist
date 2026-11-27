import { describe, expect, it } from "vitest";
import { OCCUPANCY_LOOKUP, propertyOwnersSet, RESIDENTIAL_LOOKUP, TRADE_LOOKUP } from "../../../test/property-owners-set";
import { contextText, mappingContext, readMappingContext, type MappingContext } from "./mapping-context";
import { setBehaviour } from "./set-behaviour";

// All names and values are synthetic.

const behaviour = setBehaviour(propertyOwnersSet(), "FirstPremium");

describe("mappingContext", () => {
  it("holds the pages of the set behaviour, and the options of each read lookup that the pages name", () => {
    const lookups = new Map<string, readonly string[]>([
      [RESIDENTIAL_LOOKUP, ["Residential - House"]],
      [OCCUPANCY_LOOKUP, ["Private Rental"]],
      ["7777", ["Not named by the set"]],
    ]);
    const context = mappingContext(behaviour, lookups);
    // The pages of the set behaviour, with no never-show question (never-show.test.ts): MP_TradeGroup never shows.
    const names = (pages: typeof behaviour.pages) => pages.flatMap((p) => p.questions).map((question) => question.name);
    expect(context.pages.map((p) => p.pageId)).toEqual(behaviour.pages.map((p) => p.pageId));
    expect(names(context.pages)).toEqual(names(behaviour.pages).filter((name) => name !== "MP_TradeGroup"));
    expect(context.lookups).toEqual({ [RESIDENTIAL_LOOKUP]: ["Residential - House"], [OCCUPANCY_LOOKUP]: ["Private Rental"] });
    // A lookup that was not read is not in the context. The question still names its lookup id.
    expect(context.lookups[TRADE_LOOKUP]).toBeUndefined();
  });
});

// Nic, 2026-11-27: in the second E3 run the model still gave a question destination for each column of MP in two of six
// cases. The text of the context for the model gives each column the cell destination to use, with no row.
describe("contextText", () => {
  it("gives each column a cell field with its kind, table, and column first, and gives a question with no parent no cell field", () => {
    const context = mappingContext(behaviour, new Map());
    const text = JSON.parse(contextText(context)) as { pages: { questions: Record<string, unknown>[] }[]; lookups: unknown };
    const questions = text.pages.flatMap((p) => p.questions);
    const columns = questions.filter((question) => question.parent !== null);
    expect(columns.length).toBeGreaterThan(0);
    for (const column of columns) {
      const parent = column.parent as string;
      expect(Object.keys(column)[0]).toBe("cell");
      expect(column.cell).toEqual({ kind: "cell", table: parent, column: (column.name as string).slice(parent.length + 1) });
    }
    expect(questions.find((question) => question.name === "MP_InsuredAddress")?.cell).toEqual({ kind: "cell", table: "MP", column: "InsuredAddress" });
    expect(questions.filter((question) => question.parent === null).every((question) => !("cell" in question))).toBe(true);
    expect(text.lookups).toEqual(context.lookups);
    // Without the cell field, the text is the context as JSON.
    const plain = { ...text, pages: text.pages.map((p) => ({ ...p, questions: p.questions.map(({ cell: _cell, ...rest }) => rest) })) };
    expect(JSON.stringify(plain)).toBe(JSON.stringify(context));
  });
});

describe("readMappingContext", () => {
  const context: MappingContext = mappingContext(behaviour, new Map([[RESIDENTIAL_LOOKUP, ["Residential - House"]]]));

  it("reads a context that mappingContext built, as a new object with the same value", () => {
    const read = readMappingContext(JSON.parse(JSON.stringify(context)));
    expect(read).toEqual({ ok: true, context });
  });

  function withChange(change: (copy: Record<string, any>) => void): unknown {
    const copy = JSON.parse(JSON.stringify(context)) as Record<string, any>;
    change(copy);
    return copy;
  }

  it.each([
    ["not an object", () => []],
    ["an extra key at the root", () => withChange((c) => (c.answers = {}))],
    ["no lookups", () => withChange((c) => delete c.lookups)],
    ["an extra key on a page", () => withChange((c) => (c.pages[0].clientName = "x"))],
    ["an extra key on a question", () => withChange((c) => (c.pages[0].questions[0].answer = "x"))],
    ["a question with no name", () => withChange((c) => (c.pages[0].questions[0].name = ""))],
    ["required as text", () => withChange((c) => (c.pages[0].questions[0].required = "true"))],
    ["an unknown options kind", () => withChange((c) => (c.pages[0].questions[0].options = { kind: "free" }))],
    ["a list option that is not text", () => withChange((c) => (c.pages[0].questions[0].options = { kind: "list", values: [1] }))],
    ["an unknown default kind", () => withChange((c) => (c.pages[0].questions[0].default = { kind: "answer", value: "x" }))],
    ["a trigger with an unknown action", () => withChange((c) => (c.pages[0].triggers = [{ action: "Toggle", rules: [] }]))],
    ["a rule with an extra key", () => withChange((c) => (c.pages[0].triggers = [{ action: "Show", rules: [{ testQuestionName: "A", testType: "EQUAL", testValueType: "String", testValue: "x", warningText: "y" }] }]))],
    ["a lookup that is not a list of text", () => withChange((c) => (c.lookups[RESIDENTIAL_LOOKUP] = "Residential - House"))],
    ["a case id at the root", () => withChange((c) => (c.caseId = 912345))],
  ])("refuses %s with fixed text", (_name, build) => {
    const read = readMappingContext(build());
    expect(read.ok).toBe(false);
    if (!read.ok) expect(read.message).not.toContain("912345");
  });

  it("never throws, also on a getter that throws", () => {
    const hostile = { get pages(): unknown { throw new Error("boom"); }, lookups: {} };
    expect(readMappingContext(hostile)).toEqual({ ok: false, message: expect.any(String) });
  });
});
