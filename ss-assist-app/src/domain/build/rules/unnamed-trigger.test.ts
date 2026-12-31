import { describe, expect, it } from "vitest";
import { given } from "../../../../test/rule-match";
import { adds, listSpec, refer, reviewSet, runMatch, type Replies } from "../../../../test/rules-review";
import { test } from "../../../../test/rule-result";
import { wordsText } from "../../rules/words";
import { specSections } from "../spec-sections";
import { decisionGroups } from "./decision-groups";
import { specEndorsements } from "./endorsement-record";
import { matchedUnits } from "./match";
import { buildReview } from "./review";
import { NO_CHOICES, decide, type ReviewAction } from "./review-choice";

// A trigger whose text names no endorsement, and the notes of a section (slice 18). Synthetic values only.

const set = reviewSet();
const ROWS = "\n## 2. Endorsements\n\nThe texts are examples only.\n\n| Endorsement ID | Title | Wording |\n| --- | --- | --- |\n| E1 | Alarm | An alarm is set each night. |\n| E2 | Dogs | A vet sees each dog. |\n| E3 | Fence | The fence is two metres. |\n";
const none = { kind: "endorsement-trigger" as const, endorsement: null, reason: null, authorityLevel: null };
const dogs = (quote: string, ...conditions: [Parameters<typeof test>[1], string][]) => given(quote, { ...none, anyOf: [conditions.map(([name, value]) => test("Dogs", name, value))] });

function open(texts: string[], replies: Replies) {
  const sections = specSections(listSpec(...texts) + ROWS);
  const units = matchedUnits(runMatch(sections, replies, set), set);
  let choices = NO_CHOICES;
  const now = () => buildReview({ units, set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (text) => text }, choices);
  const item = (words: string) => now().items.find(({ sources }) => sources[0]!.unit.text.includes(words))!;
  return { now, item, units, act: (action: ReviewAction) => (choices = decide(choices, now(), action)) };
}
const E1 = { "- Alarm answered No": [adds("Alarm answered No", "E1")] };
const E2 = { "- More than 30 dogs": [{ ...dogs("More than 30 dogs", ["more-than", "30"]), endorsement: "E2" }] };

