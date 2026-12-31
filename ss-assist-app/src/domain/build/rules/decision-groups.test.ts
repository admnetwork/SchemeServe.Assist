import { describe, expect, it } from "vitest";
import { test } from "../../../../test/rule-result";
import { adds, decline, listSpec, refer, reviewSet, runMatch, wording, type Replies } from "../../../../test/rules-review";
import { specSections } from "../spec-sections";
import { actsOn, decideGroup, decisionGroups, endorsementsByHand, leftOutDeclines, leftOutRules, unbuiltDeclines, type DecisionGroup, type GroupChoice } from "./decision-groups";
import { specEndorsements } from "./endorsement-record";
import { askUnitsAgain, matchedUnits } from "./match";
import type { GivenResult } from "./match-reply";
import type { UntestedKind } from "./result";
import { buildReview, type ReviewItem } from "./review";
import { decide, NO_CHOICES } from "./review-choice";

// The groups of the decisions of the review (slice 18). One choice answers a group, and each item keeps its own choice. All values are
// synthetic.

const TEXTS = ["A rule", "B rule", "C rule", "D rule"];
const RECORDS = "\n## 2. Endorsements\n\n| Ref | Title | Wording |\n| --- | --- | --- |\n| K-01 | Turf | Turf is not covered. |\n| K-02 | Tin | Tin is not covered. |\n";
const QUESTIONS = ["VetYN", "FenceYN", "TruthYN", "LicenceYN"];
type Fields = Partial<GivenResult>;
type Make = (quote: string, question: string) => GivenResult;
const without = (untested: string, ...untestedKinds: UntestedKind[]): Fields => ({ untested, untestedKinds });
const none: Fields = { anyOf: [] };

// Each text gives one result. links has the suggested questions of a unit by the first letter of its text.
function open(results: Make[], links: Record<string, string[]> = {}) {
  const texts = TEXTS.slice(0, results.length);
  const sections = specSections(`${listSpec(...texts)}${RECORDS}`);
  const set = reviewSet();
  const replies: Replies = { ...Object.fromEntries(texts.map((text, index) => [`- ${text}`, [results[index]!(text, QUESTIONS[index]!)]])), "| K-01": [wording("Turf", "K-01")], "| K-02": [wording("Tin", "K-02")] };
  let match = runMatch(sections, replies, set);
  let choices = NO_CHOICES;
  const review = () => buildReview({ units: matchedUnits(match, set), set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (html) => html }, choices);
  const rules = () => review().items.filter(({ kind }) => kind === "rule");
  const letterOf = ({ sources }: ReviewItem) => sources.map(({ unit }) => unit.text.slice(2, 3)).join("+");
  const now = () => decisionGroups(review(), ({ sources }) => sources.flatMap(({ unit }) => links[unit.text.slice(2, 3)] ?? []));
  const letter = (itemId: string) => letterOf(review().items.find(({ id }) => id === itemId)!);
  return {
    review,
    now,
    rule: () => rules()[0]!,
    group: (kind: DecisionGroup["kind"]) => now().groups.find((one) => one.kind === kind)!,
    // The groups by their letters, with "?" for an open one.
    names: () => now().groups.map(({ kind, members, isOpen }) => `${kind}${isOpen ? "?" : ""}: ${members.map(({ itemIds }) => itemIds.map(letter).join("/")).join(" ")}`),
    states: () => Object.fromEntries(rules().map((item) => [letterOf(item), item.state])),
    choose: (one: DecisionGroup, choice: GroupChoice) => void (choices = decideGroup(choices, review(), one, choice)),
    level: (starts: string, level: number) => void (choices = decide(choices, review(), { do: "level", ids: [rules().find((item) => letterOf(item).startsWith(starts))!.id], level })),
    act: (starts: string, action: "accept" | "leave-out") => void (choices = decide(choices, review(), { do: action, ids: [rules().find((item) => letterOf(item).startsWith(starts))!.id] })),
    action: (starts: string, action: "refer" | "decline") => void (choices = decide(choices, review(), { do: "action", ids: [rules().find((item) => letterOf(item).startsWith(starts))!.id], action })),
    back: (starts: string) => void (choices = decide(choices, review(), { do: "set-back", id: rules().find((item) => letterOf(item).startsWith(starts))!.id })),
    keep: (starts: string) => void (choices = decide(choices, review(), { do: "pair", pairId: review().pairs[0]!.id, keep: rules().find((item) => letterOf(item).startsWith(starts))!.id })),
    insurer: (starts: string, insurerId: number) => void (choices = decide(choices, review(), { do: "insurer", id: rules().find((item) => letterOf(item).startsWith(starts))!.id, insurerId })),
    keepBoth: () => void (choices = decide(choices, review(), { do: "pair", pairId: review().pairs[0]!.id, keep: "both" })),
    acceptAll: () => void (choices = decide(choices, review(), { do: "accept", ids: review().items.map(({ id }) => id) })),
    outAll: () => void (choices = decide(choices, review(), { do: "leave-out", ids: review().items.map(({ id }) => id) })),
    fault: (starts: string) => void (choices = decide(choices, review(), { do: "leave-out", ids: [review().items.find((item) => item.kind === "fault" && letterOf(item).startsWith(starts))!.id] })),
    // A new call gives this result for the text.
    again: (starts: string, result: GivenResult) => {
      const unitIds = review().units.filter(({ unit }) => unit.text.startsWith(`- ${starts}`)).map(({ unit }) => unit.id);
      match = runMatch(sections, { [`- ${starts}`]: [result] }, set, askUnitsAgain(match, [{ unitIds, questions: ["Region"] }]).match);
    },
  };
}

