import { describe, expect, it } from "vitest";
import { parseFormula, type FormulaNode, type ParseResult, type RefusalForm } from "./parse";

// Synthetic formulas with the forms of the subset. No formula text comes from inputs/.

function tree(text: string): FormulaNode {
  const result = parseFormula(text);
  if (!result.ok) throw new Error(`refused at ${result.refusal.position}: ${result.refusal.message}`);
  return result.tree;
}

function refusal(text: string): { position: number; form: RefusalForm } {
  const result: ParseResult = parseFormula(text);
  if (result.ok) throw new Error(`parsed: ${JSON.stringify(result.tree)}`);
  // A refused formula gives no tree, so nothing can evaluate part of it.
  expect("tree" in result).toBe(false);
  expect(result.refusal.message.length).toBeGreaterThan(0);
  return { position: result.refusal.position, form: result.refusal.form };
}

const ref = (text: string) => tree(`[${text}]`);

describe("parseFormula: references", () => {
  it("reads an answer reference with _Value and _DateValue", () => {
    expect(ref("SynthTrade_Value")).toEqual({ kind: "reference", reference: { kind: "answer", name: "SynthTrade", date: false } });
    expect(ref("SynthStart_DateValue")).toEqual({ kind: "reference", reference: { kind: "answer", name: "SynthStart", date: true } });
  });

  it("reads a matrix reference with _Cover, _Result, and _Rate", () => {
    expect(ref("SynthBuildingSI_Cover")).toEqual({ kind: "reference", reference: { kind: "matrix", name: "SynthBuildingSI", value: "Cover" } });
    expect(ref("SynthNet_Result")).toEqual({ kind: "reference", reference: { kind: "matrix", name: "SynthNet", value: "Result" } });
    expect(ref("SynthDiscount_Rate")).toEqual({ kind: "reference", reference: { kind: "matrix", name: "SynthDiscount", value: "Rate" } });
  });

  it("keeps a space in a reference name", () => {
    expect(ref("Synth Discount_Rate")).toEqual({ kind: "reference", reference: { kind: "matrix", name: "Synth Discount", value: "Rate" } });
  });

  it("reads a row reference", () => {
    expect(ref("SynthPremises_Row#2_SynthSum")).toEqual({
      kind: "reference",
      reference: { kind: "row", name: "SynthPremises", row: 2, column: "SynthSum" },
    });
  });

  it("reads a record reference", () => {
    expect(ref("Record.Type")).toEqual({ kind: "reference", reference: { kind: "record", field: "Type" } });
    expect(ref("Record.Status")).toEqual({ kind: "reference", reference: { kind: "record", field: "Status" } });
    expect(ref("Record.InceptionDate")).toEqual({ kind: "reference", reference: { kind: "record", field: "InceptionDate" } });
  });

  it("reads Now", () => {
    expect(ref("Now")).toEqual({ kind: "reference", reference: { kind: "now" } });
  });

  it("reads the insurer name of a risk group", () => {
    expect(ref("RiskGroup_9001.Insurer.Name")).toEqual({ kind: "reference", reference: { kind: "risk-group-insurer", riskGroup: 9001 } });
  });

  it("reads a bare question reference", () => {
    expect(ref("SynthFlatRoof")).toEqual({ kind: "reference", reference: { kind: "bare", name: "SynthFlatRoof" } });
  });

  it("reads Policy.InceptionDate and an Agent field", () => {
    expect(ref("Policy.InceptionDate")).toEqual({ kind: "reference", reference: { kind: "policy", field: "InceptionDate" } });
    expect(ref("Agent.AccountRef")).toEqual({ kind: "reference", reference: { kind: "agent", field: "AccountRef" } });
  });

  it("reads the endorsement method on [Record]", () => {
    expect(tree('[Record].HasEndorsement("SYN01A")')).toEqual({ kind: "has-endorsement", identifier: "SYN01A" });
    expect(tree("[Record].HasEndorsement('SYN-B-002')")).toEqual({ kind: "has-endorsement", identifier: "SYN-B-002" });
  });
});

