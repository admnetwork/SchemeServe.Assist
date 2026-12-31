import { describe, expect, it } from "vitest";
import {
  ALWAYS_RUN,
  COLUMN_INDEX,
  CONDITION_EMPTY_ANSWER,
  CONDITION_PARAMETERS,
  FORMULA_BOOLEAN_TEST_VALUE,
  GET_ANSWER,
  MULTI_ROW_READINGS,
  READINGS,
  ROW_COUNT_MISSING,
  ROW_COLUMN_BY_NAME,
} from "../rules/readings";
import { dateLimitFormula } from "../rules/date-limit";
import type { RuleCondition, RuleOperator } from "../rules/types";
import { evaluateCondition, evaluateConditionRead, SUPPORTED_CONDITION_TYPES, type ConditionContext, type ConditionOutcome } from "./conditions";
import type { Fact, Facts } from "./facts";

// Synthetic facts and rules. No value comes from inputs/.
const missing = { kind: "missing" } as const;
const known = <T,>(value: T): Fact<T> => ({ kind: "known", value });

type FakeCase = {
  answers?: Record<string, string | null | Fact<string | null>>;
  rows?: Record<string, number[] | Fact<number[]>>;
};

function toFact(value: string | null | Fact<string | null> | undefined): Fact<string | null> {
  if (value === undefined) return missing;
  if (value === null || typeof value === "string") return known(value);
  return value;
}

function rowFact(value: number[] | Fact<number[]> | undefined): Fact<number[]> {
  if (value === undefined) return missing;
  return Array.isArray(value) ? known(value) : value;
}

function fakeFacts(data: FakeCase = {}): Facts {
  return {
    answer: (name) => toFact(data.answers?.[name]),
    rowAnswer: (name, row) => toFact(data.answers?.[`${name}_Row#${row}`]),
    rowCount: (parent) => {
      const rows = rowFact(data.rows?.[parent]);
      return rows.kind === "known" ? known(rows.value.length) : rows;
    },
    rowIndexes: (parent) => rowFact(data.rows?.[parent]),
    matrixValue: () => missing,
    matrixRowValue: () => missing,
    record: () => missing,
    riskGroupInsurerName: () => missing,
    hasEndorsement: () => known(false),
    now: () => new Date(Date.UTC(2026, 10, 26)),
  };
}

let nextId = 1;

function condition(
  type: string | null,
  operator: RuleOperator,
  testValue: string | null,
  parameters: Record<string, string | null> = {},
): RuleCondition {
  return {
    conditionId: nextId++,
    conditionTypeId: 1,
    conditionTypeName: type,
    operator: { known: true, name: operator },
    testValue,
    parameters: Object.entries(parameters).map(([name, value], index) => ({ parameterValueId: index + 1, name, value })),
  };
}

const TRUE: ConditionOutcome = { kind: "true" };
const FALSE: ConditionOutcome = { kind: "false" };

function expectNotEvaluated(result: ConditionOutcome, reason?: RegExp): void {
  expect(result.kind).toBe("not evaluated");
  if (result.kind !== "not evaluated") return;
  expect(result.reason.length).toBeGreaterThan(0);
  if (reason) expect(result.reason).toMatch(reason);
}

function run(item: RuleCondition, data: FakeCase = {}, context?: ConditionContext): ConditionOutcome {
  return evaluateCondition(item, fakeFacts(data), context);
}

describe("evaluateCondition: Always Run", () => {
  it("is true", () => {
    expect(run(condition("Always Run", "Equal_To", null, { QuestionName: "", FormulaOne: null }))).toEqual(TRUE);
  });

  it("is not false for any test value", () => {
    expect(run(condition("Always Run", "Equal_To", "false"))).toEqual(TRUE);
  });

  it("does not evaluate a non-empty parameter that the type does not use", () => {
    expectNotEvaluated(run(condition("Always Run", "Equal_To", null, { QuestionName: "SynthTrade" })), /QuestionName/);
  });
});

