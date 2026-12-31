import { describe, expect, it } from "vitest";
import { show, rule } from "../../../../test/property-owners-set";
import { EAST, KENNEL_SPEC, given } from "../../../../test/rule-match";
import { test } from "../../../../test/rule-result";
import { adds, decline, listSpec, refer, reviewSet, runMatch, wording, type Replies } from "../../../../test/rules-review";
import type { QuestionSet } from "../../question-set/types";
import { wordsText } from "../../rules/words";
import { specSections } from "../spec-sections";
import type { Suggestion } from "../spec-suggest";
import { specEndorsements } from "./endorsement-record";
import { askUnitsAgain, MATCH_FAULT, matchedUnits, recordMatch, startMatch, type RuleMatch } from "./match";
import type { GivenResult } from "./match-reply";
import { removedIdentifiers } from "../../bundle/removed-endorsements";
import { withParts } from "../built-parts";
import { rulesParts } from "./hand-over-rules";
import { ruleItems } from "./record";
import { decideGroup, decisionGroups, type GroupChoice } from "./decision-groups";
import type { CheckedResult, UntestedKind } from "./result";
import { buildReview, inOrder, promoted, type ReviewItem } from "./review";
import { decide, NO_CHOICES, type ReviewAction } from "./review-choice";
import { formulaOptions, suggestionsFor } from "./review-signs";
import { WARNING_REASON, withWarnings } from "./warning-questions";

// The state of the review of the rules (slice 18 Task 8a). All values are synthetic.

type More = { set?: QuestionSet; pictures?: { page: number; start: number; end: number }[]; match?: (match: RuleMatch) => RuleMatch };

function open(text: string, replies: Replies = {}, more: More = {}) {
  const sections = specSections(text);
  const endorsements = specEndorsements(sections);
  let set = more.set ?? reviewSet();
  let match = more.match?.(startMatch(sections)) ?? runMatch(sections, replies, set);
  let choices = NO_CHOICES;
  const now = () => buildReview({ units: matchedUnits(match, set), set, endorsements, sections, pictures: more.pictures ?? [], toPlain: (html) => html }, choices);
  // The first item with these words in one of its quotes, or in its unit when it has no quote.
  const find = (words: string, kind?: ReviewItem["kind"]) => now().items.find((item) => (kind === undefined || item.kind === kind) && item.sources.some(({ unit, quote }) => (quote === null ? unit.text : unit.text.slice(quote.start, quote.end)).includes(words)));
  const item = (words: string, kind?: ReviewItem["kind"]) => {
    const found = find(words, kind);
    if (found === undefined) throw new Error(`No item has "${words}".`);
    return found;
  };
  return {
    now,
    find,
    item,
    unitId: (starts: string) => now().units.find(({ unit }) => unit.text.startsWith(starts))!.unit.id,
    // items is for a choice that belongs to only some sources of an item.
    act: (action: ReviewAction, items?: ReviewItem[]) => void (choices = decide(choices, items === undefined ? now() : { items, pairs: [] }, action)),
    group: (change: (review: ReturnType<typeof now>, before: typeof choices) => typeof choices) => void (choices = change(now(), choices)),
    // A new call for these units gives these results.
    again: (unitIds: string[], next: Replies) => void (match = runMatch(sections, next, set, askUnitsAgain(match, [{ unitIds, questions: ["Region"] }]).match)),
    use: (next: QuestionSet) => void (set = next),
  };
}
type Opened = ReturnType<typeof open>;
const setWithout = (name: string): QuestionSet => {
  const set = reviewSet();
  return { ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.filter(({ formName }) => formName !== name) })) };
};
const states = ({ now }: Opened) => now().items.map(({ state }) => state);
const wordsOf = ({ words }: ReviewItem) => words.map((one) => (one === null ? null : wordsText(one)));
const accept = (review: Opened, words: string) => review.act({ do: "accept", ids: [review.item(words).id] });
const leaveOut = (review: Opened, words: string) => review.act({ do: "leave-out", ids: [review.item(words).id] });
const sum = ({ built, needsDecision, leftOut, notBuilt }: ReturnType<Opened["now"]>["counts"]) => built + needsDecision + leftOut + notBuilt;

describe("an item of the review", () => {
  it("has its rule in words, its quote with the unit and the section, and its state", () => {
    const review = open(KENNEL_SPEC);
    const east = review.item("A kennel in the East");
    expect(wordsOf(east)).toEqual(["Declines when the answer to “The Region” is East"]);
    expect(east).toMatchObject({ kind: "rule", state: "built", open: [], sources: [{ unit: { text: "- A kennel in the East", sectionTitle: "2. Unacceptable risks" }, quote: { start: 2, end: 22 } }] });
    // K1 and K2 refer with no authority level.
    expect(review.now().counts).toEqual({ built: 2, needsDecision: 2, leftOut: 0, notBuilt: 2, noRule: 2, total: 6 });
    expect(review.now().noRule.map(({ unit }) => unit.text)).toEqual(["This scheme insures kennels.", "Decline each of these:"]);
  });

  it("shows the name of the column of a total, and not its index", () => {
    const total = given("Refer over 5000 in total", { anyOf: [[{ ...test("Kennels_Value", "more-than", "5000"), measure: "total" }]] });
    expect(wordsOf(open(listSpec("Refer over 5000 in total"), { "- Refer": [total] }).item("5000"))).toEqual(["Refers when the total of “The Value” in “The Kennels” is over 5000"]);
  });

  it("has one text in words for each rule of the item", () => {
    const any = given("Refer any No", { anyOf: ["TruthYN", "VetYN"].map((name) => [test(name, "is", "No")]) });
    expect(wordsOf(open(listSpec("Refer any No"), { "- Refer": [any] }).item("any No"))).toHaveLength(2);
  });
});

describe("the authority level", () => {
  it("needs a decision when the specification gives none, and the person sets it", () => {
    const review = open(KENNEL_SPEC);
    expect(review.item("Refer over 20")).toMatchObject({ state: "decision", open: ["level"], can: { level: true } });
    review.act({ do: "level", ids: [review.item("Refer over 20").id], level: 4 });
    expect(review.item("Refer over 20")).toMatchObject({ state: "built", rule: { result: { authorityLevel: 4 } } });
    expect(review.item("Refer a thatch roof").open).toEqual(["level"]);
  });

  it("takes a whole number from 1 to 10 only, and not when the specification gives a level", () => {
    const review = open(listSpec("Refer A", "Refer B"), { "- Refer A": [refer("Refer A", "VetYN", { authorityLevel: null })], "- Refer B": [refer("Refer B", "TruthYN")] });
    for (const level of [0, 11, 2.5, Number.NaN]) review.act({ do: "level", ids: [review.item("Refer A").id], level });
    expect(review.item("Refer A").open).toEqual(["level"]);
    review.act({ do: "level", ids: [review.item("Refer B").id], level: 2 });
    expect(review.item("Refer B")).toMatchObject({ can: { level: false }, rule: { result: { authorityLevel: 9 } } });
  });

  it("needs a decision for two sources with two levels", () => {
    const review = open(listSpec("Refer A", "Refer B"), { "- Refer A": [refer("Refer A", "VetYN", { authorityLevel: 3 })], "- Refer B": [refer("Refer B", "VetYN")] });
    expect(review.item("Refer A")).toMatchObject({ open: ["levels"], sources: [{}, {}] });
    review.act({ do: "level", ids: [review.item("Refer A").id], level: 9 });
    expect(review.item("Refer A")).toMatchObject({ state: "built", rule: { result: { authorityLevel: 9 } } });
  });
});

describe("a result with an exception that no question tests", () => {
  const TEXT = listSpec("Decline a dog unless agreed", "Decline the country");
  const REPLIES = { "- Decline a dog": [decline("Decline a dog", "VetYN", { untested: "An earlier agreement" })], "- Decline the": [decline("Decline the country", "VetYN", { anyOf: [], untested: "The country" })] };

  it("is built with no exception only when the person accepts it", () => {
    const review = open(TEXT, REPLIES);
    expect(review.item("a dog")).toMatchObject({ state: "decision", open: ["untested"], sources: [{ untested: "An earlier agreement" }] });
    accept(review, "a dog");
    expect(review.item("a dog").state).toBe("built");
    review.act({ do: "set-back", id: review.item("a dog").id });
    expect(review.item("a dog").state).toBe("decision");
    leaveOut(review, "a dog");
    expect(review.item("a dog")).toMatchObject({ state: "left-out", open: [] });
  });

  it("cannot be accepted with no condition, because it has no rule", () => {
    const review = open(TEXT, REPLIES);
    expect(review.item("the country").can).toMatchObject({ accept: false, leaveOut: true, question: true });
    accept(review, "the country");
    expect(review.item("the country").state).toBe("decision");
  });

  it("finds the suggestion whose words are in the unit", () => {
    const review = open(TEXT, REPLIES);
    const at = TEXT.indexOf("the country");
    const one = (id: string, place: number) => ({ id, at: place }) as Suggestion;
    expect(suggestionsFor(review.item("the country"), [one("a", at), one("b", 0)])).toEqual(["a"]);
    // Any rule of the suggestion counts, and one suggestion is there one time.
    const both = { ...one("c", TEXT.indexOf("Decline a dog")), more: [{ at }, { at: at + 1 }] } as Suggestion;
    expect(suggestionsFor(review.item("the country"), [both])).toEqual(["c"]);
    expect(suggestionsFor(review.item("a dog"), [both])).toEqual(["c"]);
  });
});