const exception: Make = (quote, question) => decline(quote, question, without(`${quote}: an agreement`, "exception"));

describe("the default of a trigger that only needs an acceptance", () => {
  const accepted: Make = (quote) => adds(quote, "K-01", without("The acceptance", "acceptance"));

  it("is built with no choice, and it says that it is a default", () => {
    const own = open([accepted]);
    expect(own.states()).toEqual({ A: "built" });
    expect(own.rule()).toMatchObject({ isDefault: true, open: [] });
    expect(own.names()).toEqual(["default: A"]);
    expect(own.now().toMake).toBe(0);
  });

  it("changes when the person chooses", () => {
    const own = open([accepted]);
    own.act("A", "leave-out");
    expect(own.states()).toEqual({ A: "left-out" });
    expect(own.rule().isDefault).toBe(false);
    own.choose(own.group("default"), "build-all");
    expect(own.states()).toEqual({ A: "built" });
    expect(own.rule().isDefault).toBe(false);
  });

  it("does not build a new result of a text that the person left out", () => {
    const own = open([(quote) => adds(quote, "K-01", without("A term", "underwriter-decision"))]);
    own.act("A", "leave-out");
    own.again("A", accepted("A rule", ""));
    expect(own.states()).toEqual({ A: "decision" });
    expect(own.rule()).toMatchObject({ isDefault: false, open: ["changed"] });
    expect(own.now()).toMatchObject({ groups: [], singles: [{ why: ["changed"] }], toMake: 1 });
  });

  it("is not for a referral, for a trigger with another decision, or for a trigger with no condition", () => {
    const own = open([(quote, question) => refer(quote, question, without("The acceptance", "acceptance")), (quote) => adds(quote, "K-01", without("A term", "acceptance", "underwriter-decision")), (quote) => adds(quote, "K-02", { ...none, ...without("The acceptance", "acceptance") })]);
    expect(own.states()).toEqual({ A: "decision", B: "decision", C: "decision" });
    expect(own.names()).toEqual(["underwriter-decision?: A B C"]);
  });
});

describe("a remark", () => {
  it("makes no decision on a referral, and the item still has it", () => {
    const own = open([(quote, question) => refer(quote, question, without("A note", "remark"))]);
    expect(own.states()).toEqual({ A: "built" });
    expect(own.names()).toEqual(["remark-referral: A"]);
    expect(own.now().toMake).toBe(0);
    expect(own.group("remark-referral")).toMatchObject({ choices: ["build-all", "leave-out-all"], members: [{ untested: [{ text: "A note", kinds: ["remark"] }] }] });
    expect(own.rule().sources[0]).toMatchObject({ untested: "A note", untestedKinds: ["remark"] });
  });

  it("asks one time for the declines and the triggers", () => {
    const own = open([(quote, question) => decline(quote, question, without("A note", "remark")), (quote) => adds(quote, "K-01", without("A note", "remark")), (quote, question) => refer(quote, question, without("A note", "remark"))]);
    expect(own.names()).toEqual(["remark?: A B", "remark-referral: C"]);
    expect(own.now().toMake).toBe(1);
    own.choose(own.group("remark"), "build-all");
    expect(own.states()).toEqual({ A: "built", B: "built", C: "built" });
  });

  it("does not hide another reason, or a rule with no condition", () => {
    const own = open([(quote, question) => refer(quote, question, without("A note and an agreement", "remark", "exception")), (quote, question) => refer(quote, question, { ...none, ...without("A note", "remark") }), (quote, question) => refer(quote, question, without("No kind")), (quote, question) => refer(quote, question, without("A doubt", "doubt"))]);
    expect(own.states()).toEqual({ A: "decision", B: "decision", C: "decision", D: "decision" });
    expect(own.names()).toEqual(["no-action?: D", "exception?: A"]);
    expect(own.now().singles.map(({ why }) => why)).toEqual([["untested"], ["untested"]]);
    expect(own.now().toMake).toBe(4);
  });
});

