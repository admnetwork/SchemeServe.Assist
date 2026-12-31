import { describe, expect, it } from "vitest";
import { column as fixtureColumn, question, setWithPages } from "../../../test/question-set-builder";
import { ALL_CONDITIONS, COLUMN_INDEX, CONDITION_EMPTY_ANSWER, MULTI_ROW_READINGS, ROW_COUNT_MISSING } from "../rules/readings";
import type { Rule, RuleCondition, RuleOperator } from "../rules/types";
import type { CaseRead } from "./case";
import { columnsOf, keyColumnsOf, runRuleTest, type RuleTestInputs } from "./run";

// How the conditions of one rule work together on the rows of a multi-row question. The source is docs/rule-engine.md.
// Synthetic rules and cases. No value comes from inputs/.

let nextId = 1;

// The column of the fixture is a key column, so each column here says that it is not one.
const column = (name: string) => ({ ...fixtureColumn(name), key: false });

function condition(type: string, parameters: Record<string, string>, testValue: string, operator: RuleOperator = "Equal_To"): RuleCondition {
  return {
    conditionId: nextId++,
    conditionTypeId: 1,
    conditionTypeName: type,
    operator: { known: true, name: operator },
    testValue,
    parameters: Object.entries(parameters).map(([name, value], index) => ({ parameterValueId: index + 1, name, value })),
  };
}

const cell = (table: string, child: string, value: string, operator?: RuleOperator) =>
  condition("Get Multipage Child (by name)", { QuestionName: table, ColumnName: child }, value, operator);
const roof = (value: string, operator?: RuleOperator) => cell("Property", "Roof", value, operator);
const use = (value: string, operator?: RuleOperator) => cell("Property", "Use", value, operator);

type Cells = Record<string, (string | null | undefined)[]>;

// The answers of a table. Each list has one item for each row. An undefined item is a row with no stored answer.
function table(name: string, cells: Cells): CaseRead["answers"] {
  const rows = Math.max(...Object.values(cells).map((list) => list.length));
  return [
    { questionName: `${name}_RowCount`, value: String(rows) },
    ...Object.entries(cells).flatMap(([child, list]) =>
      list.flatMap((value, row) => (value === undefined ? [] : [{ questionName: `${name}_${child}_Row#${row}`, value }])),
    ),
  ];
}

const KEY = keyColumnsOf(
  setWithPages([
    question("Property", "MultiPage", [{ ...column("Address"), key: true }, column("Roof"), column("Use")]),
    question("Vehicle", "TableControl", [{ ...column("Plate"), key: true }, column("Fuel")]),
    question("Claim", "TableControl", [column("Cause"), column("Year")]),
  ]),
);

function test(conditions: RuleCondition[], answers: CaseRead["answers"], fields: Partial<RuleTestInputs> = { hasKeyColumn: KEY }) {
  const rule: Rule = {
    ruleId: 1,
    schemeId: 55,
    insurerId: 0,
    enabled: true,
    priority: 1,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 1,
    conditions,
    actions: [],
  };
  const read: CaseRead = {
    record: { caseRecordId: 1, schemeId: 55, riskGroupIds: [], values: { Status: "Quotation", Type: "First Premium" } },
    answers,
    matrix: null,
    endorsements: [],
  };
  const inputs: RuleTestInputs = { status: "Quotation", insurerId: null, insurerName: null, now: new Date("2026-12-26T00:00:00Z"), ...fields };
  return runRuleTest([rule], read, inputs).trace[0]!;
}

const outcome = (...args: Parameters<typeof test>) => test(...args).outcome;

describe("one condition on a multi-row question", () => {
  const answers = table("Property", { Address: ["A", "B", "C"], Roof: ["Slate", "Thatch", "Slate"] });

  it("fires when one of three rows matches, and the trace shows the row", () => {
    const entry = test([roof("Thatch")], answers);
    expect(entry.outcome).toEqual({ kind: "fired" });
    expect(entry.conditions[0]!.read).toEqual({ kind: "rows", rows: [{ row: 1, value: "Thatch" }], total: 3 });
  });

  it("does not need the key column", () => {
    expect(outcome([roof("Thatch")], answers, {}).kind).toBe("fired");
  });

  it("ignores the case of ColumnName when Assist read the columns, as the engine does", () => {
    const columns = (name: string) => (name === "Property" ? ["Address", "Roof"] : undefined);
    expect(outcome([cell("Property", "roof", "Thatch")], answers, { columns }).kind).toBe("fired");
  });

  it("does not fire when no row matches", () => {
    expect(outcome([roof("Felt")], answers)).toEqual({ kind: "did not fire" });
  });

  it("fires for a negative operator when one row is different", () => {
    expect(outcome([roof("Slate", "Not_Equal_To")], answers).kind).toBe("fired");
  });
});