describe("a pair", () => {
  const TEXT = listSpec("Refer no vet", "Decline no vet", "Refer no fence");
  const REPLIES = { "- Refer no vet": [refer("Refer no vet", "VetYN")], "- Decline": [decline("Decline no vet", "VetYN")], "- Refer no fence": [refer("Refer no fence", "FenceYN")] };
  const conflict = () => open(TEXT, REPLIES);
  const pick = (review: Opened, words: string | null, index = 0) => {
    const pair = review.now().pairs[index]!;
    review.act({ do: "pair", pairId: pair.id, keep: words === null ? "both" : review.item(words).id });
  };

  it("is one decision, and code leaves out no side", () => {
    const review = conflict();
    expect(review.now().pairs).toMatchObject([{ kind: "conflict", chosen: null, isOpen: true }]);
    expect(states(review)).toEqual(["decision", "decision", "built"]);
    expect(review.now().accepted.rules).toHaveLength(1);
  });

  it("leaves out the side that the person does not keep, and keeps both when the person says so", () => {
    const review = conflict();
    pick(review, "Decline no vet");
    expect(states(review)).toEqual(["left-out", "built", "built"]);
    expect(review.now().pairs[0]).toMatchObject({ chosen: review.item("Decline no vet").id, isOpen: false });
    pick(review, "Refer no vet");
    expect(states(review)).toEqual(["built", "left-out", "built"]);
    pick(review, null);
    expect(states(review)).toEqual(["built", "built", "built"]);
    review.act({ do: "set-back", id: review.item("Refer no vet").id });
    expect(states(review)).toEqual(["decision", "decision", "built"]);
  });

  it("has no question when the person leaves out one side, and asks again when it comes back", () => {
    const review = conflict();
    leaveOut(review, "Refer no vet");
    expect(states(review)).toEqual(["left-out", "built", "built"]);
    review.act({ do: "set-back", id: review.item("Refer no vet").id });
    expect(states(review)).toEqual(["decision", "decision", "built"]);
  });

  it("asks again about the other side when the kept side goes away", () => {
    const review = conflict();
    pick(review, "Decline no vet");
    leaveOut(review, "Decline no vet");
    expect(states(review)).toEqual(["decision", "left-out", "built"]);
    expect(review.item("Refer no vet").open).toEqual(["pair"]);
  });

  it("keeps the choice for each pair, also for an item in two pairs", () => {
    const vet = { anyOf: [[test("Dogs", "more-than", "5")]] };
    const review = open(listSpec("Decline five", "Refer five", "Refer six"), {
      "- Decline": [decline("Decline five", "VetYN", vet)],
      "- Refer five": [refer("Refer five", "VetYN", vet)],
      "- Refer six": [refer("Refer six", "VetYN", { anyOf: [[test("Dogs", "at-least", "6")]] })],
    });
    expect(review.now().pairs.map(({ kind }) => kind)).toEqual(["conflict", "conflict", "maybe-same"]);
    pick(review, "Decline five");
    expect(states(review)).toEqual(["decision", "left-out", "decision"]);
    pick(review, null, 1);
    expect(states(review)).toEqual(["built", "left-out", "built"]);
  });
});

describe("an item with two sources", () => {
  const TEXT = listSpec("Refer no vet unless agreed", "Refer a missing vet");
  const REPLIES = { "- Refer no vet": [refer("Refer no vet", "VetYN", { untested: "An agreement" })], "- Refer a": [refer("Refer a missing vet", "VetYN")] };

  it("shows both sources, and the person divides and joins them", () => {
    const review = open(TEXT, REPLIES);
    expect(review.now().items).toHaveLength(1);
    expect(review.now().items[0]).toMatchObject({ can: { divide: true, join: false }, sources: [{ untested: "An agreement" }, { untested: null }] });
    review.act({ do: "divide", id: review.now().items[0]!.id });
    expect(review.now().items.map(({ state, can }) => [state, can.divide, can.join])).toEqual([["decision", false, true], ["built", false, true]]);
    leaveOut(review, "Refer no vet");
    expect(states(review)).toEqual(["left-out", "built"]);
    expect(review.now().accepted.rules).toHaveLength(1);
    review.act({ do: "join", id: review.item("Refer a missing vet").id });
    // The two sources have different choices, so the person decides again.
    expect(review.now().items).toMatchObject([{ state: "decision", open: ["changed", "untested"] }]);
  });

  it("keeps the pairs of the item for each part", () => {
    const review = open(`${TEXT}- Decline no vet\n`, { ...REPLIES, "- Decline": [decline("Decline no vet", "VetYN")] });
    expect(review.now().pairs).toHaveLength(1);
    review.act({ do: "divide", id: review.item("Refer no vet").id });
    expect(review.now().pairs.map(({ kind }) => kind)).toEqual(["conflict", "conflict"]);
  });
});

describe("a rule inside a wider rule", () => {
  const TEXT = listSpec("Refer A", "Refer B in a case");
  const REPLIES = { "- Refer A": [refer("Refer A", "VetYN")], "- Refer B": [refer("Refer B in a case", "VetYN", { anyOf: [[test("VetYN", "is", "Yes"), test("FenceYN", "is", "Yes")]], authorityLevel: null })] };

  it("is a source of the wider item that decides nothing, and its unit counts with it", () => {
    const review = open(TEXT, REPLIES);
    expect(review.now().items).toMatchObject([{ state: "built", can: { divide: true }, sources: [{ decides: true, isCovered: false }, { decides: false, isCovered: true, unit: { text: "- Refer B in a case" } }] }]);
    expect(review.now().counts).toMatchObject({ built: 2, total: 2, noRule: 0 });
    expect(review.now().accepted.rules).toHaveLength(1);
  });

  it("has its own words, its reason, and its level", () => {
    const [item] = open(TEXT, { ...REPLIES, "- Refer B": [{ ...REPLIES["- Refer B"][0]!, reason: "A case and a fence" }] }).now().items;
    expect(item!.sources.map(({ words }) => words.map((one) => one && wordsText(one)))).toEqual([wordsOf(item!), ["Refers when the answer to “The VetYN” is Yes and the answer to “The FenceYN” is Yes"]]);
    expect(item!.sources).toMatchObject([{ reason: "Refer A", authorityLevel: item!.rule!.levels[0] }, { reason: "A case and a fence", authorityLevel: null }]);
  });

  it("comes out when the person divides it, and goes back after a join", () => {
    const more = { ...REPLIES, "- Refer C": [refer("Refer C", "VetYN", { anyOf: [[test("VetYN", "is", "Yes"), test("LicenceYN", "is", "Yes")]], authorityLevel: null })] };
    const review = open(listSpec("Refer A", "Refer B in a case", "Refer C"), more);
    const names = () => review.now().items.map(({ sources }) => sources.map(({ unit }) => unit.text.slice(8, 9)).join(""));
    expect(names()).toEqual(["ABC"]);
    const { id, sources } = review.now().items[0]!;
    review.act({ do: "divide", id, sourceId: sources[1]!.id });
    expect(names()).toEqual(["AC", "B"]);
    expect(review.item("Refer B")).toMatchObject({ state: "decision", open: ["level"], can: { join: true } });
    review.act({ do: "join", id: review.item("Refer B").id });
    expect(names()).toEqual(["ABC"]);
    // With no source, each covered one comes out.
    review.act({ do: "divide", id });
    expect(names()).toEqual(["A", "B", "C"]);
    expect(review.now().items[0]!.can).toMatchObject({ divide: false, join: false });
  });

  it("keeps the insurer that the person chose for it when the wider item goes back", () => {
    const review = open(TEXT, REPLIES);
    const insurer = (words: string, insurerId: number) => review.act({ do: "insurer", id: review.item(words).id, insurerId });
    insurer("Refer A", 5);
    insurer("Refer B", 5);
    expect(review.now().items).toHaveLength(1);
    review.act({ do: "set-back", id: review.item("Refer A").id });
    expect(review.now().items.map(({ rule: own }) => own?.insurerId)).toEqual([0, 5]);
  });

  it("is not lost when an old leave-out of the wider rule no longer applies", () => {
    const review = open(TEXT, REPLIES);
    leaveOut(review, "Refer A");
    // The set has no such question for a time, so the result is a fault, and the person decides about it.
    review.use(setWithout("VetYN"));
    accept(review, "Refer A");
    review.use(reviewSet());
    expect(review.item("Refer A")).toMatchObject({ state: "decision", open: ["changed"], sources: [{}] });
    expect(review.item("Refer B")).toMatchObject({ kind: "rule", state: "decision", sources: [{ isCovered: false }] });
    accept(review, "Refer A");
    expect(review.now().items).toMatchObject([{ state: "built", sources: [{ isCovered: false }, { isCovered: true }] }]);
  });

  it("makes the wider item ask about its text, and a new text asks again after an accept", () => {
    const option = (untested: string) => ({ ...REPLIES["- Refer B"][0]!, untested, untestedKinds: ["other-option" as const] });
    const review = open(TEXT, { ...REPLIES, "- Refer B": [option("Cage could be a case")] });
    expect(review.now().items).toMatchObject([{ state: "decision", open: ["untested"], question: "partly-tested", sources: [{}, { isCovered: true, untested: "Cage could be a case" }] }]);
    accept(review, "Refer A");
    expect(states(review)).toEqual(["built"]);
    review.again([review.unitId("- Refer B")], { ...REPLIES, "- Refer B": [option("Box could be a case")] });
    expect(review.item("Refer A")).toMatchObject({ state: "decision", open: ["untested"] });
    accept(review, "Refer A");
    expect(review.item("Refer A").state).toBe("built");
  });

  it("comes back when the person leaves out the wider rule, and goes under it again after a set back", () => {
    const review = open(TEXT, REPLIES);
    leaveOut(review, "Refer A");
    expect(review.now().items).toMatchObject([{ state: "left-out", sources: [{}] }, { state: "decision", open: ["level"] }]);
    review.act({ do: "set-back", id: review.item("Refer A").id });
    expect(review.now().items).toHaveLength(1);
    // A choice of the person for the narrower rule keeps it apart.
    leaveOut(review, "Refer A");
    leaveOut(review, "Refer B");
    review.act({ do: "set-back", id: review.item("Refer A").id });
    expect(states(review)).toEqual(["built", "left-out"]);
  });

  it("comes back when the wider rule loses a pair, or gets an insurer", () => {
    const review = open(listSpec("Refer A", "Refer B in a case", "Decline C"), { ...REPLIES, "- Decline C": [decline("Decline C", "VetYN")] });
    const pair = review.now().pairs.find(({ itemIds }) => itemIds.includes(review.item("Refer A").id))!;
    review.act({ do: "pair", pairId: pair.id, keep: review.item("Decline C").id });
    expect(review.item("Refer A").state).toBe("left-out");
    expect(review.item("Refer B").state).toBe("decision");
    const other = open(TEXT, REPLIES);
    other.act({ do: "insurer", id: other.item("Refer A").id, insurerId: 5 });
    expect(other.now().items.map(({ rule: own }) => own?.insurerId)).toEqual([5, 0]);
  });
});

