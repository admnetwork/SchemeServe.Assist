import { leftOutText } from "./row-quote";
import { describe, expect, it } from "vitest";
import { EAST, KENNEL_SPEC, OVER_20, OVER_50, given, kennelSections, replyFor } from "../../../../test/rule-match";
import { kennelRuleSet, test } from "../../../../test/rule-result";
import { specSections } from "../spec-sections";
import type { GivenResult, RulesReply } from "./match-reply";
import { MATCH_FAULT, MAX_GROUP_CHARS, MAX_GROUP_UNITS, askUnitsAgain, matchCounts, matchInput, matchedUnits, openGroups, recordMatch, runGroupAgain, startMatch, type RuleMatch } from "./match";
import { RULE_FAULT } from "./result";
import { specUnits } from "./units";

// The match of the units of a specification with the questions of the build (slice 18 Task 6). All values are synthetic.

const set = kennelRuleSet();
const start = (text = KENNEL_SPEC) => startMatch(specSections(text));
const only = (match: RuleMatch) => match.groups[0]!.id;
const input = (match: RuleMatch, of = set) => matchInput(match, only(match), of);
const record = (match: RuleMatch, reply: RulesReply) => recordMatch(match, only(match), { reply }, set);
// Makes one call of the first group, with the good reply and a change.
const call = (match: RuleMatch, change?: Record<string, GivenResult[] | null>) => record(match, replyFor(input(match)!.units, change));
const unitOf = (match: RuleMatch, starts: string, of = set) => matchedUnits(match, of).find(({ unit }) => unit.text.startsWith(starts))!;
const WRONG = given("A kennel in the East", { kind: "decline", authorityLevel: null, anyOf: [[test("Region", "is", "West")]] });
const WRONG_TEXT = RULE_FAULT.option("West", "Region", ["North", "South", "East"]);

describe("the groups", () => {
  it("have each unit of each section one time, in order, also of a heading that code does not place", () => {
    const { units } = specUnits(kennelSections());
    expect(start().groups.flatMap(({ unitIds }) => unitIds)).toEqual(units.map(({ id }) => id));
    expect(units.map(({ sectionTitle }) => sectionTitle)).toContain("2. Unacceptable risks");
  });

  it("stay under the limits, and keep a section together when it fits", () => {
    const items = (name: string, count: number, size = 0) => `## ${name}\n\n${Array.from({ length: count }, (_, index) => `- ${name} rule ${index + 1}${" x".repeat(size)}`).join("\n")}\n\n`;
    const { groups, units } = start(items("A", MAX_GROUP_UNITS - 5) + items("B", 10) + items("C", 2 * MAX_GROUP_UNITS + 1) + items("D", 4, MAX_GROUP_CHARS / 5));
    const sectionsOf = groups.map(({ unitIds }) => [...new Set(unitIds.map((id) => units.get(id)!.unit.sectionTitle))].join());
    expect(sectionsOf.slice(0, 2)).toEqual(["A", "B"]);
    expect(groups.every(({ unitIds }) => unitIds.length <= MAX_GROUP_UNITS)).toBe(true);
    expect(groups.every(({ unitIds }) => unitIds.length === 1 || unitIds.reduce((sum, id) => sum + units.get(id)!.unit.text.length, 0) <= MAX_GROUP_CHARS)).toBe(true);
    expect(new Set(groups.map(({ id }) => id)).size).toBe(groups.length);
  });
});

describe("the input of a call", () => {
  it("has each unit with its section title, the text above it, and the header of its table", () => {
    const { units, pages } = input(start())!;
    const [licence, k1] = ["- An owner", "| K1"].map((starts) => units.find(({ text }) => text.startsWith(starts))!);
    expect(licence).toMatchObject({ sectionTitle: "2. Unacceptable risks", header: [] });
    expect(licence!.before).toContain("Decline each of these:");
    expect(k1).toMatchObject({ sectionTitle: "3. Limits", header: ["Ref", "Limit", "Note"] });
    expect(k1!.above.join()).toContain("Kennel Scheme");
    expect(units.every((unit) => !("earlier" in unit))).toBe(true);
    expect(pages.flatMap(({ questions }) => questions.map(({ name }) => name))).toContain("Region");
    expect(JSON.stringify(pages)).not.toContain("AfterYN");
  });
});

