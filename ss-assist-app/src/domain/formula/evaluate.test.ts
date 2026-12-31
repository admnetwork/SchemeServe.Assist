import { describe, expect, it } from "vitest";
import type { Fact, Facts, MatrixField, RecordField } from "../rule-test/facts";
import { compareValues, evaluate, readValues, valueText, type Evaluation } from "./evaluate";
import { parseFormula, type FormulaNode } from "./parse";

// Synthetic facts. No value comes from inputs/.
const NOW = new Date(Date.UTC(2026, 10, 26, 12, 0, 0));
const missing = { kind: "missing" } as const;
const known = <T,>(value: T): Fact<T> => ({ kind: "known", value });

type FakeCase = {
  answers?: Record<string, string | null | Fact<string | null>>;
  matrix?: Record<string, Partial<Record<MatrixField, number | null>>>;
  matrixRows?: Record<string, Partial<Record<MatrixField, number | null>>>;
  record?: Partial<Record<RecordField, string | number | boolean>>;
  riskGroups?: Record<number, string>;
  endorsements?: Record<string, Fact<boolean>>;
  now?: Date;
};

function toFact(value: string | null | Fact<string | null> | undefined): Fact<string | null> {
  if (value === undefined) return missing;
  if (value === null || typeof value === "string") return known(value);
  return value;
}

function fakeFacts(data: FakeCase = {}): Facts {
  return {
    answer: (name) => toFact(data.answers?.[name]),
    rowAnswer: (name, row) => toFact(data.answers?.[`${name}_Row#${row}`]),
    rowCount: () => missing,
    rowIndexes: () => missing,
    matrixValue: (name, field) => {
      const value = data.matrix?.[name]?.[field];
      return value === undefined ? missing : known(value);
    },
    matrixRowValue: (name, row, field) => {
      const value = data.matrixRows?.[`${name}_Row#${row}`]?.[field];
      return value === undefined ? missing : known(value);
    },
    record: (field) => {
      const value = data.record?.[field];
      return value === undefined ? missing : known(value);
    },
    riskGroupInsurerName: (id) => {
      const value = data.riskGroups?.[id];
      return value === undefined ? missing : known(value);
    },
    hasEndorsement: (identifier) => data.endorsements?.[identifier] ?? known(false),
    now: () => data.now ?? NOW,
  };
}

function tree(text: string): FormulaNode {
  const parsed = parseFormula(text);
  if (!parsed.ok) throw new Error(`The test formula does not parse: ${parsed.refusal.message}`);
  return parsed.tree;
}

function run(text: string, data: FakeCase = {}, answers?: ReadonlyMap<string, string>): Evaluation {
  return evaluate(tree(text), fakeFacts(data), answers);
}

const date = (year: number, month: number, day: number) => ({ kind: "date", value: Date.UTC(year, month - 1, day) });

function expectNotEvaluated(result: Evaluation, reason?: RegExp): void {
  expect(result.kind).toBe("not evaluated");
  if (result.kind !== "not evaluated") return;
  expect(result.reason.length).toBeGreaterThan(0);
  if (reason) expect(result.reason).toMatch(reason);
}

describe("evaluate: literals", () => {
  it("gives a number, a text, and a date", () => {
    expect(run("500")).toEqual({ kind: "number", value: 500 });
    expect(run("2.5")).toEqual({ kind: "number", value: 2.5 });
    expect(run('"Yes"')).toEqual({ kind: "text", value: "Yes" });
    expect(run("'Renewal'")).toEqual({ kind: "text", value: "Renewal" });
    expect(run("#2026-11-01#")).toEqual(date(2026, 11, 1));
  });
});