describe("two conditions on one table with a key column", () => {
  const answers = table("Property", { Address: ["A", "B"], Roof: ["Thatch", "Slate"], Use: ["Home", "Shop"] });

  it("fires when one row matches both, and names the row", () => {
    expect(outcome([roof("Slate"), use("Shop")], answers)).toEqual({ kind: "fired", reason: expect.stringMatching(/Row 1 of Property/) });
  });

  it("does not fire when different rows match, and says why", () => {
    const entry = test([roof("Thatch"), use("Shop")], answers);
    expect(entry.conditions.map((item) => item.outcome.kind)).toEqual(["true", "true"]);
    expect(entry.outcome).toEqual({ kind: "did not fire", reason: expect.stringMatching(/no row of Property matches all/i) });
  });

  it("does not fire when a condition on another question is false", () => {
    const shop = condition("Get Answer", { QuestionName: "Trade" }, "Shop");
    expect(outcome([roof("Slate"), use("Shop"), shop], answers)).toEqual({ kind: "did not fire" });
  });
});

describe("two conditions on one table with no key column, or with a key column that Assist did not read", () => {
  const answers = table("Claim", { Cause: ["Fire", "Theft"], Year: ["2024", "2025"] });
  const cause = cell("Claim", "Cause", "Fire");

  it("is not evaluated when only different rows match", () => {
    const rule = [cause, cell("Claim", "Year", "2025")];
    expect(outcome(rule, answers)).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/Claim has no key column/) });
    expect(outcome(rule, answers, {})).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/did not read .*key column/) });
  });

  it("gives the outcome when both readings agree", () => {
    for (const fields of [{ hasKeyColumn: KEY }, {}]) {
      expect(outcome([cause, cell("Claim", "Year", "2024")], answers, fields).kind).toBe("fired");
      expect(outcome([cause, cell("Claim", "Year", "1999")], answers, fields).kind).toBe("did not fire");
    }
  });
});

describe("a row with no stored answer", () => {
  it("leaves the row out of a condition, for a negative operator too", () => {
    const entry = test([roof("Slate", "Not_Equal_To")], table("Property", { Address: ["A", "B"], Roof: [undefined, "Slate"] }));
    expect(entry.outcome.kind).toBe("did not fire");
    expect(entry.conditions[0]!.read).toEqual({ kind: "rows", rows: [{ row: 1, value: "Slate" }], total: 2, leftOut: 1 });
  });

  it("does not fire when no row has a stored answer", () => {
    const columns = () => ["Address", "Roof", "Use"];
    expect(outcome([roof("")], table("Property", { Address: ["A"] }), { columns, hasKeyColumn: KEY }).kind).toBe("did not fire");
  });

  it("is not evaluated when no row has an answer and Assist did not read the columns, because the case of the name can differ", () => {
    expect(outcome([cell("Property", "roof", "Slate")], table("Property", { Address: ["A"], Roof: ["Slate"] }))).toEqual({
      kind: "not evaluated",
      reason: expect.stringMatching(/did not read the columns/),
    });
  });

  it("compares a stored answer with no value as an empty text", () => {
    expect(outcome([roof("")], table("Property", { Address: ["A"], Roof: [null] })).kind).toBe("fired");
  });

  it("reads a stored cell with no value as less than a number, and leaves out a cell that the case does not hold", () => {
    const under = roof("5", "Less_Than");
    expect(outcome([under], table("Property", { Address: ["A"], Roof: [null] })).kind).toBe("fired");
    expect(outcome([under], table("Property", { Address: ["A"], Roof: [undefined] }), { columns: () => ["Address", "Roof"], hasKeyColumn: KEY }).kind).toBe("did not fire");
  });

  it("is not evaluated when the engine can compare the wrong row", () => {
    // The engine reads the one Roof answer, of row 1, as the first row. So row 0 and row 1 can look like one row.
    const answers = table("Property", { Address: ["A", "B"], Roof: [undefined, "Thatch"], Use: ["Shop", "Home"] });
    expect(outcome([roof("Thatch"), use("Shop")], answers)).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/position/) });
  });

  it("is not evaluated when a match of an earlier condition can stay, and a later condition has no match", () => {
    const answers = table("Property", { Address: ["A", "B", "C"], Roof: ["Slate", "Slate", "Thatch"], Use: ["Home", "Home", undefined] });
    expect(outcome([roof("Thatch"), use("Shop")], answers).kind).toBe("not evaluated");
  });

  it("gives the outcome when the wrong row does not change it", () => {
    const answers = table("Property", { Address: ["A", "B"], Roof: [undefined, "Thatch"], Use: ["Shop", "Shop"] });
    expect(outcome([roof("Thatch"), use("Shop")], answers).kind).toBe("fired");
    expect(outcome([roof("Felt"), use("Shop")], answers).kind).toBe("did not fire");
  });
});

