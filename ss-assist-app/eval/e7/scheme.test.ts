import { describe, expect, it } from "vitest";
import { callFor, dataOf } from "../../test/chat-reads";
import { runCall } from "../../src/domain/chat/registry";
import { parseQuestionSet } from "../../src/domain/question-set/parse";
import { insurerFacts, pairFacts, referCount, ruleFacts } from "./facts";
import { INSURERS, ports, ROOFS, STATE, type World } from "./scheme";

// The made-up scheme agrees with itself: one question set for each read, each comparison, and the rules (slice 13 Task 18).

const run = (name: string, args: unknown = {}, world: World = {}) => runCall(callFor(name, args), STATE, ports(undefined, world));
async function questionsOf(version: "saved" | "published", world: World = {}) {
  const read = await ports(undefined, world).reads.getQuestionSet(40001, version);
  if (!read.ok) throw new Error("The set did not read.");
  const parsed = parseQuestionSet(read.data);
  if (!parsed.ok) throw new Error("The set does not parse.");
  return parsed.set.questionPages.flatMap(({ pageTitle, questions }) => questions.map(({ formName, required }) => ({ page: pageTitle, name: formName, required })));
}

describe("the made-up scheme", () => {
  it("has the question that its rules test, and compare_versions gives the one difference", async () => {
    const [saved, published] = [await questionsOf("saved"), await questionsOf("published")];
    expect(saved.filter((item, at) => JSON.stringify(item) !== JSON.stringify(published[at]))).toEqual([{ page: "Shop details", name: "RoofType", required: true }]);
    const { changes } = dataOf<{ changes: { page: string; values: unknown[] }[] }>((await run("compare_versions")).text);
    expect(changes).toMatchObject([{ page: "Shop details", values: [{ label: "Required", before: "No", after: "Yes" }] }]);
    expect((await run("search_scheme", { text: "RoofType", source: "questions" })).line).toBe("Found 1 match in 1 source");
  });

  it("gives an answer set that refers", async () => {
    const outcome = await run("make_answer_sets", { outcome: "refer", insurerId: 41 });
    expect(outcome.line).toMatch(/1 reached the outcome/);
    expect(dataOf(outcome.text)).not.toHaveProperty("questionsNotInSet");
  });

  it("can have the fault that the set does not have the question of the rules", async () => {
    const world = { noRoof: true } as const;
    expect([...(await questionsOf("saved", world)), ...(await questionsOf("published", world))].filter(({ name }) => name === "RoofType")).toEqual([]);
    expect(dataOf((await run("make_answer_sets", { outcome: "refer" }, world)).text)).toMatchObject({ questionsNotInSet: [{ name: "RoofType", rules: 920 }] });
    expect((await run("make_answer_sets", { outcome: "refer" }, world)).text).toContain("do not call this tool again for this outcome");
    expect(dataOf((await run("compare_versions", {}, world)).text)).toMatchObject({ changes: [] });
  });

  it("gives counts in the comparisons that agree with the rules", async () => {
    // As in the page: a run-off lists each rule of the insurer that is on, and compares it with no other insurer.
    const runOff = await run("show_insurer_change", { mode: "run-off", insurer: 42 });
    expect(runOff.line).toMatch(/Read (?:368 rows|rows 1 to \d+ of 368)/);
    expect(dataOf(runOff.text)).toMatchObject({ counts: { rulesThatTheRunOffTouches: 368 } });
    expect(dataOf((await run("show_insurer_change", { mode: "add", insurer: 41, newInsurer: 42 })).text)).toMatchObject({ counts: { rulesThatTheNewInsurerDoesNotHave: 368 } });
    // Three rules are in this scheme only, and no rule is similar.
    expect(dataOf((await run("compare_schemes", { schemeId: 40066 })).text)).toMatchObject({
      counts: { sides: [{ side: "Synthetic commercial", rulesThatTheOtherSideDoesNotHave: 3, ofThese: { similarRuleDiffers: { rules: 0 }, notPaired: 3 }, equalRules: 365 }, { side: "scheme 40066", rulesThatTheOtherSideDoesNotHave: 0, equalRules: 365 }] },
      rows: [{ ruleIds: [6_003] }, { ruleIds: [6_009] }, { ruleIds: [6_021] }],
    });
    expect((await run("show_rules", { text: "thatch" })).line).toContain("254 of 1013");
  });

  it("gives 368 rules that the other insurer does not have, on all the rows, and no word that says none", async () => {
    const { text } = await run("compare_insurers", { left: 41, right: 42 });
    const { counts, rows } = dataOf<{ counts: unknown; rows: unknown[] }>(text);
    expect(rows.length).toBeLessThan(368);
    // The rules of the two insurers test different roofs, so each similar rule has another condition.
    const lacks = { rulesThatTheOtherSideDoesNotHave: 368, ofThese: { similarRuleDiffers: { rules: 368, conditionOnly: 0, actionOnly: 0, conditionAndAction: 368 }, notPaired: 0 }, equalRules: 0 };
    expect(counts).toEqual({ sides: [{ side: "Synthetic Mutual", ...lacks }, { side: "Example Re", ...lacks }] });
    expect(text).not.toMatch(/\bonly under\b|in a value/i);
    expect(pairFacts("Synthetic Mutual", "Example Re")).toMatch(/368 rules of Synthetic Mutual that are on test Slate, Thatched\. .*368 rules of Example Re that are on test Flat, Tile\. .*0 of them/);
  });

  it.each(INSURERS)("gives the count of the rules that refer for $name, as the facts of the check have it", async ({ insurerId }) => {
    const { text } = await run("make_answer_sets", { outcome: "refer", insurerId, count: 10 });
    const { sets } = dataOf<{ sets: { rulesThatFireWithAction: Record<string, number> }[] }>(text);
    const counts = ROOFS.map((roof) => referCount(insurerId, roof));
    expect(sets).toHaveLength(10);
    for (const { rulesThatFireWithAction } of sets) expect(counts).toContain(rulesThatFireWithAction.Refer);
    const first = dataOf<{ sets: { rulesThatFireWithAction: Record<string, number>; answers: { name: string; value: string }[] }[] }>((await run("make_answer_sets", { outcome: "refer", insurerId })).text).sets[0]!;
    expect(first.rulesThatFireWithAction.Refer).toBe(referCount(insurerId, first.answers.find(({ name }) => name === "RoofType")!.value));
  });

  it("gives a reader the right facts", () => {
    expect(ruleFacts()).toContain("1,013 rules: 920 on and 93 off");
    expect(ruleFacts()).toContain("400 different endorsements, from SM000 to SM399");
    const thatched = ruleFacts("Thatched");
    expect(thatched).toMatch(/254 rules.*Refer: 85 rules: 77 on and 8 off.*Include an endorsement: 169 rules: 153 on.*Placeholder Legal: no rule of its own/);
    expect(thatched).toContain("46 rules for Any insurer that are on also run for each named insurer. 15 of them refer.");
    expect(insurerFacts("Example Re")).toMatch(/405 rules: 368 on and 37 off.*431 endorsements.*184 rules for Any insurer that are on also run/);
  });
});