describe("parseFormula: literals", () => {
  it("reads text in double and in single quotes", () => {
    expect(tree('"Yes"')).toEqual({ kind: "text", value: "Yes" });
    expect(tree("'Renewal'")).toEqual({ kind: "text", value: "Renewal" });
    expect(tree("''")).toEqual({ kind: "text", value: "" });
  });

  it("reads a whole number and a decimal number", () => {
    expect(tree("500000")).toEqual({ kind: "number", text: "500000", value: 500000 });
    expect(tree("12.5")).toEqual({ kind: "number", text: "12.5", value: 12.5 });
  });

  it("reads a date", () => {
    expect(tree("#2026-11-01#")).toEqual({ kind: "date", text: "2026-11-01" });
  });
});

describe("parseFormula: operators", () => {
  const a = { kind: "reference", reference: { kind: "answer", name: "SynthA", date: false } } as const;
  const b = { kind: "number", text: "2", value: 2 } as const;

  it.each(["=", "<>", "<", ">", "<=", ">="] as const)("reads the comparison %s", (op) => {
    expect(tree(`[SynthA_Value] ${op} 2`)).toEqual({ kind: "compare", op, left: a, right: b });
  });

  it.each(["+", "-", "*", "/"] as const)("reads the arithmetic %s", (op) => {
    expect(tree(`[SynthA_Value]${op}2`)).toEqual({ kind: "arithmetic", op, left: a, right: b });
  });

  it("gives * and / priority over + and -", () => {
    expect(tree("1+2*3")).toEqual({
      kind: "arithmetic",
      op: "+",
      left: { kind: "number", text: "1", value: 1 },
      right: { kind: "arithmetic", op: "*", left: { kind: "number", text: "2", value: 2 }, right: { kind: "number", text: "3", value: 3 } },
    });
  });

  it("reads arithmetic from left to right", () => {
    const result = tree("5-2-1");
    expect(result).toMatchObject({ kind: "arithmetic", op: "-", left: { kind: "arithmetic", op: "-" }, right: { kind: "number", value: 1 } });
  });

  it("reads parentheses", () => {
    expect(tree("(1+2)*3")).toMatchObject({ kind: "arithmetic", op: "*", left: { kind: "arithmetic", op: "+" } });
  });

  it("reads AND and OR, with AND before OR", () => {
    const result = tree("[Record.Type]='A' OR [Record.Type]='B' AND [SynthFlatRoof]='Yes'");
    expect(result).toMatchObject({ kind: "logic", op: "OR", left: { kind: "compare" }, right: { kind: "logic", op: "AND" } });
  });

  it("reads a chain of OR from left to right", () => {
    const result = tree("[Record.Type]='A' OR [Record.Type]='B' OR [Record.Type]='C'");
    expect(result).toMatchObject({ kind: "logic", op: "OR", left: { kind: "logic", op: "OR" }, right: { kind: "compare" } });
  });

  it("gives a comparison priority over AND, and arithmetic priority over a comparison", () => {
    const result = tree("[SynthA_Result]+[SynthB_Result]>100 AND [SynthFlatRoof]='No'");
    expect(result).toMatchObject({
      kind: "logic",
      op: "AND",
      left: { kind: "compare", op: ">", left: { kind: "arithmetic", op: "+" } },
      right: { kind: "compare", op: "=" },
    });
  });
});