describe("the text above a unit", () => {
  it("always has the line that introduces its list, also after a second list in the section", () => {
    const items = (name: string) => ["thatch", "turf", "tin"].map((one) => `- a ${one} ${name}`).join("\n");
    const { units } = input(start(`## 1. Limits\n\nThese limits are for each kennel.\n\nRefer each of these:\n\n${items("roof")}\n\nDo not refer these:\n\n${items("wall")}\n`))!;
    const introOf = (name: string) => units.filter(({ text }) => text.endsWith(name)).map(({ before }) => ["Refer each of these:", "Do not refer these:"].filter((line) => before.includes(line)));
    expect(introOf("roof")).toEqual(Array(3).fill(["Refer each of these:"]));
    expect(introOf("wall")).toEqual(Array(3).fill(["Do not refer these:"]));
  });

  it("is whole at the first unit of each section", () => {
    const { units } = input(start("## 1. Rules\n\nNever refer these:\n\n### 1.1 Roofs\n\n- tin\n- turf\n\n### 1.2 Walls\n\n- brick\n"))!;
    for (const starts of ["- tin", "- brick"]) expect(units.find(({ text }) => text === starts)!.above.join("\n")).toContain("Never refer these:");
  });
});

describe("the reply of a call", () => {
  it("ends the group when each unit has a result, and an empty one says that there is no rule", () => {
    const match = call(start());
    expect(input(match)).toBeNull();
    expect(openGroups(match, set)).toEqual([]);
    expect(unitOf(match, "- A kennel")).toMatchObject({ state: "done", wrong: [], results: [{ result: { kind: "decline", rules: [[{ question: "Region", testValue: "East" }]] } }] });
    expect(unitOf(match, "This scheme")).toMatchObject({ state: "done", results: [], openLines: [] });
  });

  it("sends a unit with no result again, alone and one time", () => {
    const first = call(start(), { "| K2": null });
    expect(input(first)!.units.map(({ text }) => text.slice(0, 4))).toEqual(["| K2"]);
    expect(unitOf(first, "| K2").state).toBe("waiting");
    expect(unitOf(call(first), "| K2")).toMatchObject({ state: "done", problem: null });
    const second = call(first, { "| K2": null });
    expect(input(second)).toBeNull();
    expect(unitOf(second, "| K2")).toMatchObject({ state: "not-built", results: [], problem: MATCH_FAULT.missing });
  });

  it("sends the faults back, and one more time when the same fault comes again", () => {
    const first = call(start(), { "- A kennel": [WRONG] });
    const [unit, ...more] = input(first)!.units;
    expect(more).toEqual([]);
    expect(unit).toMatchObject({ sectionTitle: "2. Unacceptable risks", earlier: { done: [], wrong: [{ result: WRONG, faults: [WRONG_TEXT] }] } });
    expect(unitOf(call(first), "- A kennel")).toMatchObject({ state: "done", wrong: [] });
    const second = call(first, { "- A kennel": [WRONG] });
    expect(input(second)!.units.map(({ text }) => text)).toEqual([unit!.text]);
    expect(unitOf(second, "- A kennel").state).toBe("waiting");
    expect(unitOf(call(second), "- A kennel")).toMatchObject({ state: "done", wrong: [] });
    const third = call(second, { "- A kennel": [WRONG] });
    expect(input(third)).toBeNull();
    expect(unitOf(third, "- A kennel")).toMatchObject({ state: "not-built", results: [], wrong: [{ given: WRONG, faults: [{ kind: "option", text: WRONG_TEXT }] }] });
  });

  it("refuses a quote that the unit does not have", () => {
    const first = call(start(), { "- A kennel": [{ ...EAST, quote: "A kennel in the West" }] });
    expect(unitOf(first, "- A kennel").wrong[0]!.faults).toEqual([{ kind: "quote", text: MATCH_FAULT.quote }]);
  });

  it("joins two entries for one unit, and counts an entry for a unit that is not in the call", () => {
    const units = input(start())!.units;
    const { units: entries } = replyFor(units, { "| K1": [OVER_20], "| K2": null });
    const k1 = units.find(({ text }) => text.startsWith("| K1"))!.id;
    const match = record(start(), { units: [...entries, { unitId: k1, results: [OVER_50, OVER_20] }, { unitId: "unit-ffffffff", results: [EAST] }] });
    expect(unitOf(match, "| K1").results.map(({ result }) => result.kind)).toEqual(["refer", "decline"]);
    expect(match.unknown).toBe(1);
    expect(input(match)!.units.map(({ text }) => text.slice(0, 4))).toEqual(["| K2"]);
  });

  it("sends a unit with an entry that code cannot read again", () => {
    const units = input(start())!.units;
    const first = record(start(), { units: replyFor(units).units.map((entry, index) => (index === 0 ? { ...entry, results: null } : entry)) });
    expect(input(first)!.units).toHaveLength(1);
    expect(matchedUnits(first, set)[0]).toMatchObject({ state: "waiting", problem: MATCH_FAULT.unreadable });
  });
});

