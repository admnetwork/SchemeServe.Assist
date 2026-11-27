import { describe, expect, it } from "vitest";
import { rule } from "../../../test/property-owners-set";
import { matchAnswer } from "./rule-match";

// Core's evaluator: SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs (RES below). Core converts each rule of the set
// first: SchemeServe.QuoteApi/DAL/ValidationData.cs:787-865 (VD below).

const NOW = new Date("2026-11-27T10:00:00Z");

function yes(value: boolean) {
  return { known: true, value };
}

describe("matchAnswer, the test types seen on dev", () => {
  it("EQUAL on a String ignores case, RES:422-425", () => {
    const equal = rule("RolloverYN", "EQUAL", "String", "Yes");
    expect(matchAnswer(equal, "Yes", NOW)).toEqual(yes(true));
    expect(matchAnswer(equal, "yes", NOW)).toEqual(yes(true));
    expect(matchAnswer(equal, "No", NOW)).toEqual(yes(false));
    expect(matchAnswer(equal, "", NOW)).toEqual(yes(false));
  });

  it("REGEX on a String searches the answer and keeps case, RES:452-455 and VD:823-826", () => {
    const regex = rule("MP_PropertyType", "REGEX", "String", "^Residential");
    expect(matchAnswer(regex, "Residential - Flats", NOW)).toEqual(yes(true));
    // new Regex(TestValue) has no IgnoreCase option. VD:825.
    expect(matchAnswer(regex, "residential - Flats", NOW)).toEqual(yes(false));
    expect(matchAnswer(regex, "Commercial - Shop", NOW)).toEqual(yes(false));
    expect(matchAnswer(rule("X", "REGEX", "String", "Flat"), "Shop with Flat Above", NOW)).toEqual(yes(true));
  });

  it("MULTI_CONTAINS on a String matches one option of the list, or an empty answer, RES:472-477", () => {
    const multi = rule("MP_PropertyType", "MULTI_CONTAINS", "String", "Shop with Flat|Office with Flat");
    expect(matchAnswer(multi, "office WITH flat", NOW)).toEqual(yes(true));
    expect(matchAnswer(multi, "Office", NOW)).toEqual(yes(false));
    // string.IsNullOrEmpty(answer) gives a match. RES:475.
    expect(matchAnswer(multi, "", NOW)).toEqual(yes(true));
  });

  it("GREATER_THAN on a Date compares the answer with the test date, RES:357-360", () => {
    const after = rule("Start_Date", "GREATER_THAN", "Date", "2025-05-01");
    expect(matchAnswer(after, "2026-12-01", NOW)).toEqual(yes(true));
    expect(matchAnswer(after, "2025-05-01", NOW)).toEqual(yes(false));
    expect(matchAnswer(after, "2025-05-01T00:00:01", NOW)).toEqual(yes(true));
    expect(matchAnswer(after, "2024-12-31", NOW)).toEqual(yes(false));
  });

  it("reads the tokens of RES:20 as the time now, with case, RES:339-343", () => {
    const after = rule("Start_Date", "GREATER_THAN", "Date", "2025-05-01");
    expect(matchAnswer(after, "today", NOW)).toEqual(yes(true));
    expect(matchAnswer(after, "[Now]", NOW)).toEqual(yes(true));
    // "Today" is not in STRING_DATE_VALUES, so the answer stays DateTime.MinValue.
    expect(matchAnswer(after, "Today", NOW)).toEqual(yes(false));
    expect(matchAnswer(after, "", NOW)).toEqual(yes(false));
  });
});