describe("parseFormula: functions", () => {
  it("reads IF with three arguments", () => {
    expect(tree("IF([SynthFlatRoof]='Yes',1,0)")).toMatchObject({
      kind: "call",
      name: "IF",
      args: [{ kind: "compare" }, { kind: "number", value: 1 }, { kind: "number", value: 0 }],
    });
  });

  it("reads MIN and MAX with two or more arguments, and FLOOR with one", () => {
    expect(tree("MIN(1,2)")).toMatchObject({ kind: "call", name: "MIN", args: [{}, {}] });
    expect(tree("MAX(1,2,3)")).toMatchObject({ kind: "call", name: "MAX", args: [{}, {}, {}] });
    expect(tree("FLOOR([SynthA_Rate])")).toMatchObject({ kind: "call", name: "FLOOR", args: [{ kind: "reference" }] });
  });

  it("reads a function inside a comparison", () => {
    expect(tree("IF([SynthA_Rate]>10,'True','False')='True'")).toMatchObject({ kind: "compare", left: { kind: "call", name: "IF" } });
  });
});

describe("parseFormula: refusals", () => {
  it("refuses an empty formula", () => {
    expect(refusal("")).toEqual({ position: 0, form: "empty" });
    expect(refusal("   ")).toEqual({ position: 0, form: "empty" });
  });

  it("refuses a character that is not in the subset", () => {
    expect(refusal("[SynthA_Value] & 1")).toEqual({ position: 15, form: "character" });
  });

  it("refuses text, a reference, or a date that is not closed", () => {
    expect(refusal("[SynthA_Value]='Yes")).toEqual({ position: 15, form: "unclosed" });
    expect(refusal("[SynthA_Value='Yes'")).toEqual({ position: 0, form: "unclosed" });
    expect(refusal("[Now]>#2026-01-01")).toEqual({ position: 6, form: "unclosed" });
  });

  it("refuses a date that is not in the form year-month-day, or not a real date", () => {
    expect(refusal("[Now]>#01/02/2026#")).toEqual({ position: 6, form: "date" });
    expect(refusal("[Now]>#2026-02-30#")).toEqual({ position: 6, form: "date" });
  });

  it("refuses an empty reference, [Record] alone, and a dotted reference that is not in the subset", () => {
    expect(refusal("[]=1")).toEqual({ position: 0, form: "reference" });
    expect(refusal("[Record]='A'")).toEqual({ position: 0, form: "reference" });
    expect(refusal("1=[Synth.Other]")).toEqual({ position: 2, form: "reference" });
    expect(refusal("[RiskGroup_9001.Insurer.Id]=1")).toEqual({ position: 0, form: "reference" });
  });

  it("refuses a suffix that is not in the subset", () => {
    expect(refusal("[SynthA_Fee]>1")).toEqual({ position: 0, form: "suffix" });
    expect(refusal("[SynthA_CoverBefore]>1")).toEqual({ position: 0, form: "suffix" });
  });

  it("reads the count of the rows of a table", () => {
    expect(ref("SynthTable_RowCount")).toEqual({ kind: "reference", reference: { kind: "row-count", name: "SynthTable" } });
  });

  it("refuses a known suffix in another case", () => {
    expect(refusal("[SynthTable_rowcount]>1")).toEqual({ position: 0, form: "suffix" });
    expect(refusal("[SynthNet_result]>1")).toEqual({ position: 0, form: "suffix" });
    expect(refusal("[SynthA_VALUE]='Yes'")).toEqual({ position: 0, form: "suffix" });
    expect(refusal("[SynthStart_Datevalue]>[Now]")).toEqual({ position: 0, form: "suffix" });
  });

  it("reads each field of the case record as a Record reference", () => {
    for (const field of ["ExpiryDate", "CreatedDate", "RenewalDueDate", "TotalPremium", "LCID", "AgentId", "CreatedByIp", "Referred", "Tags"]) {
      expect(ref(`Record.${field}`)).toEqual({ kind: "reference", reference: { kind: "record", field } });
    }
  });

  it("refuses a Record field that is not a field of the case record", () => {
    // AccountId is JsonIgnore on the case record, so Core does not return it.
    expect(refusal("[Record.AccountId]=1")).toEqual({ position: 0, form: "record-field" });
    expect(refusal("[Record.type]='Renewal'")).toEqual({ position: 0, form: "record-field" });
    expect(refusal("[Record.TotalPremum]>1")).toEqual({ position: 0, form: "record-field" });
    expect(refusal("[Record.constructor]=1")).toEqual({ position: 0, form: "record-field" });
  });

  it("refuses a Policy field other than InceptionDate", () => {
    expect(refusal("[Policy.ExpiryDate]>[Now]")).toEqual({ position: 0, form: "policy-field" });
  });

  it("refuses a function or a word that is not in the subset", () => {
    expect(refusal("ROUND([SynthA_Rate],2)>1")).toEqual({ position: 0, form: "function" });
    expect(refusal("if([SynthFlatRoof]='Yes',1,0)")).toEqual({ position: 0, form: "function" });
    expect(refusal("[SynthFlatRoof]=True")).toEqual({ position: 16, form: "function" });
    // Names of the JavaScript object prototype are not functions of the subset.
    expect(refusal("constructor(1)")).toEqual({ position: 0, form: "function" });
    expect(refusal("toString(1)=1")).toEqual({ position: 0, form: "function" });
    expect(refusal("hasOwnProperty(1)")).toEqual({ position: 0, form: "function" });
    expect(refusal("__proto__(1)")).toEqual({ position: 0, form: "function" });
  });

  it("refuses a function with the wrong number of arguments", () => {
    expect(refusal("IF([SynthFlatRoof]='Yes',1)")).toEqual({ position: 0, form: "arguments" });
    expect(refusal("MIN(1)")).toEqual({ position: 0, form: "arguments" });
    expect(refusal("FLOOR(1,2)")).toEqual({ position: 0, form: "arguments" });
  });

  it("refuses a method or a property that is not in the subset", () => {
    expect(refusal("([SynthEnd_DateValue]-[Now]).Days>30")).toEqual({ position: 28, form: "method" });
    expect(refusal("[SynthStart_DateValue].ToString(\"yyyy\")='2026'")).toEqual({ position: 22, form: "method" });
    expect(refusal("[Record].HasEndorsements(\"SYN01A\")")).toEqual({ position: 8, form: "method" });
    expect(refusal("[SynthA_Value].HasEndorsement(\"SYN01A\")")).toEqual({ position: 14, form: "method" });
  });

  it("refuses HasEndorsement with an argument that is not one text", () => {
    expect(refusal("[Record].HasEndorsement([SynthA_Value])")).toEqual({ position: 24, form: "syntax" });
    expect(refusal("[Record].HasEndorsement(\"A\",\"B\")")).toEqual({ position: 27, form: "syntax" });
  });

  it("refuses text that does not parse", () => {
    expect(refusal("[SynthA_Value]=")).toEqual({ position: 15, form: "syntax" });
    expect(refusal("(1+2")).toEqual({ position: 4, form: "syntax" });
    expect(refusal("1+2)")).toEqual({ position: 3, form: "syntax" });
    expect(refusal("[SynthA_Value] [SynthB_Value]")).toEqual({ position: 15, form: "syntax" });
    expect(refusal("OR 1")).toEqual({ position: 0, form: "syntax" });
  });

  it("refuses two comparisons in a row", () => {
    expect(refusal("1=1=1")).toEqual({ position: 3, form: "syntax" });
  });

  it("refuses a minus sign before a value", () => {
    expect(refusal("[SynthA_Value]>-5")).toEqual({ position: 15, form: "syntax" });
  });

  it("refuses a formula that is nested too deep", () => {
    expect(refusal(`${"(".repeat(500)}1${")".repeat(500)}`).form).toBe("depth");
  });

  it("gives no tree for a formula that is valid up to a refused part", () => {
    // The first part parses alone. The whole formula is refused, so no part of it is read.
    expect(parseFormula("[Record.Type]='A'").ok).toBe(true);
    const result = parseFormula("[Record.Type]='A' OR [SynthA_Fee]>1");
    expect(result).toEqual({ ok: false, refusal: expect.objectContaining({ position: 21, form: "suffix" }) });
  });
});
