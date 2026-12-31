import { describe, expect, it } from "vitest";
import { refersEachCase } from "./no-price-rules";
import { age, dated, datedSet, holds } from "../../../../test/rule-dates";
import { given } from "../../../../test/rule-match";
import { ruleResult, test } from "../../../../test/rule-result";
import { listSpec, runMatch } from "../../../../test/rules-review";
import { buildRulesFixedPart } from "../../../worker/prompts/build-rules";
import { evaluateCondition } from "../../rule-test/conditions";
import type { Facts } from "../../rule-test/facts";
import { ruleTexts } from "../../rules/question-text";
import { readDateLimit } from "../../rules/date-limit";
import { conditionWords, wordsText } from "../../rules/words";
import { specSections } from "../spec-sections";
import { decideGroup, decisionGroups, leftOutRules, type GroupChoice } from "./decision-groups";
import { specEndorsements } from "./endorsement-record";
import { matchedUnits } from "./match";
import type { GivenResult } from "./match-reply";
import { doubtfulNumbers } from "./quote-numbers";
import { ruleItems } from "./record";
import { checkResult, readRuleResult, replyCondition, ruleResultSchema, type RuleResult, type RuleResultCondition } from "./result";
import { buildReview } from "./review";
import { decide, NO_CHOICES } from "./review-choice";
import { formulaOptions, resultWords } from "./review-signs";
import { withWarnings } from "./warning-questions";

// A rule on an age or a period, worked out from the date that the person gives (slice 18). Nobody types an age. All values are synthetic.

const set = datedSet();
const names = ruleTexts(set, (html) => html);
const check = (anyOf: RuleResultCondition[][], more: Partial<RuleResult> = {}) => checkResult(ruleResult(anyOf, { kind: "decline", authorityLevel: null, ...more }), { set, endorsements: [] });
function checked(...anyOf: RuleResultCondition[][]) {
  const read = check(anyOf);
  if (!read.ok) throw new Error(read.faults.map(({ text }) => text).join(" "));
  return read.result;
}
const rulesOf = (...anyOf: RuleResultCondition[][]) => ruleItems([{ result: checked(...anyOf), reference: null }], { set, authorityLevel: 1 }).flatMap(({ rules }) => rules.map(({ rule }) => rule));
const wordsOf = (...anyOf: RuleResultCondition[][]) => resultWords({ result: checked(...anyOf), reference: null }, set, names).map((one) => (one === null ? null : wordsText(one)));
// True when one of the rules applies to a keeper with this date of birth.
const applies = (condition: RuleResultCondition, answer: string, start: string, today = start) => rulesOf([condition]).some(({ conditions }) => conditions.every((one) => holds(one, answer, { start, today })));
const faultsOf = (condition: RuleResultCondition) => {
  const read = check([[condition]]);
  return read.ok ? [] : read.faults.map(({ kind }) => kind);
};

describe("the condition that SchemeServe gets", () => {
  it("reads the date of each row, and compares it with the start of the policy less the years", () => {
    const [rule] = rulesOf([age("less-than", 18)]);
    expect(rule!.conditions).toHaveLength(1);
    expect(rule!.conditions[0]).toMatchObject({ conditionTypeName: "Get Multipage Child (by name)", operator: { name: "Greater_Than_Or_EqualTo" }, testValue: '[Policy.InceptionDate].AddYears(-18).AddDays(1).ToString("yyyy-MM-dd")' });
    expect(rule!.conditions[0]!.parameters.map(({ name, value }) => [name, value])).toEqual([["QuestionName", "Keepers"], ["ColumnName", "Born"]]);
  });

  it("reads a question that is not in a table, and can measure at today", () => {
    const [rule] = rulesOf([dated({ question: "LastVisit", measure: "days-since", test: "more-than", number: 90, measuredAt: "today" })]);
    expect(rule!.conditions[0]).toMatchObject({ conditionTypeName: "Get Answer", operator: { name: "Less_Than" }, testValue: '[Now].AddDays(-90).ToString("yyyy-MM-dd")' });
  });
});

