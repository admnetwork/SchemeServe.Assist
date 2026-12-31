import { describe, expect, it } from "vitest";
import type { FormulaValue } from "../formula/evaluate";
import {
  CONDITION_OPERATORS,
  FILE_AND_LIST_OPERATORS,
  READINGS,
  REGULAR_EXPRESSION_ENGINE,
} from "../rules/readings";
import { RULE_OPERATORS, type ConditionOperator, type RuleOperator } from "../rules/types";
import { compare, NET_ONLY_CONSTRUCTS, type Comparison } from "./operators";
import { cpuTimer } from "../../../test/cpu-time";

// Synthetic values only. No value comes from inputs/.
const op = (name: RuleOperator): ConditionOperator => ({ known: true, name });
const text = (value: string): FormulaValue => ({ kind: "text", value });
const num = (value: number): FormulaValue => ({ kind: "number", value });
const bool = (value: boolean): FormulaValue => ({ kind: "boolean", value });
const TRUE: Comparison = { kind: "true" };
const FALSE: Comparison = { kind: "false" };

function expectNotEvaluated(result: Comparison, reason?: RegExp): void {
  expect(result.kind).toBe("not evaluated");
  if (result.kind !== "not evaluated") return;
  expect(result.reason.length).toBeGreaterThan(0);
  if (reason) expect(result.reason).toMatch(reason);
}

describe("compare: Equal_To and Not_Equal_To", () => {
  it("compares two texts when both case readings agree", () => {
    expect(compare(op("Equal_To"), text("Bakery"), text("Bakery"))).toEqual(TRUE);
    expect(compare(op("Equal_To"), text("Bakery"), text("Florist"))).toEqual(FALSE);
    expect(compare(op("Not_Equal_To"), text("Bakery"), text("Florist"))).toEqual(TRUE);
    expect(compare(op("Not_Equal_To"), text("Bakery"), text("Bakery"))).toEqual(FALSE);
  });

  it("does not evaluate when exact case and case ignored differ, and names question 23", () => {
    expectNotEvaluated(compare(op("Equal_To"), text("checked"), text("Checked")), /question 23/);
    expectNotEvaluated(compare(op("Not_Equal_To"), text("checked"), text("Checked")), /question 23/);
  });

  it("compares as numbers when both sides read as numbers", () => {
    expect(compare(op("Equal_To"), text("500"), text("500.0"))).toEqual(TRUE);
    expect(compare(op("Equal_To"), num(500), text("500"))).toEqual(TRUE);
    expect(compare(op("Not_Equal_To"), text("10"), text("9"))).toEqual(TRUE);
  });

  it("compares a number with a text that is not a number as text", () => {
    expect(compare(op("Equal_To"), num(500), text("five hundred"))).toEqual(FALSE);
  });

  it("puts no case value in a reason", () => {
    const result = compare(op("Equal_To"), text("synthvalue"), text("SynthValue"));
    expectNotEvaluated(result);
    if (result.kind === "not evaluated") expect(result.reason).not.toMatch(/synthvalue/i);
  });
});