describe("a group", () => {
  it("has one choice for each kind of reason", () => {
    const own = open([exception, (quote, question) => refer(quote, question, without("A part", "other-option", "exception")), (quote, question) => refer(quote, question, { ...none, ...without("A renewal", "process") }), (quote) => adds(quote, "K-01", without("A restriction", "underwriter-decision"))]);
    expect(own.names()).toEqual(["exception?: A", "partly-tested?: B", "underwriter-decision?: D", "process?: C"]);
    expect(own.now().groups.map(({ choices }) => choices)).toEqual([["build-all", "leave-out-all"], ["build-all"], ["leave-out-all"], ["leave-out-all"]]);
    expect(own.group("partly-tested").members[0]!.untested).toEqual([expect.objectContaining({ text: "A part" })]);
    expect(own.now().toMake).toBe(4);
  });

  it("has a text about a step of the policy in one group, also when it misses a fact too", () => {
    const step = (...kinds: UntestedKind[]): Make => (quote, question) => refer(quote, question, { ...none, ...without("A renewal", ...kinds) });
    expect(open([step("process"), step("process", "missing-fact")]).names()).toEqual(["process?: A B"]);
  });

  it("is one choice, and each item keeps its own", () => {
    const own = open([exception, exception, exception]);
    expect(own.now().toMake).toBe(1);
    own.act("B", "leave-out");
    expect(own.names()).toEqual(["exception?: A B C"]);
    expect(actsOn(own.group("exception"), "build-all")).toHaveLength(2);
    own.choose(own.group("exception"), "build-all");
    expect(own.states()).toEqual({ A: "built", B: "left-out", C: "built" });
    expect(own.now().toMake).toBe(0);
    own.act("A", "leave-out");
    expect(own.states()).toEqual({ A: "left-out", B: "left-out", C: "built" });
    // With no open item, a choice changes all of them.
    own.choose(own.group("exception"), "leave-out-all");
    expect(own.states()).toEqual({ A: "left-out", B: "left-out", C: "left-out" });
  });

  it.each<[string, Make]>([
    ["exception", exception],
    ["default", (quote, question) => adds(quote, "K-01", { anyOf: [[test(question, "is", "Yes")]], ...without("The acceptance", "acceptance") })],
  ])("does not build a rule that the person left out when nothing is open: %s", (kind, make) => {
    const own = open([make, make, make]);
    const build = () => own.choose(own.group(kind as DecisionGroup["kind"]), "build-all");
    own.act("B", "leave-out");
    build();
    build();
    expect(own.states()).toEqual({ A: "built", B: "left-out", C: "built" });
    expect(own.group(kind as DecisionGroup["kind"]).members.map(({ isOut }) => isOut)).toEqual([false, true, false]);
    // When all of them are out, a choice can bring them back.
    own.choose(own.group(kind as DecisionGroup["kind"]), "leave-out-all");
    build();
    expect(own.states()).toEqual({ A: "built", B: "built", C: "built" });
  });

  it("does not change a level that the person set for one item when nothing is open", () => {
    const level: Make = (quote, question) => refer(quote, question, { authorityLevel: null });
    const own = open([level, level, level]);
    const levels = () => own.review().items.filter(({ kind }) => kind === "rule").map(({ choice }) => choice.level);
    own.level("B", 7);
    own.choose(own.group("level"), { level: 4 });
    own.choose(own.group("level"), { level: 5 });
    expect(levels()).toEqual([5, 7, 5]);
    own.level("A", 5);
    own.choose(own.group("level"), { level: 6 });
    expect(levels()).toEqual([5, 7, 6]);
  });

  it("asks again about a rule that the person did not see", () => {
    const own = open([exception, (quote, question) => decline(quote, question, without("Not known"))]);
    const seen = own.group("exception");
    own.again("B", exception("B rule", "FenceYN"));
    expect(own.names()).toEqual(["exception?: A B"]);
    own.choose(seen, "build-all");
    expect(own.states()).toEqual({ A: "built", B: "decision" });
    expect(own.now().toMake).toBe(1);
  });

  it("does not use a choice for another result of the same text, or for a rule that has an answer now", () => {
    const own = open([exception, exception]);
    const seen = own.group("exception");
    own.act("B", "leave-out");
    own.again("A", decline("A rule", "AlarmYN", without("Another agreement", "exception")));
    own.choose(seen, "build-all");
    expect(own.states()).toEqual({ A: "decision", B: "left-out" });
  });

  it("does not use a choice for a covered rule with a text that the person did not see", () => {
    const option = (untested: string): Fields => without(untested, "other-option");
    const small = (untested: string) => refer("B rule", "", { anyOf: [[test("VetYN", "is", "Yes"), test("FenceYN", "is", "Yes")]], authorityLevel: null, ...option(untested) });
    const own = open([(quote) => refer(quote, "VetYN"), () => small("One option")]);
    const seen = own.group("partly-tested");
    expect(seen.members[0]!.untested).toMatchObject([{ text: "One option" }]);
    own.again("B", small("Two options"));
    own.choose(seen, "build-all");
    expect(own.states()).toEqual({ "A+B": "decision" });
    own.choose(own.group("partly-tested"), "build-all");
    expect(own.states()).toEqual({ "A+B": "built" });
  });

  it("does not build a rule whose text the person left out later in another form", () => {
    const own = open([exception, exception]);
    own.choose(own.group("exception"), "build-all");
    const other = decline("A rule", "AlarmYN", without("Another agreement", "exception"));
    own.again("A", other);
    own.act("A", "leave-out");
    own.again("A", exception("A rule", "VetYN"));
    expect(own.states()).toEqual({ A: "decision", B: "built" });
  });

  it("does not permit a choice that the group does not have", () => {
    const own = open([(quote, question) => refer(quote, question, without("A part", "other-option"))]);
    own.choose(own.group("partly-tested"), "leave-out-all");
    expect(own.states()).toEqual({ A: "decision" });
  });
});