describe("evaluateCondition: Get Answer", () => {
  const data: FakeCase = { answers: { SynthTrade: "Bakery", SynthEmpty: null, SynthTwice: { kind: "conflict" } } };

  it("is true and false by the operator and the test value", () => {
    expect(run(condition("Get Answer", "Equal_To", "Bakery", { QuestionName: "SynthTrade" }), data)).toEqual(TRUE);
    expect(run(condition("Get Answer", "Equal_To", "Florist", { QuestionName: "SynthTrade" }), data)).toEqual(FALSE);
  });

  it("evaluates a condition whose TestValueHidden is the same as its test value", () => {
    const item = (test: string) => condition("Get Answer", "Equal_To", test, { QuestionName: "SynthTrade", TestValueHidden: test });
    expect(run(item("Bakery"), data)).toEqual(TRUE);
    expect(run(item("Florist"), data)).toEqual(FALSE);
  });

  it.each(["Florist", "bakery", "Bakery "])("does not evaluate a condition whose TestValueHidden is %j and not the test value", (hidden) => {
    expectNotEvaluated(run(condition("Get Answer", "Equal_To", "Bakery", { QuestionName: "SynthTrade", TestValueHidden: hidden }), data), /TestValueHidden/);
  });

  // Reading CONDITION_EMPTY_ANSWER: Nic decided on 2026-11-26 that a missing answer compares as an empty text.
  it("compares a missing answer and an answer with no value as an empty text", () => {
    for (const name of ["SynthNone", "SynthEmpty"]) {
      expect(run(condition("Get Answer", "Equal_To", "", { QuestionName: name }), data)).toEqual(TRUE);
      expect(run(condition("Get Answer", "Equal_To", "x", { QuestionName: name }), data)).toEqual(FALSE);
      expect(run(condition("Get Answer", "Not_Equal_To", "x", { QuestionName: name }), data)).toEqual(TRUE);
    }
    const read = evaluateConditionRead(condition("Get Answer", "Equal_To", "x", { QuestionName: "SynthNone" }), fakeFacts(data));
    expect(read.read).toEqual({ kind: "answer", value: "" });
  });

  // Nic decided on 2026-12-31: Assist does as the rule engine does (docs/rule-engine.md, "Values and comparisons").
  // An empty answer compares as text, so it is less than each number and each date.
  const LIMIT = dateLimitFormula({ unit: "Years", count: 18, at: "start", isNextDay: true });
  it.each([
    ["a number", "5"],
    ["zero", "0"],
    ["a negative number", "-5"],
    ["a date", "2026-01-01"],
    ["an age", LIMIT],
    ["a text", "Bakery"],
  ])("reads an answer with no value as less than %s", (_, test) => {
    const answers = { answers: { SynthNull: null, SynthText: "" } };
    for (const name of ["SynthNone", "SynthNull", "SynthText"]) {
      const outcome = (operator: RuleOperator) => run(condition("Get Answer", operator, test, { QuestionName: name }), answers);
      expect(outcome("Less_Than")).toEqual(TRUE);
      expect(outcome("Less_Than_Or_Equal_To")).toEqual(TRUE);
      expect(outcome("Greater_Than")).toEqual(FALSE);
      expect(outcome("Greater_Than_Or_EqualTo")).toEqual(FALSE);
      expect(outcome("Equal_To")).toEqual(FALSE);
      expect(outcome("Not_Equal_To")).toEqual(TRUE);
    }
  });

  it.each(["5", "2026-01-01", "Bakery"])("does not order an answer of spaces with %s", (test) => {
    const outcome = (operator: RuleOperator) => run(condition("Get Answer", operator, test, { QuestionName: "SynthSpaces" }), { answers: { SynthSpaces: "  " } });
    for (const operator of ["Less_Than", "Less_Than_Or_Equal_To", "Greater_Than", "Greater_Than_Or_EqualTo"] as const) expectNotEvaluated(outcome(operator), /only spaces|cannot order/);
    expect(outcome("Equal_To")).toEqual(FALSE);
    expect(outcome("Not_Equal_To")).toEqual(TRUE);
  });

  // The rule engine works out a test value with a reference in [ ] before it compares (docs/rule-engine.md, "Values and comparisons").
  describe("a test value that is a formula", () => {
    const COMPARED = ["Equal_To", "Not_Equal_To", "Greater_Than", "Greater_Than_Or_EqualTo", "Less_Than", "Less_Than_Or_Equal_To"] as const;
    const facts: FakeCase = { answers: { SynthA: "100", SynthB: "2026-01-05", X: "50", SynthEmpty: "", "SynthStock_Kind_Row#0": "100" }, rows: { SynthStock: [0] } };
    const CASES: [string, string, string, Record<string, string>][] = [
      ["a number answer", "Get Answer", "[X_Value]*2", { QuestionName: "SynthA" }],
      ["a date answer", "Get Answer", "[Now].AddDays(-30)", { QuestionName: "SynthB" }],
      ["an empty answer", "Get Answer", "[X_Value]*2", { QuestionName: "SynthEmpty" }],
      ["a row", "Get Table Column (by name)", "[X_Value]*2", { QuestionName: "SynthStock", ColumnName: "Kind" }],
      ["a row count", "Table Row Count", "[X_Value]", { QuestionName: "SynthStock" }],
      ["a formula result", "Formula", "[X_Value]*2", { FormulaOne: "[SynthA_Value]*1" }],
      ["a formula of true or false", "Formula", "[X_Value]=50", { FormulaOne: "[SynthA_Value]=100" }],
    ];
    it.each(CASES)("is not evaluated for %s, with each of the six operators", (_, type, test, parameters) => {
      for (const operator of COMPARED) expectNotEvaluated(run(condition(type, operator, test, parameters), facts), /The test value is a formula/);
    });

    it.each(["50*2", "2026-01-05", "020 7946 0958", "POL-2026/118", "10-20", "-5", "Semi-detached", "Shop/Flat", "[X]", "[]"])("does not include %s, which the engine reads as a plain text", (test) => {
      const answers = { answers: { SynthA: test } };
      expect(run(condition("Get Answer", "Equal_To", test, { QuestionName: "SynthA" }), answers)).toEqual(TRUE);
      expect(run(condition("Get Answer", "Not_Equal_To", test, { QuestionName: "SynthA" }), answers)).toEqual(FALSE);
      expect(run(condition("Get Answer", "Equal_To", test, { QuestionName: "SynthA" }), { answers: { SynthA: "Bakery" } })).toEqual(FALSE);
    });

    it("stays a plain text for an operator about contents", () => {
      expect(run(condition("Get Answer", "Regular_Expression", "^[A-Z]{2}[0-9]+$", { QuestionName: "SynthA" }), { answers: { SynthA: "AB12" } })).toEqual(TRUE);
      expect(run(condition("Get Answer", "Contains", "[X_Value]", { QuestionName: "SynthA" }), facts)).toEqual(FALSE);
    });
  });

  it("does not evaluate an age for an answer that has a value", () => {
    expectNotEvaluated(run(condition("Get Answer", "Less_Than", LIMIT, { QuestionName: "SynthBorn" }), { answers: { SynthBorn: "2000-01-01" } }), /an age or a period/);
  });

  it("does not evaluate a conflict or an answer that Assist did not read, with no case value in the reason", () => {
    expectNotEvaluated(run(condition("Get Answer", "Equal_To", "x", { QuestionName: "SynthTwice" }), data), /two different values/);
    const notRead = { answers: { SynthTrade: { kind: "not-read", reason: "Synthetic reason." } as const } };
    expectNotEvaluated(run(condition("Get Answer", "Equal_To", "x", { QuestionName: "SynthTrade" }), notRead), /Synthetic reason/);
  });

  it("does not evaluate a condition with no QuestionName", () => {
    expectNotEvaluated(run(condition("Get Answer", "Equal_To", "x", { QuestionName: "" }), data), /QuestionName/);
  });

  it("does not evaluate two different values of one parameter", () => {
    const item: RuleCondition = {
      ...condition("Get Answer", "Equal_To", "Bakery"),
      parameters: [
        { parameterValueId: 1, name: "QuestionName", value: "SynthTrade" },
        { parameterValueId: 2, name: "QuestionName", value: "SynthOther" },
      ],
    };
    expectNotEvaluated(run(item, data), /two values/);
  });

  it("does not evaluate when the case of the text changes the result", () => {
    expectNotEvaluated(run(condition("Get Answer", "Equal_To", "bakery", { QuestionName: "SynthTrade" }), data), /question 23/);
  });
});