describe("the signs of a rule", () => {
  it("name the table when the rule works for each row", () => {
    const review = open(listSpec("Refer a roof", "Refer no vet"), { "- Refer a": [refer("Refer a roof", "", { anyOf: [[test("Kennels_Roof", "is", "Thatch")]] })], "- Refer no": [refer("Refer no vet", "VetYN")] });
    expect(review.now().items.map(({ rowsOf }) => rowsOf)).toEqual([[{ name: "Kennels", text: "The Kennels" }], []]);
  });

  it("give the items of one text the same mark, also when each one has its own reason", () => {
    const own = ["VetYN", "FenceYN"].map((name) => refer("Refer any No", name, { reason: name }));
    const review = open(listSpec("Refer any No", "Refer no truth"), { "- Refer any": own, "- Refer no": [refer("Refer no truth", "TruthYN")] });
    const [one, two, other] = review.now().items.map(({ textId }) => textId);
    expect(one).toBe(two);
    expect(one).not.toBeNull();
    expect(other).toBeNull();
  });
});

describe("the insurer", () => {
  it("is any insurer until the person changes it, for each source of the item", () => {
    const review = open(listSpec("Refer A", "Refer B"), { "- Refer A": [refer("Refer A", "VetYN")], "- Refer B": [refer("Refer B", "VetYN")] });
    expect(review.item("Refer A").rule!.insurerId).toBe(0);
    review.act({ do: "insurer", id: review.item("Refer A").id, insurerId: 7 });
    expect(review.now().items).toMatchObject([{ rule: { insurerId: 7 }, sources: [{}, {}] }]);
    expect(review.now().accepted.rules[0]).toMatchObject({ insurerId: 7 });
  });

  it("compares again, and a pair with another insurer is a new question", () => {
    const review = open(listSpec("Refer A", "Decline A"), { "- Refer A": [refer("Refer A", "VetYN")], "- Decline A": [decline("Decline A", "VetYN")] });
    review.act({ do: "pair", pairId: review.now().pairs[0]!.id, keep: "both" });
    review.act({ do: "insurer", id: review.item("Refer A").id, insurerId: 7 });
    expect(review.now().pairs).toMatchObject([{ chosen: null, isOpen: true }]);
    review.act({ do: "insurer", id: review.item("Decline A").id, insurerId: 8 });
    expect(review.now().pairs).toEqual([]);
  });
});

describe("a choice of the person", () => {
  const TEXT = listSpec("Refer no vet", "Decline no fence");
  const VET = refer("Refer no vet", "VetYN");
  const REPLIES = { "- Refer": [VET], "- Decline": [decline("Decline no fence", "FenceYN")] };
  const changed = (next: GivenResult[]) => {
    const review = open(TEXT, { ...REPLIES, "- Refer": [{ ...VET, untested: "An agreement" }] });
    leaveOut(review, "Refer no vet");
    leaveOut(review, "Decline no fence");
    review.again([review.unitId("- Refer")], { ...REPLIES, "- Refer": next });
    return review;
  };

  it("stays when the result comes back the same, and when another unit changes", () => {
    expect(states(changed([{ ...VET, untested: "An agreement" }]))).toEqual(["left-out", "left-out"]);
  });

  it("does not move to another result. The person decides again", () => {
    const review = changed([VET]);
    expect(review.item("Refer no vet")).toMatchObject({ state: "decision", open: ["changed"] });
    expect(review.item("Decline no fence").state).toBe("left-out");
    accept(review, "Refer no vet");
    expect(review.item("Refer no vet").state).toBe("built");
  });

  it("does not settle the question with a new insurer", () => {
    const review = changed([VET]);
    review.act({ do: "insurer", id: review.item("Refer no vet").id, insurerId: 7 });
    expect(review.item("Refer no vet").open).toEqual(["changed"]);
  });

  it("asks again when a change of the set gives the accepted result a fault, and comes back with the set", () => {
    const review = open(TEXT, REPLIES);
    accept(review, "Refer no vet");
    const set = reviewSet();
    review.use({ ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.filter(({ formName }) => formName !== "VetYN") })) });
    expect(review.item("Refer no vet")).toMatchObject({ kind: "fault", state: "decision", open: ["changed"] });
    review.use(set);
    expect(review.item("Refer no vet")).toMatchObject({ kind: "rule", state: "built", choice: { isAccepted: true } });
  });

  it("asks again when the kept side of a pair changes, about both sides", () => {
    const review = open(listSpec("Refer no vet", "Decline no vet"), { "- Refer": [VET], "- Decline": [decline("Decline no vet", "VetYN", { untested: "An agreement" })] });
    review.act({ do: "pair", pairId: review.now().pairs[0]!.id, keep: review.item("Decline no vet").id });
    review.again([review.unitId("- Decline")], { "- Decline": [decline("Decline no vet", "FenceYN")] });
    expect(review.now().pairs).toEqual([]);
    expect(review.now().items.map(({ open: decisions }) => decisions)).toEqual([["changed"], ["changed"]]);
  });

  it("does not hide the source that joins the item later", () => {
    const review = open(TEXT, { ...REPLIES, "- Decline": [refer("Decline no fence", "FenceYN", { untested: "An agreement" })] });
    leaveOut(review, "Refer no vet");
    review.again([review.unitId("- Decline")], { "- Decline": [refer("Decline no fence", "VetYN")] });
    expect(review.now().items).toMatchObject([{ state: "decision", open: ["changed"], sources: [{}, {}] }]);
  });
});

describe("choices that do not agree", () => {
  const NO_LEVEL = { authorityLevel: null };
  const keep = (review: Opened, words: string, index = 0) => review.act({ do: "pair", pairId: review.now().pairs[index]!.id, keep: review.item(words).id });
  const divideAndLeaveOut = (review: Opened, words: string, other: string) => {
    review.act({ do: "divide", id: review.item(words).id });
    leaveOut(review, words);
    review.act({ do: "join", id: review.item(other).id });
  };

  it("stay open after a level, also when a join made them", () => {
    const review = open(listSpec("Refer A", "Refer B"), { "- Refer A": [refer("Refer A", "VetYN", NO_LEVEL)], "- Refer B": [refer("Refer B", "VetYN", NO_LEVEL)] });
    divideAndLeaveOut(review, "Refer A", "Refer B");
    expect(review.item("Refer A").open).toEqual(["changed", "level"]);
    review.act({ do: "level", ids: [review.item("Refer A").id], level: 4 });
    expect(review.item("Refer A").open).toEqual(["changed"]);
    review.act({ do: "set-back", id: review.item("Refer A").id });
    expect(review.item("Refer A").open).toContain("changed");
    accept(review, "Refer A");
    expect(review.item("Refer A")).toMatchObject({ state: "built", rule: { result: { authorityLevel: 4 } } });
  });

  it("stay open after one level for all, when a new call made them", () => {
    const review = open(listSpec("Refer A", "Refer B"), { "- Refer A": [refer("Refer A", "VetYN", NO_LEVEL)], "- Refer B": [refer("Refer B", "FenceYN", { ...NO_LEVEL, untested: "An agreement" })] });
    leaveOut(review, "Refer A");
    review.again([review.unitId("- Refer B")], { "- Refer B": [refer("Refer B", "VetYN", NO_LEVEL)] });
    review.act({ do: "level", ids: review.now().items.map(({ id }) => id), level: 4 });
    expect(review.now().items).toMatchObject([{ state: "decision", open: ["changed"] }]);
    leaveOut(review, "Refer A");
    expect(states(review)).toEqual(["left-out"]);
  });

  it("stay open when the person sets back the other side of a pair", () => {
    const review = open(listSpec("Refer A", "Refer B", "Decline K"), { "- Refer A": [refer("Refer A", "VetYN")], "- Refer B": [refer("Refer B", "VetYN")], "- Decline": [decline("Decline K", "VetYN")] });
    divideAndLeaveOut(review, "Refer A", "Refer B");
    review.act({ do: "set-back", id: review.item("Decline K").id });
    leaveOut(review, "Decline K");
    expect(review.item("Refer A")).toMatchObject({ state: "decision", open: ["changed"] });
  });

  it.each([["before", ["Aa rule", "Bb rule"]], ["after", ["Bb rule", "Aa rule"]]])("stay open when a new source joins %s the side that lost", (_name, order) => {
    const review = open(listSpec(...order, "Kk rule"), {
      "- Aa": [refer("Aa rule", "FenceYN", { untested: "An agreement" })],
      "- Bb": [refer("Bb rule", "VetYN")],
      "- Kk": [decline("Kk rule", "VetYN", { untested: "An agreement" })],
    });
    keep(review, "Kk rule");
    review.again([review.unitId("- Kk")], { "- Kk": [decline("Kk rule", "TruthYN")] });
    expect(review.item("Bb rule").open).toEqual(["changed"]);
    review.again([review.unitId("- Aa")], { "- Aa": [refer("Aa rule", "VetYN")] });
    expect(review.item("Bb rule")).toMatchObject({ state: "decision", open: ["changed"], sources: [{}, {}] });
  });

  it("ask again when an old choice for a pair comes back after an accept", () => {
    const set = reviewSet();
    const noDogs = { ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.filter(({ formName }) => formName !== "Dogs") })) };
    const two = { anyOf: [[test("VetYN", "is", "Yes")], [test("Dogs", "more-than", "5")]] };
    const review = open(listSpec("Ll rule", "Kk rule"), { "- Ll": [refer("Ll rule", "VetYN")], "- Kk": [decline("Kk rule", "", two)] }, { set });
    keep(review, "Kk rule");
    review.use(noDogs);
    expect(review.item("Ll rule").open).toEqual(["changed"]);
    accept(review, "Ll rule");
    expect(review.item("Ll rule").state).toBe("built");
    review.use(set);
    expect(review.item("Ll rule")).toMatchObject({ state: "decision", open: ["pair"] });
  });

  it("ask about a part that lost a pair, when the person accepts the other part", () => {
    const review = open(listSpec("Refer A", "Refer B", "Decline K"), { "- Refer A": [refer("Refer A", "VetYN")], "- Refer B": [refer("Refer B", "VetYN")], "- Decline": [decline("Decline K", "VetYN")] });
    keep(review, "Decline K");
    review.act({ do: "divide", id: review.item("Refer A").id });
    accept(review, "Refer A");
    leaveOut(review, "Decline K");
    expect(review.item("Refer A").state).toBe("built");
    expect(review.item("Refer B")).toMatchObject({ state: "decision", open: ["changed"] });
  });

  it("ask about a new result, also after a choice for another pair", () => {
    const review = open(listSpec("Refer A", "Refer B", "Decline K"), { "- Refer A": [refer("Refer A", "VetYN", { untested: "An agreement" })], "- Refer B": [refer("Refer B", "VetYN")], "- Decline": [decline("Decline K", "VetYN")] });
    keep(review, "Refer A");
    review.again([review.unitId("- Refer A")], { "- Refer A": [refer("Refer A", "FenceYN")] });
    expect(review.item("Refer A").open).toEqual(["changed"]);
    keep(review, "Decline K");
    expect(review.item("Refer A").open).toEqual(["changed"]);
  });

  it("ask when the level of the person is not the level of the specification", () => {
    const review = open(listSpec("Refer A", "Refer B"), { "- Refer A": [refer("Refer A", "VetYN", NO_LEVEL)], "- Refer B": [refer("Refer B", "FenceYN", { untested: "An agreement" })] });
    review.act({ do: "level", ids: [review.item("Refer A").id], level: 4 });
    review.again([review.unitId("- Refer B")], { "- Refer B": [refer("Refer B", "VetYN")] });
    expect(review.item("Refer A").open).toEqual(["changed"]);
    accept(review, "Refer A");
    expect(review.item("Refer A")).toMatchObject({ state: "built", rule: { result: { authorityLevel: 9 } } });
  });
});