describe("one missing question", () => {
  const missing: Make = (quote, question) => decline(quote, question, { ...none, ...without("The country", "missing-fact") });

  it("comes before a doubt, because a rule with no condition cannot be built", () => {
    const own = open([(quote, question) => decline(quote, question, { ...none, ...without("The country, and no action", "missing-fact", "doubt") }), (quote, question) => decline(quote, question, without("The country, and no action", "missing-fact", "doubt"))], { A: ["country"], B: ["country"] });
    expect(own.names()).toEqual(["missing-question?: A"]);
    expect(own.now().singles).toMatchObject([{ why: ["untested"] }]);
  });

  it("joins the rules that have the same suggested question, and only these", () => {
    const own = open([missing, missing, missing, missing], { A: ["use", "country"], B: ["country"], C: ["use"] });
    // Each of the two questions has two rules, so the first one of the first rule goes first.
    expect(own.names()).toEqual(["missing-question?: A C", "missing-question?: B", "missing-fact?: D"]);
    expect(own.now()).toMatchObject({ groups: [{ suggestionId: "use", choices: ["add-question", "leave-out-all"] }, { suggestionId: "country" }, { choices: ["leave-out-all"] }], singles: [], toMake: 3 });
    own.choose(own.group("missing-question"), "leave-out-all");
    expect(own.states()).toEqual({ A: "left-out", B: "decision", C: "left-out", D: "decision" });
  });
});

describe("rules that need a fact, with no suggested question", () => {
  it("are one choice, and a decline that goes out stays a member", () => {
    const missing = (make: typeof refer, ...kinds: UntestedKind[]): Make => (quote, question) => make(quote, question, { ...none, ...without(`${quote}: a fact`, "missing-fact", ...kinds) });
    const own = open([missing(refer), missing(decline), missing(refer, "doubt"), missing(decline, "exception")]);
    expect(own.names()).toEqual(["missing-fact?: A B C D"]);
    expect(own.now().toMake).toBe(1);
    own.choose(own.group("missing-fact"), "leave-out-all");
    expect(own.names()).toEqual(["missing-fact: A B C D"]);
    expect(own.group("missing-fact").members.every(({ isOut }) => isOut)).toBe(true);
    expect(own.now().toMake).toBe(0);
  });
});