describe("a unit with more than one rule", () => {
  it("keeps each rule with the words that it comes from", () => {
    const { results, unit, openLines } = unitOf(call(start()), "| K1");
    expect(results.map(({ quote, result }) => [result.kind, unit.text.slice(quote.start, quote.end)])).toEqual([["refer", "Refer over 20"], ["decline", "Decline over 50"]]);
    expect(openLines).toEqual([]);
  });

  it("names the lines of a table of a PDF that no rule quotes", () => {
    const text = "## 1. Rules\n\nK1 Refer over 20 dogs\nK2 Decline over 50 dogs\nK3 Refer a thatch roof\n";
    const match = call(start(text), { K1: [given("Refer over 20 dogs"), given("Refer a thatch roof")] });
    expect(matchedUnits(match, set)).toHaveLength(1);
    expect(unitOf(match, "K1")).toMatchObject({ state: "done", openLines: ["K2 Decline over 50 dogs"] });
  });

  it("keeps the good results of a unit while a wrong one goes back", () => {
    const wrong = { ...OVER_50, anyOf: [[test("Cats", "more-than", "50")]] };
    const first = call(start(), { "| K1": [OVER_20, wrong] });
    expect(input(first)!.units[0]!.earlier).toEqual({ done: [OVER_20], wrong: [{ result: wrong, faults: [RULE_FAULT.question("Cats")] }] });
    expect(unitOf(call(first, { "| K1": [OVER_50, OVER_20] }), "| K1").results.map(({ result }) => result.reason)).toEqual(["More than 20 dogs", "More than 50 dogs"]);
    const lost = unitOf(call(first, { "| K1": null }), "| K1");
    expect(lost).toMatchObject({ state: "waiting", results: [{ result: { reason: "More than 20 dogs" } }], wrong: [{ given: wrong }], problem: MATCH_FAULT.missing });
  });

  const [no20, no50] = [{ ...OVER_20, reason: null }, { ...OVER_50, reason: null }];
  // The unit K1 after a second reply. It waits for a last call when a result has the same fault again. shown has the good results, and wrong has the others.
  const second = (before: GivenResult[], after: GivenResult[]) => {
    const { state, problem, results, wrong } = unitOf(call(call(start(), { "| K1": before }), { "| K1": after }), "| K1");
    return { state, problem, shown: results.map((one) => one.given), wrong: wrong.map((one) => one.given) };
  };

  it("keeps a wrong result that the second reply does not answer", () => {
    const lost = { state: "waiting", problem: MATCH_FAULT.wrong };
    // Only a repeat of the good result, also in other words.
    expect(second([OVER_20, no50], [OVER_20])).toEqual({ ...lost, shown: [OVER_20], wrong: [no50] });
    expect(second([OVER_20, no50], [{ ...OVER_20, reason: "Many dogs" }])).toEqual({ ...lost, shown: [OVER_20], wrong: [no50] });
    expect(second([no20, no50], [])).toEqual({ ...lost, shown: [], wrong: [no20, no50] });
    // One wrong result comes back as two, and the other one does not come back.
    const parts = [OVER_20, { ...OVER_20, anyOf: [[test("Dogs", "more-than", "30")]] }];
    expect(second([no20, no50], parts)).toEqual({ ...lost, shown: parts, wrong: [no50] });
    // Two rules with the same quote need two answers.
    const quote = "Refer over 20. Decline over 50";
    expect(second([{ ...no20, quote }, { ...no50, quote }], [{ ...OVER_50, quote }])).toEqual({ ...lost, shown: [{ ...OVER_50, quote }], wrong: [{ ...no20, quote }] });
  });

  it("takes a new result for a wrong one with the same words, and for one whose quote the unit does not have", () => {
    const done = { state: "done", problem: null, wrong: [] };
    expect(second([OVER_20, no50], [OVER_50, { ...OVER_20, reason: "Many dogs" }])).toEqual({ ...done, shown: [OVER_20, OVER_50] });
    const quote = "Refer over 20. Decline over 50";
    expect(second([{ ...no20, quote }, no50], [OVER_50, OVER_20])).toEqual({ ...done, shown: [OVER_50, OVER_20] });
    const noQuote = { ...OVER_50, quote: "Decline over 60" };
    expect(second([OVER_20, noQuote], [OVER_50])).toEqual({ ...done, shown: [OVER_20, OVER_50] });
    expect(second([OVER_20, noQuote], [OVER_20])).toMatchObject({ state: "waiting", wrong: [noQuote] });
  });

  it("does not take a new result of another kind for a wrong one", () => {
    const quote = "Refer over 20. Decline over 50";
    const [refer, decline] = [{ ...no20, quote }, { ...no50, quote }];
    const after = [{ ...OVER_50, quote }, { ...OVER_50, quote, anyOf: EAST.anyOf, reason: "In the East" }];
    const lost = { state: "waiting", problem: MATCH_FAULT.wrong };
    expect(second([refer, decline], after)).toEqual({ ...lost, shown: after, wrong: [refer] });
    // A correction that changes the kind stays beside the wrong result, so a person decides.
    expect(second([{ ...no50, kind: "refer" }], [OVER_50])).toEqual({ ...lost, shown: [OVER_50], wrong: [{ ...no50, kind: "refer" }] });
  });

  it("keeps a good result that comes back with another untested, and does not take it for an answer", () => {
    const [good, town] = [{ ...OVER_20, quote: "Refer over 20. Decline over 50" }, { ...OVER_20, reason: "Over 20 in a town", untested: "Only in a town." }];
    const wrong = { ...no20, anyOf: [[test("Cats", "more-than", "20")]] };
    expect(second([good, wrong], [town])).toEqual({ state: "waiting", problem: MATCH_FAULT.wrong, shown: [good, town], wrong: [wrong] });
    expect(second([good, no50], [OVER_50, town])).toEqual({ state: "done", problem: null, shown: [good, OVER_50, town], wrong: [] });
  });

  it.each([
    ["repeats only the good result", [OVER_20]],
    ["has no entry for the unit", null],
  ])("is done with no new call when the set gets the question, after a second reply that %s", (_name, after) => {
    const cats = { ...OVER_50, anyOf: [[test("Cats", "more-than", "50")]] };
    const match = call(call(start(), { "| K1": [OVER_20, cats] }), { "| K1": after });
    const dogs = set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "Dogs")!;
    const wider = { ...set, questionPages: set.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, { ...dogs, formName: "Cats" }] } : page)) };
    const now = matchedUnits(match, wider).find(({ unit }) => unit.text.startsWith("| K1"))!;
    expect(now).toMatchObject({ state: "done", problem: null, wrong: [], results: [{ given: OVER_20 }, { given: cats }] });
    expect(runGroupAgain(match, only(match), wider)).toBe(match);
    expect(unitOf(match, "| K1").problem).not.toBeNull();
  });

  it("sends a result with no answer again on Run again", () => {
    const first = call(call(call(start(), { "| K1": [no20, no50] }), { "| K1": [OVER_20] }), { "| K1": [] });
    const again = runGroupAgain(first, only(first), set);
    expect(input(again)!.units[0]!.earlier).toMatchObject({ done: [OVER_20], wrong: [{ result: no50, faults: [RULE_FAULT.reason] }] });
    expect(unitOf(call(call(call(again, { "| K1": [] }), { "| K1": [] }), { "| K1": [] }), "| K1")).toMatchObject({ state: "not-built", wrong: [{ given: no50 }] });
    expect(unitOf(call(again, { "| K1": [OVER_50] }), "| K1")).toMatchObject({ state: "done", results: [{ given: OVER_20 }, { given: OVER_50 }] });
  });

  it("keeps the readable results of a unit, and asks for the other ones", () => {
    const units = input(start())!.units;
    const k1 = units.find(({ text }) => text.startsWith("| K1"))!.id;
    const first = record(start(), { units: replyFor(units).units.map((entry) => (entry.unitId === k1 ? { ...entry, results: [OVER_20, null] } : entry)) });
    expect(unitOf(first, "| K1")).toMatchObject({ state: "waiting", problem: MATCH_FAULT.unreadable, results: [{ given: OVER_20 }] });
    expect(input(first)!.units.map(({ earlier }) => earlier)).toEqual([{ done: [OVER_20], wrong: [] }]);
    expect(unitOf(call(first, { "| K1": [OVER_50] }), "| K1")).toMatchObject({ state: "done", problem: null, results: [{ given: OVER_20 }, { given: OVER_50 }] });
    expect(unitOf(call(first, { "| K1": [OVER_20] }), "| K1")).toMatchObject({ state: "not-built", problem: MATCH_FAULT.unreadable, results: [{ given: OVER_20 }] });
    // Two results that code could not read need two new ones.
    const two = record(start(), { units: replyFor(units).units.map((entry) => (entry.unitId === k1 ? { ...entry, results: [null, null] } : entry)) });
    expect(unitOf(call(two, { "| K1": [OVER_50] }), "| K1")).toMatchObject({ state: "not-built", problem: MATCH_FAULT.unreadable });
    expect(unitOf(call(two, { "| K1": [OVER_20, OVER_50] }), "| K1")).toMatchObject({ state: "done" });
  });
});