describe("a stored date with a time", () => {
  // The answer is one day of 2008 or 2021 in the morning. A time never changes the result of its day.
  const start = "2026-06-15";
  it.each(["less-than", "at-least", "more-than", "at-most", "is", "is-not"] as const)("gives the result of its day: %s", (name) => {
    for (const [condition, days] of [
      [age(name, 18), ["2007-06-15", "2007-06-16", "2008-06-14", "2008-06-15", "2008-06-16"]],
      [dated({ question: "LastVisit", measure: "years-since", test: name, number: 5 }), ["2021-06-14", "2021-06-15", "2021-06-16"]],
      [dated({ question: "LastVisit", measure: "months-since", test: name, number: 6 }), ["2025-12-14", "2025-12-15", "2025-12-16"]],
      [dated({ question: "LastVisit", measure: "days-since", test: name, number: 30 }), ["2026-05-15", "2026-05-16", "2026-05-17"]],
    ] as const) for (const day of days) expect([day, applies(condition, `${day}T10:30:00`, start)]).toEqual([day, applies(condition, day, start)]);
  });
});

// The table of the test on dev (docs/specs/doing/slice-18-rules-from-specification-plan.md, Task 8d).
describe("the test on dev", () => {
  const both = (answer: string, more: { today?: string; culture?: "en-US" } = {}) =>
    [age("less-than", 18), age("less-than", 21)].map((condition) => rulesOf([condition]).some(({ conditions }) => conditions.every((one) => holds(one, answer, { start: "2026-06-15", today: "2026-06-15", ...more }))));
  const [NOTHING, REFER, BOTH] = [[false, false], [false, true], [true, true]];
  it.each([
    ["2008-06-14", REFER],
    ["2008-06-15", REFER],
    ["2008-06-16", BOTH],
    ["2005-06-15", NOTHING],
    ["2005-06-16", REFER],
    ["31/12/1980", NOTHING],
    ["05/07/2008", BOTH],
    ["07/05/2008", REFER],
    ["", NOTHING],
    ["2008-06-15T10:30:00", REFER],
  ])("a decline under 18 and a referral under 21, with %s", (answer, expected) => {
    expect(both(answer)).toEqual(expected);
  });

  it("shows a compare as text, and a swap of the day and the month", () => {
    expect(both("31/12/1980", { culture: "en-US" })).toEqual(BOTH);
    expect(both("05/07/2008", { culture: "en-US" })).toEqual(REFER);
    expect(both("07/05/2008", { culture: "en-US" })).toEqual(BOTH);
  });

  it("uses the start of the current term on an adjustment", () => {
    expect(both("2008-07-01", { today: "2026-07-15" })).toEqual(BOTH);
  });
});

describe("the edges of an age", () => {
  it.each([
    ["the day before the birthday", "2008-06-16", "2026-06-15", true],
    ["the birthday itself", "2008-06-15", "2026-06-15", false],
    ["the day after the birthday", "2008-06-14", "2026-06-15", false],
    ["born on 29 February, on 28 February", "2008-02-29", "2026-02-28", true],
    ["born on 29 February, on 1 March", "2008-02-29", "2026-03-01", false],
    ["born on 28 February, on 29 February", "2010-02-28", "2028-02-29", false],
    ["born on 1 March, on 29 February", "2010-03-01", "2028-02-29", true],
    ["no date", "", "2026-06-15", false],
  ])("under 18: %s", (_name, born, start, expected) => {
    expect(applies(age("less-than", 18), born, start)).toBe(expected);
    // The opposite is true for each keeper with a date, and never with no date.
    expect(applies(age("at-least", 18), born, start)).toBe(born !== "" && !expected);
  });

  it.each([
    ["more-than", "1955-06-15", true],
    ["more-than", "1955-06-16", false],
    ["at-most", "1955-06-16", true],
    ["at-most", "1955-06-15", false],
    ["is", "1956-06-15", true],
    ["is", "1955-06-16", true],
    ["is", "1955-06-15", false],
    ["is", "1956-06-16", false],
    ["is-not", "1955-06-16", false],
    ["is-not", "1955-06-15", true],
    ["is-not", "1956-06-16", true],
  ] as const)("counts full years: %s 70 with %s", (name, born, expected) => {
    expect(applies(age(name, 70), born, "2026-06-15")).toBe(expected);
    expect(applies(age(name, 70), "", "2026-06-15")).toBe(false);
  });

  it("measures at today when the text says so", () => {
    expect(applies(age("less-than", 18, "today"), "2008-06-20", "2026-07-01", "2026-06-15")).toBe(true);
    expect(applies(age("less-than", 18, "start"), "2008-06-20", "2026-07-01", "2026-06-15")).toBe(false);
  });
});