describe("texts that give no action", () => {
  const unclear = (...kinds: UntestedKind[]): Make => (quote, question) => refer(quote, question, { authorityLevel: null, ...without(`${quote}: no action`, "doubt", ...kinds) });
  const kindsOf = (own: ReturnType<typeof open>) => own.review().accepted.rules.map(({ result }) => result.kind);

  it("are one choice, and it builds only the ones whose conditions test all of the text", () => {
    const own = open([unclear(), unclear("missing-fact"), (quote, question) => refer(quote, question, { ...none, ...without("Not clear", "doubt") }), unclear("process")]);
    expect(own.names()).toEqual(["no-action?: A B C", "level?: A B D"]);
    expect(own.group("no-action")).toMatchObject({ choices: ["leave-out-all", "refer-all", "decline-all"], members: [{ testsAll: true }, { testsAll: false }, { testsAll: false }] });
    own.choose(own.group("no-action"), "refer-all");
    // A referral still needs its level, and the text with no condition stays open.
    expect(own.names()).toEqual(["no-action?: A B C", "level?: A B D"]);
    expect(own.group("no-action").members.map(({ isOpen }) => isOpen)).toEqual([false, true, true]);
    own.choose(own.group("level"), { level: 4 });
    expect(own.states()).toMatchObject({ A: "built", B: "decision", C: "decision" });
    // The person can refer the other one after a look at it.
    own.action("B", "refer");
    expect(own.states()).toMatchObject({ A: "built", B: "built", C: "decision" });
    expect(kindsOf(own)).toEqual(["refer", "refer"]);
  });

  it("decline builds only the ones whose conditions test all of the text", () => {
    const own = open([unclear(), unclear("missing-fact"), unclear()]);
    own.choose(own.group("no-action"), "decline-all");
    expect(own.states()).toEqual({ A: "built", B: "decision", C: "built" });
    expect(own.review().accepted.rules).toMatchObject([{ result: { kind: "decline", authorityLevel: null } }, { result: { kind: "decline", authorityLevel: null } }]);
    // The action is the choice of the person, and a decline needs no level.
    expect(own.rule()).toMatchObject({ choice: { action: "decline", isAccepted: true }, can: { level: false, setBack: true }, open: [] });
    expect(own.names()).toEqual(["no-action?: A B C", "level?: B"]);
  });

  it("change from one action to the other, and go back to the question", () => {
    const own = open([unclear(), unclear()]);
    own.choose(own.group("no-action"), "decline-all");
    own.choose(own.group("no-action"), "refer-all");
    expect(own.rule()).toMatchObject({ rule: { result: { kind: "refer" } }, choice: { action: "refer" }, open: ["level"] });
    own.choose(own.group("no-action"), "decline-all");
    own.act("A", "leave-out");
    expect(own.states()).toEqual({ A: "left-out", B: "built" });
    expect(own.rule().choice.action).toBeUndefined();
    own.back("B");
    expect(own.states()).toEqual({ A: "left-out", B: "decision" });
    expect(own.names()).toEqual(["no-action?: A B", "level?: B"]);
  });

  it("can decline one rule after a look at it, also when a fact is not tested", () => {
    const own = open([unclear("missing-fact")]);
    own.action("A", "decline");
    expect(own.states()).toEqual({ A: "built" });
    expect(kindsOf(own)).toEqual(["decline"]);
  });

  it("cannot get an action when the text gives one", () => {
    const own = open([(quote, question) => refer(quote, question), exception]);
    own.action("A", "decline");
    own.action("B", "decline");
    expect(own.states()).toEqual({ A: "built", B: "decision" });
    expect(kindsOf(own)).toEqual(["refer"]);
  });

  it("make no question when another text of the same rule gives the action, and the text stays on the page", () => {
    const same = (make: Make): Make => (quote) => make(quote, "VetYN");
    const own = open([same(unclear()), same((quote, question) => refer(quote, question)), (quote) => unclear("exception")(quote, "FenceYN"), (quote) => refer(quote, "FenceYN")]);
    expect(own.names()).toEqual(["exception?: C+D", "remark-referral: A+B"]);
    expect(own.group("remark-referral").members[0]!.untested).toMatchObject([{ text: "A rule: no action", kinds: ["doubt"] }]);
  });

  it("join the decline with the same conditions, with no more questions", () => {
    const own = open([(quote) => unclear()(quote, "VetYN"), (quote) => decline(quote, "VetYN")]);
    // One refers and the other one declines.
    expect(own.now()).toMatchObject({ pairs: [expect.any(String)], groups: [{ kind: "no-action" }, { kind: "level" }] });
    own.choose(own.group("no-action"), "decline-all");
    expect(own.states()).toEqual({ "A+B": "built" });
    expect(own.now().toMake).toBe(0);
    own.back("A");
    expect(own.states()).toEqual({ A: "decision", B: "decision" });
  });

  it("can go back after a choice that joins a rule that the person left out", () => {
    const own = open([(quote) => unclear()(quote, "VetYN"), (quote) => decline(quote, "VetYN")]);
    own.act("B", "leave-out");
    own.action("A", "decline");
    expect(own.states()).toEqual({ "A+B": "decision" });
    expect(own.rule()).toMatchObject({ open: expect.arrayContaining(["changed"]), can: { setBack: true } });
    own.back("A");
    expect(own.states()).toEqual({ A: "decision", B: "left-out" });
    expect(own.rule()).toMatchObject({ open: ["untested", "level"], rule: { result: { kind: "refer" } } });
  });

  it("say that the action of a joined text is the choice of the person", () => {
    const own = open([(quote) => unclear()(quote, "VetYN"), (quote) => decline(quote, "VetYN")]);
    own.action("A", "decline");
    expect(own.rule().sources.map(({ chosen }) => chosen)).toEqual(["decline", null]);
  });

  it("ask again when a new call gives another result", () => {
    const own = open([unclear()]);
    own.choose(own.group("no-action"), "decline-all");
    own.again("A", unclear()("A rule", "AlarmYN"));
    expect(own.states()).toEqual({ A: "decision" });
    expect(own.rule().rule!.result.kind).toBe("refer");
  });
});