describe("a call that failed", () => {
  const failure = { kind: "call-failed", message: "No answer." } as const;

  it("keeps the good results, and the group can run again alone", () => {
    const first = call(start(), { "| K2": null });
    const failed = recordMatch(first, only(first), { failure }, set);
    expect(unitOf(failed, "| K2")).toMatchObject({ state: "failed", failure });
    expect(unitOf(failed, "| K1").state).toBe("done");
    const again = runGroupAgain(failed, only(failed), set);
    expect(input(again)!.units).toHaveLength(1);
    expect(unitOf(call(again), "| K2").state).toBe("done");
  });

  it("lets a group with a unit that is not built run again, with its corrections", () => {
    const wrong = { "- A kennel": [WRONG] };
    const again = runGroupAgain(call(call(call(start(), wrong), wrong), wrong), "group-1", set);
    expect(input(again)!.units[0]!.earlier!.wrong).toHaveLength(1);
    const once = call(again, wrong);
    expect(input(once)!.units).toHaveLength(1);
    expect(input(call(call(once, wrong), wrong))).toBeNull();
  });
});

describe("an endorsement", () => {
  const TEXT = "## 1. Wordings\n\n- K-01 Turf roofs\n- Add K-01 for a turf roof\n";
  const trigger = (endorsement: string) => given("Add K-01 for a turf roof", { kind: "endorsement-trigger", anyOf: [[test("Kennels_Roof", "is", "Turf*")]], reason: null, authorityLevel: null, endorsement });
  const wording = (endorsement: string) => given("K-01 Turf roofs", { kind: "endorsement", anyOf: [], reason: null, authorityLevel: null, endorsement });

  it("has an identifier of the specification, in its form there", () => {
    const match = call(start(TEXT), { "- K-01": [wording("k-01")], "- Add": [trigger("k-01")] });
    expect(matchedUnits(match, set).map(({ state, results }) => [state, results[0]!.result.endorsement])).toEqual([["done", "K-01"], ["done", "K-01"]]);
    const wrong = call(start(TEXT), { "- K-01": [wording("K-1")], "- Add": [trigger("K-02")] });
    expect(matchedUnits(wrong, set).map(({ wrong: [one] }) => one!.faults[0]!.text)).toEqual([MATCH_FAULT.endorsement("K-1"), RULE_FAULT.endorsement("K-02")]);
  });
});