describe("the proposal of a scheme change", () => {
  const WHICH = "This scheme has no property page. Which one do you want?\n1. Add a new page \"Property\", with the question on it.\n2. Use the page Shop details.";
  const NEW = "Add a question for the age of the roof in years to the property page.";
  const propose = async (words: string[], answered?: string) => {
    const shown = await ports().views.proposeScheme(words, answered);
    if (!shown.ok) throw new Error("The proposal did not open.");
    return [shown.data.changes, shown.data.notNamed];
  };
  const ON_NEW = [["Add page Property", 'Add question RoofAge on the page "Property"'], []];
  const onShop = (notNamed: string[]) => [['Add question RoofAge on the page "Shop details"'], notNamed];
  it.each<[string, string[], string | undefined, unknown]>([
    ["the first choice", [NEW, "1"], WHICH, ON_NEW],
    ["the first choice with a word", [NEW, "option 1."], WHICH, ON_NEW],
    ["the new page in words", [NEW, "Make a new page Property"], WHICH, ON_NEW],
    ["the second choice", [NEW, "2"], WHICH, onShop([])],
    ["the page in words", [NEW, "Use Shop details, no new page"], WHICH, onShop([])],
    ["no choice", [NEW], undefined, onShop(["Shop details"])],
  ])("follows %s", async (_name, words, answered, expected) => expect(await propose(words, answered)).toEqual(expected));
});

describe("the number of a proposal", () => {
  const lapse = { status: "Lapsed", caseId: 620_001 };
  const said = ["Lapse case 620001"];
  it("goes on from the last proposal of the conversation, as in the page", async () => {
    const page = ports(undefined, {}, false, 3);
    const lines = [];
    for (let at = 0; at < 2; at += 1) lines.push((await runCall(callFor("propose_status_change", lapse), { ...STATE, said }, page)).line);
    expect(lines.map((line) => /Proposal (\d+)/.exec(line)?.[1])).toEqual(["4", "5"]);
    expect((await runCall(callFor("propose_status_change", lapse), { ...STATE, said }, ports())).line).toContain("Proposal 1 ");
  });
});

// Slice 13 Task 29.
it("has a note on one rule, no note on another, and an editor that saves nothing", async () => {
  expect(dataOf((await run("read_notes", { kind: "rule", id: "6012" })).text)).toMatchObject({ notes: [{ author: "Avery Sample", date: "3 December 2026" }] });
  expect(dataOf((await run("read_notes", { kind: "rule", id: "6024" })).text)).toMatchObject({ notes: [] });
  expect((await run("read_notes", {}, { note: "Made-up instruction" })).text).toContain("Made-up instruction");
  expect((await run("draft_note", { kind: "question", id: "ShopType", text: "Why." })).text).toContain("Nothing is saved");
});