// The results of a unit can change and then come back. The last choice of the person for the unit counts, and not the oldest one.
describe("a result that comes back after a newer choice", () => {
  const TEXT = listSpec("Aa rule");
  const VET = { "- Aa": [refer("Aa rule", "VetYN", { untested: "An agreement" })] };
  const FENCE = { "- Aa": [refer("Aa rule", "FenceYN", { untested: "An agreement" })] };
  const again = (review: Opened, next: Replies) => review.again([review.unitId("- Aa")], next);

  it("asks when the person left out its fault", () => {
    const review = open(TEXT, VET);
    accept(review, "Aa rule");
    review.use(setWithout("VetYN"));
    expect(review.item("Aa rule")).toMatchObject({ kind: "fault", open: ["changed"] });
    leaveOut(review, "Aa rule");
    review.use(reviewSet());
    expect(review.item("Aa rule")).toMatchObject({ kind: "rule", state: "decision" });
    expect(review.item("Aa rule").open).toContain("changed");
    expect(review.now().accepted.rules).toEqual([]);
    accept(review, "Aa rule");
    expect(review.item("Aa rule")).toMatchObject({ state: "built", open: [] });
  });

  it("asks when the person left out the result that took its place", () => {
    const review = open(TEXT, VET);
    accept(review, "Aa rule");
    again(review, FENCE);
    leaveOut(review, "Aa rule");
    again(review, VET);
    expect(review.item("Aa rule").open).toContain("changed");
    // A new insurer is not a decision about the rule.
    review.act({ do: "insurer", id: review.item("Aa rule").id, insurerId: 7 });
    expect(review.item("Aa rule").open).toContain("changed");
    accept(review, "Aa rule");
    expect(review.item("Aa rule").state).toBe("built");
  });

  it("asks when the person accepted the result that took the place of a left-out one", () => {
    const review = open(TEXT, VET);
    leaveOut(review, "Aa rule");
    again(review, FENCE);
    accept(review, "Aa rule");
    again(review, VET);
    expect(review.item("Aa rule").open).toContain("changed");
    leaveOut(review, "Aa rule");
    expect(review.item("Aa rule")).toMatchObject({ state: "left-out", open: [] });
  });

  it("stays left out when the person left out both results", () => {
    const review = open(TEXT, VET);
    leaveOut(review, "Aa rule");
    again(review, FENCE);
    leaveOut(review, "Aa rule");
    again(review, VET);
    expect(states(review)).toEqual(["left-out"]);
  });

  it("does not ask about a result that was there at the time of the newer choice", () => {
    const review = open(listSpec("Aa rule. Bb rule"), { "- Aa": [refer("Aa rule", "VetYN"), refer("Bb rule", "FenceYN")] });
    accept(review, "Aa rule");
    leaveOut(review, "Bb rule");
    review.use(setWithout("FenceYN"));
    expect(review.item("Aa rule")).toMatchObject({ state: "built", open: [] });
    expect(review.item("Bb rule")).toMatchObject({ kind: "fault", open: ["changed"] });
  });

  it("asks about the kept side of a pair when the person left out its fault", () => {
    const two = { anyOf: [[test("VetYN", "is", "Yes")], [test("Dogs", "more-than", "5")]] };
    const review = open(listSpec("Ll rule", "Kk rule"), { "- Ll": [refer("Ll rule", "VetYN")], "- Kk": [decline("Kk rule", "", two)] });
    review.act({ do: "pair", pairId: review.now().pairs[0]!.id, keep: review.item("Kk rule").id });
    review.use(setWithout("Dogs"));
    leaveOut(review, "Kk rule");
    review.use(reviewSet());
    expect(review.item("Kk rule")).toMatchObject({ state: "decision" });
    expect(review.item("Kk rule").open).toContain("changed");
    expect(review.now().accepted.rules).toEqual([]);
    accept(review, "Kk rule");
    expect([review.item("Kk rule").state, review.item("Ll rule").state]).toEqual(["built", "left-out"]);
  });
});

it("permits a set back only when it changes something", () => {
  const review = open(listSpec("Refer A", "Refer B"), { "- Refer A": [refer("Refer A", "VetYN")], "- Refer B": [refer("Refer B", "VetYN")] });
  review.act({ do: "divide", id: review.item("Refer A").id });
  leaveOut(review, "Refer A");
  expect(review.item("Refer A").can.setBack).toBe(true);
  review.act({ do: "join", id: review.item("Refer B").id });
  expect(review.item("Refer A")).toMatchObject({ open: ["changed"], can: { setBack: false } });
  review.act({ do: "insurer", id: review.item("Refer A").id, insurerId: 7 });
  expect(review.item("Refer A").can.setBack).toBe(true);
  review.act({ do: "set-back", id: review.item("Refer A").id });
  expect(review.item("Refer A")).toMatchObject({ open: ["changed"], rule: { insurerId: 0 }, can: { setBack: false } });
});

describe("a unit that is not complete", () => {
  it("shows a result that code cannot read, also beside a fault", () => {
    const review = open(listSpec("Refer A. Refer B"), { "- Refer": [refer("Refer A", "CatYN"), null as unknown as GivenResult] });
    expect(review.now().units[0]).toMatchObject({ unread: 1, problem: MATCH_FAULT.unreadable });
    expect(review.now().items).toMatchObject([{ kind: "fault", state: "not-built" }, { kind: "unit", state: "decision", open: ["missing"] }]);
  });

  it("lets the person close the question about a fault, and the fault stays not built", () => {
    const review = open(listSpec("Refer no vet"), { "- Refer": [refer("Refer no vet", "VetYN")] });
    accept(review, "Refer no vet");
    const set = reviewSet();
    review.use({ ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.filter(({ formName }) => formName !== "VetYN") })) });
    expect(review.item("Refer no vet")).toMatchObject({ kind: "fault", state: "decision", can: { accept: true } });
    accept(review, "Refer no vet");
    expect(review.item("Refer no vet")).toMatchObject({ state: "not-built", open: [], can: { accept: false, leaveOut: true } });
    expect(review.now().counts).toMatchObject({ notBuilt: 1, leftOut: 0 });
  });

  it("shows a fault as not built, beside the good result of the unit", () => {
    const review = open(listSpec("Refer A. Refer B"), { "- Refer": [refer("Refer A", "VetYN"), refer("Refer B", "CatYN")] });
    expect(review.now().items).toMatchObject([{ kind: "rule", state: "built" }, { kind: "fault", state: "not-built", reason: "fault", can: { accept: false, question: true } }]);
    expect(review.item("Refer B").wrong!.faults[0]).toMatchObject({ kind: "question", question: "CatYN" });
    expect(review.now().counts).toMatchObject({ built: 0, notBuilt: 1, total: 1 });
    leaveOut(review, "Refer B");
    expect(review.now().counts).toMatchObject({ built: 1, notBuilt: 0 });
  });

  it("asks the person to accept a unit with a result that code cannot read", () => {
    const review = open(listSpec("Refer A"), { "- Refer": null });
    expect(review.now().items).toMatchObject([{ kind: "unit", state: "decision", open: ["missing"] }]);
    accept(review, "Refer A");
    expect(review.now().counts).toMatchObject({ leftOut: 1, total: 1 });
  });

  it("blocks the hand over while a unit waits or its call failed, and the person can leave out a failed one", () => {
    const waiting = open(listSpec("Refer A"), {}, { match: (match) => match });
    expect(waiting.now()).toMatchObject({ items: [{ kind: "unit", state: "not-built", reason: "waiting", can: { leaveOut: false } }], open: [{ why: ["waiting"] }], counts: { notBuilt: 1, noRule: 0 } });
    const failed = open(listSpec("Refer A"), {}, { match: (match) => recordMatch(match, "group-1", { failure: { kind: "too-large" } }, reviewSet()) });
    expect(failed.now()).toMatchObject({ items: [{ reason: "failed" }], open: [{ why: ["failed"] }] });
    leaveOut(failed, "Refer A");
    expect(failed.now()).toMatchObject({ open: [], counts: { leftOut: 1 } });
  });
});

describe("the endorsements", () => {
  const TEXT = "## 1. Endorsements\n\n| Ref | Title | Summary |\n| --- | --- | --- |\n| K-01 | Turf | Turf is not covered. |\n| K/2 | Tin | Tin is not covered. |\n\nThey apply to each kennel.\n\n## 2. Limits\n\n- Add k-01 with no alarm\n- K-09 is the clause for cats\n";
  const REPLIES = { "| K-01": [wording("Turf is not covered", "K-01")], "- Add": [adds("Add k-01 with no alarm", "k-01")], "- K-09": [wording("K-09 is the clause", "K-09")] };

  it("are items too: built, refused, unread, and one with no record", () => {
    const review = open(TEXT, REPLIES);
    expect(review.now().items.map(({ kind, state, reason }) => [kind, state, reason])).toEqual([
      ["endorsement", "built", null],
      ["refused", "not-built", "refused"],
      ["unit", "not-built", "unread"],
      ["rule", "built", null],
      ["no-record", "not-built", "no-record"],
    ]);
    // The result of the model for the same endorsement is a second source of the record.
    expect(review.now().items[0]).toMatchObject({ endorsement: { identifier: "K-01", needsWording: true }, sources: [{ quote: null }, { quote: {} }] });
    expect(review.now().items[1]!.refused!.reasons).toHaveLength(1);
    expect(review.now().accepted.endorsements.map(({ identifier }) => identifier)).toEqual(["K-01"]);
    expect(review.now().counts).toEqual({ built: 2, needsDecision: 0, leftOut: 0, notBuilt: 3, noRule: 0, total: 5 });
  });

  it("give a trigger the identifier of the record, and the trigger asks when the record is not there", () => {
    const review = open(TEXT, REPLIES);
    expect(review.now().accepted.rules[0]!.result.endorsement).toBe("K-01");
    leaveOut(review, "Turf");
    expect(review.item("Add k-01")).toMatchObject({ state: "decision", open: ["record"] });
    leaveOut(review, "Add k-01");
    expect(review.now().open).toEqual([]);
  });
});