describe("compare: ordered operators", () => {
  it("orders numbers by value, not by text", () => {
    expect(compare(op("Greater_Than"), text("10"), text("9"))).toEqual(TRUE);
    expect(compare(op("Greater_Than"), text("9"), text("10"))).toEqual(FALSE);
    expect(compare(op("Greater_Than_Or_EqualTo"), text("10"), text("10"))).toEqual(TRUE);
    expect(compare(op("Greater_Than_Or_EqualTo"), text("9"), text("10"))).toEqual(FALSE);
    expect(compare(op("Less_Than"), num(9), text("10"))).toEqual(TRUE);
    expect(compare(op("Less_Than"), num(10), text("9"))).toEqual(FALSE);
    expect(compare(op("Less_Than_Or_Equal_To"), text("10"), text("10"))).toEqual(TRUE);
    expect(compare(op("Less_Than_Or_Equal_To"), text("11"), text("10"))).toEqual(FALSE);
  });

  it("orders two texts when both case readings agree", () => {
    expect(compare(op("Greater_Than"), text("b"), text("a"))).toEqual(TRUE);
    expect(compare(op("Less_Than"), text("b"), text("a"))).toEqual(FALSE);
  });

  it("does not evaluate an order of two texts that the case changes, and names question 23", () => {
    for (const name of ["Greater_Than", "Greater_Than_Or_EqualTo", "Less_Than", "Less_Than_Or_Equal_To"] as const) {
      expectNotEvaluated(compare(op(name), text("a"), text("B")), /question 23/);
    }
  });

  it("does not evaluate an order of a number and a text that is not a number", () => {
    expectNotEvaluated(compare(op("Greater_Than"), num(500), text("many")), /cannot order/);
    expectNotEvaluated(compare(op("Less_Than_Or_Equal_To"), num(500), text("1,000 or more")), /cannot order/);
  });

  it("does not evaluate an order of two texts when one reads as a number and the other is a text that is not empty", () => {
    expectNotEvaluated(compare(op("Greater_Than"), text("1000"), text("abc")), /cannot order/);
    expectNotEvaluated(compare(op("Less_Than_Or_Equal_To"), text("abc"), text("1000")), /cannot order/);
  });

  it("still compares a text that reads as a number with another text for equality, as text", () => {
    expect(compare(op("Equal_To"), text("500"), text(""))).toEqual(FALSE);
    expect(compare(op("Not_Equal_To"), text("500"), text(""))).toEqual(TRUE);
  });
});

// Reading EMPTY_TEST_VALUE: Nic decided on 2026-11-26 that an empty test value compares as text.
describe("compare: an empty test value", () => {
  const values: [string, FormulaValue][] = [
    ["a number", num(500)],
    ["a text that reads as a number", text("500")],
    ["a text that is not a number", text("Bakery")],
  ];

  for (const [name, value] of values) {
    it(`compares ${name} with an empty test value as text, for each operator`, () => {
      expect(compare(op("Greater_Than"), value, text(""))).toEqual(TRUE);
      expect(compare(op("Greater_Than_Or_EqualTo"), value, text(""))).toEqual(TRUE);
      expect(compare(op("Less_Than"), value, text(""))).toEqual(FALSE);
      expect(compare(op("Less_Than_Or_Equal_To"), value, text(""))).toEqual(FALSE);
      expect(compare(op("Equal_To"), value, text(""))).toEqual(FALSE);
      expect(compare(op("Not_Equal_To"), value, text(""))).toEqual(TRUE);
    });
  }

  it("compares an empty value with an empty test value", () => {
    expect(compare(op("Greater_Than"), text(""), text(""))).toEqual(FALSE);
    expect(compare(op("Greater_Than_Or_EqualTo"), text(""), text(""))).toEqual(TRUE);
    expect(compare(op("Less_Than"), text(""), text(""))).toEqual(FALSE);
    expect(compare(op("Less_Than_Or_Equal_To"), text(""), text(""))).toEqual(TRUE);
    expect(compare(op("Equal_To"), text(""), text(""))).toEqual(TRUE);
    expect(compare(op("Not_Equal_To"), text(""), text(""))).toEqual(FALSE);
  });

  // The reading covers the test value only. A condition on an empty answer has its own reading, CONDITION_EMPTY_ANSWER.
  it("does not order an empty case value with a test value that reads as a number", () => {
    expectNotEvaluated(compare(op("Less_Than"), text(""), num(5)), /cannot order/);
    expectNotEvaluated(compare(op("Greater_Than_Or_EqualTo"), text(""), text("5")), /cannot order/);
    expect(compare(op("Equal_To"), text(""), text("5"))).toEqual(FALSE);
  });
});

