import { describe, expect, it } from "vitest";
import { given } from "../../../../test/rule-match";
import { test } from "../../../../test/rule-result";
import { adds, listSpec, reviewSet, runMatch, wording } from "../../../../test/rules-review";
import { specSections } from "../spec-sections";
import { decideGroup, decisionGroups, endorsementsByHand } from "./decision-groups";
import { specEndorsements } from "./endorsement-record";
import { rulesParts } from "./hand-over-rules";
import { matchedUnits } from "./match";
import type { GivenResult } from "./match-reply";
import { buildReview } from "./review";
import { decide, NO_CHOICES, type ReviewAction } from "./review-choice";
import { typedWordingReasons } from "./typed-wording";

// An endorsement that the specification names with no wording (slice 18). The person gives the wording. All values are synthetic.

const VET = "Add the Visiting vet clause when there is no alarm";
const ALSO = "Add the visiting vet clause when the owner has no licence";
const NAMES = "The endorsements are the Visiting vet clause and the Night noise clause";
const RECORDS = "\n## 2. Endorsements\n\n| Ref | Title | Wording |\n| --- | --- | --- |\n| K-01 | Turf | Turf is not covered. |\n";
const TYPED = { identifier: "VET-1", title: "Visiting vet", text: "The vet must visit **each** month.\n\nKeep the record of each visit." };

function open(results: readonly GivenResult[], records = "") {
  const sections = specSections(`${listSpec(...new Set(results.map(({ quote }) => quote)))}${records}`);
  const set = reviewSet();
  const replies = Object.fromEntries(results.map(({ quote }) => [`- ${quote}`, results.filter((one) => one.quote === quote)]));
  const match = runMatch(sections, { ...replies, ...(records === "" ? {} : { "| K-01": [wording("Turf", "K-01")] }) }, set);
  let choices = NO_CHOICES;
  const review = () => buildReview({ units: matchedUnits(match, set), set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (html) => html }, choices);
  const item = (words: string, kind = "rule") => review().items.find((one) => one.kind === kind && one.sources.some(({ unit }) => unit.text.includes(words)))!;
  const groups = () => decisionGroups(review(), () => []);
  return {
    review,
    item,
    groups,
    act: (action: ReviewAction) => void (choices = decide(choices, review(), action)),
    leaveAll: () => void (choices = decideGroup(choices, review(), groups().groups.find(({ kind }) => kind === "no-wording")!, "leave-out-all")),
    handOver: () => rulesParts({ ...review(), toMake: groups().toMake }).rules({ set, ...({} as object) } as Parameters<ReturnType<typeof rulesParts>["rules"]>[0]),
  };
}
const vetRule = adds(VET, "Visiting vet clause");
const alsoRule = adds(ALSO, "visiting vet clause", { anyOf: [[test("LicenceYN", "is", "No")]] });
const unnamed = adds("Add an endorsement when a vet comes", null as unknown as string, { anyOf: [[test("VetYN", "is", "Yes")]] });

describe("a rule whose endorsement has no wording", () => {
  it("asks for the wording, and one wording makes each rule of that endorsement ready", () => {
    const own = open([vetRule, alsoRule]);
    expect(own.item(VET)).toMatchObject({ state: "decision", open: ["record"], can: { wording: true } });
    own.act({ do: "wording", id: own.item(VET).id, wording: TYPED });
    expect(own.item(VET)).toMatchObject({ state: "built", open: [], can: { wording: false }, rule: { result: { endorsement: "VET-1" } } });
    expect(own.item(ALSO)).toMatchObject({ state: "built", rule: { result: { endorsement: "VET-1" } } });
    const [endorsement, ...others] = own.review().accepted.endorsements;
    expect(others).toEqual([]);
    // The words of the person, with no change and no mark.
    expect(endorsement).toMatchObject({ identifier: "VET-1", title: "Visiting vet", text: TYPED.text, needsWording: false });
    expect(JSON.stringify(endorsement!.record.body)).toContain("The vet must visit");
    expect(own.handOver().reasons).toEqual([]);
    expect(JSON.stringify(own.handOver().parts)).toContain("VET-1");
  });

  it("builds the endorsement at the text that names it, and gives each record its own id", () => {
    const own = open([given(NAMES, { anyOf: [], kind: "endorsement", endorsement: "Visiting vet clause", reason: null, authorityLevel: null }), given(NAMES, { anyOf: [], kind: "endorsement", endorsement: "Night noise clause", reason: null, authorityLevel: null }), vetRule], RECORDS);
    expect(own.review().items.filter(({ kind }) => kind === "no-record")).toHaveLength(2);
    own.act({ do: "wording", id: own.item(NAMES, "no-record").id, wording: TYPED });
    expect(own.review().items.filter(({ kind }) => kind === "no-record")).toHaveLength(1);
    expect(own.item(VET).state).toBe("built");
    const ids = own.review().accepted.endorsements.map(({ record }) => record.unit.sourceId);
    expect(new Set(ids).size).toBe(2);
  });

  it("lets the person change the wording, and take it away", () => {
    const own = open([vetRule]);
    own.act({ do: "wording", id: own.item(VET).id, wording: TYPED });
    const written = () => own.review().items.find(({ kind }) => kind === "endorsement")!;
    expect(written()).toMatchObject({ can: { wording: true }, typed: TYPED });
    own.act({ do: "wording", id: written().id, wording: { ...TYPED, identifier: "VET-2", text: "Other words." } });
    expect(own.review().accepted.endorsements.map(({ identifier, text }) => [identifier, text])).toEqual([["VET-2", "Other words."]]);
    expect(own.item(VET)).toMatchObject({ state: "built", rule: { result: { endorsement: "VET-2" } } });
    own.act({ do: "no-wording", id: written().id });
    expect(own.review().items.map(({ kind }) => kind)).toEqual(["rule"]);
    expect(own.item(VET).open).toEqual(["record"]);
  });

  it("takes a wording for a rule that names no endorsement, and does not change the other rules", () => {
    const own = open([unnamed, vetRule]);
    expect(own.item("a vet comes")).toMatchObject({ open: ["endorsement"], can: { wording: true } });
    own.act({ do: "wording", id: own.item("a vet comes").id, wording: TYPED });
    expect(own.item("a vet comes")).toMatchObject({ state: "built", rule: { result: { endorsement: "VET-1" } } });
    expect(own.item(VET).open).toEqual(["record"]);
    // The words of the person stay when the person takes back the choice.
    own.act({ do: "set-back", id: own.item("a vet comes").id });
    expect(own.item("a vet comes")).toMatchObject({ open: ["endorsement"], endorsementChoices: ["VET-1"] });
    expect(own.review().accepted.endorsements.map(({ text }) => text)).toEqual([TYPED.text]);
  });

  it("brings back a rule that the person left out before", () => {
    const own = open([vetRule]);
    own.act({ do: "leave-out", ids: [own.item(VET).id] });
    own.act({ do: "wording", id: own.item(VET).id, wording: TYPED });
    expect(own.item(VET).state).toBe("built");
  });

  it("does not ask for a wording that the specification gives, also when the person left it out", () => {
    const own = open([adds("Add K-01 with no alarm", "K-01")], RECORDS);
    expect(own.item("Add K-01").can.wording).toBe(false);
    own.act({ do: "leave-out", ids: [own.review().items.find(({ kind }) => kind === "endorsement")!.id] });
    expect(own.item("Add K-01")).toMatchObject({ open: ["record"], can: { wording: false } });
  });
});