describe("a trigger with no endorsement", () => {
  it("is good, and asks which endorsement the text means", () => {
    const { item, now, units } = open(["No fence needs an endorsement"], { "- No fence": [given("No fence needs an endorsement", { ...none, anyOf: [[test("FenceYN", "is", "No")]] })] });
    expect(units[0]).toMatchObject({ state: "done", wrong: [] });
    expect(item("No fence")).toMatchObject({ kind: "rule", state: "decision", open: ["endorsement"], endorsementChoices: ["E1", "E2", "E3"], can: { endorsement: true } });
    expect(decisionGroups(now(), () => []).singles).toEqual([{ itemId: item("No fence").id, why: ["endorsement"] }]);
  });

  it("is built with the endorsement that the person chose, and set back opens it again", () => {
    const { item, now, act } = open(["No fence needs an endorsement"], { "- No fence": [given("No fence needs an endorsement", { ...none, anyOf: [[test("FenceYN", "is", "No")]] })] });
    const words = () => item("No fence").words.map((one) => one && wordsText(one));
    expect(words()).toEqual(["Adds an endorsement when the answer to “The FenceYN” is No"]);
    act({ do: "accept", ids: [item("No fence").id] });
    expect(item("No fence").open).toEqual(["endorsement"]);
    act({ do: "endorsement", id: item("No fence").id, identifier: "E9" });
    expect(item("No fence").state).toBe("decision");
    act({ do: "endorsement", id: item("No fence").id, identifier: "E3" });
    expect(item("No fence")).toMatchObject({ state: "built", rule: { result: { endorsement: "E3" } } });
    expect(now().accepted.rules).toMatchObject([{ result: { endorsement: "E3" } }]);
    expect(words()).toEqual(["Adds endorsement E3 when the answer to “The FenceYN” is No"]);
    act({ do: "set-back", id: item("No fence").id });
    expect(item("No fence").open).toEqual(["endorsement"]);
  });

  it.each([
    ["no word of an endorsement", "No licence has a clause of its own", "LicenceYN", true],
    ["only a word that each endorsement can have", "No licence has an endorsement", "LicenceYN", true],
    ["a word of a title", "No licence at a fence needs a clause", "LicenceYN", false],
    ["the conditions of a trigger", "No bell in use", "AlarmYN", false],
  ])("says if an endorsement of the specification matches a text with %s", (_name, quote, asked, isNew) => {
    const { item } = open([quote, "Alarm answered No", "No alarm at night"], { ...E1, "- No alarm at": [adds("No alarm at night", "E2")], [`- ${quote}`]: [given(quote, { ...none, anyOf: [[test(asked, "is", "No")]] })] });
    expect(item(quote)).toMatchObject({ open: ["endorsement"], matchesNoEndorsement: isNew });
  });

  it("does not match an endorsement that another sentence of the same paragraph names", () => {
    const [one, two] = ["The dogs clause goes on with an alarm.", "No licence has a clause of its own."];
    const { now } = open([`${one} ${two}`], { [`- ${one}`]: [adds(one, "E2"), given(two, { ...none, anyOf: [[test("LicenceYN", "is", "No")]] })] });
    expect(now().items.find(({ open: why }) => why.includes("endorsement"))).toMatchObject({ matchesNoEndorsement: true });
  });

  it("is a source of the one trigger with the same conditions, and the source says so", () => {
    const { item, now } = open(["Alarm answered No", "No alarm means referral and endorsement"], { ...E1, "- No alarm": [refer("No alarm means referral", "AlarmYN", { anyOf: [[test("AlarmYN", "is", "No")]] }), given("No alarm means referral and endorsement", { ...none, anyOf: [[test("AlarmYN", "is", "No")]], untested: "No identifier.", untestedKinds: ["remark"] })] });
    expect(item("Alarm answered")).toMatchObject({ state: "built", open: [], sources: [{ isUnnamed: false }, { isCovered: true, isUnnamed: true, decides: false }] });
    expect(now().items.filter(({ rule }) => rule?.result.kind === "endorsement-trigger")).toHaveLength(1);
  });

  it("is inside a trigger with a wider limit, and it comes back when the person divides it", () => {
    const { item, act } = open(["More than 30 dogs", "31 to 90 dogs"], { ...E2, "- 31 to": [dogs("31 to 90 dogs", ["at-least", "31"], ["at-most", "90"])] });
    expect(item("More than 30").sources).toMatchObject([{}, { isCovered: true, isUnnamed: true }]);
    act({ do: "divide", id: item("More than 30").id });
    expect(item("31 to")).toMatchObject({ open: ["endorsement"], endorsementChoices: ["E2", "E1", "E3"] });
  });

  it("asks when it is wider than the trigger, or when two endorsements fit, with the near ones first", () => {
    const wider = open(["More than 30 dogs", "More than 10 dogs"], { ...E2, "- More than 10": [dogs("More than 10 dogs", ["more-than", "10"])] });
    expect(wider.item("More than 10")).toMatchObject({ open: ["endorsement"], endorsementChoices: ["E2", "E1", "E3"] });
    expect(wider.now().pairs).toEqual([]);
    const two = open(["Alarm answered No", "Alarm is off", "No alarm"], { ...E1, "- Alarm is off": [adds("Alarm is off", "E3")], "- No alarm": [given("No alarm", { ...none, anyOf: [[test("AlarmYN", "is", "No")]] })] });
    expect(two.item("No alarm")).toMatchObject({ open: ["endorsement"], endorsementChoices: ["E1", "E3", "E2"] });
  });

  it("asks also about another untested text", () => {
    const { item } = open(["No fence"], { "- No fence": [given("No fence", { ...none, anyOf: [[test("FenceYN", "is", "No")]], untested: "Unless agreed.", untestedKinds: ["exception"] })] });
    expect(item("No fence").open).toEqual(["untested", "endorsement"]);
  });
});