describe("compare: Contains and Not_Contains", () => {
  it("is true when the value holds the test value, in both case readings", () => {
    expect(compare(op("Contains"), text("Synth Bakery Ltd"), text("Bakery"))).toEqual(TRUE);
    expect(compare(op("Contains"), text("Synth Bakery Ltd"), text("Florist"))).toEqual(FALSE);
    expect(compare(op("Not_Contains"), text("Synth Bakery Ltd"), text("Florist"))).toEqual(TRUE);
    expect(compare(op("Not_Contains"), text("Synth Bakery Ltd"), text("Bakery"))).toEqual(FALSE);
  });

  it("does not evaluate when exact case and case ignored differ, and names question 23", () => {
    expectNotEvaluated(compare(op("Contains"), text("Synth bakery Ltd"), text("Bakery")), /question 23/);
    expectNotEvaluated(compare(op("Not_Contains"), text("Synth bakery Ltd"), text("Bakery")), /question 23/);
  });

  it("reads two numbers as texts with two decimals", () => {
    expect(compare(op("Contains"), num(2500), text("25"))).toEqual(FALSE);
    expect(compare(op("Contains"), num(2500), text("2500"))).toEqual(TRUE);
  });

  it("does not evaluate Contains on true or false", () => {
    expectNotEvaluated(compare(op("Contains"), bool(true), text("tr")), /Contains/);
  });
});

describe("compare: Regular_Expression", () => {
  it("is true when the pattern matches the value anywhere", () => {
    expect(compare(op("Regular_Expression"), text("SY1 2AB"), text("^[A-Z]{2}[0-9]"))).toEqual(TRUE);
    expect(compare(op("Regular_Expression"), text("Synth 42 Road"), text("[0-9]+"))).toEqual(TRUE);
    expect(compare(op("Regular_Expression"), text("sy1 2ab"), text("^[0-9]"))).toEqual(FALSE);
  });

  it("does not evaluate when exact case and case ignored differ, and names question 23", () => {
    expectNotEvaluated(compare(op("Regular_Expression"), text("sy1 2ab"), text("^[A-Z]{2}")), /question 23/);
  });

  it("does not evaluate a pattern that does not compile, and never throws", () => {
    expectNotEvaluated(compare(op("Regular_Expression"), text("abc"), text("(abc")), /pattern/);
    expectNotEvaluated(compare(op("Regular_Expression"), text("abc"), text("a**")), /pattern/);
  });

  it("refuses each .NET-only construct", () => {
    const patterns: [string, RegExp][] = [
      ["(?i)abc", /inline option/],
      ["(?i:abc)", /inline option/],
      ["(?>abc)", /atomic group/],
      ["(?'name'abc)", /named group/],
      ["(?<open-close>abc)", /balancing group/],
      ["(?(abc)a|b)", /conditional/],
      ["(?#note)abc", /comment/],
      ["[a-z-[aeiou]]", /class subtraction/],
      ["\\p{Lu}", /Unicode category/],
      ["\\Aabc", /anchor/],
      ["abc\\Z", /anchor/],
      ["abc\\z", /anchor/],
      ["\\Gabc", /anchor/],
      ["(?<=a)b", /lookbehind/],
      ["(?<!a)b", /lookbehind/],
      ["\\ea", /escape/],
      ["\\aa", /escape/],
      ["\\qa", /escape/],
      ["a++", /possessive/],
      ["(?<n>a)\\1", /group number/],
    ];
    for (const [pattern, reason] of patterns) {
      expectNotEvaluated(compare(op("Regular_Expression"), text("abc"), text(pattern)), reason);
    }
  });

  it("does not refuse an escaped construct or a construct inside a class", () => {
    expect(compare(op("Regular_Expression"), text("(?i)"), text("\\(\\?i\\)"))).toEqual(TRUE);
    expect(compare(op("Regular_Expression"), text("a+"), text("a[+]"))).toEqual(TRUE);
    expect(compare(op("Regular_Expression"), text("abc"), text("(?:abc)"))).toEqual(TRUE);
    expect(compare(op("Regular_Expression"), text("abc"), text("(?<word>abc)"))).toEqual(TRUE);
    expect(compare(op("Regular_Expression"), text("abc"), text("(?=abc)"))).toEqual(TRUE);
  });

  it("does not evaluate a class shorthand on a value outside ASCII, where .NET reads Unicode", () => {
    expectNotEvaluated(compare(op("Regular_Expression"), text("Café"), text("^\\w+$")), /ASCII/);
    expect(compare(op("Regular_Expression"), text("Cafe"), text("^\\w+$"))).toEqual(TRUE);
  });

  it("does not evaluate $ or . where the line ends differ between the engines", () => {
    expectNotEvaluated(compare(op("Regular_Expression"), text("abc\n"), text("abc$")), /line/);
    expectNotEvaluated(compare(op("Regular_Expression"), text("a\rb"), text("a.b")), /line/);
  });

  it("refuses a quantified group that holds a quantifier or an alternation, before the slow match starts", () => {
    const slow = "a".repeat(40) + "!";
    const patterns = ["^(a+)+$", "^(a*)*$", "(a|aa)+$", "^(?:a+)*$", "^((a+))+$", "(a?){2,}$", "(x|y)*"];
    for (const pattern of patterns) {
      const start = cpuTimer();
      expectNotEvaluated(compare(op("Regular_Expression"), text(slow), text(pattern)), /nested quantifier/);
      expect(start()).toBeLessThan(100);
    }
  });

  it("does not refuse a group with a quantifier inside when the group itself has no repeat", () => {
    expect(compare(op("Regular_Expression"), text("aaa"), text("^(a+)$"))).toEqual(TRUE);
    expect(compare(op("Regular_Expression"), text("ab"), text("(a|b)b"))).toEqual(TRUE);
    expect(compare(op("Regular_Expression"), text("ab"), text("(ab)+"))).toEqual(TRUE);
  });

  it("lists the refused constructs", () => {
    expect(NET_ONLY_CONSTRUCTS.length).toBeGreaterThan(5);
  });

  it("does not evaluate a pattern on true or false", () => {
    expectNotEvaluated(compare(op("Regular_Expression"), bool(true), text("t")), /Regular_Expression/);
  });
});