describe("the declines that the person left out", () => {
  it("have the words of each text, and are not the ones of a referral or of a rule that Assist builds", () => {
    const own = open([exception, (quote, question) => decline(quote, question), (quote, question) => refer(quote, question), (quote, question) => decline(quote, question, { ...none, ...without("A fact", "missing-fact") })]);
    expect(leftOutDeclines(own.review())).toEqual([]);
    for (const one of ["A", "C", "D"]) own.act(one, "leave-out");
    expect(leftOutDeclines(own.review())).toEqual([
      { itemId: expect.any(String), words: [expect.any(Array)], isLostPair: false, texts: [{ quote: "A rule", sectionTitle: "1. Rules", reference: null }] },
      { itemId: expect.any(String), words: [], isLostPair: false, texts: [{ quote: "D rule", sectionTitle: "1. Rules", reference: null }] },
    ]);
  });

  it("have a decline that lost a pair, and one that Assist could not build", () => {
    const own = open([(quote) => refer(quote, "VetYN"), (quote) => decline(quote, "VetYN"), (quote) => decline(quote, "Ghost")]);
    own.keep("A");
    own.fault("C");
    expect(leftOutDeclines(own.review()).map(({ isLostPair, texts }) => [isLostPair, texts[0]!.quote])).toEqual([[true, "B rule"], [false, "C rule"]]);
  });
});