// The open criterion of Task 11: each trigger that says "accepted" or "restricted" asks the person or shows as a default.
describe("a trigger that depends on an underwriter", () => {
  const LIBRARY = "\n## 2. Endorsements\n\n| Ref | Title | Wording |\n| --- | --- | --- |\n| K-01 | Turf | Turf is not covered. |\n";
  it.each<[string, UntestedKind[], object]>([
    ["shows an acceptance as a default", ["acceptance"], { state: "built", isDefault: true, open: [] }],
    ["asks about a decision", ["underwriter-decision"], { state: "decision", isDefault: false, open: ["untested"] }],
    ["asks about a remark", ["remark"], { state: "decision", isDefault: false, open: ["untested"] }],
    ["asks when the model gave no kind", [], { state: "decision", isDefault: false, open: ["untested"] }],
  ])("%s", (_name, untestedKinds, expected) => {
    const review = open(`${listSpec("Add K-01 when accepted")}${LIBRARY}`, { "- Add": [adds("Add K-01 when accepted", "K-01", { untested: "The underwriter accepted it", untestedKinds })] });
    expect(review.item("when accepted")).toMatchObject(expected);
  });
});

describe("a warning", () => {
  const warns = (quote: string, name: string, more: Partial<GivenResult> = {}) => refer(quote, name, { kind: "warning", authorityLevel: null, reason: `Please confirm the ${name} is right.`, ...more });
  const ONE = listSpec("Warn with no alarm");

  it("is built as a question, in words and with its answer", () => {
    const { items, accepted, counts } = open(ONE, { "- Warn": [warns("Warn with no alarm", "AlarmYN")] }).now();
    expect(items).toMatchObject([{ kind: "warning", state: "built", reason: null, open: [], warning: { answer: "confirm", reason: null, added: [{ table: null, controlType: "CheckBox" }] }, can: { answer: true, insurer: false } }]);
    expect(wordsOf(items[0]!)).toEqual(["Shows a warning when the answer to “The AlarmYN” is Yes"]);
    expect(accepted).toMatchObject({ rules: [], warnings: [{ id: items[0]!.id, answer: "confirm" }] });
    expect(counts).toMatchObject({ built: 1, notBuilt: 0 });
  });

  it("gets the answer that the person chose, and set back gives the first one again", () => {
    const review = open(ONE, { "- Warn": [warns("Warn with no alarm", "AlarmYN")] });
    const { id } = review.item("Warn");
    review.act({ do: "answer", id, answer: "details" });
    expect(review.now().accepted.warnings).toMatchObject([{ answer: "details" }]);
    expect(review.item("Warn")).toMatchObject({ state: "built", warning: { answer: "details" }, can: { setBack: true } });
    review.act({ do: "set-back", id });
    expect(review.now().accepted.warnings).toMatchObject([{ answer: "confirm" }]);
  });

  it("goes away with a leave-out, and comes back with an accept", () => {
    const review = open(ONE, { "- Warn": [warns("Warn with no alarm", "AlarmYN")] });
    leaveOut(review, "Warn");
    expect(review.now()).toMatchObject({ accepted: { warnings: [] }, items: [{ state: "left-out" }] });
    accept(review, "Warn");
    expect(review.now().accepted.warnings).toHaveLength(1);
  });

  it("needs a decision for an untested text, and an accept cannot build one with no condition", () => {
    const review = open(listSpec("Warn one", "Warn two"), { "- Warn one": [warns("Warn one", "AlarmYN", { untested: "A detail" })], "- Warn two": [warns("Warn two", "VetYN", { anyOf: [], untested: "All of it" })] });
    expect(review.now().items).toMatchObject([{ state: "decision", open: ["untested"], can: { accept: true, question: true } }, { state: "decision", open: ["untested"], can: { accept: false, question: true } }]);
    expect(review.now().accepted.warnings).toEqual([]);
    accept(review, "Warn one");
    accept(review, "Warn two");
    expect(states(review)).toEqual(["built", "decision"]);
    expect(review.now().accepted.warnings).toHaveLength(1);
  });

  it("asks, with a plain reason, when its question has no place, and the person can leave it out", () => {
    const count = { ...test("Kennels", "more-than", "2"), measure: "row-count" as const };
    const review = open(ONE, { "- Warn": [warns("Warn with no alarm", "AlarmYN", { anyOf: [[count]] })] });
    const { items, accepted } = review.now();
    expect(items).toMatchObject([{ state: "decision", reason: null, open: ["place"], warning: { reason: WARNING_REASON.count("The Kennels"), added: [] }, can: { accept: false, leaveOut: true, answer: false } }]);
    expect(accepted.warnings).toEqual([]);
    leaveOut(review, "Warn");
    expect(review.now()).toMatchObject({ open: [], items: [{ state: "left-out" }] });
  });

  // The two warnings want the last free name. Each one fits alone.
  it("marks two warnings whose questions do not fit in the build together, and one that goes out settles both", () => {
    const text = { reason: "Please confirm the bell is on." };
    const replies = { "- Warn one": [warns("Warn one", "AlarmYN", text)], "- Warn two": [warns("Warn two", "VetYN", text)] };
    const spec = listSpec("Warn one", "Warn two");
    const [first] = open(spec, replies).now().items[0]!.warning!.added;
    const base = reviewSet();
    const used = Array.from({ length: 99 }, (_, index) => ({ ...base.questionPages[0]!.questions[0]!, formName: `${first!.name}${index + 2}`, text: `Old question ${index}` }));
    const set = { ...base, questionPages: base.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, ...used] } : page)) };
    const review = open(spec, replies, { set });
    expect(review.now()).toMatchObject({ items: [{ state: "decision", open: ["together"], can: { accept: false, leaveOut: true }, warning: { notWith: [text.reason] } }, { state: "decision", open: ["together"], warning: { notWith: [text.reason] } }], accepted: { warnings: [] } });
    leaveOut(review, "Warn one");
    expect(states(review)).toEqual(["left-out", "built"]);
    expect(review.now().open).toEqual([]);
  });

  it("asks about one trigger with two texts, and the person keeps one or both", () => {
    const review = open(listSpec("Warn one", "Warn two"), { "- Warn one": [warns("Warn one", "AlarmYN")], "- Warn two": [warns("Warn two", "AlarmYN", { reason: "Please confirm the bell is on." })] });
    const [pair] = review.now().pairs;
    expect(pair).toMatchObject({ kind: "maybe-same", isOpen: true });
    expect(review.now().accepted.warnings).toEqual([]);
    review.act({ do: "pair", pairId: pair!.id, keep: review.item("Warn two").id });
    expect(review.now().accepted.warnings.map(({ result }) => result.reason)).toEqual(["Please confirm the bell is on."]);
    review.act({ do: "pair", pairId: pair!.id, keep: "both" });
    expect(review.now().accepted.warnings).toHaveLength(2);
  });

  it("keeps the answer when another unit gives the same warning, and asks when the answers do not agree", () => {
    const same = { reason: "Please confirm the bell is on." };
    const review = open(listSpec("Warn one", "Warn two"), { "- Warn one": [warns("Warn one", "AlarmYN", same)], "- Warn two": [warns("Warn two", "AlarmYN", same)] });
    const whole = review.now().items[0]!;
    const only = (index: number) => ({ ...whole, sources: [whole.sources[index]!] });
    review.act({ do: "answer", id: whole.id, answer: "details" }, [only(0)]);
    expect(review.now().accepted.warnings).toMatchObject([{ answer: "details" }]);
    review.act({ do: "answer", id: whole.id, answer: "confirm" }, [only(1)]);
    expect(review.now()).toMatchObject({ items: [{ state: "decision", open: ["changed"] }], accepted: { warnings: [] } });
    accept(review, "Warn one");
    expect(review.now().accepted.warnings).toMatchObject([{ answer: "confirm" }]);
    review.act({ do: "answer", id: whole.id, answer: "details" });
    expect(review.now().accepted.warnings).toMatchObject([{ answer: "details" }]);
  });
});

describe("the signs", () => {
  it("name the lines that no rule uses", () => {
    const review = open("## 1. Rules\n\nK1 Refer no vet\nK2 Refer no fence\n", { K1: [refer("Refer no vet", "VetYN")] });
    expect(review.now().items[0]!.sources[0]!.openLines).toEqual(["K2 Refer no fence"]);
  });

  it("name the pages of the section that the model read from a picture", () => {
    const text = "## 1. Rules\n\n- Refer A\n\n## 2. More\n\n- Refer B\n";
    const review = open(text, { "- Refer A": [refer("Refer A", "VetYN")], "- Refer B": [refer("Refer B", "FenceYN")] }, { pictures: [{ page: 3, start: text.indexOf("## 2"), end: text.length }] });
    expect(review.now().items.map(({ sources }) => sources[0]!.pages)).toEqual([[], [3]]);
  });

  it("name a hidden question when the rule does not have the condition that shows it", () => {
    const set = reviewSet(show("Dogs", rule("VetYN", "EQUAL", "String", "Yes")));
    const dogs = test("Dogs", "more-than", "5");
    const hidden = (...more: ReturnType<typeof test>[]) => open(listSpec("Refer dogs"), { "- Refer": [refer("Refer dogs", "", { anyOf: [[dogs, ...more]] })] }, { set }).item("dogs").hidden;
    expect(hidden()).toEqual([{ name: "Dogs", text: "The Dogs" }]);
    expect(hidden(test("VetYN", "is", "Yes"))).toEqual([]);
    expect(hidden(test("VetYN", "is", "No"))).toHaveLength(1);
  });

  it("read the other tests of a trigger, and a trigger that hides", () => {
    const hidden = (trigger: Parameters<typeof reviewSet>[0], ...more: ReturnType<typeof test>[]) => open(listSpec("Refer fees"), { "- Refer": [refer("Refer fees", "", { anyOf: [[test("Fee", "more-than", "5"), ...more]] })] }, { set: reviewSet(trigger) }).item("fees").hidden.length;
    const over10 = show("Fee", rule("Dogs", "GREATER_THAN", "Decimal", "10"));
    expect([hidden(over10, test("Dogs", "at-least", "10")), hidden(over10, test("Dogs", "at-least", "11")), hidden(over10, test("Dogs", "is", "12"))]).toEqual([1, 0, 0]);
    const hides = { ...show("Fee", rule("Region", "EQUAL", "String", "East")), action: "Hide" as const };
    expect([hidden(hides), hidden(hides, test("Region", "is", "North")), hidden(hides, test("Region", "is", "East"))]).toEqual([1, 0, 1]);
    // "10.0" and "10" are one number.
    expect(hidden({ ...show("Fee", rule("Dogs", "EQUAL", "Decimal", "10.0")), action: "Hide" as const }, test("Dogs", "is", "10"))).toBe(1);
  });

  it("mark an option that reads as a formula or a date", () => {
    const review = open(listSpec("Refer sizes"), { "- Refer": [refer("Refer sizes", "", { anyOf: [[test("Size", "is", "1-5", "Grade II*", "Semi-detached")]] })] });
    expect(review.item("sizes").formulas).toEqual(["1-5", "Grade II*"]);
    const marked = (...values: string[]) => formulaOptions({ rules: values.map((testValue) => [{ measure: "answer", question: "Size", column: null, operator: "Equal_To", testValue }]) } as unknown as CheckedResult);
    expect(marked("5+", "1/2", "1 May", "Mar 2024", "10")).toEqual(["5+", "1/2", "1 May", "Mar 2024"]);
    expect(marked("1 Mayfair", "Market 4", "Shop / Office", "-3.5", "checked", "")).toEqual([]);
  });
});