describe("conditions on two tables", () => {
  const property = table("Property", { Address: ["A", "B"], Roof: ["Slate", "Thatch"] });

  it("is not evaluated when a key column makes the engine compare the rows by position", () => {
    const answers = [...property, ...table("Claim", { Cause: ["Fire", "Theft"] })];
    expect(outcome([roof("Thatch"), cell("Claim", "Cause", "Fire")], answers)).toEqual({
      kind: "not evaluated",
      reason: expect.stringMatching(/Property and Claim/),
    });
  });

  it("fires when every row of both matches", () => {
    const answers = [...property, ...table("Vehicle", { Plate: ["P", "Q"], Fuel: ["Gas", "Gas"] })];
    expect(outcome([roof("Felt", "Not_Equal_To"), cell("Vehicle", "Fuel", "Gas")], answers).kind).toBe("fired");
  });

  it("does not combine the rows when no table has a key column", () => {
    const answers = [...table("Claim", { Cause: ["Fire", "Theft"] }), ...table("Loss", { Kind: ["Van", "Car"] })];
    const conditions = [cell("Claim", "Cause", "Theft"), cell("Loss", "Kind", "Van")];
    expect(outcome(conditions, answers, { hasKeyColumn: () => false }).kind).toBe("fired");
  });
});

describe("a condition on rows that Assist cannot read", () => {
  // Claim has no key column and no match. Vehicle has one, and only its last row matches. When the engine reads Vehicle
  // first, the key of that row stays in the list, and the rule fires.
  const answers = [...table("Claim", { Cause: ["Fire", "Fire"] }), ...table("Vehicle", { Plate: ["P", "Q", "R"], Fuel: ["Oil", "Oil", "Gas"] })];
  const noMatch = cell("Claim", "Cause", "Theft");
  const odd = condition("Get Table Column (by name)", { QuestionName: "Vehicle", ColumnName: "Fuel", Odd: "1" }, "Gas");

  it("stops a false outcome when its table can have a key column", () => {
    expect(outcome([noMatch, odd], answers).kind).toBe("not evaluated");
    expect(outcome([odd, noMatch], answers).kind).toBe("not evaluated");
  });

  // Table Column Total gives one value, so it marks the first key only. One condition with no match takes that key out again.
  it("lets Table Column Total stop a false outcome only beside two or more conditions on rows", () => {
    const total = condition("Table Column Total", { QuestionName: "Vehicle", ColumnIndex: "1" }, "0", "Greater_Than");
    expect(outcome([noMatch, total], answers).kind).toBe("did not fire");
    expect(outcome([noMatch, cell("Claim", "Year", "2024"), total], [...answers, ...table("Claim", { Year: ["2024", "2024"] }).slice(1)]).kind).toBe("not evaluated");
  });

  it("stops a false outcome on the same table with a key column", () => {
    const oneTable = table("Vehicle", { Plate: ["P", "Q", "R"], Fuel: ["Oil", "Oil", "Gas"], Kind: ["Van", "Van", undefined] });
    expect(outcome([cell("Vehicle", "Kind", "Car"), odd], oneTable).kind).toBe("not evaluated");
  });

  it("does not stop a false outcome when no table has a key column, or when one value decides", () => {
    expect(outcome([noMatch, odd], answers, { hasKeyColumn: () => false }).kind).toBe("did not fire");
    expect(outcome([cell("Claim", "Cause", "Theft"), odd], [...table("Claim", { Cause: ["Fire"] }), ...answers.slice(3)]).kind).toBe("did not fire");
  });
});