describe("evaluate: references", () => {
  it("gives the answer of [Name_Value] as a text, and of [Name_DateValue] as a date", () => {
    const data = { answers: { SynthSum: "500", SynthStart: "2026-03-01T00:00:00" } };
    expect(run("[SynthSum_Value]", data)).toEqual({ kind: "text", value: "500" });
    expect(run("[SynthStart_DateValue]", data)).toMatchObject(date(2026, 3, 1));
  });

  it("shows a date as the case has it, and the time of the test in UTC", () => {
    const shown = (source: string, start: string) => {
      const parsed = parseFormula(source);
      return parsed.ok ? readValues(parsed.tree, fakeFacts({ answers: { SynthStart: start } })).map(({ value }) => valueText(value)) : [];
    };
    for (const start of ["2026-07-01T00:00:00+01:00", "2026-07-01T10:30:00", "2026-07-01"]) expect(shown("[SynthStart_DateValue]", start)).toEqual([start]);
    expect(shown("[Now]", "")).toEqual(["2026-11-26 12:00 UTC"]);
  });

  it("gives the answer of a bare reference as a text", () => {
    expect(run("[SynthTrade]", { answers: { SynthTrade: "Baker" } })).toEqual({ kind: "text", value: "Baker" });
  });

  it("gives the count of the rows of a table, and does not evaluate a case with no count", () => {
    expect(run("[SynthTable_RowCount] > 1", { answers: { SynthTable_RowCount: "2" } })).toEqual({ kind: "boolean", value: true });
    expect(run("[SynthTable_RowCount] > 1", { answers: {} })).toMatchObject({ kind: "not evaluated", reason: "The case has no answer to [SynthTable_RowCount]." });
  });

  it("gives the matrix cover, result, and rate as numbers", () => {
    const data = { matrix: { SynthSum: { cover: 1000, result: 25, rate: 0.5 } } };
    expect(run("[SynthSum_Cover]", data)).toEqual({ kind: "number", value: 1000 });
    expect(run("[SynthSum_Result]", data)).toEqual({ kind: "number", value: 25 });
    expect(run("[SynthSum_Rate]", data)).toEqual({ kind: "number", value: 0.5 });
  });

  it("reads a row cell with a matrix column from matrixRowValue, and a Value column from rowAnswer", () => {
    const data = {
      matrixRows: { "SynthStock_SynthSum_Row#1": { cover: 300 } },
      answers: { "SynthStock_SynthSum_Row#1": "250", "SynthStock_SynthDate_Row#0": "2026-02-03" },
    };
    expect(run("[SynthStock_SynthSum_Row#1_Cover]", data)).toEqual({ kind: "number", value: 300 });
    expect(run("[SynthStock_SynthSum_Row#1_Value]", data)).toEqual({ kind: "text", value: "250" });
    expect(run("[SynthStock_SynthDate_Row#0_DateValue]", data)).toMatchObject(date(2026, 2, 3));
  });

  it("does not evaluate a row cell whose column is not a suffix of the subset", () => {
    const data = { answers: { "SynthPremises_Row#2": "9", "SynthPremises_SynthSum_Row#2": "9" } };
    expectNotEvaluated(run("[SynthPremises_Row#2_SynthSum]", data), /SynthSum/);
  });

  it("gives the record type and status as texts, and the inception date as a date", () => {
    const data = { record: { Type: "Renewal", Status: "Quotation", InceptionDate: "2026-01-01T00:00:00" } };
    expect(run("[Record.Type]", data)).toEqual({ kind: "text", value: "Renewal" });
    expect(run("[Record.Status]", data)).toEqual({ kind: "text", value: "Quotation" });
    expect(run("[Record.InceptionDate]", data)).toMatchObject(date(2026, 1, 1));
  });

  it("gives each other case record field by its kind: a date as a date, a number as a number, a text as a text", () => {
    const data = {
      record: {
        ExpiryDate: "2026-12-31T00:00:00",
        CreatedDate: "2026-01-02T10:00:00",
        TotalPremium: 1250.5,
        AgentId: 6,
        CreatedByIp: "192.0.2.1",
        Referred: true,
      },
    };
    expect(run("[Record.ExpiryDate]", data)).toMatchObject(date(2026, 12, 31));
    expect(run("[Record.CreatedDate]", data)).toMatchObject({ kind: "date", value: Date.UTC(2026, 0, 2, 10) });
    expect(run("[Record.TotalPremium]", data)).toEqual({ kind: "number", value: 1250.5 });
    expect(run("[Record.TotalPremium] > 1000", data)).toEqual({ kind: "boolean", value: true });
    expect(run("[Record.AgentId]", data)).toEqual({ kind: "number", value: 6 });
    expect(run("[Record.CreatedByIp]", data)).toEqual({ kind: "text", value: "192.0.2.1" });
    expect(run("[Record.Referred]", data)).toEqual({ kind: "boolean", value: true });
    expect(run("[Record.ExpiryDate] < [Now]", data)).toEqual({ kind: "boolean", value: false });
  });

  it("does not evaluate a case record field that the record does not hold, a list field, or a value of another kind", () => {
    expectNotEvaluated(run("[Record.RenewalDueDate]"), /case record has no RenewalDueDate/);
    expectNotEvaluated(run("[Record.Tags]"), /list/);
    expectNotEvaluated(run("[Record.TotalPremium]", { record: { TotalPremium: "12" } }), /TotalPremium/);
    expectNotEvaluated(run("[Record.ExpiryDate]", { record: { ExpiryDate: 5 } }), /ExpiryDate/);
  });

  it("gives [Now] from the facts as a date", () => {
    expect(run("[Now]")).toEqual({ kind: "date", value: NOW.getTime() });
  });

  it("gives the insurer name of a risk group on the case, and does not evaluate a risk group that is not on the case", () => {
    const data = { riskGroups: { 1721: "Synth Insurer" } };
    expect(run("[RiskGroup_1721.Insurer.Name]", data)).toEqual({ kind: "text", value: "Synth Insurer" });
    expectNotEvaluated(run("[RiskGroup_1722.Insurer.Name]", data), /1722/);
  });

  it("gives true or false for HasEndorsement", () => {
    const data = { endorsements: { "084A": known(true) } };
    expect(run('[Record].HasEndorsement("084A")', data)).toEqual({ kind: "boolean", value: true });
    expect(run('[Record].HasEndorsement("085A")', data)).toEqual({ kind: "boolean", value: false });
  });

  it("does not evaluate HasEndorsement when the case of the identifier changes the result, and names question 23", () => {
    const data = { endorsements: { "084a": { kind: "conflict" } as const } };
    expectNotEvaluated(run('[Record].HasEndorsement("084a")', data), /question 23/);
  });

  it("reads [Policy.InceptionDate] from the record inception date", () => {
    expect(run("[Policy.InceptionDate]", { record: { InceptionDate: "2026-01-01T00:00:00" } })).toMatchObject(date(2026, 1, 1));
    expectNotEvaluated(run("[Policy.InceptionDate]"), /InceptionDate/);
  });

  it("gives a question for the person for an Agent reference, and the answer when the person gave one", () => {
    expect(run("[Agent.AccountRef]")).toEqual({ kind: "question", fields: ["AccountRef"] });
    expect(run("[Agent.AccountRef]", {}, new Map([["AccountRef", "SYN1"]]))).toEqual({ kind: "text", value: "SYN1" });
    expect(run('[Agent.AccountRef] = "SYN1" AND [Agent.Group] = "A"')).toEqual({ kind: "question", fields: ["AccountRef", "Group"] });
  });

  it("does not evaluate a fact that is missing, a conflict, or not read, and gives the reason", () => {
    expectNotEvaluated(run("[SynthSum_Value]"), /no answer.*SynthSum/);
    expectNotEvaluated(run("[SynthSum_Value]", { answers: { SynthSum: { kind: "conflict" } } }), /two different values/);
    expectNotEvaluated(run("[SynthSum_Value]", { answers: { SynthSum: { kind: "not-read", reason: "Synthetic reason." } } }), /Synthetic reason\./);
    expectNotEvaluated(run("[SynthSum_Value]", { answers: { SynthSum: { kind: "not-read" } } }), /did not read/);
    expectNotEvaluated(run("[SynthSum_Value]", { answers: { SynthSum: null } }), /no value/);
    expectNotEvaluated(run("[SynthSum_Cover]", { matrix: { SynthSum: { cover: null } } }), /no cover value/);
    expectNotEvaluated(run("[Record.Type]"), /no Type/);
  });

  it("does not evaluate a date answer or a record date that is not in the form year-month-day", () => {
    expectNotEvaluated(run("[SynthStart_DateValue]", { answers: { SynthStart: "01/03/2026" } }), /year-month-day/);
    expectNotEvaluated(run("[Record.InceptionDate]", { record: { InceptionDate: "2026-02-30" } }), /year-month-day/);
  });
});