describe("the edges of a period", () => {
  const visit = (name: RuleResultCondition["test"], number: number, measure: "years-since" | "months-since" | "days-since" = "years-since") => dated({ question: "LastVisit", measure, test: name, number });
  it.each([
    [visit("more-than", 5), "2021-06-15", false],
    [visit("more-than", 5), "2021-06-14", true],
    [visit("at-least", 5), "2021-06-15", true],
    [visit("less-than", 5), "2021-06-15", false],
    [visit("at-most", 5), "2021-06-15", true],
    [visit("less-than", 6, "months-since"), "2025-12-16", true],
    [visit("less-than", 6, "months-since"), "2025-12-15", false],
    [visit("more-than", 30, "days-since"), "2026-05-15", true],
    [visit("more-than", 30, "days-since"), "2026-05-16", false],
  ])("%o with %s", (condition, answer, expected) => {
    expect(applies(condition, answer, "2026-06-15")).toBe(expected);
    expect(applies(condition, "", "2026-06-15")).toBe(false);
  });
});

describe("the words", () => {
  it("says the age, the date question, and the date of the measure, with no formula", () => {
    expect(wordsOf([age("less-than", 18)])).toEqual(["Declines when the age from “Date of birth” in “Keepers” is under 18 at the start of the policy, in one or more rows"]);
    expect(wordsOf([age("more-than", 70, "today")])[0]).toContain("Declines when the age from “Date of birth” in “Keepers” is 71 or over today");
    // The person chooses the date, and the words show the one that Assist uses until then.
    expect(wordsOf([age("less-than", 18, "not-said")])[0]).toContain("under 18 at the start of the policy");
  });

  it.each([
    ["years-since", "more-than", 5, "is more than 5 years before the start of the policy"],
    ["years-since", "at-least", 1, "is 1 year or more before the start of the policy"],
    ["months-since", "less-than", 6, "is less than 6 months before the start of the policy"],
    ["days-since", "at-most", 30, "is 30 days or less before the start of the policy"],
  ] as const)("says a period: %s %s %s", (measure, name, number, words) => {
    expect(wordsOf([dated({ question: "LastVisit", measure, test: name, number })])[0]).toContain(`the answer to “Last visit of the vet” ${words}`);
  });

  it("says the same for the earlier form of the formula, which has no added day", () => {
    const wordsFor = (condition: RuleResultCondition, name: "Greater_Than" | "Less_Than_Or_Equal_To") => {
      const first = rulesOf([condition])[0]!.conditions[0]!;
      return wordsText(conditionWords({ ...first, operator: { ...first.operator, known: true, name }, testValue: first.testValue!.replace(".AddDays(1)", "") }, names)!);
    };
    expect(wordsFor(age("less-than", 18), "Greater_Than")).toContain("is under 18 at the start of the policy");
    expect(wordsFor(age("at-least", 18), "Less_Than_Or_Equal_To")).toContain("is 18 or over at the start of the policy");
    expect(readDateLimit('[Now].AddDays(-30).ToString("yyyy-MM-dd")')).toEqual({ unit: "Days", count: 30, at: "today", isNextDay: false });
    expect(readDateLimit('[Now].AddDays(-30).AddDays(1).ToString("yyyy-MM-dd")')).toEqual({ unit: "Days", count: 30, at: "today", isNextDay: true });
    expect(readDateLimit('[Now].AddDays(-30).AddDays(2).ToString("yyyy-MM-dd")')).toBeNull();
  });

  it("does not show the test of code as an option that reads as a formula", () => {
    expect(formulaOptions(checked([age("less-than", 18)]))).toEqual([]);
  });
});

