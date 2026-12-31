import { describe, expect, it } from "vitest";
import type { RuleOperator } from "../rules/types";
import { compare, type Comparison } from "./operators";
import { engineNumber, preparedTestValue, quoteStopsMatch } from "./test-value";

const run = (name: RuleOperator, left: string, right: string): Comparison => compare({ known: true, name }, { kind: "text", value: left }, { kind: "text", value: right });
const kindOf = (name: RuleOperator, left: string, right: string) => run(name, left, right).kind;

// Source: AdmScript of the rule engine, docs/rule-engine.md, "Values and comparisons".
describe("preparedTestValue", () => {
  it.each([
    ["O'Brien", 'O"Brien'],
    ["O\\'Brien", "O'Brien"],
    ["O&apos;Brien", 'O"Brien'],
    ["A &lt; B &gt; C &quot;D&quot;&nbsp;E", 'A < B > C "D" E'],
    ["<b>Yes</b>", "Yes"],
    ["1–5", "1-5"],
    ["Smith & Sons", "Smith & Sons"],
  ])("changes %s as the engine does", (stored, prepared) => {
    expect(preparedTestValue(stored)).toBe(prepared);
  });
});

// Each row is a run of decimal.TryParse with NumberStyles.Any and the invariant culture on 2026-12-31.
describe("engineNumber", () => {
  it.each([
    ["1,000", 1000],
    ["1,000.50", 1000.5],
    ["10,20", 1020],
    ["1,,0", 10],
    ["1000,", 1000],
    ["1.", 1],
    [".5", 0.5],
    [" 5 ", 5],
    ["+5", 5],
    ["-5", -5],
    ["5-", -5],
    ["5 -", -5],
    ["(1,000)", -1000],
    ["(5 )", -5],
    ["1e3", 1000],
    ["1.E+3", 1000],
    ["1e3-", -1000],
    ["007", 7],
  ])("reads %s as a number", (value, number) => {
    expect(engineNumber(value)).toBe(number);
  });

  it.each(["", "£5", "$5", "- 5", "--5", "+5-", "-5-", "(-5)", "( 5 )", "(5", "5)", "5 000", ",5", "1.5,0", "1.,5", "1.2.3", "1e", "1 e3", "50%", "0x1F", "\u00a05", "many"])("does not read %s as a number", (value) => {
    expect(engineNumber(value)).toBeUndefined();
  });

  it.each(["1234567890123456", "1e30"])("does not say how the engine reads %s", (value) => {
    expect(engineNumber(value)).toBe("too long");
  });
});

describe("compare: number forms of the engine", () => {
  it("reads a thousands separator on each side", () => {
    expect(kindOf("Equal_To", "1000", "1,000")).toBe("true");
    expect(kindOf("Equal_To", "1,000", "1000.00")).toBe("true");
    expect(kindOf("Greater_Than", "2,500", "1,000")).toBe("true");
    expect(kindOf("Less_Than", "999", "1,000")).toBe("true");
    // The engine compares numbers before dates.
    expect(kindOf("Greater_Than", "10,20", "9")).toBe("true");
  });

  it("does not evaluate a number that the engine can round", () => {
    const outcome = run("Equal_To", "1234567890123456", "1234567890123456");
    expect(outcome).toEqual({ kind: "not evaluated", reason: expect.stringContaining("more than 15 digits") });
    // A text that is no number is different from each number.
    expect(kindOf("Equal_To", "Synthetic", "1234567890123456")).toBe("false");
  });

  it("still does not order a number and a text", () => {
    expect(run("Greater_Than", "1,000", "many")).toEqual({ kind: "not evaluated", reason: expect.stringContaining("cannot order") });
  });
});

describe("compare: quotes and dashes of a test value", () => {
  it("does not match an answer with a single quote", () => {
    expect(kindOf("Equal_To", "O'Brien", "O'Brien")).toBe("false");
    expect(kindOf("Not_Equal_To", "O'Brien", "O'Brien")).toBe("true");
    expect(kindOf("Equal_To", 'O"Brien', "O'Brien")).toBe("true");
    expect(kindOf("Equal_To", "O'Brien", "O\\'Brien")).toBe("true");
  });

  it("keeps the test value of the operators about contents and patterns", () => {
    expect(kindOf("Contains", "Synthetic O'Brien", "O'Brien")).toBe("true");
    expect(kindOf("Regular_Expression", "O'Brien", "^O'B")).toBe("true");
  });

  it("reads a long dash as a hyphen on each side", () => {
    expect(kindOf("Equal_To", "A–B", "A-B")).toBe("true");
    expect(kindOf("Equal_To", "A-B", "A–B")).toBe("true");
    expect(kindOf("Contains", "A–B", "A-B")).toBe("true");
  });
});