describe("evaluate: arithmetic", () => {
  it("adds, subtracts, multiplies, and divides numbers", () => {
    expect(run("2 + 3")).toEqual({ kind: "number", value: 5 });
    expect(run("2 - 3")).toEqual({ kind: "number", value: -1 });
    expect(run("2 * 3")).toEqual({ kind: "number", value: 6 });
    expect(run("3 / 2")).toEqual({ kind: "number", value: 1.5 });
    expect(run("1 + 2 * 3")).toEqual({ kind: "number", value: 7 });
  });

  it("reads a text that is a number as a number", () => {
    const data = { answers: { SynthA: "100", SynthB: " 2.5 " } };
    expect(run("[SynthA_Value] + [SynthB_Value]", data)).toEqual({ kind: "number", value: 102.5 });
    expect(run("[SynthA_Value] - 1", data)).toEqual({ kind: "number", value: 99 });
    expect(run("[SynthA_Value] * 2", data)).toEqual({ kind: "number", value: 200 });
    expect(run("[SynthA_Value] / 4", data)).toEqual({ kind: "number", value: 25 });
  });

  it("does not evaluate arithmetic on a text that is not a number", () => {
    for (const op of ["+", "-", "*", "/"]) {
      expectNotEvaluated(run(`"Yes" ${op} 1`), /number/);
      expectNotEvaluated(run(`[SynthA_Value] ${op} 1`, { answers: { SynthA: "1,000" } }), /number/);
    }
  });

  it("does not evaluate arithmetic on a date or a boolean", () => {
    for (const op of ["+", "-", "*", "/"]) {
      expectNotEvaluated(run(`#2026-11-01# ${op} 1`), /date/);
      expectNotEvaluated(run(`[Now] ${op} #2026-11-01#`), /date/);
      expectNotEvaluated(run(`(1 = 1) ${op} 1`), /true or false/);
    }
  });

  it("does not evaluate a division by zero", () => {
    expectNotEvaluated(run("1 / 0"), /divides by zero/);
    expectNotEvaluated(run("[SynthA_Value] / (2 - 2)", { answers: { SynthA: "5" } }), /divides by zero/);
  });
});