describe("two limits", () => {
  type Limit = Parameters<typeof test>;
  const load = (...limits: Limit[]): Make => (quote) => refer(quote, "VetYN", { anyOf: [limits.map((one) => test(...one))], authorityLevel: null });
  const wide: Make = (quote) => refer(quote, "VetYN", { anyOf: [[test("Load", "more-than", "30")]], authorityLevel: null });
  const band = load(["Load", "at-least", "31"], ["Load", "at-most", "90"]);

  it("are one group when a closed range is inside the wider rule, and another open limit is a question", () => {
    const own = open([wide, band, load(["Load", "more-than", "100"])]);
    expect(own.names()).toEqual(["limits?: A/B", "level?: A B C"]);
    expect(own.now().pairs).toHaveLength(1);
    expect(own.now().toMake).toBe(3);
    own.choose(own.group("limits"), "keep-all");
    own.choose(own.group("level"), { level: 4 });
    expect(own.names()).toEqual(["limits: A/B", "level: A B C"]);
    expect(own.states()).toEqual({ A: "decision", B: "built", C: "decision" });
    expect(own.now().toMake).toBe(1);
  });

  it("stay out of the choice when one side is left out", () => {
    const own = open([wide, band, load(["Load", "at-least", "40"], ["Load", "at-most", "80"])]);
    expect(own.names()[0]).toBe("limits?: A/B A/C B/C");
    own.act("B", "leave-out");
    for (let turn = 0; turn < 2; turn += 1) own.choose(own.group("limits"), "keep-all");
    expect(own.states().B).toBe("left-out");
  });

  it("are a question when the choices of one side do not agree", () => {
    const own = open([wide, band, (quote) => refer(quote, "FenceYN", without("Not known"))]);
    own.act("B", "leave-out");
    own.again("C", band("C rule", ""));
    expect(own.states()).toEqual({ A: "decision", "B+C": "decision" });
    expect(own.now().groups.filter(({ kind }) => kind === "limits")).toEqual([]);
    expect(own.now()).toMatchObject({ pairs: [expect.any(String)], singles: [{ why: ["changed", "level"] }] });
  });

  it("are a question when the range goes out of the wider rule, or has another level", () => {
    expect(open([wide, load(["Load", "at-least", "20"], ["Load", "at-most", "90"])]).now()).toMatchObject({ groups: [{ kind: "level" }], pairs: [expect.any(String)] });
    expect(open([wide, (quote, question) => ({ ...band(quote, question), authorityLevel: 3 })]).now()).toMatchObject({ groups: [{ kind: "level" }], pairs: [expect.any(String)] });
  });
});

describe("a rule that applies to each case with an answer, when its text is only about some of them", () => {
  const limit = (kind: "refer" | "decline", ...more: Limit[]): Make => (quote, question) => ({ ...(kind === "refer" ? refer : decline)(quote, question, without("No question asks for the limit", "missing-fact")), ...(more.length === 0 ? {} : { anyOf: [more.map((one) => test(...one))] }) });
  type Limit = Parameters<typeof test>;

  it("is a question of its own, and no choice for a group builds it", () => {
    const own = open([limit("refer"), limit("decline")]);
    expect(own.names()).toEqual([]);
    expect(own.now().singles.map(({ why }) => why)).toEqual([["untested"], ["untested"]]);
    expect(own.rule()).toMatchObject({ question: "too-wide", can: { accept: true, question: true } });
    own.act("A", "accept");
    expect(own.states()).toEqual({ A: "built", B: "decision" });
  });

  const covers = (anyOf: GivenResult["anyOf"]): Make => (quote, question) => ({ ...limit("refer")(quote, question), anyOf });
  const kennels = (...one: Parameters<typeof test>) => ({ ...test(...one), measure: "row-count" as const });
  it.each<[string, GivenResult["anyOf"]]>([
    ["a tick box", [[test("FireCover", "is", "ticked")]]],
    ["a list with all its options", [[test("Region", "is", "North", "South", "East")]]],
    ["a list with all its options, in different conditions", [[test("Region", "is", "North")], [test("Region", "is-not", "North")]]],
    ["a number over 0", [[test("Load", "more-than", "0")]]],
    ["at least one row", [[kennels("Kennels", "at-least", "1")]]],
    ["two yes or no answers", [[test("VetYN", "is", "Yes"), test("FenceYN", "is", "No")]]],
    ["a yes answer together with a list with all its options", [[test("VetYN", "is", "Yes"), test("Region", "is", "North", "South", "East")]]],
    ["a tick box together with a number over 0", [[test("FireCover", "is", "ticked"), test("Load", "more-than", "0")]]],
  ])("is also a question of its own for %s", (_name, anyOf) => {
    const own = open([covers(anyOf)]);
    expect(own.names()).toEqual([]);
    expect(own.rule()).toMatchObject({ question: "too-wide" });
  });

  it.each<[string, GivenResult["anyOf"]]>([
    ["some options of a list", [[test("Region", "is", "North", "South")]]],
    ["a yes answer together with an option of a list", [[test("VetYN", "is", "Yes"), test("Region", "is", "North")]]],
    ["a yes answer together with a limit", [[test("VetYN", "is", "Yes"), test("Load", "more-than", "5")]]],
    ["more than one row", [[kennels("Kennels", "at-least", "2")]]],
    ["a number below a limit", [[test("Load", "less-than", "5")]]],
  ])("stays in the group for %s", (_name, anyOf) => {
    expect(open([covers(anyOf)]).names()).toEqual(["partly-tested?: A"]);
  });

  it("stays in the group when a number makes it narrower, or when another text of the rule is tested in full", () => {
    expect(open([limit("refer", ["Load", "more-than", "5"])]).names()).toEqual(["partly-tested?: A"]);
    expect(open([limit("refer"), (quote) => refer(quote, "VetYN")]).names()).toEqual(["partly-tested?: A+B"]);
  });
});