it("gives no outcome in the rule test on a case, because a compare with the text of the formula is wrong", () => {
  const [rule] = rulesOf([dated({ question: "LastVisit", measure: "days-since", test: "more-than", number: 90 })]);
  const facts = { answer: () => ({ kind: "known", value: "2026-01-01" }) } as unknown as Facts;
  expect(evaluateCondition(rule!.conditions[0]!, facts)).toMatchObject({ kind: "not evaluated", reason: expect.stringMatching(/an age or a period/) });
});

describe("the faults", () => {
  it("names the date question, and says how to test it", () => {
    const read = check([[test("Keepers_Born", "less-than", "18")]]);
    expect(read).toMatchObject({ ok: false, faults: [{ kind: "date" }] });
    expect(read.ok ? "" : read.faults[0]!.text).toMatch(/Keepers_Born.*date.*"age"/);
  });

  it("refuses an age from an answer that is no date, a part of a year, and the age of the start of the policy", () => {
    expect(faultsOf({ ...age("less-than", 18), question: "Keepers_Name" })).toEqual(["notDate"]);
    expect(faultsOf({ ...age("less-than", 18), answers: ["18.5"] })).toEqual(["wholePeriod"]);
    expect(faultsOf({ ...age("less-than", 18), answers: ["-1"] })).toEqual(["number"]);
    expect(faultsOf(dated({ question: "Begins", measure: "days-since", test: "more-than", number: 30 }))).toEqual(["sameDate"]);
    expect(faultsOf(dated({ question: "Begins", measure: "days-since", test: "more-than", number: 30, measuredAt: "today" }))).toEqual([]);
  });

  it("tests the age and an answer of the same row, and needs a key for the two", () => {
    expect(rulesOf([age("less-than", 18), test("Keepers_Trained", "is", "No")])[0]!.conditions).toHaveLength(2);
    expect(check([[{ ...age("less-than", 18), question: "Helpers_Born" }]]).ok).toBe(true);
    expect(faultsOf({ ...age("at-least", 18), question: "Helpers_Born" })).toEqual(["noKey"]);
  });

  it("gives the reason of a warning, because Assist cannot show a question from an age", () => {
    const read = check([[age("less-than", 18)]], { kind: "warning", reason: "Give the name of a guardian" });
    const { notAdded } = withWarnings(set, read.ok ? [{ id: "a", result: read.result, answer: "details" }] : []);
    expect(notAdded[0]?.reason).toMatch(/age or a period.*Date of birth/);
  });
});

describe("the reply of the model", () => {
  const reply = { question: "Keepers_Born", measure: "age", test: "less-than", number: 18, measuredAt: "not-said" };
  const read = (condition: unknown) => readRuleResult({ ...ruleResult([]), anyOf: [[condition]] }, "$");

  it("reads the measure and the date, and gives them back in the same form", () => {
    const one = read(reply);
    expect(one).toMatchObject({ ok: true, result: { anyOf: [[{ ...age("less-than", 18, "not-said") }]] } });
    expect(replyCondition(age("less-than", 18, "not-said"))).toEqual(reply);
    expect(read({ ...reply, measuredAt: "someday" }).ok).toBe(false);
  });

  it("takes a condition with no date as one whose text does not say it", () => {
    const { measuredAt: _measuredAt, ...without } = reply;
    expect(read(without)).toMatchObject({ ok: true, result: { anyOf: [[{ measuredAt: "not-said" }]] } });
  });

  it("asks for the date only with a measure of a date", () => {
    const { anyOf } = (ruleResultSchema() as { properties: { anyOf: { items: { items: { anyOf: { properties: Record<string, { enum?: string[] }>; required: string[] }[] } } } } }).properties.anyOf.items.items;
    const withDate = anyOf.filter(({ required }) => required.includes("measuredAt"));
    expect(withDate.map(({ properties }) => properties.measure!.enum)).toEqual([["age", "years-since", "months-since", "days-since"]]);
    expect(anyOf.filter((one) => !withDate.includes(one)).every(({ properties }) => !properties.measure!.enum!.includes("age"))).toBe(true);
  });

  it("tells the model that a date gives an age, and never that a date cannot be tested", () => {
    const prompt = buildRulesFixedPart();
    expect(prompt).not.toContain("a date cannot be tested");
    expect(prompt).toMatch(/"age".*"years-since".*"months-since".*"days-since"/);
    expect(prompt).toContain('"measuredAt"');
    // The example has other values than the usual text of a specification, so that a run proves something.
    expect(prompt).not.toMatch(/under (18|21|25)\b/);
    expect(prompt).toContain('"measure":"age","test":"at-least","number":16,"measuredAt":"start"');
  });
});