describe("evaluate: comparisons with numbers", () => {
  it("compares two numbers with each operator", () => {
    const cases: [string, boolean][] = [
      ["2 = 2", true], ["2 = 3", false],
      ["2 <> 3", true], ["2 <> 2", false],
      ["2 < 3", true], ["3 < 2", false],
      ["3 > 2", true], ["2 > 3", false],
      ["2 <= 2", true], ["3 <= 2", false],
      ["2 >= 2", true], ["2 >= 3", false],
    ];
    for (const [text, value] of cases) expect(run(text), text).toEqual({ kind: "boolean", value });
  });

  it("gives the outcome when a text that is a number gives the same result as a number and as a text", () => {
    const data = { answers: { SynthSum: "500" } };
    expect(run("[SynthSum_Value] = 500", data)).toEqual({ kind: "boolean", value: true });
    expect(run("[SynthSum_Value] <> 400", data)).toEqual({ kind: "boolean", value: true });
    expect(run("[SynthSum_Value] > 400", data)).toEqual({ kind: "boolean", value: true });
    expect(run("[SynthSum_Value] < 600", data)).toEqual({ kind: "boolean", value: true });
    expect(run("[SynthSum_Value] >= 500", data)).toEqual({ kind: "boolean", value: true });
    expect(run("[SynthSum_Value] <= 500", data)).toEqual({ kind: "boolean", value: true });
  });

  it("compares as numbers only when both sides read as numbers, a decision of Nic on 2026-11-26", () => {
    // As text, "500" > "1000000" is true. Both sides read as numbers, so only the number reading applies.
    expect(run("[SynthSum_Value] > 1000000", { answers: { SynthSum: "500" } })).toEqual({ kind: "boolean", value: false });
    expect(run("[SynthSum_Value] = 500", { answers: { SynthSum: "500.0" } })).toEqual({ kind: "boolean", value: true });
    const data = { answers: { SynthA: "500", SynthB: "1000" } };
    expect(run("[SynthA_Value] < [SynthB_Value]", data)).toEqual({ kind: "boolean", value: true });
    expect(run("[SynthA_Value] = [SynthB_Value]", data)).toEqual({ kind: "boolean", value: false });
  });

  it("exports the comparison for the condition operators", () => {
    expect(compareValues("=", { kind: "text", value: "500.0" }, { kind: "number", value: 500 })).toEqual({ kind: "boolean", value: true });
    expectNotEvaluated(compareValues("=", { kind: "text", value: "checked" }, { kind: "text", value: "Checked" }), /open question 23/);
    expectNotEvaluated(compareValues(">", { kind: "text", value: "None" }, { kind: "number", value: 1 }), /not a number/);
  });

  it("compares a text that is not a number with a number as text only for = and <>", () => {
    expect(run("[SynthSum_Value] = 500", { answers: { SynthSum: "None" } })).toEqual({ kind: "boolean", value: false });
    expect(run("[SynthSum_Value] <> 500", { answers: { SynthSum: "None" } })).toEqual({ kind: "boolean", value: true });
  });

  it("does not evaluate <, >, <=, or >= between a number and a text that is not a number", () => {
    const data = { answers: { SynthSum: "None" }, matrix: { SynthA: { cover: 500 } } };
    for (const op of ["<", ">", "<=", ">="]) {
      expectNotEvaluated(run(`[SynthSum_Value] ${op} 500`, data), /cannot order a text that is not a number with a number/);
      expectNotEvaluated(run(`500 ${op} [SynthSum_Value]`, data), /cannot order a number with a text that is not a number/);
      expectNotEvaluated(run(`[SynthA_Cover] ${op} "None"`, data), /not a number/);
    }
  });

  // Reading EMPTY_TEST_VALUE: a comparison with an empty text literal compares as text.
  it("compares a number or a text with an empty text literal as text", () => {
    const yes = { kind: "boolean", value: true };
    const no = { kind: "boolean", value: false };
    const data = { answers: { SynthSum: "500", SynthBlank: "" }, matrix: { SynthA: { cover: 500 } } };
    expect(run('[SynthSum_Value] > ""', data)).toEqual(yes);
    expect(run('[SynthSum_Value] >= ""', data)).toEqual(yes);
    expect(run('[SynthSum_Value] < ""', data)).toEqual(no);
    expect(run('[SynthSum_Value] <= ""', data)).toEqual(no);
    expect(run('[SynthA_Cover] > ""', data)).toEqual(yes);
    expect(run('"" < [SynthA_Cover]', data)).toEqual(yes);
    expect(run('[SynthBlank_Value] <= ""', data)).toEqual(yes);
    expect(run('[SynthBlank_Value] > ""', data)).toEqual(no);
    expect(compareValues(">", { kind: "number", value: 0 }, { kind: "text", value: "" })).toEqual(yes);
  });

  it("names the open questions in a reason without a file path", () => {
    const textCase = run('"Yes" = "yes"');
    expectNotEvaluated(textCase, /open question 23/);
    const endorsement = run('[Record].HasEndorsement("084a")', { endorsements: { "084a": { kind: "conflict" } } });
    expectNotEvaluated(endorsement, /open question 23/);
    for (const result of [textCase, endorsement]) {
      if (result.kind === "not evaluated") expect(result.reason).not.toMatch(/docs\/|\.md/);
    }
  });

  it("compares two matrix numbers as numbers only", () => {
    const data = { matrix: { SynthA: { cover: 500 }, SynthB: { cover: 1000000 } } };
    expect(run("[SynthA_Cover] > [SynthB_Cover]", data)).toEqual({ kind: "boolean", value: false });
  });
});