describe("an endorsement with its identifier above the unit", () => {
  it.each([
    ["the title of its section", "## K-07 Turf roofs\n\nCover is for fire only.\n"],
    ["the title above its section", "## 1. K-07 Turf roofs\n\n### 1.1 Wording\n\nCover is for fire only.\n"],
    ["the line that introduces it", "## 1. Wordings\n\nK-07 Turf roofs:\n\n- Cover is for fire only.\n"],
  ])("takes it from %s", (_name, text) => {
    const wording = given("Cover is for fire only", { kind: "endorsement", anyOf: [], reason: null, authorityLevel: null, endorsement: "K-07" });
    const match = call(start(text), { Cover: [wording], "- Cover": [wording] });
    expect(matchedUnits(match, set).find(({ unit }) => unit.text.includes("Cover"))).toMatchObject({ state: "done", results: [{ result: { endorsement: "K-07" } }] });
  });
});

describe("the count of the units", () => {
  it("adds up at each step", () => {
    const { units } = specUnits(kennelSections());
    const first = call(start(), { "| K2": null, "- A kennel": [WRONG] });
    const second = call(first, { "| K2": null });
    const counts = [start(), first, recordMatch(first, only(first), { failure: { kind: "unreadable" } }, set), second].map((match) => matchCounts(matchedUnits(match, set)));
    expect(counts.map(({ done, notBuilt, failed, waiting }) => done + notBuilt + failed + waiting)).toEqual(counts.map(() => units.length));
    expect(counts.at(-1)).toEqual({ done: units.length - 1, notBuilt: 1, failed: 0, waiting: 0 });
  });
});