describe("a wording that Assist cannot save", () => {
  it.each([
    [{ text: "  " }, /no wording/i],
    [{ text: "<script>x</script>" }, /HTML/],
    [{ identifier: "" }, /identifier/i],
    [{ identifier: "A, B" }, /","/],
    [{ identifier: "The clause about the visiting vet" }, /25/],
    [{ identifier: "k-01" }, /K-01|k-01/],
    [{ title: "" }, /title/i],
  ])("gives the reason for %o, and builds nothing", (change, reason) => {
    const own = open([vetRule], RECORDS);
    const typed = { ...TYPED, ...change };
    expect(typedWordingReasons(typed, ["K-01"]).join(" ")).toMatch(reason);
    own.act({ do: "wording", id: own.item(VET).id, wording: typed });
    expect(own.item(VET).open).toEqual(["record"]);
    expect(own.review().accepted.endorsements.map(({ identifier }) => identifier)).toEqual(["K-01"]);
  });
});

describe("with no wording", () => {
  it("asks one question for all these rules, and puts each endorsement in the list to add by hand with its rules", () => {
    const own = open([vetRule, alsoRule, adds("Add the Night noise clause with no fence", "Night noise clause", { anyOf: [[test("FenceYN", "is", "No")]] })]);
    expect(own.groups()).toMatchObject({ toMake: 1, singles: [], groups: [{ kind: "no-wording", isOpen: true, choices: ["leave-out-all"] }] });
    expect(endorsementsByHand(own.review())).toEqual([]);
    own.leaveAll();
    expect(own.groups().toMake).toBe(0);
    expect(own.review().accepted).toMatchObject({ rules: [], endorsements: [] });
    expect(endorsementsByHand(own.review())).toEqual([
      { identifier: "Visiting vet clause", title: "", isRuleLeftOut: true, when: ["Adds endorsement Visiting vet clause when the answer to “The AlarmYN” is No", "Adds endorsement Visiting vet clause when the answer to “The LicenceYN” is No"] },
      { identifier: "Night noise clause", title: "", isRuleLeftOut: true, when: ["Adds endorsement Night noise clause when the answer to “The FenceYN” is No"] },
    ]);
  });

  it("has an endorsement with no name, and one that no rule adds", () => {
    const own = open([unnamed, given(NAMES, { anyOf: [], kind: "endorsement", endorsement: "Night noise clause", reason: null, authorityLevel: null })]);
    own.act({ do: "leave-out", ids: [own.item("a vet comes").id] });
    expect(endorsementsByHand(own.review())).toEqual([
      { identifier: "", title: "", isRuleLeftOut: true, when: ["Adds an endorsement when the answer to “The VetYN” is Yes"] },
      { identifier: "Night noise clause", title: "", isRuleLeftOut: false, when: [] },
    ]);
  });
});

describe("a wording with no words", () => {
  const reasonsOf = (text: string) => typedWordingReasons({ ...TYPED, text }, []);
  it.each(["", "  ", "&nbsp;", "&#160;", "&#xA0;", "&ensp;", "&zwnj;", "<br>", "<p></p>", "<p>&nbsp;</p>", "<!-- to follow -->", "****", "-", "\u200b", "&#8203;", "1. \n"])("refuses %j", (text) => {
    expect(reasonsOf(text)).toHaveLength(1);
    expect(reasonsOf(text)[0]).toMatch(/no wording/i);
  });

  it.each(["Nil", "**Turf** is not covered.", "<p>Turf</p>", "&pound;50 excess"])("takes %j", (text) => {
    expect(reasonsOf(text)).toEqual([]);
  });
});