describe("evaluate: comparisons with text", () => {
  it("compares two texts with each operator when case does not change the result", () => {
    const cases: [string, boolean][] = [
      ['"Yes" = "Yes"', true], ['"Yes" = "No"', false],
      ['"Yes" <> "No"', true], ['"Yes" <> "Yes"', false],
      ['"abc" < "abd"', true], ['"abd" < "abc"', false],
      ['"abd" > "abc"', true], ['"abc" > "abd"', false],
      ['"abc" <= "abc"', true], ['"abd" <= "abc"', false],
      ['"abc" >= "abc"', true], ['"abc" >= "abd"', false],
    ];
    for (const [text, value] of cases) expect(run(text), text).toEqual({ kind: "boolean", value });
  });

  it("does not evaluate a comparison where the case of the text changes the result, and names question 23", () => {
    const data = { answers: { SynthCover: "checked" } };
    expectNotEvaluated(run('[SynthCover_Value] = "Checked"', data), /question 23/);
    expectNotEvaluated(run('[SynthCover_Value] <> "Checked"', data), /question 23/);
    expectNotEvaluated(run('"B" < "a"'), /question 23/);
    expectNotEvaluated(run('"a" > "B"'), /question 23/);
    expectNotEvaluated(run('"a" <= "B"'), /question 23/);
    expectNotEvaluated(run('"B" >= "a"'), /question 23/);
  });

  it("gives the outcome when the text differs in letters and not only in case", () => {
    expect(run('[SynthCover_Value] = "Yes"', { answers: { SynthCover: "no" } })).toEqual({ kind: "boolean", value: false });
  });
});