describe("the order of the conditions and the count of the keys", () => {
  it("is not evaluated when only another order of the conditions gives a different outcome", () => {
    const answers = table("Property", { Address: ["A", "B", "C"], Roof: ["Slate", "Slate", undefined], Use: ["Home", "Home", "Shop"] });
    expect(outcome([roof("Thatch"), use("Shop")], answers).kind).toBe("not evaluated");
  });

  it("is not evaluated when a table has more values than the engine has keys, because the engine fails", () => {
    const answers = [...table("Property", { Address: ["A"], Roof: ["Slate"] }), ...table("Claim", { Cause: ["Fire", "Fire"] })];
    expect(outcome([roof("Slate"), cell("Claim", "Cause", "Fire")], answers).kind).toBe("not evaluated");
  });
});

describe("the limit of the work for one rule", () => {
  const many = (rows: number, value: (row: number) => string) => Array.from({ length: rows }, (_, row) => value(row));

  it("is not evaluated when the orders of the conditions need too much work", () => {
    const names = ["A", "B", "C", "D", "E"];
    const cells = Object.fromEntries(names.map((name) => [name, many(100, () => "x")]));
    const answers = [...table("Property", cells), ...table("Vehicle", cells)];
    const conditions = names.map((name, index) => cell(index % 2 === 0 ? "Property" : "Vehicle", name, "y"));
    expect(outcome(conditions, answers)).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/too many/) });
  });

  it("gives an outcome for a very large table when each condition reads the same rows", () => {
    const answers = table("Property", { Roof: many(20_000, (row) => (row === 19_999 ? "Thatch" : "Slate")), Use: many(20_000, () => "Shop") });
    expect(outcome([roof("Thatch"), use("Shop")], answers).kind).toBe("fired");
  });
});

describe("deleted rows", () => {
  // The case read gives the count of the deleted rows and not their answers. The engine reads them.
  const answers = [...table("Property", { Address: ["A"], Roof: ["Slate"] }), { questionName: "Property_DeletedRowCount", value: "1" }];

  it("fires on a match in a row that is there, and is not evaluated with no match", () => {
    expect(outcome([roof("Slate")], answers).kind).toBe("fired");
    expect(outcome([roof("Thatch")], answers)).toEqual({ kind: "not evaluated", reason: expect.stringMatching(/deleted row/) });
  });

  // The answers of a table with 3 rows, where one row is deleted. The case read gives no answer of that row.
  const withDeleted = (cells: Cells) => [
    ...table("Property", cells).filter(({ questionName }) => questionName !== "Property_RowCount"),
    { questionName: "Property_RowCount", value: "2" },
    { questionName: "Property_DeletedRowCount", value: "1" },
  ];

  it("is not evaluated when a deleted row can move the values of one condition to other rows", () => {
    // When row 0 has a Roof answer and no Use answer, the engine gives the Use of row 1 to row 0.
    const answers = withDeleted({ Address: [undefined, "B", "C"], Roof: [undefined, "Thatch", "Slate"], Use: [undefined, "Shop", "Home"] });
    expect(outcome([roof("Thatch"), use("Shop")], answers).kind).toBe("not evaluated");
  });

  it("fires when the outcome is the same for each possible answer of the deleted row", () => {
    const last = withDeleted({ Address: ["A", "B", undefined], Roof: ["Slate", "Thatch", undefined], Use: ["Home", "Shop", undefined] });
    expect(outcome([roof("Thatch"), use("Shop")], last).kind).toBe("fired");
    const each = withDeleted({ Address: [undefined, "B", "C"], Roof: [undefined, "Thatch", "Thatch"], Use: [undefined, "Shop", "Shop"] });
    expect(outcome([roof("Thatch"), use("Shop")], each).kind).toBe("fired");
  });

  it("is not evaluated with no count answer, because the walk can go on after the deleted row", () => {
    const columns = () => ["Address", "Roof", "Use"];
    const noCount = withDeleted({ Address: ["A", undefined, "C"], Roof: ["Slate", undefined, "Thatch"] }).filter(({ questionName }) => questionName !== "Property_RowCount");
    expect(outcome([roof("Thatch")], noCount, { columns, hasKeyColumn: KEY }).kind).toBe("not evaluated");
  });

  it("is not evaluated when fewer rows can be deleted than the case counts", () => {
    // Row 1 has a key answer that the case read shows, so it does not look deleted. The count says that one row is.
    const columns = () => ["Address", "Roof", "Use"];
    const answers = [
      ...table("Property", { Address: ["A", "B"], Roof: ["Slate"] }).slice(1),
      { questionName: "Property_RowCount", value: "1" },
      { questionName: "Property_DeletedRowCount", value: "1" },
    ];
    expect(outcome([roof("Thatch")], answers, { columns, hasKeyColumn: KEY }).kind).toBe("not evaluated");
    expect(outcome([roof("Slate")], answers, { columns, hasKeyColumn: KEY }).kind).toBe("fired");
    const byIndex = (type: string, value: string) => condition(type, { QuestionName: "Property", ColumnIndex: "1" }, value);
    expect(outcome([byIndex("Get Multipage", "Thatch")], answers, { columns, hasKeyColumn: KEY }).kind).toBe("not evaluated");
    expect(outcome([byIndex("Get Table Column", "Slate")], answers, { columns, hasKeyColumn: KEY }).kind).toBe("not evaluated");
    expect(outcome([byIndex("Get Table Column", "Thatch")], answers, { columns, hasKeyColumn: KEY }).kind).toBe("did not fire");
  });

  it("counts a deleted row apart from a row with no answer", () => {
    const answers = withDeleted({ Address: [undefined, "B", "C"], Roof: [undefined, "Thatch", undefined] });
    expect(test([roof("Thatch")], answers).conditions[0]!.read).toEqual({ kind: "rows", rows: [{ row: 1, value: "Thatch" }], total: 2, leftOut: 1, deleted: 1 });
  });

  it("is not evaluated for Get Table Column with a match, because one deleted row makes it false", () => {
    const set = setWithPages([question("Property", "TableControl", [column("Address"), column("Roof")])]);
    const byIndex = (value: string) => condition("Get Table Column", { QuestionName: "Property", ColumnIndex: "1" }, value);
    expect(outcome([byIndex("Slate")], answers, { columns: columnsOf(set) }).kind).toBe("not evaluated");
    expect(outcome([byIndex("Thatch")], answers, { columns: columnsOf(set) }).kind).toBe("did not fire");
  });
});