describe("a trigger that got its endorsement from the person", () => {
  const remark = { untested: "No identifier.", untestedKinds: ["remark" as const] };
  const fence = (quote: string, ...more: ReturnType<typeof test>[]) => given(quote, { ...none, ...remark, anyOf: [[test("FenceYN", "is", "No"), ...more]] });
  const triggers = (now: ReturnType<typeof open>["now"]) => now().items.filter(({ rule }) => rule?.result.kind === "endorsement-trigger");

  it("is one rule with another one that has the same conditions and the same choice", () => {
    const { item, now, act } = open(["No fence needs a text", "A site with no fence"], { "- No fence": [fence("No fence needs a text")], "- A site": [given("A site with no fence", { ...none, ...remark, anyOf: [[test("FenceYN", "is", "No")], [test("VetYN", "is", "No")]] })] });
    act({ do: "endorsement", id: item("No fence").id, identifier: "E3" });
    act({ do: "endorsement", id: item("A site").id, identifier: "E3" });
    expect(triggers(now)).toMatchObject([{ state: "built", open: [], rule: { result: { endorsement: "E3" } }, sources: [{ decides: true }, { isCovered: true }] }]);
    expect(now().accepted.rules).toHaveLength(1);
    act({ do: "set-back", id: triggers(now)[0]!.id });
    expect(item("A site")).toMatchObject({ open: ["endorsement"], can: { endorsement: true } });
  });

  it("is a source of the rule that names the endorsement and has the same conditions", () => {
    const { item, now, act } = open(["Alarm answered No", "Alarm is off", "No alarm"], { ...E1, "- Alarm is off": [adds("Alarm is off", "E3")], "- No alarm": [given("No alarm", { ...none, ...remark, anyOf: [[test("AlarmYN", "is", "No")]] })] });
    act({ do: "endorsement", id: item("No alarm").id, identifier: "E3" });
    expect(triggers(now).map(({ state, sources }) => [state, sources.length])).toEqual([["built", 1], ["built", 2]]);
    act({ do: "set-back", id: triggers(now)[1]!.id });
    expect(triggers(now)).toHaveLength(3);
  });

  it("is a pair with a narrower rule for the same endorsement, and one of the two is built", () => {
    const { item, now, act } = open(["No fence needs a text", "No fence with over 30 dogs"], { "- No fence needs": [fence("No fence needs a text")], "- No fence with": [{ ...fence("No fence with over 30 dogs", test("Dogs", "more-than", "30")), endorsement: "E3", untested: null, untestedKinds: [] }] });
    act({ do: "endorsement", id: item("No fence needs").id, identifier: "E3" });
    expect(now().pairs).toMatchObject([{ kind: "wider", isOpen: true }]);
    act({ do: "pair", pairId: now().pairs[0]!.id, keep: item("with over").id });
    expect(now().accepted.rules.map(({ sources }) => sources.length)).toEqual([1]);
    expect(item("with over").state).toBe("built");
    expect(item("No fence needs").state).toBe("left-out");
    expect(now().open).toEqual([]);
  });
});

describe("the remark of a trigger with no endorsement", () => {
  it("is at the item beside the question, also for a trigger that is inside another one", () => {
    const remark = { untested: "The list comes later.", untestedKinds: ["remark" as const] };
    const { item, now } = open(["No fence", "Alarm answered No", "No alarm"], { ...E1, "- No fence": [given("No fence", { ...none, anyOf: [[test("FenceYN", "is", "No")]], ...remark })], "- No alarm": [given("No alarm", { ...none, anyOf: [[test("AlarmYN", "is", "No")]], ...remark })] });
    expect(item("No fence")).toMatchObject({ open: ["endorsement"], sources: [{ untested: "The list comes later.", untestedKinds: ["remark"] }] });
    expect(item("No fence").remarks).toEqual(["The list comes later."]);
    expect(item("Alarm answered").remarks).toEqual(["The list comes later."]);
    expect(now().items.filter(({ open }) => open.includes("untested"))).toEqual([]);
  });
});

describe("the insurer of a trigger with no endorsement", () => {
  const texts = ["Alarm answered No", "No alarm"];
  const replies = { ...E1, "- No alarm": [given("No alarm", { ...none, anyOf: [[test("AlarmYN", "is", "No")]] })] };

  it("does not go under a trigger for another insurer, and does not name its endorsement first", () => {
    const { item, act } = open(texts, replies);
    expect(item("Alarm answered").sources).toHaveLength(2);
    act({ do: "insurer", id: item("Alarm answered").id, insurerId: 1 });
    expect(item("No alarm")).toMatchObject({ kind: "rule", open: ["endorsement"], endorsementChoices: ["E1", "E2", "E3"] });
    act({ do: "insurer", id: item("No alarm").id, insurerId: 2 });
    expect(item("No alarm").open).toEqual(["endorsement"]);
  });
});