describe("evaluate: comparisons with dates", () => {
  it("compares two dates with each operator", () => {
    const cases: [string, boolean][] = [
      ["#2026-01-01# = #2026-01-01#", true], ["#2026-01-01# = #2026-01-02#", false],
      ["#2026-01-01# <> #2026-01-02#", true], ["#2026-01-01# <> #2026-01-01#", false],
      ["#2026-01-01# < #2026-01-02#", true], ["#2026-01-02# < #2026-01-01#", false],
      ["#2026-01-02# > #2026-01-01#", true], ["#2026-01-01# > #2026-01-02#", false],
      ["#2026-01-01# <= #2026-01-01#", true], ["#2026-01-02# <= #2026-01-01#", false],
      ["#2026-01-01# >= #2026-01-01#", true], ["#2026-01-01# >= #2026-01-02#", false],
    ];
    for (const [text, value] of cases) expect(run(text), text).toEqual({ kind: "boolean", value });
  });

  it("compares the record inception date and a date answer with [Now] by time", () => {
    const data = { record: { InceptionDate: "2026-11-26T00:00:00" }, answers: { SynthStart: "2027-01-01" } };
    expect(run("[Record.InceptionDate] < [Now]", data)).toEqual({ kind: "boolean", value: true });
    expect(run("[SynthStart_DateValue] > [Now]", data)).toEqual({ kind: "boolean", value: true });
  });

  it("does not evaluate a comparison of a date with a number, a text, or a boolean", () => {
    expectNotEvaluated(run("#2026-01-01# = 1"), /date/);
    expectNotEvaluated(run('#2026-01-01# = "2026-01-01"'), /date/);
    expectNotEvaluated(run("#2026-01-01# = (1 = 1)"), /date/);
  });

  // Reading EMPTY_TEST_VALUE covers a number or a text only.
  it("does not order a date or true or false with an empty text literal", () => {
    expectNotEvaluated(run('#2026-01-01# > ""'));
    expectNotEvaluated(run('(1 = 1) >= ""'));
  });

  it("compares true and false with = and <> only", () => {
    expect(run("(1 = 1) = (2 = 2)")).toEqual({ kind: "boolean", value: true });
    expect(run("(1 = 1) <> (2 = 2)")).toEqual({ kind: "boolean", value: false });
    expectNotEvaluated(run("(1 = 1) > (2 = 2)"), /true or false/);
    expectNotEvaluated(run('(1 = 1) = "True"'), /true or false/);
  });
});

describe("evaluate: AND and OR", () => {
  it("combines true and false", () => {
    expect(run("1 = 1 AND 2 = 2")).toEqual({ kind: "boolean", value: true });
    expect(run("1 = 1 AND 2 = 3")).toEqual({ kind: "boolean", value: false });
    expect(run("1 = 2 OR 2 = 2")).toEqual({ kind: "boolean", value: true });
    expect(run("1 = 2 OR 2 = 3")).toEqual({ kind: "boolean", value: false });
  });

  it("combines comparisons of text and of dates", () => {
    const data = { record: { Type: "Renewal", InceptionDate: "2026-01-01" } };
    expect(run('[Record.Type] = "Renewal" AND [Record.InceptionDate] >= #2026-01-01#', data)).toEqual({ kind: "boolean", value: true });
    expect(run('[Record.Type] = "Adjustment" OR [Record.InceptionDate] > #2026-01-01#', data)).toEqual({ kind: "boolean", value: false });
  });

  it("lets a false side decide AND, and a true side decide OR, when the other side is not evaluated", () => {
    expect(run("1 = 2 AND [SynthSum_Value] = 1")).toEqual({ kind: "boolean", value: false });
    expect(run("[SynthSum_Value] = 1 OR 1 = 1")).toEqual({ kind: "boolean", value: true });
    expect(run("1 = 2 AND [Agent.AccountRef] = 1")).toEqual({ kind: "boolean", value: false });
    expectNotEvaluated(run("1 = 1 AND [SynthSum_Value] = 1"), /SynthSum/);
    expectNotEvaluated(run("1 = 2 OR [SynthSum_Value] = 1"), /SynthSum/);
  });

  it("gives the question when the answer can decide AND or OR", () => {
    expect(run('1 = 1 AND [Agent.AccountRef] = "X"')).toEqual({ kind: "question", fields: ["AccountRef"] });
    expect(run('[SynthSum_Value] = 1 OR [Agent.AccountRef] = "X"')).toEqual({ kind: "question", fields: ["AccountRef"] });
  });

  it("does not evaluate AND or OR on a number, a text, or a date", () => {
    expectNotEvaluated(run("1 AND 1 = 1"), /number/);
    expectNotEvaluated(run('"Yes" OR 1 = 1'), /text/);
    expectNotEvaluated(run("#2026-01-01# OR 1 = 1"), /date/);
  });
});