describe("matchAnswer, the other test types", () => {
  it("NOT_EQUAL on a String ignores case, RES:427-430", () => {
    const notEqual = rule("PolicyholderType", "NOT_EQUAL", "String", "Individual");
    expect(matchAnswer(notEqual, "INDIVIDUAL", NOW)).toEqual(yes(false));
    expect(matchAnswer(notEqual, "Company", NOW)).toEqual(yes(true));
  });

  it("CONTAINS and NOT_CONTAINS on a String ignore case, RES:442-451", () => {
    expect(matchAnswer(rule("X", "CONTAINS", "String", "flat"), "Shop with Flat", NOW)).toEqual(yes(true));
    expect(matchAnswer(rule("X", "NOT_CONTAINS", "String", "flat"), "Shop with Flat", NOW)).toEqual(yes(false));
  });

  it("GREATER_THAN and LESS_THAN on a String compare ordinally and ignore case, RES:432-441", () => {
    expect(matchAnswer(rule("X", "GREATER_THAN", "String", "b"), "C", NOW)).toEqual(yes(true));
    expect(matchAnswer(rule("X", "LESS_THAN", "String", "b"), "A", NOW)).toEqual(yes(true));
    expect(matchAnswer(rule("X", "LESS_THAN", "String", "b"), "B", NOW)).toEqual(yes(false));
  });

  it("LESS_THAN on a Date, RES:362-366", () => {
    expect(matchAnswer(rule("X", "LESS_THAN", "Date", "2025-05-01"), "2025-04-30", NOW)).toEqual(yes(true));
    // An empty answer is DateTime.MinValue, so it is less than any test date.
    expect(matchAnswer(rule("X", "LESS_THAN", "Date", "2025-05-01"), "", NOW)).toEqual(yes(true));
  });

  it("compares a Decimal, and reads an answer that is not a number as 0, RES:378-416", () => {
    expect(matchAnswer(rule("X", "EQUAL", "Decimal", "1"), "1.00", NOW)).toEqual(yes(true));
    expect(matchAnswer(rule("X", "GREATER_THAN", "Decimal", "250000"), "1,000,000", NOW)).toEqual(yes(true));
    expect(matchAnswer(rule("X", "NOT_EQUAL", "Decimal", "0"), "", NOW)).toEqual(yes(false));
    expect(matchAnswer(rule("X", "EQUAL", "Decimal", "0"), "- Select -", NOW)).toEqual(yes(true));
  });

  it("reads a date as the decimal 0, as no culture parses digits with a sign between them, RES:380-384 and VD:832-835", () => {
    // decimal.TryParse fails, so the answer is 0 (RES:380-384), and the test value keeps its default 0
    // (VD:832-835, SchemeServe.QuoteApi/Models/Validation/Rule.cs:74).
    expect(matchAnswer(rule("Start_Date", "GREATER_THAN", "Decimal", "31-10-2024"), "2026-12-01", NOW)).toEqual(yes(false));
    expect(matchAnswer(rule("Start_Date", "EQUAL", "Decimal", "250"), "2026-12-01", NOW)).toEqual(yes(false));
    expect(matchAnswer(rule("Start_Date", "EQUAL", "Decimal", "0"), "2026-12-01", NOW)).toEqual(yes(true));
    expect(matchAnswer(rule("Start_Date", "EQUAL", "Decimal", "31-10-2024"), "", NOW)).toEqual(yes(true));
  });

  it("compares a Boolean, RES:310-329", () => {
    expect(matchAnswer(rule("X", "EQUAL", "Boolean", "true"), "True", NOW)).toEqual(yes(true));
    // bool.TryParse fails for "checked", so the answer is false.
    expect(matchAnswer(rule("X", "EQUAL", "Boolean", "true"), "checked", NOW)).toEqual(yes(false));
    expect(matchAnswer(rule("X", "NOT_EQUAL", "Boolean", "true"), "", NOW)).toEqual(yes(true));
  });

  it("maps the lookup comparisons of the set as VD:855-865 does", () => {
    // IN_LOOKUP on a String becomes Contains. RES:442-446.
    expect(matchAnswer(rule("X", "IN_LOOKUP", "String", "ab"), "cab", NOW)).toEqual(yes(true));
  });
});

describe("matchAnswer reports what code cannot evaluate", () => {
  it.each<[string, ReturnType<typeof rule>, string]>([
    ["a Lookup rule, which reads a data lookup on the server (RES:253-308)", rule("X", "EQUAL", "Lookup", "a", "DATALOOKUP_ID_1"), "a"],
    ["a Field rule (RES:172-179)", rule("X", "EQUAL", "Field", "OtherQuestion"), "a"],
    ["a date answer that is not in ISO form", rule("X", "GREATER_THAN", "Date", "2025-05-01"), "01/12/2026"],
    ["a test date that is not in ISO form", rule("X", "GREATER_THAN", "Date", "01/05/2025"), "2026-12-01"],
    ["a number answer in a form that Core may read", rule("X", "EQUAL", "Decimal", "1"), "(1)"],
    ["a regex with an inline option", rule("X", "REGEX", "String", "(?i)^res"), "Res"],
    ["a regex with a .NET named group", rule("X", "REGEX", "String", "(?<kind>Res)"), "Res"],
    ["a regex that JavaScript refuses", rule("X", "REGEX", "String", "(unclosed"), "a"],
    ["a regex with no pattern", rule("X", "REGEX", "String", null), "a"],
    ["an EMAIL check of an answer", rule("X", "EMAIL", "String", null), "a@b"],
    ["CONTAINS with no test value, which throws in Core", rule("X", "CONTAINS", "String", null), "a"],
    ["MULTI_CONTAINS with no test value, which throws in Core", rule("X", "MULTI_CONTAINS", "String", null), "a"],
  ])("reports %s", (_name, testRule, answer) => {
    const result = matchAnswer(testRule, answer, NOW);
    expect(result.known).toBe(false);
    if (!result.known) expect(result.reason.length).toBeGreaterThan(0);
  });

  it("names the invariant culture for a date answer and Core's culture for a test date", () => {
    const answerResult = matchAnswer(rule("X", "GREATER_THAN", "Date", "2025-05-01"), "01/12/2026", NOW);
    expect(answerResult.known ? "" : answerResult.reason).toContain("RES:333-337");
    const testResult = matchAnswer(rule("X", "GREATER_THAN", "Date", "01/05/2025"), "2026-12-01", NOW);
    expect(testResult.known ? "" : testResult.reason).toContain("VD:842-845");
  });

  it("gives an EMAIL check of an empty answer as a match, RES:462-466", () => {
    expect(matchAnswer(rule("X", "EMAIL", "String", null), "", NOW)).toEqual(yes(true));
  });

  it("gives DATATYPE on a String as a match, because RES:136-139 starts it true and RES:420-479 has no case", () => {
    expect(matchAnswer(rule("X", "DATATYPE", "String", null), "anything", NOW)).toEqual(yes(true));
  });
});