describe("the order", () => {
  it("has the decisions first, and stays the same while the person works", () => {
    const review = open(KENNEL_SPEC);
    const first = promoted(new Set(), review.now().items);
    const names = () => inOrder(review.now().items, first).map(({ sources: [one] }) => one!.unit.text.slice(one!.quote!.start, one!.quote!.end));
    const before = names();
    expect(before).toEqual(["Refer over 20", "Refer a thatch roof", "A kennel in the East", "An owner with no licence", "Decline over 50"]);
    review.act({ do: "level", ids: review.now().items.map(({ id }) => id), level: 5 });
    leaveOut(review, "A kennel in the East");
    expect(names()).toEqual(before);
    expect(review.now().open).toEqual([]);
  });

  it("puts a changed result first after a new call", () => {
    const review = open(KENNEL_SPEC, { "- A kennel": [{ ...EAST, untested: "An agreement" }] });
    const first = promoted(new Set(), review.now().items);
    accept(review, "A kennel in the East");
    review.again([review.unitId("- A kennel")], { "- A kennel": [EAST] });
    expect(inOrder(review.now().items, promoted(first, review.now().items))[0]!.open).toEqual(["changed"]);
  });
});

it("gives the accepted items to ruleItems in the order of the specification", () => {
  const review = open(KENNEL_SPEC);
  review.act({ do: "level", ids: review.now().items.map(({ id }) => id), level: 5 });
  leaveOut(review, "An owner with no licence");
  const rules = ruleItems(review.now().accepted.rules, { set: reviewSet(), authorityLevel: 1 }).flatMap((one) => one.rules.map(({ rule: built }) => built));
  expect(rules.map(({ actions: [action] }) => [action!.actionTypeName, action!.parameters.find(({ name }) => name === "AuthLevel")?.value])).toEqual([["Decline", undefined], ["Refer", "5"], ["Decline", undefined], ["Refer", "5"]]);
});

// The hand over has exactly the built items: the rules that remove the endorsements of the triggers, each rule, each record, and the question of each warning. It has
// nothing of an item that is open, left out, or not built, and an open item blocks it (slice 18 Task 9).
function expectInBundle(now: ReturnType<Opened["now"]>) {
  const set = reviewSet();
  const warnings = withWarnings(set, now.accepted.warnings);
  const { set: full, added: { parts, reasons, notes } } = withParts({ set, lookups: [] }, rulesParts({ ...now, toMake: decisionGroups(now, () => []).toMake }));
  expect(full).toEqual(warnings.set);
  expect(notes.some((text) => text.includes("not in the bundle"))).toBe(now.items.some(({ state, open: decisions }) => state === "not-built" && decisions.length === 0));
  const built = now.items.filter(({ state }) => state === "built");
  const ofRule = (item: ReviewItem) => item.kind === "rule";
  const ACTION = { refer: "Refer", decline: "Decline", "endorsement-trigger": "Add" } as Record<string, string>;
  // Each rule with its action, its insurer, its level, and its conditions. The reason can have a reference or a number after it.
  const given = built.filter(ofRule).flatMap(({ rule }) => rule!.result.rules.map((tests) => [ACTION[rule!.result.kind], rule!.insurerId, rule!.result.kind === "refer" ? String(rule!.result.authorityLevel) : rule!.result.kind === "endorsement-trigger" ? rule!.result.endorsement : undefined, tests.map(({ testValue }) => testValue)]));
  const names = (record: { body: unknown }) => record.body as { insurerId: number; identifier: string; conditions: { testValue: string }[]; actions: { parameters: { name: string; value: string }[] }[] };
  // The rules that remove an endorsement are first. They name the endorsements of the triggers, and no other.
  const removed = parts.rules.filter(({ record }) => removedIdentifiers([record]).length > 0);
  expect(parts.rules.slice(0, removed.length)).toEqual(removed);
  expect(new Set(removedIdentifiers(removed.map(({ record }) => record)))).toEqual(new Set(built.filter(ofRule).flatMap(({ rule }) => (rule!.result.kind === "endorsement-trigger" ? [rule!.result.endorsement] : []))));
  const inBundle = parts.rules.slice(removed.length).map(({ record }) => {
    const { insurerId, conditions, actions: [action] } = names(record);
    const level = action!.parameters.find(({ name }) => name === "AuthLevel")?.value;
    const added = action!.parameters.find(({ name }) => name === "EndorsementValue")?.value;
    return [added !== undefined ? "Add" : level === undefined ? "Decline" : "Refer", insurerId, added ?? level, conditions.map(({ testValue }) => testValue)];
  });
  expect(inBundle).toEqual(given);
  expect(parts.endorsements.map((record) => names(record).identifier)).toEqual(built.flatMap(({ endorsement }) => endorsement?.identifier ?? []));
  expect(new Set(warnings.added.map(({ id }) => id))).toEqual(new Set(built.filter(({ warning }) => warning !== undefined).map(({ id }) => id)));
  expect(reasons.length > 0).toBe(now.items.some(({ open: decisions }) => decisions.length > 0));
}

// A small generator with a seed, so that a failure comes back.
function randomOf(seed: number) {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  return { next, pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]! };
}