describe("evaluate: functions", () => {
  it("gives the chosen value of IF with numbers, text, and dates", () => {
    expect(run("IF(1 = 1, 10, 20)")).toEqual({ kind: "number", value: 10 });
    expect(run('IF(1 = 2, "Yes", "No")')).toEqual({ kind: "text", value: "No" });
    expect(run("IF(1 = 1, #2026-01-01#, #2027-01-01#)")).toEqual(date(2026, 1, 1));
  });

  it("evaluates only the chosen value of IF", () => {
    expect(run("IF(1 = 1, 10, 1 / 0)")).toEqual({ kind: "number", value: 10 });
    expect(run("IF(1 = 2, [SynthSum_Value], 5)")).toEqual({ kind: "number", value: 5 });
  });

  it("does not evaluate IF when the test is not true or false, or is not evaluated", () => {
    expectNotEvaluated(run("IF(1, 10, 20)"), /true or false/);
    expectNotEvaluated(run('IF("Yes", 10, 20)'), /true or false/);
    expectNotEvaluated(run("IF(#2026-01-01#, 10, 20)"), /true or false/);
    expectNotEvaluated(run("IF([SynthSum_Value] = 1, 10, 20)"), /SynthSum/);
    expect(run("IF([Agent.Group] = 1, 10, 20)")).toEqual({ kind: "question", fields: ["Group"] });
  });

  it("gives MIN, MAX, and FLOOR of numbers and of texts that are numbers", () => {
    expect(run("MIN(3, 1, 2)")).toEqual({ kind: "number", value: 1 });
    expect(run("MAX(3, 1, 2)")).toEqual({ kind: "number", value: 3 });
    expect(run("FLOOR(2.7)")).toEqual({ kind: "number", value: 2 });
    const data = { answers: { SynthA: "7.5", SynthB: "4" } };
    expect(run("MIN([SynthA_Value], [SynthB_Value])", data)).toEqual({ kind: "number", value: 4 });
    expect(run("MAX([SynthA_Value], [SynthB_Value])", data)).toEqual({ kind: "number", value: 7.5 });
    expect(run("FLOOR([SynthA_Value])", data)).toEqual({ kind: "number", value: 7 });
  });

  it("does not evaluate MIN, MAX, or FLOOR on a text that is not a number, a date, or a boolean", () => {
    for (const name of ["MIN", "MAX"]) {
      expectNotEvaluated(run(`${name}("Yes", 1)`), /number/);
      expectNotEvaluated(run(`${name}(#2026-01-01#, #2026-02-01#)`), /date/);
      expectNotEvaluated(run(`${name}(1 = 1, 1)`), /true or false/);
    }
    expectNotEvaluated(run('FLOOR("Yes")'), /number/);
    expectNotEvaluated(run("FLOOR(#2026-01-01#)"), /date/);
    expectNotEvaluated(run("FLOOR(1 = 1)"), /true or false/);
  });

  it("does not evaluate a function when an argument is not evaluated", () => {
    expectNotEvaluated(run("MAX(1, [SynthSum_Value])"), /SynthSum/);
    expectNotEvaluated(run("MAX(1, 1 / 0)"), /divides by zero/);
  });
});