it("compares the number of an age and of a period with the text", () => {
  const doubtful = (quote: string, condition: RuleResultCondition) => doubtfulNumbers({ quote, authorityLevel: null, anyOf: [[condition]] }, set).map(({ number, edge }) => [number, edge]);
  expect(doubtful("Decline a keeper under 18", age("less-than", 18))).toEqual([]);
  expect(doubtful("Decline a keeper over 70", age("at-least", 71))).toEqual([]);
  expect(doubtful("Decline a keeper under 18", age("less-than", 21))).toEqual([["21", null]]);
  expect(doubtful("Refer when the last visit is more than 1 year ago", dated({ question: "LastVisit", measure: "months-since", test: "more-than", number: 12 }))).toEqual([]);
});

describe("the review", () => {
  function open(...results: GivenResult[]) {
    const sections = specSections(listSpec(...results.map(({ quote }) => quote)));
    const match = runMatch(sections, Object.fromEntries(results.map((one) => [`- ${one.quote}`, [one]])), set);
    let choices = NO_CHOICES;
    const review = () => buildReview({ units: matchedUnits(match, set), set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (html) => html }, choices);
    const group = () => decisionGroups(review(), () => []).groups.find(({ kind }) => kind === "measured-at");
    return {
      review,
      group,
      toMake: () => decisionGroups(review(), () => []).toMake,
      choose: (choice: GroupChoice) => void (choices = decideGroup(choices, review(), group()!, choice)),
      act: (action: "leave-out" | "accept", index: number) => void (choices = decide(choices, review(), { do: action, ids: [review().items[index]!.id] })),
      back: (index: number) => void (choices = decide(choices, review(), { do: "set-back", id: review().items[index]!.id })),
      words: () => review().items.map(({ words }) => wordsText(words[0]!)),
    };
  }
  const under = (number: number, measuredAt: "start" | "today" | "not-said" = "not-said", more: Partial<GivenResult> = {}) =>
    given(`Decline a keeper under ${number}`, { kind: "decline", authorityLevel: null, reason: `A keeper is under ${number}`, anyOf: [[age("less-than", number, measuredAt)]], ...more });
  const send = (number: number) => under(number, "not-said", { quote: `Refer a keeper under ${number}`, kind: "refer", authorityLevel: 3 });

  it("names each date question of a rule, and says if the set makes it mandatory", () => {
    const { review } = open(under(18, "start"), given("Refer a last visit of more than 90 days ago", { reason: "The last visit is old", authorityLevel: 2, anyOf: [[dated({ question: "LastVisit", measure: "days-since", test: "more-than", number: 90 })]] }), given("Refer when there is no alarm", { authorityLevel: 2, reason: "No alarm" }));
    expect(review().items.map(({ dateQuestions }) => dateQuestions)).toEqual([[{ text: "Date of birth", isMandatory: false, isInEach: true }], [{ text: "Last visit of the vet", isMandatory: true, isInEach: true }], []]);
  });

  it("says when a rule can also start without the date", () => {
    const { review } = open(under(18, "start", { anyOf: [[age("less-than", 18)], [test("Keepers_Trained", "is", "No")]] }));
    expect(review().items[0]!.dateQuestions).toEqual([{ text: "Date of birth", isMandatory: false, isInEach: false }]);
  });

  it("asks nothing when the text says the date", () => {
    const { review, toMake } = open(under(18, "start"), under(16, "today", { kind: "refer", authorityLevel: 2 }));
    expect(review().items.map(({ state }) => state)).toEqual(["built", "built"]);
    expect(toMake()).toBe(0);
  });

  it("asks one question for all the rules whose texts do not say the date, and one choice answers it", () => {
    const { review, group, toMake, choose, words } = open(under(18), send(21));
    expect(review().items.map(({ open: why }) => why)).toEqual([["measured-at"], ["measured-at"]]);
    expect(group()).toMatchObject({ isOpen: true, choices: ["at-start-all", "at-today-all"] });
    expect(toMake()).toBe(1);
    choose("at-start-all");
    expect(review().items.map(({ state }) => state)).toEqual(["built", "built"]);
    expect(toMake()).toBe(0);
    choose("at-today-all");
    expect(words().every((one) => / today(,|$)/.test(one))).toBe(true);
    expect(review().accepted.rules.flatMap(({ result }) => result.rules.flat().map(({ measuredAt }) => measuredAt))).toEqual(["today", "today"]);
  });

  it("does not ask about a rule that the person left out, and asks again after the person takes back the answer", () => {
    const { review, choose, back, act, toMake } = open(under(18), send(21));
    choose("at-start-all");
    back(0);
    expect(review().items.map(({ state }) => state)).toEqual(["decision", "built"]);
    act("leave-out", 0);
    expect(toMake()).toBe(0);
  });

  it("does not take a decline with a stricter age as a conflict with the referral, and finds two that disagree", () => {
    expect(open(under(18, "start"), { ...send(21), anyOf: [[age("less-than", 21)]] }).review().pairs).toEqual([]);
    const same = open(under(18, "start"), given("Refer a keeper under 18", { authorityLevel: 2, reason: "A keeper is under 18", anyOf: [[age("less-than", 18)]] }));
    expect(same.review().pairs.map(({ kind }) => kind)).toEqual(["conflict"]);
  });

  it("puts a narrower rule inside the wider one, also after the choice of today", () => {
    const { review, choose, toMake } = open(under(21), under(18, "not-said", { quote: "Decline an untrained keeper under 21", reason: "An untrained keeper is under 21", anyOf: [[age("less-than", 21, "not-said"), test("Keepers_Trained", "is", "No")]] }));
    expect(review().items).toHaveLength(1);
    choose("at-today-all");
    expect(review().items).toHaveLength(1);
    expect(toMake()).toBe(0);
  });

  it("works for each row, and says so", () => {
    expect(open(under(18, "start")).review().items[0]!.rowsOf).toEqual([{ name: "Keepers", text: "Keepers" }]);
  });

  it("keeps a decline that the person left out in the list of the last look", () => {
    const { review, act } = open(under(18));
    act("leave-out", 0);
    expect(leftOutRules(review())).toMatchObject([{ kind: "decline", texts: [{ quote: "Decline a keeper under 18" }] }]);
  });
});

it("does not take an age at one date as the same case as an age at the other date", () => {
  const checked = (at: "start" | "today") => {
    const own = checkResult({ unitId: "u", kind: "refer", anyOf: [[age("less-than", 18, at)]], reason: "r", authorityLevel: 5, endorsement: null, untested: null, untestedKinds: [] }, { set, endorsements: [] });
    if (!own.ok) throw new Error(JSON.stringify(own.faults));
    return own.result;
  };
  const rule = { result: checked("start"), reference: "R1" };
  expect(refersEachCase([rule], checked("start"))).toEqual(["R1"]);
  expect(refersEachCase([rule], checked("today"))).toBeUndefined();
});