it("changes nothing on Run again of a group with no open unit", () => {
  const match = call(start());
  expect(runGroupAgain(match, only(match), set)).toBe(match);
});

it("checks the results again when the set of the build changes", () => {
  const match = call(start());
  const without = { ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.filter(({ formName }) => formName !== "Dogs") })) };
  expect(unitOf(match, "| K1", without)).toMatchObject({ state: "not-built", wrong: [{ faults: [{ kind: "question", question: "Dogs" }] }, {}] });
  expect(unitOf(match, "| K1").state).toBe("done");
});

describe("a unit that needs a new question", () => {
  const COUNTRY = given("A kennel in the East", { kind: "decline", anyOf: [], reason: "The country", authorityLevel: null, untested: "The country" });
  const ask = (match: RuleMatch, starts: string, ...questions: string[]) => askUnitsAgain(match, [{ unitIds: [unitOf(match, starts).unit.id], questions }]);
  const last = (match: RuleMatch) => match.groups.at(-1)!.id;

  it("is called again alone, with the name of the question, and the other results stay", () => {
    const before = call(start(), { "- A kennel": [COUNTRY], "| K2": null });
    const { match, groupIds } = ask(before, "- A kennel", "Region");
    expect(groupIds).toEqual([last(match)]);
    const units = matchInput(match, last(match), set)!.units;
    expect(units).toMatchObject([{ text: "- A kennel in the East", earlier: { done: [], wrong: [{ result: COUNTRY, faults: [MATCH_FAULT.added(["Region"])] }] } }]);
    expect(unitOf(match, "- A kennel")).toMatchObject({ state: "waiting", results: [{ given: COUNTRY }] });
    expect(unitOf(match, "- An owner")).toEqual(unitOf(before, "- An owner"));
    // The units stay in the order of the specification.
    expect(matchedUnits(match, set).map(({ unit }) => unit.id)).toEqual(matchedUnits(before, set).map(({ unit }) => unit.id));
    const after = recordMatch(match, last(match), { reply: replyFor(units) }, set);
    expect(unitOf(after, "- A kennel")).toMatchObject({ state: "done", results: [{ given: EAST }] });
    expect(matchInput(after, last(after), set)).toBeNull();
  });

  it("is done when the model gives the same result again", () => {
    const { match } = ask(call(start(), { "- A kennel": [COUNTRY] }), "- A kennel", "Region");
    const after = recordMatch(match, last(match), { reply: replyFor(matchInput(match, last(match), set)!.units, { "- A kennel": [COUNTRY] }) }, set);
    expect(unitOf(after, "- A kennel")).toMatchObject({ state: "done", results: [{ given: COUNTRY }] });
  });

  it("keeps its good results, and stays open after a failure or with no reply", () => {
    const { match } = ask(call(start(), { "| K1": [OVER_20, { ...OVER_50, untested: "The country" }] }), "| K1", "Region");
    expect(matchInput(match, last(match), set)!.units[0]!.earlier).toMatchObject({ done: [OVER_20], wrong: [{}] });
    const failed = recordMatch(match, last(match), { failure: { kind: "unreadable" } }, set);
    expect(unitOf(failed, "| K1")).toMatchObject({ state: "failed", results: [{}, {}] });
    expect(openGroups(failed, set)).toEqual([last(match)]);
    const none = [1, 2, 3].reduce((now) => recordMatch(now, last(match), { reply: { units: [] } }, set), match);
    expect(unitOf(none, "| K1")).toMatchObject({ state: "not-built", problem: MATCH_FAULT.missing, results: [{}, {}] });
  });

  it("changes nothing for a unit that the specification does not have", () => {
    const match = call(start());
    expect(askUnitsAgain(match, [{ unitIds: ["unit-ffffffff"], questions: ["Region"] }])).toEqual({ match, groupIds: [] });
  });
});