describe("evaluate: never throws", () => {
  // A small seeded generator, so that a failure repeats.
  function random(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state / 2147483648;
    };
  }

  const LEAVES: FormulaNode[] = [
    { kind: "number", text: "0", value: 0 },
    { kind: "number", text: "2", value: 2 },
    { kind: "number", text: "x", value: Number.NaN },
    { kind: "number", text: "big", value: Number.MAX_VALUE },
    { kind: "text", value: "" },
    { kind: "text", value: "Yes" },
    { kind: "text", value: "12" },
    { kind: "date", text: "2026-01-01" },
    { kind: "date", text: "not a date" },
    { kind: "reference", reference: { kind: "answer", name: "SynthA", date: false } },
    { kind: "reference", reference: { kind: "answer", name: "SynthA", date: true } },
    { kind: "reference", reference: { kind: "matrix", name: "SynthA", value: "Cover" } },
    { kind: "reference", reference: { kind: "row", name: "SynthA_SynthB", row: 0, column: "Value" } },
    { kind: "reference", reference: { kind: "row", name: "SynthA_SynthB", row: 0, column: "Rate" } },
    { kind: "reference", reference: { kind: "bare", name: "SynthA" } },
    { kind: "reference", reference: { kind: "row-count", name: "SynthA" } },
    { kind: "reference", reference: { kind: "record", field: "InceptionDate" } },
    { kind: "reference", reference: { kind: "now" } },
    { kind: "reference", reference: { kind: "risk-group-insurer", riskGroup: 1 } },
    { kind: "reference", reference: { kind: "policy", field: "InceptionDate" } },
    { kind: "reference", reference: { kind: "agent", field: "AccountRef" } },
    { kind: "has-endorsement", identifier: "001A" },
  ];

  function randomTree(next: () => number, depth: number): FormulaNode {
    if (depth <= 0 || next() < 0.3) return LEAVES[Math.floor(next() * LEAVES.length)];
    const pick = Math.floor(next() * 5);
    const child = () => randomTree(next, depth - 1);
    if (pick === 0) return { kind: "compare", op: (["=", "<>", "<", ">", "<=", ">="] as const)[Math.floor(next() * 6)], left: child(), right: child() };
    if (pick === 1) return { kind: "arithmetic", op: (["+", "-", "*", "/"] as const)[Math.floor(next() * 4)], left: child(), right: child() };
    if (pick === 2) return { kind: "logic", op: next() < 0.5 ? "AND" : "OR", left: child(), right: child() };
    if (pick === 3) return { kind: "call", name: "IF", args: [child(), child(), child()] };
    const name = (["MIN", "MAX", "FLOOR"] as const)[Math.floor(next() * 3)];
    return { kind: "call", name, args: name === "FLOOR" ? [child()] : [child(), child(), child()] };
  }

  const FACT_SETS: Facts[] = [
    fakeFacts(),
    fakeFacts({
      answers: { SynthA: "12", "SynthA_SynthB_Row#0": "Yes" },
      matrix: { SynthA: { cover: 0 } },
      matrixRows: { "SynthA_SynthB_Row#0": { rate: 3 } },
      record: { InceptionDate: "2026-01-01" },
      riskGroups: { 1: "Synth" },
      endorsements: { "001A": { kind: "conflict" } },
    }),
    fakeFacts({ answers: { SynthA: { kind: "conflict" } }, now: new Date(Number.NaN) }),
  ];

  const KINDS = ["number", "text", "date", "boolean", "not evaluated", "question"];

  it("gives a result for each of 3000 synthetic trees", () => {
    const next = random(20261126);
    for (let i = 0; i < 1000; i += 1) {
      const node = randomTree(next, 6);
      for (const facts of FACT_SETS) {
        const result = evaluate(node, facts);
        expect(KINDS).toContain(result.kind);
        if (result.kind === "number") expect(Number.isFinite(result.value)).toBe(true);
        if (result.kind === "date") expect(Number.isFinite(result.value)).toBe(true);
      }
    }
  });

  it("gives a result for a malformed tree, a very deep tree, and facts that throw", () => {
    const bad = [
      null,
      {},
      { kind: "unknown" },
      { kind: "call", name: "IF", args: [] },
      { kind: "call", name: "NOPE", args: [] },
      { kind: "compare", op: "~", left: { kind: "number", value: 1 }, right: { kind: "number", value: 1 } },
      { kind: "reference", reference: { kind: "other" } },
    ] as unknown as FormulaNode[];
    for (const node of bad) expectNotEvaluated(evaluate(node, fakeFacts()));

    let deep: FormulaNode = { kind: "number", text: "1", value: 1 };
    for (let i = 0; i < 100000; i += 1) deep = { kind: "arithmetic", op: "+", left: deep, right: { kind: "number", text: "1", value: 1 } };
    expect(() => evaluate(deep, fakeFacts())).not.toThrow();

    const throwing: Facts = { ...fakeFacts(), answer: () => { throw new Error("synthetic"); } };
    expectNotEvaluated(evaluate(tree("[SynthA_Value] = 1"), throwing));
  });
});
