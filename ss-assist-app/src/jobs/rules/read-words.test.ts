import { describe, expect, it } from "vitest";
import { dateLimitFormula } from "../../domain/rules/date-limit";
import type { RuleCondition, RuleOperator } from "../../domain/rules/types";
import { wordsText } from "../../domain/rules/words";
import { changeWords, readWords, ROWS_LISTED } from "./read-words";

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

  it("gives only the value for an Equal_To that is true", () => {
    const words = (test: string, value: string) => wordsText(readWords(condition("Get Answer", "Equal_To", test, { QuestionName: "SynthSI" }), "true", { kind: "answer", value }, NAMES));
    expect(words("4", "4")).toBe("The answer to “Buildings sum insured” is 4.");
    expect(words("", "")).toBe("The answer to “Buildings sum insured” is empty.");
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

  it("says why a test value with a single quote does not match the same answer", () => {
    const why = `SchemeServe changes ' to " in a test value before it compares, so this test value does not match the same answer.`;
    const item = (operator: RuleOperator) => condition("Get Answer", operator, "O'Brien", { QuestionName: "SynthSI" });
    const words = (operator: RuleOperator, outcome: "true" | "false", value: string) => wordsText(readWords(item(operator), outcome, { kind: "answer", value }, NAMES));
    expect(words("Equal_To", "false", "O'Brien")).toBe(`The answer to “Buildings sum insured” is O'Brien, which is not O'Brien. ${why}`);
    expect(words("Not_Equal_To", "true", "O'Brien")).toBe(`The answer to “Buildings sum insured” is O'Brien, which is not O'Brien. ${why}`);
    expect(words("Equal_To", "false", "Smith")).not.toContain("changes");
    const rows = condition("Get Multipage Child (by name)", "Equal_To", "O'Brien", { QuestionName: "SynthStock", ColumnName: "Kind" });
    expect(wordsText(readWords(rows, "false", { kind: "rows", rows: [{ row: 1, value: "O'Brien" }], total: 1 }, new Map()))).toContain(why);
  });

  it("says that the rule engine reads an empty answer as less than the test value", () => {
    const words = (operator: RuleOperator, outcome: "true" | "false", test: string) =>
      wordsText(readWords(condition("Get Answer", operator, test, { QuestionName: "SynthSI" }), outcome, { kind: "answer", value: "" }, NAMES));
    const why = "SchemeServe reads an empty answer as less than any value.";
    expect(words("Less_Than", "true", "5")).toBe(`The answer to “Buildings sum insured” is empty, which is under 5. ${why}`);
    expect(words("Greater_Than_Or_EqualTo", "false", "5")).toBe(`The answer to “Buildings sum insured” is empty, which is under 5. ${why}`);
    // A formula of an age is not for a person, so the words leave it out.
    expect(words("Greater_Than", "false", dateLimitFormula({ unit: "Years", count: 18, at: "start", isNextDay: true }))).toBe(`The answer to “Buildings sum insured” is empty, so the condition is false. ${why}`);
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

  // Slice 19, row RT4.
  it("names each value that a formula read, and the result of a formula that gives a value", () => {
    const answer = (name: string, value: string) => ({ node: { kind: "reference" as const, reference: { kind: "answer" as const, name, date: false } }, value: { kind: "text" as const, value } });
    const test = condition("Formula", "Equal_To", "true", { FormulaOne: "[SynthSI_Value] > 1000000" });
    const names = new Map([["SynthSI", "Buildings sum insured"]]);
    const endorsement = { node: { kind: "has-endorsement" as const, identifier: "084A" }, value: { kind: "boolean" as const, value: false } };
    expect(wordsText(readWords(test, "false", { kind: "formula", value: "false", reads: [answer("SynthSI", "620000"), answer("SynthRoof", ""), endorsement] }, names))).toBe(
      "The answer to “Buildings sum insured” is 620000, the answer to SynthRoof is empty and the case does not have endorsement 084A.",
    );
    const sum = condition("Formula", "Greater_Than", "10", { FormulaOne: "[SynthA_Value] * 2" });
    expect(wordsText(readWords(sum, "true", { kind: "formula", value: "60", reads: [answer("SynthA", "30")] }, new Map()))).toBe("The answer to SynthA is 30. The formula gives 60.");
  });

  // Slice 19, row RT5.
  it("gives the old value and the new value of a Set Answer", () => {
    const names = new Map([["SynthBand", "Risk band"]]);
    const words = (before: string | null | undefined, after = "Enhanced") => wordsText(changeWords({ questionName: "SynthBand", before, after }, names));
    expect(words("Standard")).toBe("Changes “Risk band” from Standard to Enhanced.");
    expect(words(null)).toBe("Changes “Risk band” from empty to Enhanced.");
    expect(words(undefined)).toBe("Sets “Risk band” to Enhanced. Assist does not know the value before.");
    expect(words("Enhanced")).toBe("Sets “Risk band” to Enhanced. It had this value before.");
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