describe("compare: operators that need data Assist cannot read", () => {
  it("does not evaluate In_File, Not_In_File, In_Sanctions_Data, or Contained_In_List", () => {
    expectNotEvaluated(compare(op("In_File"), text("a"), text("file")), /In_File/);
    expectNotEvaluated(compare(op("Not_In_File"), text("a"), text("file")), /Not_In_File/);
    expectNotEvaluated(compare(op("In_Sanctions_Data"), text("a"), text("")), /In_Sanctions_Data/);
    expectNotEvaluated(compare(op("Contained_In_List"), text("a"), text("a,b")), /Contained_In_List/);
  });

  it("does not evaluate an operator that is not one of the 13, and names its text", () => {
    expectNotEvaluated(compare({ known: false, text: "77" }, text("a"), text("a")), /77/);
  });
});

describe("compare: every operator", () => {
  it("gives a result for each of the 13 operators and never throws", () => {
    for (const name of RULE_OPERATORS) {
      const result = compare(op(name), text("a"), text("a"));
      expect(["true", "false", "not evaluated"]).toContain(result.kind);
    }
  });
});

describe("operator readings", () => {
  it("lists the operator readings as assumptions", () => {
    for (const reading of [CONDITION_OPERATORS, REGULAR_EXPRESSION_ENGINE, FILE_AND_LIST_OPERATORS]) {
      expect(READINGS).toContain(reading);
      expect(reading.basis).toBe("assumption");
    }
    expect(CONDITION_OPERATORS.reading).toMatch(/test value/);
    expect(REGULAR_EXPRESSION_ENGINE.reading).toMatch(/JavaScript/);
    expect(REGULAR_EXPRESSION_ENGINE.reading).toMatch(/nested quantifier/);
    expect(CONDITION_OPERATORS.reading).toMatch(/direction/);
    expect(CONDITION_OPERATORS.reading).toMatch(/question 23/);
    expect(CONDITION_OPERATORS.reading).toMatch(/cannot be ordered|not evaluated/);
    expect(FILE_AND_LIST_OPERATORS.reading).toMatch(/In_Sanctions_Data/);
  });
});