describe("a quote with no quoted words", () => {
  // The model can end the text of a cell at a quotation mark, because the mark also ends a text of JSON.
  const ROW = '| Region is "Far away", first or second | 4 |';
  const text = `## 3. Limits\n\n| What | Level |\n| --- | --- |\n${ROW}\n| Dogs over 20 | 1 |\n`;
  const read = (quote: string) => {
    const match = start(text);
    return unitOf(record(match, replyFor(input(match)!.units, { "| Region": [given(quote, { anyOf: [[test("Region", "is", "North")]], reason: "Far", authorityLevel: 4 })], "| Dogs": [] })), "| Region");
  };

  it.each(["| Region is | 4 |", "Region is | 4", "| Region is , first or second | 4 |", "| Region is first or second | 4 |"])("is the row, and its level stays: %s", (quote) => {
    expect(read(quote)).toMatchObject({ wrong: [], results: [{ result: { authorityLevel: 4 }, quote: { start: 0, end: ROW.length } }] });
  });

  it.each(["| Region is far | 4 |", "| Region | 4 |", "| Region is | 5 |"])("is still a fault when other words are missing or different: %s", (quote) => {
    const faults = read(quote).wrong.flatMap((one) => one.faults.map(({ kind }) => kind));
    expect(faults).toEqual(["quote"]);
  });

  it("names the words outside the quotation marks that the model left out, and asks about them", () => {
    const left = (row: string, quote: string) => {
      const match = start(`## 3. Limits\n\n| What | Level |\n| --- | --- |\n${row}\n`);
      const { results } = unitOf(record(match, replyFor(input(match)!.units, { [row.slice(0, 8)]: [given(quote, { anyOf: [[test("Region", "is", "North")]], reason: "Far", authorityLevel: 4 })] })), row.slice(0, 8));
      return results.map(({ result }) => [result.untested, result.untestedKinds]);
    };
    expect(left('| Region is "Far away" and not listed | 4 |', "| Region is | 4 |")).toEqual([[leftOutText(["and not listed"]), []]]);
    expect(left('| Region is "Far away" | 4 |', "| Region is | 4 |")).toEqual([[null, []]]);
    expect(left('| Region is "Far away", first or second | 4 |', "| Region is first or second | 4 |")).toEqual([[null, []]]);
  });

  it.each([["remark", []], ["acceptance", ["acceptance"]]] as const)("does not keep the left out words as a remark: %s", (kind, kinds) => {
    const row = '| Region is "Far away" and not listed | 4 |';
    const match = start(`## 3. Limits\n\n| What | Level |\n| --- | --- |\n${row}\n`);
    const { results } = unitOf(record(match, replyFor(input(match)!.units, { "| Region": [given("| Region is | 4 |", { anyOf: [[test("Region", "is", "North")]], reason: "Far", authorityLevel: 4, untested: "Only a note.", untestedKinds: [kind] })] })), "| Region");
    expect(results.map(({ result }) => [result.untested, result.untestedKinds])).toEqual([[`Only a note. ${leftOutText(["and not listed"])}`, kinds]]);
  });

  it.each(['"Far away" or "Near"', '"Far away", "Near" and "Mid"', '"Far away", or "Near".'])("does not ask about only a joining word: %s", (cell) => {
    const match = start(`## 3. Limits\n\n| What | Level |\n| --- | --- |\n| Region is ${cell} | 4 |\n`);
    const { results } = unitOf(record(match, replyFor(input(match)!.units, { "| Region": [given("| Region is | 4 |", { anyOf: [[test("Region", "is", "North")]], reason: "Far", authorityLevel: 4 })] })), "| Region");
    expect(results.map(({ result }) => result.untested)).toEqual([null]);
  });
});