describe("a referral with no level that has a conflict with a decline", () => {
  const over = (kind: typeof refer, limit: string, authorityLevel: number | null): Make => (quote) => kind(quote, "Dogs", { anyOf: [[test("Dogs", "more-than", limit)]], authorityLevel });

  it.each(["both", "A", "C"])("opens no question about the limits after the answer: keep %s", (keep) => {
    const own = open([over(refer, "30", null), over(refer, "20", 9), over(decline, "30", null)]);
    expect(own.review().pairs.map(({ kind }) => kind)).toEqual(["conflict"]);
    if (keep === "both") own.keepBoth();
    else own.keep(keep);
    expect(own.review().pairs).toMatchObject([{ kind: "conflict", isOpen: false }]);
    expect(own.states()).toMatchObject({ B: "built" });
  });
});

describe("the last look before the hand over", () => {
  it("has each rule that the person left out, also a referral", () => {
    const own = open([(quote) => refer(quote, "VetYN"), (quote) => decline(quote, "FenceYN")]);
    for (const one of ["A", "B"]) own.act(one, "leave-out");
    expect(leftOutRules(own.review()).map(({ kind, texts }) => [kind, texts[0]!.quote])).toEqual([["refer", "A rule"], ["decline", "B rule"]]);
  });

  it("has each decline that Assist cannot build, until the person leaves it out", () => {
    const own = open([() => decline("Words that are not there", "VetYN"), () => refer("Not there", "FenceYN"), (quote) => decline(quote, "TruthYN")]);
    expect(unbuiltDeclines(own.review()).map(({ texts }) => texts)).toEqual([[{ quote: "- A rule", sectionTitle: expect.any(String), reference: null }]]);
    own.act("A", "leave-out");
    expect(unbuiltDeclines(own.review())).toEqual([]);
    expect(leftOutRules(own.review()).map(({ kind }) => kind)).toEqual(["decline"]);
  });

  it("has each endorsement that no rule adds, and says if the person left out its rule", () => {
    const own = open([(quote) => adds(quote, "K-01")]);
    expect(endorsementsByHand(own.review())).toEqual([{ identifier: "K-02", title: "Tin", isRuleLeftOut: false }]);
    own.act("A", "leave-out");
    expect(endorsementsByHand(own.review())).toEqual([{ identifier: "K-01", title: "Turf", isRuleLeftOut: true }, { identifier: "K-02", title: "Tin", isRuleLeftOut: false }]);
  });

  it("has an endorsement whose rule is only for one insurer", () => {
    const own = open([(quote) => adds(quote, "K-01")]);
    own.insurer("A", 5);
    expect(endorsementsByHand(own.review())[0]).toEqual({ identifier: "K-01", title: "Turf", isRuleLeftOut: false, onlyFor: [5] });
    own.insurer("A", 0);
    expect(endorsementsByHand(own.review())).toHaveLength(1);
  });

  it("has a warning, an endorsement, and a text that the model did not read, each with its kind", () => {
    const own = open([(quote, question) => refer(quote, question, { kind: "warning", authorityLevel: null })]);
    own.outAll();
    expect(leftOutRules(own.review()).map(({ kind, isLostPair, texts }) => [kind, isLostPair, texts[0]!.quote.slice(0, 6)])).toEqual([["warning", false, "A rule"], ["endorsement", false, "| K-01"], ["endorsement", false, "| K-02"]]);
    const unread = open([() => null as unknown as GivenResult]);
    unread.outAll();
    expect(leftOutRules(unread.review())[0]).toMatchObject({ kind: "unread", isLostPair: false, texts: [{ quote: "- A rule" }] });
    // The person read the text, and did not leave it out.
    const read = open([() => null as unknown as GivenResult]);
    read.acceptAll();
    expect(read.review().items[0]).toMatchObject({ kind: "unit", state: "left-out" });
    expect(leftOutRules(read.review())).toEqual([]);
  });
});
