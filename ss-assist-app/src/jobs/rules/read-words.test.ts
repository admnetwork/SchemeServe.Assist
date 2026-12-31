import { describe, expect, it } from "vitest";
import { dateLimitFormula } from "../../domain/rules/date-limit";
import type { RuleCondition, RuleOperator } from "../../domain/rules/types";
import { wordsText } from "../../domain/rules/words";
import { readWords, ROWS_LISTED } from "./read-words";

// The value that a condition read, in the record style of artboard R06. Synthetic values only.

function condition(type: string, operator: RuleOperator, testValue: string, parameters: Record<string, string>): RuleCondition {
  return {
    conditionId: 1,
    conditionTypeId: 1,
    conditionTypeName: type,
    operator: { known: true, name: operator },
    testValue,
    parameters: Object.entries(parameters).map(([name, value], index) => ({ parameterValueId: index + 1, name, value })),
  };
}

const NAMES = new Map([["SynthSI", "Buildings sum insured"]]);

describe("readWords", () => {
  it("gives the answer and the comparison, negated for a condition that is false", () => {
    const item = condition("Get Answer", "Greater_Than", "1000000", { QuestionName: "SynthSI" });
    expect(wordsText(readWords(item, "false", { kind: "answer", value: "620000" }, NAMES))).toBe(
      "The answer to “Buildings sum insured” is 620000, which is not over 1,000,000.",
    );
    expect(wordsText(readWords(item, "true", { kind: "answer", value: "1200000" }, NAMES))).toBe(
      "The answer to “Buildings sum insured” is 1200000, which is over 1,000,000.",
    );
  });

  it("says that a table with no rows makes the condition false", () => {
    const item = condition("Get Multipage Child (by name)", "Not_Equal_To", "Flour", { QuestionName: "SynthStock", ColumnName: "Kind" });
    expect(wordsText(readWords(item, "false", { kind: "rows", rows: [], total: 0 }, new Map()))).toBe(
      "The case has no rows in SynthStock, so the condition is false.",
    );
  });

  it("names an empty answer with a fixed word", () => {
    const item = condition("Get Answer", "Equal_To", "x", { QuestionName: "SynthSI" });
    expect(wordsText(readWords(item, "false", { kind: "answer", value: "" }, NAMES))).toBe(
      "The answer to “Buildings sum insured” is empty, which is not x.",
    );
  });

  it("says that the rule engine reads an empty answer as less than the test value", () => {
    const words = (operator: RuleOperator, outcome: "true" | "false", test: string) =>
      wordsText(readWords(condition("Get Answer", operator, test, { QuestionName: "SynthSI" }), outcome, { kind: "answer", value: "" }, NAMES));
    const why = "SchemeServe reads an empty answer as less than any value.";
    expect(words("Less_Than", "true", "5")).toBe(`The answer to “Buildings sum insured” is empty, which is under 5. ${why}`);
    expect(words("Greater_Than_Or_EqualTo", "false", "5")).toBe(`The answer to “Buildings sum insured” is empty, which is under 5. ${why}`);
    // A formula of an age is not for a person, so the words leave it out.
    expect(words("Greater_Than", "false", dateLimitFormula({ unit: "Years", count: 18, at: "start", isNextDay: true }))).toBe(`The answer to “Buildings sum insured” is empty. ${why}`);
  });

  it("says that rows are empty, also when it gives only a count", () => {
    const item = condition("Get Table Column (by name)", "Less_Than", "5", { QuestionName: "SynthStock", ColumnName: "Count" });
    const why = "SchemeServe reads an empty answer as less than any value.";
    expect(wordsText(readWords(item, "true", { kind: "rows", total: 2, rows: [{ row: 1, value: "" }] }, new Map()))).toBe(`In 1 of 2 rows, the value is under 5: row 1 is empty. ${why}`);
    const rows = Array.from({ length: ROWS_LISTED + 1 }, (_, row) => ({ row, value: row < 2 ? "" : "3" }));
    expect(wordsText(readWords(item, "true", { kind: "rows", total: 9, rows }, new Map()))).toBe(`In 6 of 9 rows, the value is under 5. In 2 of these rows, the answer is empty. ${why}`);
  });

  it("gives the row count", () => {
    const item = condition("Table Row Count", "Equal_To", "2", { QuestionName: "SynthStock" });
    expect(wordsText(readWords(item, "false", { kind: "row count", value: 3 }, new Map()))).toBe(
      "The number of rows in SynthStock is 3, which is not 2.",
    );
  });

  it("gives the result of a formula", () => {
    const item = condition("Formula", "Greater_Than", "10", { FormulaOne: "[SynthA_Value] * 2" });
    expect(wordsText(readWords(item, "true", { kind: "formula", value: "60" }, new Map()))).toBe("The formula gives 60.");
  });

  it("lists the rows that decided a multi-row condition", () => {
    const item = condition("Get Table Column (by name)", "Equal_To", "Flour", { QuestionName: "SynthStock", ColumnName: "Kind" });
    const rows = [
      { row: 0, value: "Sugar" },
      { row: 2, value: "Salt" },
    ];
    expect(wordsText(readWords(item, "false", { kind: "rows", total: 2, rows }, new Map()))).toBe(
      "In 2 of 2 rows, the value is not Flour: row 0 is Sugar, row 2 is Salt.",
    );
  });

  it("gives a count when many rows decided it", () => {
    const item = condition("Get Table Column (by name)", "Equal_To", "Flour", { QuestionName: "SynthStock", ColumnName: "Kind" });
    const rows = Array.from({ length: ROWS_LISTED + 1 }, (_, row) => ({ row, value: "Flour" }));
    expect(wordsText(readWords(item, "true", { kind: "rows", total: 9, rows }, new Map()))).toBe(
      `In ${ROWS_LISTED + 1} of 9 rows, the value is Flour.`,
    );
  });

  it("says how many rows the condition did not read", () => {
    const item = condition("Get Table Column (by name)", "Equal_To", "Flour", { QuestionName: "SynthStock", ColumnName: "Kind" });
    const some = { kind: "rows", total: 3, rows: [{ row: 1, value: "Salt" }], leftOut: 2 } as const;
    expect(wordsText(readWords(item, "false", { ...some, rows: [...some.rows] }, new Map()))).toBe(
      "In 1 of 3 rows, the value is not Flour: row 1 is Salt. The condition does not read 2 rows, because they have no answer.",
    );
    expect(wordsText(readWords(item, "false", { kind: "rows", total: 1, rows: [], leftOut: 1 }, new Map()))).toBe(
      "No row of SynthStock has an answer to read, so the condition is false.",
    );
  });

  it("says that a condition by ColumnIndex stops at the first row with no answer", () => {
    const item = condition("Get Table Column", "Equal_To", "Flour", { QuestionName: "SynthStock", ColumnIndex: "0" });
    expect(wordsText(readWords(item, "false", { kind: "rows", total: 3, rows: [{ row: 0, value: "Salt" }], leftOut: 2 }, new Map()))).toBe(
      "In 1 of 3 rows, the value is not Flour: row 0 is Salt. The condition does not read 2 rows, because it stops at the first row with no answer.",
    );
    expect(wordsText(readWords(item, "false", { kind: "rows", total: 2, rows: [], leftOut: 2 }, new Map()))).toBe(
      "The first row of SynthStock has no answer, so the condition reads no row and is false.",
    );
  });

  it("says that a row is deleted, and does not call it a row with no answer", () => {
    const item = condition("Get Table Column (by name)", "Equal_To", "Flour", { QuestionName: "SynthStock", ColumnName: "Kind" });
    const read = { kind: "rows" as const, total: 2, rows: [{ row: 1, value: "Flour" }], leftOut: 1, deleted: 1 };
    expect(wordsText(readWords(item, "true", read, new Map()))).toBe(
      "In 1 of 2 rows, the value is Flour: row 1 is Flour. The condition does not read 1 row, because it has no answer. The table also has 1 deleted row, and Assist does not know its answers.",
    );
    expect(wordsText(readWords(item, "true", { kind: "rows", total: 1, rows: [{ row: 0, value: "Flour" }], deleted: 2 }, new Map()))).toBe(
      "In 1 of 1 row, the value is Flour: row 0 is Flour. The table also has 2 deleted rows, and Assist does not know their answers.",
    );
  });

  it("names an empty cell with a fixed word", () => {
    const item = condition("Get Table Column (by name)", "Equal_To", "Flour", { QuestionName: "SynthStock", ColumnName: "Kind" });
    expect(wordsText(readWords(item, "false", { kind: "rows", total: 1, rows: [{ row: 0, value: "" }] }, new Map()))).toBe(
      "In 1 of 1 row, the value is not Flour: row 0 is empty.",
    );
  });
});