describe("evaluateCondition: multi-row by name", () => {
  // SynthStock has rows 0 and 2. Row 1 is deleted.
  const data: FakeCase = {
    rows: { SynthStock: [0, 2], SynthEmptyTable: [], SynthOpen: { kind: "not-read", reason: "Synthetic reason." } },
    answers: {
      "SynthStock_Kind_Row#0": "Flour",
      "SynthStock_Kind_Row#2": "Flour",
      "SynthStock_Value_Row#0": "100",
      "SynthStock_Value_Row#2": "900",
    },
  };

  for (const type of ["Get Multipage Child (by name)", "Get Table Column (by name)"]) {
    describe(type, () => {
      const item = (operator: RuleOperator, testValue: string, child = "Value", parent = "SynthStock") =>
        condition(type, operator, testValue, { QuestionName: parent, ColumnName: child, FormulaOne: "", ColumnIndex: "" });

      it("is true when one or more rows match, and false when no row matches", () => {
        expect(run(item("Equal_To", "Flour", "Kind"), data)).toEqual(TRUE);
        expect(run(item("Greater_Than", "500"), data)).toEqual(TRUE);
        expect(run(item("Greater_Than", "5000"), data)).toEqual(FALSE);
      });

      // Reading MULTI_ROW_READINGS: Nic decided on 2026-11-26 that a table with no rows makes the condition false.
      it("is false for a table with no rows, for any operator", () => {
        expect(run(item("Equal_To", "Flour", "Kind", "SynthEmptyTable"), data)).toEqual(FALSE);
        expect(run(item("Not_Equal_To", "Flour", "Kind", "SynthEmptyTable"), data)).toEqual(FALSE);
        const read = evaluateConditionRead(item("Equal_To", "Flour", "Kind", "SynthEmptyTable"), fakeFacts(data));
        expect(read.read).toEqual({ kind: "rows", rows: [], total: 0 });
      });

      it("does not evaluate a table with no row count, or rows that Assist did not read", () => {
        expectNotEvaluated(run(item("Equal_To", "Flour", "Kind", "SynthNone"), data), /SynthNone_RowCount/);
        expectNotEvaluated(run(item("Equal_To", "Flour", "Kind", "SynthOpen"), data), /Synthetic reason/);
      });

      it("leaves out a row with no stored cell answer", () => {
        const context = { columns: () => ["Kind", "Value", "Missing"] };
        expect(run(item("Equal_To", "Flour", "Missing"), data, context)).toEqual(FALSE);
        expect(run(item("Equal_To", "", "Missing"), data, context)).toEqual(FALSE);
      });

      it("does not evaluate with no ColumnName", () => {
        expectNotEvaluated(run(item("Equal_To", "Flour", ""), data), /ColumnName/);
      });
    });
  }

  it("does not evaluate when one row reading is open, and names the open cell", () => {
    // Row 0 does not match. Row 2 has a conflict, so it can match.
    const open: FakeCase = {
      rows: { SynthStock: [0, 2] },
      answers: { "SynthStock_Kind_Row#0": "Flour", "SynthStock_Kind_Row#2": { kind: "conflict" } },
    };
    const item = condition("Get Multipage Child (by name)", "Equal_To", "Sugar", { QuestionName: "SynthStock", ColumnName: "Kind" });
    expectNotEvaluated(run(item, open), /SynthStock_Kind_Row#2/);
  });
});

describe("evaluateCondition: multi-row by column index", () => {
  const data: FakeCase = {
    rows: { SynthStock: [0, 1] },
    answers: {
      "SynthStock_Kind_Row#0": "Flour",
      "SynthStock_Kind_Row#1": "Flour",
      "SynthStock_Value_Row#0": "Flour",
      "SynthStock_Value_Row#1": "Flour",
      "SynthStock_Note_Row#0": "Sugar",
      "SynthStock_Note_Row#1": "Sugar",
    },
  };
  const context: ConditionContext = { columns: (table) => (table === "SynthStock" ? ["Kind", "Value", "Note"] : undefined) };

  for (const type of ["Get Table Column", "Get Multipage"]) {
    describe(type, () => {
      const item = (index: string, testValue: string, table = "SynthStock") =>
        condition(type, "Equal_To", testValue, { QuestionName: table, ColumnIndex: index });

      it("reads the column with the first column at index 0", () => {
        expect(run(item("0", "Flour"), data, context)).toEqual(TRUE);
        // Index 2 is Note. From a base of 1 it would be Value, which holds Flour.
        expect(run(item("2", "Sugar"), data, context)).toEqual(TRUE);
        expect(run(item("2", "Flour"), data, context)).toEqual(FALSE);
      });

      it("does not evaluate an index with no column", () => {
        expectNotEvaluated(run(item("3", "Flour"), data, context), /no column at ColumnIndex 3/);
      });

      it("does not evaluate with no column order, or an index that is not a whole number", () => {
        expectNotEvaluated(run(item("1", "Flour"), data), /column order/);
        expectNotEvaluated(run(item("one", "Flour"), data, context), /whole number/);
      });
    });
  }
});

describe("evaluateCondition: Table Row Count", () => {
  const data: FakeCase = { rows: { SynthStock: [0, 2] } };
  const item = (operator: RuleOperator, testValue: string, name = "SynthStock") =>
    condition("Table Row Count", operator, testValue, { QuestionName: name });

  it("compares the count of rows that are not deleted, as a number", () => {
    expect(run(item("Equal_To", "2"), data)).toEqual(TRUE);
    expect(run(item("Greater_Than", "10"), data)).toEqual(FALSE);
    expect(run(item("Less_Than", "10"), data)).toEqual(TRUE);
  });

  it("compares a count of 0 for a table with no rows", () => {
    const empty: FakeCase = { rows: { SynthEmptyTable: [] } };
    expect(run(item("Equal_To", "0", "SynthEmptyTable"), empty)).toEqual(TRUE);
    expect(run(item("Greater_Than", "0", "SynthEmptyTable"), empty)).toEqual(FALSE);
  });

  it("does not evaluate a table with no row count answer when Assist did not read its columns", () => {
    expectNotEvaluated(run(item("Equal_To", "0", "SynthNone"), data), /SynthNone_RowCount/);
    expectNotEvaluated(run(item("Equal_To", "0", "SynthNone"), data), /columns/);
  });

  // Reading EMPTY_TEST_VALUE: the count compares with an empty test value as text, so "2" is after "".
  it("compares the count with an empty test value as text", () => {
    expect(run(item("Greater_Than", ""), data)).toEqual(TRUE);
    expect(run(item("Greater_Than_Or_EqualTo", ""), data)).toEqual(TRUE);
    expect(run(item("Less_Than", ""), data)).toEqual(FALSE);
    expect(run(item("Less_Than_Or_Equal_To", ""), data)).toEqual(FALSE);
    expect(run(item("Equal_To", ""), data)).toEqual(FALSE);
    expect(run(item("Not_Equal_To", ""), data)).toEqual(TRUE);
  });

  it("compares a count of 0 with an empty test value as text, not as the number 0", () => {
    const none: FakeCase = { rows: { SynthStock: [] } };
    expect(run(item("Greater_Than", ""), none)).toEqual(TRUE);
    expect(run(item("Less_Than_Or_Equal_To", ""), none)).toEqual(FALSE);
  });
});

describe("evaluateCondition: Formula", () => {
  const data: FakeCase = { answers: { SynthSI: "750000", SynthTrade: "Bakery" } };
  const item = (formula: string, operator: RuleOperator = "Equal_To", testValue = "True") =>
    condition("Formula", operator, testValue, { FormulaOne: formula, QuestionName: "", ColumnName: "" });

  it("compares a true or false result with a test value of true or false in any case", () => {
    expect(run(item("[SynthSI_Value] > 500000"), data)).toEqual(TRUE);
    expect(run(item("[SynthSI_Value] > 500000", "Equal_To", "true"), data)).toEqual(TRUE);
    expect(run(item("[SynthSI_Value] > 900000"), data)).toEqual(FALSE);
    expect(run(item("[SynthSI_Value] > 900000", "Not_Equal_To", "true"), data)).toEqual(TRUE);
  });

  it("compares a number result with the test value", () => {
    expect(run(item("[SynthSI_Value] * 2", "Greater_Than", "1000000"), data)).toEqual(TRUE);
    expect(run(item("[SynthSI_Value] * 2", "Less_Than", "1000000"), data)).toEqual(FALSE);
  });

  it("does not evaluate a formula that does not parse, or a reference that the case does not hold", () => {
    expectNotEvaluated(run(item("[SynthSI_Value] >"), data), /formula/);
    expectNotEvaluated(run(item("[SynthNone_Value] > 1"), data), /SynthNone/);
  });

  it("does not evaluate with no FormulaOne", () => {
    expectNotEvaluated(run(item("")), /FormulaOne/);
  });

  it("does not evaluate a true or false result with a test value that is not true or false", () => {
    expectNotEvaluated(run(item("[SynthSI_Value] > 1", "Equal_To", "Yes"), data), /true or false/);
  });

  it("gives a question for an Agent field, and evaluates with the answer", () => {
    expect(run(item('[Agent.AccountRef] = "SYN1"'), data)).toEqual({ kind: "question", fields: ["AccountRef"] });
    const answered: ConditionContext = { answers: new Map([["AccountRef", "SYN1"]]) };
    expect(run(item('[Agent.AccountRef] = "SYN1"'), data, answered)).toEqual(TRUE);
  });
});

describe("evaluateCondition: other types and operators", () => {
  it("does not evaluate an unsupported type, and names it", () => {
    expectNotEvaluated(run(condition("Sales Type", "Equal_To", "x")), /Sales Type/);
    expectNotEvaluated(run(condition("Agent", "Equal_To", "x")), /Agent/);
  });

  it("does not evaluate a condition with no type name", () => {
    expectNotEvaluated(run(condition(null, "Equal_To", "x")), /type/);
  });

  it("does not evaluate In_File or In_Sanctions_Data on a supported type", () => {
    const data: FakeCase = { answers: { SynthName: "Synth Person" } };
    expectNotEvaluated(run(condition("Get Answer", "In_Sanctions_Data", "", { QuestionName: "SynthName" }), data), /In_Sanctions_Data/);
    expectNotEvaluated(run(condition("Get Answer", "In_File", "list", { QuestionName: "SynthName" }), data), /In_File/);
  });

  it("does not evaluate an unknown operator", () => {
    const item = { ...condition("Get Answer", "Equal_To", "x", { QuestionName: "SynthName" }), operator: { known: false as const, text: "99" } };
    expectNotEvaluated(run(item, { answers: { SynthName: "x" } }), /99/);
  });

  it("lists the eight supported types", () => {
    expect([...SUPPORTED_CONDITION_TYPES].sort()).toEqual(
      [
        "Always Run",
        "Formula",
        "Get Answer",
        "Get Multipage",
        "Get Multipage Child (by name)",
        "Get Table Column",
        "Get Table Column (by name)",
        "Table Row Count",
      ].sort(),
    );
  });

  it("never throws when the facts fail", () => {
    const throwing: Facts = { ...fakeFacts(), answer: () => { throw new Error("synthetic"); } };
    expectNotEvaluated(evaluateCondition(condition("Get Answer", "Equal_To", "x", { QuestionName: "SynthName" }), throwing));
  });
});

describe("evaluateConditionRead: the value that a condition read", () => {
  const data: FakeCase = {
    rows: { SynthStock: [0, 2, 3] },
    answers: {
      SynthTrade: "Bakery",
      SynthTwice: { kind: "conflict" },
      SynthSI: "750000",
      "SynthStock_Value_Row#0": "100",
      "SynthStock_Value_Row#2": "900",
      "SynthStock_Value_Row#3": "50",
    },
  };
  const read = (item: RuleCondition, context?: ConditionContext) => evaluateConditionRead(item, fakeFacts(data), context);

  it("gives the answer that Get Answer read", () => {
    const result = read(condition("Get Answer", "Equal_To", "Florist", { QuestionName: "SynthTrade" }));
    expect(result).toEqual({ outcome: FALSE, read: { kind: "answer", value: "Bakery" } });
  });

  it("gives the count that Table Row Count read", () => {
    expect(read(condition("Table Row Count", "Greater_Than", "1", { QuestionName: "SynthStock" }))).toEqual({
      outcome: TRUE,
      read: { kind: "row count", value: 3 },
    });
  });

  it("gives the result of a formula", () => {
    expect(read(condition("Formula", "Greater_Than", "1000000", { FormulaOne: "[SynthSI_Value] * 2" }))).toEqual({
      outcome: TRUE,
      read: { kind: "formula", value: "1500000", reads: [{ node: { kind: "reference", reference: { kind: "answer", name: "SynthSI", date: false } }, value: { kind: "text", value: "750000" } }] },
    });
  });

  it("gives the rows that decided a multi-row condition, and the count of rows", () => {
    const item = condition("Get Table Column (by name)", "Less_Than", "1000", { QuestionName: "SynthStock", ColumnName: "Value" });
    expect(read(item)).toEqual({
      outcome: TRUE,
      read: {
        kind: "rows",
        total: 3,
        rows: [
          { row: 0, value: "100" },
          { row: 2, value: "900" },
          { row: 3, value: "50" },
        ],
      },
    });
    const none = condition("Get Table Column (by name)", "Greater_Than", "5000", { QuestionName: "SynthStock", ColumnName: "Value" });
    expect(read(none).read).toEqual({ kind: "rows", total: 3, rows: [{ row: 0, value: "100" }, { row: 2, value: "900" }, { row: 3, value: "50" }] });
  });

  it("gives no value for Always Run or for a condition that is not evaluated", () => {
    expect(read(condition("Always Run", "Equal_To", null))).toEqual({ outcome: TRUE, read: null });
    expect(read(condition("Get Answer", "Equal_To", "x", { QuestionName: "SynthTwice" })).read).toBeNull();
  });

  it("gives the same outcome as evaluateCondition", () => {
    const item = condition("Get Answer", "Equal_To", "Bakery", { QuestionName: "SynthTrade" });
    expect(read(item).outcome).toEqual(evaluateCondition(item, fakeFacts(data)));
  });
});

describe("condition readings", () => {
  it("lists each condition reading", () => {
    const readings = [
      ALWAYS_RUN,
      GET_ANSWER,
      CONDITION_EMPTY_ANSWER,
      CONDITION_PARAMETERS,
      ROW_COLUMN_BY_NAME,
      COLUMN_INDEX,
      MULTI_ROW_READINGS,
      ROW_COUNT_MISSING,
      FORMULA_BOOLEAN_TEST_VALUE,
    ];
    for (const reading of readings) expect(READINGS).toContain(reading);
    expect(GET_ANSWER.reading).toMatch(/TestValueHidden/);
    expect(MULTI_ROW_READINGS.reading).toMatch(/one or more rows match/);
    expect(MULTI_ROW_READINGS.reading).toMatch(/key column/);
    expect(ROW_COUNT_MISSING.source).toMatch(/MultiRowIterator\.cs:89-90/);
    expect(COLUMN_INDEX.reading).toMatch(/first column is 0/);
    expect(COLUMN_INDEX.reading).not.toMatch(/two readings/);
    expect(COLUMN_INDEX.source).toMatch(/Nic decided on 2026-11-26/);
    expect(COLUMN_INDEX.source).toMatch(/47 of 76/);
    expect(ROW_COUNT_MISSING.basis).toBe("assumption");
    expect(ROW_COUNT_MISSING.source).toMatch(/question 36/);
    expect(FORMULA_BOOLEAN_TEST_VALUE.basis).toBe("assumption");
    expect(FORMULA_BOOLEAN_TEST_VALUE.source).toMatch(/Nic decided on 2026-11-26/);
    expect(FORMULA_BOOLEAN_TEST_VALUE.reading).toMatch(/exact case/);
    expect(FORMULA_BOOLEAN_TEST_VALUE.reading).toMatch(/question 23/);
  });
});