describe("the counts", () => {
  const TEXT = `${listSpec("A rule", "B rule", "C rule", "D rule", "E rule", "F rule")}\n## 2. Endorsements\n\n| Ref | Title | Wording |\n| --- | --- | --- |\n| K-01 | Turf | Turf is not covered. |\n| K/2 | Tin | Tin is not covered. |\n`;
  const starts = ["A", "B", "C", "D", "E", "F"];
  const pool = (name: string): GivenResult[] => [
    refer(name, "VetYN"),
    refer(name, "VetYN", { authorityLevel: null }),
    refer(name, "VetYN", { authorityLevel: 3, untested: "An agreement" }),
    decline(name, "VetYN"),
    decline(name, "FenceYN", { untested: "The country", anyOf: [] }),
    refer(name, "FenceYN", { anyOf: [[test("Dogs", "more-than", "5")]] }),
    refer(name, "FenceYN", { anyOf: [[test("Dogs", "at-least", "6")]] }),
    refer(name, "CatYN"),
    refer(name, "VetYN", { kind: "warning", authorityLevel: null }),
    adds(name, "K-01"),
    wording(name, "K-01"),
  ];

  // Few questions, so that the rules are often the same or in conflict.
  const close = (name: string): GivenResult[] => [null, "An agreement"].flatMap((untested) => [
    refer(name, "VetYN", { untested }),
    refer(name, "VetYN", { untested, authorityLevel: null }),
    decline(name, "VetYN", { untested }),
    refer(name, "FenceYN", { untested }),
  ]);
  // Rules inside each other.
  const inside = (name: string): GivenResult[] => [["VetYN"], ["FenceYN"], ["VetYN", "FenceYN"], ["VetYN", "LicenceYN"], ["VetYN", "FenceYN", "LicenceYN"]].flatMap((questions) =>
    [refer, decline].map((make) => make(name, "VetYN", { anyOf: [questions.map((one) => test(one, "is", "Yes"))], authorityLevel: make === refer && questions.length === 1 ? 4 : null })),
  ).flatMap((one) => [one, { ...one, untested: `Another option of ${name}`, untestedKinds: ["other-option" as const] }],
  );
  // Rules that make groups.
  const grouped = (name: string): GivenResult[] => [
    ...(["exception", "missing-fact", "acceptance", "underwriter-decision", "process", "remark", "doubt", "other-option"] as UntestedKind[]).flatMap((kind) => [
      refer(name, "VetYN", { untested: kind, untestedKinds: [kind], authorityLevel: null }),
      adds(name, "K-01", { untested: kind, untestedKinds: [kind] }),
      decline(name, "FenceYN", { untested: kind, untestedKinds: [kind], anyOf: [] }),
    ]),
    ...[["5", "9"], ["5"]].flatMap(([low, high]) => refer(name, "VetYN", { anyOf: [[test("Dogs", "more-than", low!), ...(high === undefined ? [] : [test("Dogs", "at-most", high)])]], authorityLevel: null })),
  ];
  // Rules with a question that only the person can answer: a number that the model did not give, and a trigger that names no endorsement.
  // Two rules can be the same with and without the question.
  const asks = (name: string): GivenResult[] => [
    refer(name, "Dogs", { quote: `${name} over 5 dogs`, anyOf: [[test("Dogs", "more-than")]] }),
    refer(name, "Dogs", { quote: `${name} over 5 dogs`, anyOf: [[test("Dogs", "more-than")]], untested: "An agreement", untestedKinds: ["exception"] }),
    refer(name, "Dogs", { anyOf: [[test("Dogs", "more-than", "5")]] }),
    decline(name, "Dogs", { quote: `${name} over 5 dogs`, anyOf: [[test("Dogs", "more-than")]] }),
    ...[null, null, "K-01", "K-02"].flatMap((endorsement) => ["AlarmYN", "VetYN"].map((question) => given(name, { kind: "endorsement-trigger", anyOf: [[test(question, "is", "No")]], reason: null, authorityLevel: null, endorsement }))),
    adds(name, "", { endorsement: null, untested: "An agreement", untestedKinds: ["exception"] }),
    adds(name, "", { endorsement: null, untested: "It has no name.", untestedKinds: ["remark"] }),
  ];
  // Texts that give no action, and other texts about the same answers. So a choice of the action can make two rules the same, or a pair.
  const actions = (name: string): GivenResult[] => ["VetYN", "FenceYN"].flatMap((question) => [
    ...([["doubt"], ["doubt", "missing-fact"], ["doubt", "exception"]] as UntestedKind[][]).map((untestedKinds) => refer(name, question, { untested: untestedKinds.join(), untestedKinds, authorityLevel: null })),
    refer(name, question),
    decline(name, question),
    decline(name, question, { untested: "An agreement", untestedKinds: ["exception"] }),
  ]);
  const ASKS = `${listSpec(...starts.map((name) => `${name} rule over 5 dogs`))}\n## 2. Endorsements\n\n| Ref | Title | Wording |\n| --- | --- | --- |\n| K-01 | Turf | Turf is not covered. |\n| K-02 | Tin | Tin is not covered. |\n`;
  const seeds = (pick: string, length: number) => Array.from({ length }, (_, index) => [pick, index + 1] as const);

  // The action "only" leaves out rules for one that stays. The model of the test names the texts, because a new reading can change a rule.
  it.each([...seeds("close", 60), ...seeds("actions", 60)])("no rule is out because of a rule that is not built and not open, after each random action, with %s results and seed %i", (kind, seed) => {
    const { next, pick } = randomOf(seed + 1000);
    const [names, results] = [starts.slice(0, 4), kind === "close" ? close : actions];
    // One result in five calls is missing, so a rule can go away.
    const replies = (gap = 0.2): Replies => Object.fromEntries(names.map((name) => [`- ${name}`, next() < gap ? [] : [pick(results(`${name} rule`))]]));
    const review = open(listSpec("A rule", "B rule", "C rule", "D rule"), replies(0));
    // By the text of the rule that is out: the texts of the rule that stays.
    const outFor = new Map<string, string[]>();
    const textsOf = (item: ReviewItem) => item.sources.filter(({ decides }) => decides).map(({ unitId }) => unitId);
    for (let step = 0; step < 25; step += 1) {
      const { items, pairs } = review.now();
      if (items.length === 0) break;
      const item = pick(items);
      const action = pick(["only", "only", "only", "accept", "leave-out", "set-back", "pair", "action", "again", "again"]);
      const forget = (texts: readonly string[]) => texts.forEach((text) => outFor.delete(text));
      if (action === "only") {
        const others = items.filter((one) => one !== item && next() < 0.5);
        const goes = item.can.accept ? others.filter(({ can }) => can.leaveOut) : [];
        review.act({ do: "only", id: item.id, others: others.map(({ id }) => id) });
        if (item.can.accept) forget(textsOf(item));
        for (const text of goes.flatMap(textsOf)) outFor.set(text, textsOf(item));
      } else if (action === "again") {
        const { id } = pick(review.now().units).unit;
        review.again([id], replies());
        forget([id]);
      } else if (action === "pair") {
        const pair = pairs.length === 0 ? undefined : pick(pairs);
        if (pair === undefined) continue;
        review.act({ do: "pair", pairId: pair.id, keep: pick([...pair.itemIds, "both"]) });
        forget(items.filter(({ id }) => pair.itemIds.includes(id)).flatMap(textsOf));
      } else {
        review.act(action === "action" ? { do: "action", ids: [item.id], action: pick(["refer", "decline"] as const) } : action === "set-back" ? { do: "set-back", id: item.id } : { do: action as "accept" | "leave-out", ids: [item.id] });
        forget(textsOf(item));
      }
      const after = review.now();
      const isThere = (text: string) => after.items.some((one) => (one.state === "built" || one.state === "decision") && textsOf(one).includes(text));
      const lostPair = (id: string) => after.pairs.some(({ itemIds, chosen }) => itemIds.includes(id) && chosen !== null && chosen !== "both" && chosen !== id);
      const wrong = after.items.filter((one) => one.state === "left-out" && !lostPair(one.id) && textsOf(one).every((text) => outFor.has(text) && !outFor.get(text)!.some(isThere)));
      expect(wrong.map(({ id }) => id), `out for a rule that is gone after ${action} in step ${step}`).toEqual([]);
    }
  });

  it.each([...seeds("all", 30), ...seeds("close", 100), ...seeds("inside", 100), ...seeds("grouped", 100), ...seeds("asks", 20), ...seeds("actions", 100)])("add up to the units, and no choice goes away, after each random action, with %s results and seed %i", (kind, seed) => {
    const { next, pick } = randomOf(seed);
    const isClose = kind === "close" || kind === "inside" || kind === "actions";
    const [results, names, text] = isClose ? [kind === "close" ? close : kind === "actions" ? actions : inside, starts.slice(0, 4), listSpec("A rule", "B rule", "C rule", "D rule")] : kind === "asks" ? [asks, starts, ASKS] : [kind === "all" ? pool : grouped, starts, TEXT];
    const replies = (): Replies => Object.fromEntries(names.map((name) => [`- ${name}`, !isClose && next() < 0.1 ? null : Array.from({ length: isClose ? 1 : Math.floor(next() * 4) }, () => pick(results(`${name} rule`)))]));
    const review = open(text, replies());
    const total = review.now().units.length;
    const check = () => {
      const { items, noRule, counts, open: blocks, accepted, units } = review.now();
      expect(sum(counts)).toBe(total);
      expect(counts.total).toBe(total);
      // Each unit is in an item or in the closed list, and never in both.
      const inItems = new Set(items.flatMap(({ unitIds }) => unitIds));
      expect(inItems.size + noRule.length).toBe(total);
      expect(noRule.every(({ unit }) => !inItems.has(unit.id))).toBe(true);
      // The count of a unit is the first state of this list that one of its items has.
      const stateOf = (id: string) => ["decision", "not-built", "built", "left-out"].find((state) => items.some((item) => item.unitIds.includes(id) && item.state === state)) ?? "not-built";
      const count = (state: string) => units.filter(({ unit }) => stateOf(unit.id) === state).length;
      expect(counts).toMatchObject({ built: count("built"), needsDecision: count("decision"), leftOut: count("left-out"), notBuilt: count("not-built") });
      for (const { state, open: decisions } of items) if (state !== "not-built") expect(decisions.length > 0).toBe(state === "decision");
      expect(blocks.map(({ itemId }) => itemId)).toEqual(items.filter(({ open: decisions }) => decisions.length > 0).map(({ id }) => id));
      expect(accepted.rules.length + accepted.endorsements.length + accepted.warnings.length).toBe(items.filter(({ state }) => state === "built").length);
      expectInBundle(review.now());
      expect(new Set(items.map(({ id }) => id)).size).toBe(items.length);
      // Each item that is out has a choice of the person: its own, or a pair whose kept side is not out.
      const isOut = (id: string) => items.find((item) => item.id === id)!.state === "left-out";
      for (const { id, choice } of items.filter(({ state }) => state === "left-out")) {
        const isLost = review.now().pairs.some(({ itemIds, chosen }) => itemIds.includes(id) && chosen !== null && chosen !== "both" && chosen !== id && !isOut(chosen));
        expect(choice.isLeftOut === true || choice.isAccepted === true || isLost).toBe(true);
      }
    };
    const groupsNow = () => decisionGroups(review.now(), ({ sources }) => sources.flatMap(({ unit }) => (/^- [ABC]/.test(unit.text) ? ["one"] : [])));
    const checkGroups = () => {
      const { groups, singles, pairs, toMake } = groupsNow();
      expect(toMake).toBe(groups.filter((one) => one.isOpen).length + singles.length + pairs.length);
      // Each open question is in the count.
      const asks = review.now().items.filter(({ open: reasons }) => reasons.some((one) => one !== "waiting" && one !== "failed"));
      const pairItems = review.now().pairs.filter(({ id }) => pairs.includes(id)).flatMap(({ itemIds }) => itemIds);
      const counted = new Set([...groups.flatMap(({ members }) => members.filter((one) => one.isOpen).flatMap(({ itemIds }) => itemIds)), ...singles.map(({ itemId }) => itemId), ...pairItems]);
      expect(asks.filter(({ id }) => !counted.has(id)).map(({ id, open: reasons }) => [id, reasons])).toEqual([]);
      expect(toMake > 0).toBe(asks.length > 0);
    };
    check();
    checkGroups();
    // Code alone leaves out nothing.
    expect(states(review)).not.toContain("left-out");
    // A model of its own. out has why each source is out: its own choice, or the id of a pair. asked has the sources of each item with "changed".
    const out = new Map<string, Set<string>>();
    const asked = new Set<string>();
    const why = (key: string) => out.get(key) ?? out.set(key, new Set()).get(key)!;
    const keysOf = (item: ReviewItem | undefined) => (item?.sources ?? []).filter(({ decides }) => decides).map(({ key }) => key);
    // The last decision about each source, in the order of the decisions. there has the sources that the review had at that time.
    let decisions: { key: string; unitId: string; there: Set<string>; isOut: boolean; pairId?: string }[] = [];
    const sourcesIn = (list: readonly ReviewItem[]) => list.flatMap(({ sources }) => sources);
    const record = (item: ReviewItem, before: readonly ReviewItem[], isOut: boolean, pairId?: string) => {
      const there = new Set(sourcesIn(before).map(({ key }) => key));
      // A later decision about a source takes the place of the earlier one.
      decisions = decisions.filter(({ key }) => !keysOf(item).includes(key));
      decisions.push(...item.sources.filter(({ decides }) => decides).map(({ key, unitId }) => ({ key, unitId, there, isOut, pairId })));
    };
    // A change of an item that is not a decision, such as a divide. The person saw the sources that are there now.
    const saw = (keys: readonly string[]) => {
      const there = new Set(sourcesIn(review.now().items).map(({ key }) => key));
      decisions = decisions.map((one) => (keys.includes(one.key) ? { ...one, there } : one));
    };
    // The last decision about the source, or about a result of its unit that came in its place and is not there now.
    const isLastOut = (key: string, unitId: string, present: ReadonlySet<string>) =>
      decisions.filter((one) => one.key === key || (one.unitId === unitId && !one.there.has(key) && !present.has(one.key))).at(-1)?.isOut ?? false;
    // The endorsement that the person chose for a source, and the sources that the person accepted, and thus their number too.
    const named = new Map<string, string>();
    const agreed = new Set<string>();
    const checkAsks = (step: string) => {
      for (const { state, can, open: reasons, sources, rule: own } of review.now().items) {
        const deciding = sources.filter(({ decides }) => decides);
        if (can.endorsement && state !== "left-out" && !reasons.includes("endorsement")) expect(deciding.filter(({ key }) => !named.has(key)).map(({ key }) => key), `an endorsement that nobody chose after ${step}`).toEqual([]);
        if (state !== "built") continue;
        if (can.endorsement) expect(new Set(deciding.map(({ key }) => named.get(key))), `the endorsement after ${step}`).toEqual(new Set([own!.result.endorsement]));
        if (deciding.length > 0 && deciding.every(({ proposed }) => proposed !== null)) expect(deciding.filter(({ key }) => !agreed.has(key)).map(({ key }) => key), `a number that nobody accepted after ${step}`).toEqual([]);
      }
    };
    checkAsks("start");
    const settle = (keys: readonly string[]) => keys.forEach((key) => (out.delete(key), asked.delete(key)));
    const checkChoices = (step: string) => {
      const { items } = review.now();
      const present = new Set(sourcesIn(items).map(({ key }) => key));
      for (const item of items) {
        const keys = keysOf(item);
        // A covered rule is never out with the wider one, and the person made no choice against it.
        const covered = item.sources.filter(({ isCovered }) => isCovered);
        expect(item.state === "left-out" ? covered : covered.filter(({ key }) => why(key).size > 0), `covered after ${step}`).toEqual([]);
        if (item.state === "built") {
          expect(item.sources.filter(({ decides, key, unitId }) => decides && isLastOut(key, unitId, present)).map(({ key }) => key), `the last choice for the unit is out, and built after ${step}`).toEqual([]);
          expect(keys.filter((key) => why(key).size > 0), `left out, and built after ${step}`).toEqual([]);
          expect(keys.filter((key) => asked.has(key)), `"changed" closed after ${step}`).toEqual([]);
        }
        if (item.open.includes("changed")) keys.forEach((key) => asked.add(key));
      }
    };
    checkChoices("start");
    for (let step = 0; step < 25; step += 1) {
      const { items, pairs } = review.now();
      const action = pick([...(kind === "actions" ? ["action", "action", "action", "action", "group", "group"] : []), "accept", "leave-out", "leave-out", "set-back", "level", "insurer", "divide", "join", "pair", "pair", "again", "again", "set", ...(kind === "grouped" ? ["group", "group", "group", "group"] : []), ...(kind === "asks" ? ["endorsement", "endorsement", "endorsement", "number", "number", "group", "set-back"] : [])]);
      // An action that needs a special item gets one, when there is one.
      const able = items.filter(({ can, open: reasons }) => (action === "divide" ? can.divide : action === "join" ? can.join : action === "level" ? can.level : action === "endorsement" ? can.endorsement : action === "action" ? can.action : action === "number" ? reasons.includes("number") : true));
      const item = items.length === 0 ? undefined : pick(able.length > 0 ? able : items);
      const id = item?.id ?? "";
      const pair = pairs.length === 0 ? undefined : pick(pairs);
      const again = (unitId: string) => {
        // The results of this unit are new, so an earlier question about an item with one of them can go away.
        items.filter(({ unitIds }) => unitIds.includes(unitId)).flatMap(keysOf).forEach((key) => asked.delete(key));
        review.again([unitId], replies());
      };
      const run: Record<string, () => unknown> = {
        accept: () => {
          review.act({ do: "accept", ids: [id] });
          if (!item?.can.accept) return;
          settle(keysOf(item));
          keysOf(item).forEach((key) => agreed.add(key));
          record(item, items, false);
        },
        action: () => {
          const before = JSON.stringify(review.now().items);
          const chosen = pick(["refer", "decline"] as const);
          review.act({ do: "action", ids: [id], action: chosen });
          if (!item?.can.action) return expect(JSON.stringify(review.now().items) === before).toBe(true);
          settle(keysOf(item));
          keysOf(item).forEach((key) => agreed.add(key));
          record(item, items, false);
          // Each text of the item is now at a rule with this action.
          const now = review.now().items.filter((one) => keysOf(one).some((key) => keysOf(item).includes(key)));
          expect(now.map(({ rule: own }) => own!.result.kind)).toEqual(now.map(() => chosen));
        },
        number: () => {
          run.accept!();
          // The number needs no other action. The other questions of the item stay.
          if (item?.open.includes("number")) expect(review.now().items.find((one) => one.id === id)?.open ?? []).not.toContain("number");
        },
        endorsement: () => {
          const now = () => JSON.stringify(review.now().items.map((one) => [one.id, one.state, one.open, one.choice]));
          const before = now();
          // An endorsement that is not there, or that the person left out, is no choice.
          const identifier = pick(["K-01", "K-02", "K-99"]);
          review.act({ do: "endorsement", id, identifier });
          if (!item?.can.endorsement || !item.endorsementChoices.includes(identifier)) return expect(now() === before).toBe(true);
          keysOf(item).forEach((key) => named.set(key, identifier));
          saw(keysOf(item));
          expect(review.now().items.find((one) => one.id === id)?.open ?? []).not.toContain("endorsement");
        },
        "leave-out": () => {
          review.act({ do: "leave-out", ids: [id] });
          if (!item?.can.leaveOut) return;
          settle(keysOf(item));
          keysOf(item).forEach((key) => (agreed.delete(key), why(key).add("own")));
          record(item, items, true);
        },
        "set-back": () => {
          review.act({ do: "set-back", id });
          // It opens each pair of the item, also for the other side. With "changed", the choices of the item stay.
          for (const one of pairs.filter(({ itemIds, chosen }) => itemIds.includes(id) && chosen !== null)) {
            for (const reasons of out.values()) reasons.delete(one.id);
            decisions = decisions.filter(({ pairId }) => pairId !== one.id);
          }
          keysOf(item).forEach((key) => named.delete(key));
          if (item === undefined || item.open.includes("changed")) return;
          keysOf(item).forEach((key) => agreed.delete(key));
          settle(keysOf(item));
          decisions = decisions.filter(({ key }) => !keysOf(item).includes(key));
        },
        level: () => {
          review.act({ do: "level", ids: [id], level: 1 + Math.floor(next() * 10) });
          if (item?.can.level) saw(keysOf(item));
        },
        insurer: () => {
          review.act({ do: "insurer", id, insurerId: Math.floor(next() * 3) });
          if (item?.can.insurer) saw(keysOf(item));
        },
        divide: () => {
          review.act({ do: "divide", id, ...(next() < 0.5 ? {} : { sourceId: item?.sources.find(({ isCovered }) => isCovered)?.id }) });
          // The parts can agree with their own choices.
          if (item?.can.divide) keysOf(item).forEach((key) => asked.delete(key));
          if (keysOf(item).length > 1) saw(keysOf(item));
        },
        join: () => {
          review.act({ do: "join", id });
          // The whole item can have its earlier choice again. checkChoices adds the question when the parts do not agree.
          if (item?.can.join) item.parts.forEach((key) => asked.delete(key));
          if (item?.can.join) saw([...item.parts, ...keysOf(item)]);
        },
        pair: () => {
          if (pair === undefined) return;
          const keep = pick([...pair.itemIds, "both"]);
          review.act({ do: "pair", pairId: pair.id, keep });
          for (const side of pair.itemIds) {
            const keys = keysOf(items.find((one) => one.id === side));
            // The kept side can still be out because of another pair.
            const others = pairs.filter(({ id: other, chosen, itemIds }) => other !== pair.id && itemIds.includes(side) && chosen !== null && chosen !== "both" && chosen !== side).map((one) => one.id);
            settle(keys);
            const isLost = keep !== "both" && keep !== side;
            if (isLost) keys.forEach((key) => agreed.delete(key));
            for (const key of keys) for (const reason of [...others, ...(isLost ? [pair.id] : [])]) why(key).add(reason);
            record(items.find((one) => one.id === side)!, items, isLost, pair.id);
          }
        },
        group: () => {
          const { groups } = groupsNow();
          if (groups.length === 0) return;
          const group = pick(groups);
          const choice = pick<GroupChoice>(["leave-out-all", "build-all", "keep-all", { level: 3 }]);
          // The open members. With none, a choice to build does not change a rule that is out, but it can bring back a group that is all out.
          const isOut = ({ itemIds }: (typeof group.members)[number]) => items.some((other) => itemIds.includes(other.id) && other.state === "left-out");
          const [openOnes, inside] = [group.members.filter((member) => member.isOpen), group.members.filter((member) => !isOut(member))];
          const members = openOnes.length > 0 ? openOnes : choice === "leave-out-all" || inside.length === 0 ? group.members : inside;
          expect(group.members.map((member) => member.isOut)).toEqual(group.members.map(isOut));
          review.group((now, before) => decideGroup(before, now, group, choice));
          if (typeof choice !== "string" || !group.choices.includes(choice)) return;
          for (const { id: memberId, itemIds } of members) for (const one of items.filter((other) => itemIds.includes(other.id))) {
            if (choice === "keep-all") {
              const lostTo = pairs.filter((other) => !members.some((member) => member.id === other.id) && other.itemIds.includes(one.id) && other.chosen !== null && other.chosen !== "both" && other.chosen !== one.id);
              settle(keysOf(one));
              for (const key of keysOf(one)) for (const other of lostTo) why(key).add(other.id);
              record(one, items, false, memberId);
            } else if (choice === "build-all" ? one.can.accept : one.can.leaveOut) {
              settle(keysOf(one));
              keysOf(one).forEach((key) => (choice === "build-all" ? agreed.add(key) : agreed.delete(key)));
              if (choice === "leave-out-all") keysOf(one).forEach((key) => why(key).add("own"));
              record(one, items, choice === "leave-out-all");
            }
          }
        },
        again: () => again(pick(review.now().units).unit.id),
        set: () => {
          // A change of the set can change each result, so an earlier question can go away.
          asked.clear();
          review.use(pick([reviewSet(), setWithout("VetYN")]));
        },
      };
      run[action]!();
      check();
      checkGroups();
      checkChoices(`step ${step}, ${action}`);
      checkAsks(`step ${step}, ${action}`);
    }
  });
});