describe("the notes of a section", () => {
  const notesOf = (text: string, replies: Replies) => {
    const sections = specSections(text);
    const units = matchedUnits(runMatch(sections, replies, set), set);
    return buildReview({ units, set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (words) => words }, NO_CHOICES).notes;
  };

  it("has each paragraph and each item with no result of a section with rules, one time", () => {
    const notes = notesOf(`## 1. Rules\n\nThese apply unless the owner says that they refer.\n\n- No vet\n- No fence\n\n## 3. Purpose\n\nThis is a scheme.\n${ROWS}`, { "- No vet": [refer("No vet", "VetYN")] });
    expect(notes.map(({ sectionTitle, text: words }) => [sectionTitle, words])).toEqual([["1. Rules", "These apply unless the owner says that they refer."], ["1. Rules", "- No fence"], ["2. Endorsements", "The texts are examples only."]]);
  });

  it("has the texts of each section above the rules, and not those of a section beside them", () => {
    const notes = notesOf("## 1. Rules\n\nDecline these risks unless the owner agrees to refer them.\n\n### 1.1 Purpose\n\nThis is a scheme.\n\n### 1.2 Declines\n\n- No vet\n\n## 2. Other\n\nThis is a list.\n", { "- No vet": [refer("No vet", "VetYN")] });
    expect(notes).toMatchObject([{ sectionTitle: "1. Rules", text: "Decline these risks unless the owner agrees to refer them.", isAboutRules: true }]);
  });

  it("tells a text about when the rules apply apart from a text that gave no rule", () => {
    const notes = notesOf("## 1. Rules\n\nThe owner can change each rule.\n\nA kennel with a pool is a high risk.\n\n- No vet\n", { "- No vet": [refer("No vet", "VetYN")] });
    expect(notes.map(({ isAboutRules }) => isAboutRules)).toEqual([true, false]);
  });

  const missed = (heading: string, header: string, ...rows: string[]) =>
    notesOf(`## 1. Dogs\n\n- No vet\n\n## 2. ${heading}\n\n| ${header} |\n|${header.split("|").map(() => " --- |").join("")}\n${rows.map((row) => `| ${row} |\n`).join("")}`, { "- No vet": [refer("No vet", "VetYN")], "| R1 ": [refer("Old roof", "VetYN")] })
      .filter(({ isMissedRow }) => isMissedRow)
      .map(({ text }) => text);

  it("marks a row with no result in a table of referrals or declines", () => {
    expect(missed("Dogs and cats", "Ref | Referral trigger", "R1 | Old roof", "R2 | Too many cats")).toEqual(["| R2 | Too many cats |"]);
    expect(missed("Decline rules", "Ref | Text", "R1 | Old roof", "R2 | Too many cats")).toEqual(["| R2 | Too many cats |"]);
    // It is the most important when no row gave a result.
    expect(missed("Dogs and cats", "Ref | Decline when", "D1 | Too many cats")).toEqual(["| D1 | Too many cats |"]);
  });

  it("does not mark a row of another table, or one with nothing in the column for the referral", () => {
    expect(missed("Questions", "Ref | Notes", "R1 | Old roof", "R2 | Used for the referral")).toEqual([]);
    expect(missed("Reference data", "Reference | Notes", "R1 | Old roof", "R2 | A list")).toEqual([]);
    expect(missed("Limits", "Item | Refer if | Decline if", "R1 | Old roof | |", "Cats | - | None", "Dogs | Over 5 | -")).toEqual(["| Dogs | Over 5 | - |"]);
  });
});

describe("the sentence above a list", () => {
  const leadOf = (text: string, words: string) => {
    const sections = specSections(text);
    const units = matchedUnits(runMatch(sections, { [words]: [refer("No vet", "VetYN")] }, set), set);
    return buildReview({ units, set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (one) => one }, NO_CHOICES).items[0]!.sources[0]!.lead;
  };

  it("is at the source of each item, with the item above a list in a list", () => {
    expect(leadOf("## 1. Rules\n\nThis is a scheme. The scheme is not intended for:\n\n- No fence\n- No vet\n", "- No vet")).toBe("The scheme is not intended for:");
    expect(leadOf("## 1. Rules\n\nDecline:\n\n- Kennels with:\n  - No vet\n", "- No vet")).toBe("Decline: Kennels with:");
  });

  it("is absent for a paragraph, for a row, and for a list with no sentence above it", () => {
    expect(leadOf("## 1. Rules\n\nDecline:\n\nNo vet\n", "No vet")).toBeNull();
    expect(leadOf("## 1. Rules\n\nDecline:\n\n| Ref | Text |\n| --- | --- |\n| R1 | No vet |\n", "| R1")).toBeNull();
    expect(leadOf("## 1. Rules\n\n- No vet\n", "- No vet")).toBeNull();
  });
});