// The rule engine compares two dates by day and time (docs/rule-engine.md, "Values and comparisons").
describe("compare: dates", () => {
  const all = (left: string, right: string) =>
    (["Equal_To", "Not_Equal_To", "Greater_Than", "Greater_Than_Or_EqualTo", "Less_Than", "Less_Than_Or_Equal_To"] as const).map((name) => compare(op(name), text(left), text(right)));
  const SAME = [TRUE, FALSE, FALSE, TRUE, FALSE, TRUE];
  const LATER = [FALSE, TRUE, TRUE, TRUE, FALSE, FALSE];
  const EARLIER = [FALSE, TRUE, FALSE, FALSE, TRUE, TRUE];

  it.each([
    ["2026-01-05T00:00:00", "2026-01-05", SAME],
    ["2026-01-05 00:00", "2026-01-05T00:00:00.000", SAME],
    ["2026-01-05T10:30:00", "2026-01-05", LATER],
    ["2026-01-05", "2026-01-05T00:00:01", EARLIER],
    ["2025-12-31T23:59:59", "2026-01-01", EARLIER],
    // The two have an offset, so they are times that the server moves to one zone.
    ["2026-07-01T00:00:00+01:00", "2026-06-30T23:00:00Z", SAME],
    // No zone of a server moves a date by a full day.
    ["2026-07-03T00:00:00Z", "2026-07-01", LATER],
  ])("compares %s with %s by time", (left, right, expected) => {
    expect(all(left, right)).toEqual(expected);
  });

  it.each([
    ["2026-01-05", "05/01/2026"],
    ["05/01/2026", "2026-01-05"],
    ["05/01/2026", "06/01/2026"],
    ["2026-01-05", "5 Jan 2026"],
    ["2026-01-05T00:00:00", "2026/01/05"],
    ["9:30", "10:30"],
    ["0001-01-01T00:00:00", "2026-01-05"],
  ])("does not evaluate %s with %s, because the server decides how it reads the date", (left, right) => {
    for (const outcome of all(left, right)) expectNotEvaluated(outcome, /form of a date/);
  });

  it("does not evaluate a date with an offset and a near date with no offset", () => {
    for (const outcome of all("2026-07-01T00:00:00+01:00", "2026-07-01")) expectNotEvaluated(outcome, /time zone/);
  });

  it("compares two texts that are the same, in each form", () => {
    for (const value of ["05/01/2026", "10-20", "2026-07-01T00:00:00+01:00"]) expect(all(value, value)).toEqual(SAME);
  });

  // A band such as 6-10 can parse as a date. Two different bands are different days too.
  it("tells two different bands apart, and does not order them", () => {
    expect(compare(op("Equal_To"), text("1-5"), text("6-10"))).toEqual(FALSE);
    expect(compare(op("Not_Equal_To"), text("1-5"), text("6-10"))).toEqual(TRUE);
    expectNotEvaluated(compare(op("Greater_Than"), text("6-10"), text("1-5")), /form of a date/);
    expectNotEvaluated(compare(op("Equal_To"), text("1-5"), text("01-05")), /form of a date/);
    expect(compare(op("Equal_To"), text("50-100"), text("100-250"))).toEqual(FALSE);
  });

  it.each(["Bakery", "020 7946 0958", "POL-2026/118", "12-34-56", "Semi-detached", "1 May Street", "May", "N/A", "50*2"])("compares a date with %s as text", (other) => {
    expect(compare(op("Equal_To"), text("2026-01-05"), text(other))).toEqual(FALSE);
    expect(compare(op("Not_Equal_To"), text(other), text("2026-01-05"))).toEqual(TRUE);
  });
});