// Source: RuleCondition.EvaluateDecimal, docs/rule-engine.md, "Values and comparisons".
describe("compare: contents and patterns of two numbers", () => {
  it.each([
    ["1000", "100", false],
    ["25", "2", false],
    ["1000", "1000", true],
    ["2100", "100", true],
    ["1,000", "0", true],
    ["1.005", "1.01", true],
    ["-1.005", "1.01", true],
    ["0.0000001", "0", true],
  ])("compares %s and %s with two decimals", (value, test, found) => {
    expect(kindOf("Contains", value, test)).toBe(String(found));
    expect(kindOf("Not_Contains", value, test)).toBe(String(!found));
    expect(kindOf("Regular_Expression", value, test)).toBe(String(found));
  });

  it("does not evaluate a form that the source does not decide", () => {
    // The decimal sign of the server is a dot, which matches each character of a pattern, or a comma.
    expect(run("Regular_Expression", "1200", "1")).toEqual({ kind: "not evaluated", reason: expect.stringContaining("settings of the server") });
    expect(kindOf("Contains", "1200", "1")).toBe("false");
    expect(kindOf("Contains", "1234567890123456", "1")).toBe("not evaluated");
    // Versions of .NET write a small number below 0 as 0.00 or -0.00.
    expect(kindOf("Contains", "5", "-0.001")).toBe("not evaluated");
  });

  it("still compares a number and a text as texts", () => {
    expect(kindOf("Contains", "Unit 1000", "100")).toBe("true");
    expect(kindOf("Regular_Expression", "1000", "^10")).toBe("true");
  });
});

describe("compare: the order of texts", () => {
  it.each([
    ["Yes", "£5"],
    ["Élan", "Zebra"],
    ["[a]", "b"],
    ["A-B", "AC"],
    ["Bakery", "Bakery-"],
  ])("does not order %s and %s", (left, right) => {
    for (const name of ["Greater_Than", "Greater_Than_Or_EqualTo", "Less_Than", "Less_Than_Or_Equal_To"] as const) {
      expect(run(name, left, right)).toEqual({ kind: "not evaluated", reason: expect.stringContaining("order") });
    }
    expect(kindOf("Equal_To", left, right)).toBe("false");
  });

  it("orders texts when a letter, a digit, or a space decides", () => {
    expect(kindOf("Greater_Than", "Zebra", "Bakery")).toBe("true");
    expect(kindOf("Less_Than", "A 1", "A1")).toBe("true");
    expect(kindOf("Less_Than", "£5 a", "£5 b")).toBe("true");
    expect(kindOf("Less_Than", "Bakery", "Bakery 2")).toBe("true");
    expect(kindOf("Less_Than_Or_Equal_To", "£a", "£a")).toBe("true");
    expect(kindOf("Greater_Than", "£5", "")).toBe("true");
  });
});

describe("quoteStopsMatch", () => {
  const condition = (name: RuleOperator, testValue: string) => ({ operator: { known: true as const, name }, testValue });
  it("is true only when the quote is the reason that the answer does not match", () => {
    expect(quoteStopsMatch(condition("Equal_To", "O'Brien"), "O'Brien")).toBe(true);
    expect(quoteStopsMatch(condition("Not_Equal_To", "O'Brien"), "o'brien")).toBe(true);
    expect(quoteStopsMatch(condition("Equal_To", "O'Brien"), "Smith")).toBe(false);
    expect(quoteStopsMatch(condition("Equal_To", "O\\'Brien"), "O'Brien")).toBe(false);
    expect(quoteStopsMatch(condition("Equal_To", "Smith"), "Smith")).toBe(false);
    expect(quoteStopsMatch(condition("Contains", "O'Brien"), "O'Brien")).toBe(false);
  });
});