describe("a condition by ColumnIndex", () => {
  const set = setWithPages([question("Property", "MultiPage", [column("Address"), column("Roof")])]);
  const byIndex = (value: string) => condition("Get Multipage", { QuestionName: "Property", ColumnIndex: "1" }, value);

  it("stops at the first row with no value", () => {
    const answers = table("Property", { Address: ["A", "B", "C"], Roof: ["Slate", null, "Thatch"] });
    const entry = test([byIndex("Thatch")], answers, { columns: columnsOf(set) });
    expect(entry.outcome.kind).toBe("did not fire");
    expect(entry.conditions[0]!.read).toEqual({ kind: "rows", rows: [{ row: 0, value: "Slate" }], total: 3, leftOut: 2 });
  });
});

describe("a table with answers and no count answer", () => {
  const set = setWithPages([question("Property", "MultiPage", [column("Address"), column("Roof")])]);
  const answers = table("Property", { Address: ["A", "B", null, "D"], Roof: ["Slate", "Thatch"] }).slice(1);
  const count = (value: string) => condition("Table Row Count", { QuestionName: "Property" }, value);

  it("walks the rows to the first row with no value when Assist read the columns", () => {
    expect(outcome([count("2")], answers, { columns: columnsOf(set) }).kind).toBe("fired");
    expect(outcome([roof("Thatch")], answers, { columns: columnsOf(set) }).kind).toBe("fired");
  });

  it("is not evaluated when Assist did not read the columns", () => {
    expect(outcome([count("2")], answers, {}).kind).toBe("not evaluated");
    expect(outcome([roof("Thatch")], answers, {}).kind).toBe("not evaluated");
  });
});

describe("keyColumnsOf", () => {
  it("is true for a table with a key column, false for one with none, and undefined for a table that it cannot read", () => {
    expect(KEY("Property")).toBe(true);
    expect(KEY("Claim")).toBe(false);
    expect(KEY("Missing")).toBeUndefined();
    const twice = setWithPages([question("Claim", "TableControl", [column("Cause")])], [question("Claim", "TableControl", [column("Cause")])]);
    expect(keyColumnsOf(twice)("Claim")).toBeUndefined();
  });
});

describe("the readings about rows", () => {
  it("names the package as the source", () => {
    for (const reading of [ALL_CONDITIONS, MULTI_ROW_READINGS, COLUMN_INDEX]) expect(reading.basis).toBe("source");
    for (const reading of [ALL_CONDITIONS, MULTI_ROW_READINGS, COLUMN_INDEX, CONDITION_EMPTY_ANSWER, ROW_COUNT_MISSING]) {
      expect(reading.source).toMatch(/admSchemeServeDBLib 4\.0\.0-ci-2026-08-07\.1/);
      expect(reading.source).toMatch(/docs\/rule-engine\.md/);
    }
  });
});
