import { describe, expect, it } from "vitest";
import { given } from "../../../../test/rule-match";
import { test } from "../../../../test/rule-result";
import { decline, listSpec, refer, reviewSet, runMatch, type Replies } from "../../../../test/rules-review";
import { specSections } from "../spec-sections";
import { decisionGroups } from "./decision-groups";
import { matchedUnits } from "./match";
import { checkOpposites, comparedRules, type Opposite } from "./opposite";
import type { OppositeKind } from "./opposite-reply";
import { buildReview } from "./review";
import { decide, NO_CHOICES, type ReviewAction } from "./review-choice";

// The question of the review about a text that disagrees with a rule (slice 18). Synthetic values only.

const SET = reviewSet();
const VET = "Decline a boat with a vet";
const WELCOME = "A boat with a vet on board needs no contact with us.";
const FENCE = "Refer a boat with no fence";
const TEXT = listSpec(WELCOME, VET, FENCE);
const REPLIES: Replies = { "- Decline a": [decline(VET, "VetYN")], "- Refer a": [refer(FENCE, "FenceYN", { authorityLevel: 1 })] };

// against has an entry for each rule with a disagreement: the start of its words, the kind, and the words of the other text.
function open(text = TEXT, replies = REPLIES, against: [string, OppositeKind, string][] = [[VET, "opposite", WELCOME]]) {
  const sections = specSections(text);
  let units = matchedUnits(runMatch(sections, replies, SET), SET);
  const rules = comparedRules(units, SET, sections);
  const entries = rules.map(({ quotes }, index) => ({ id: `rule-${index + 1}`, against: against.flatMap(([start, kind, quote]) => (quotes.some((one) => one.startsWith(start)) ? [{ kind, quote }] : [])) }));
  const { found, dropped } = checkOpposites(rules, sections, { rules: entries });
  expect(dropped).toEqual([]);
  let choices = NO_CHOICES;
  let opposites: readonly Opposite[] | undefined;
  const now = () => buildReview({ units, set: SET, endorsements: { built: [], refused: [], unread: [] }, sections, pictures: [], toPlain: (html) => html, opposites }, choices);
  const item = (words: string) => now().items.find(({ sources }) => sources.some(({ unit, isCovered }) => !isCovered && unit.text.includes(words)))!;
  const act = (action: ReviewAction) => void (choices = decide(choices, now(), action));
  return { now, item, act, read: (next: Replies) => void (units = matchedUnits(runMatch(sections, next, SET), SET)), find: () => void (opposites = found) };
}
const ids = (review: ReturnType<typeof open>, words: string) => ({ ids: [review.item(words).id] });

describe("a text that disagrees with a rule", () => {
  it("asks at the rule, with the other text and its section, and blocks until the person answers", () => {
    const review = open();
    expect(review.item(VET)).toMatchObject({ state: "built", opposite: [] });
    review.find();
    expect(review.item(VET)).toMatchObject({ state: "decision", open: ["opposite"], opposite: [{ kind: "opposite", sectionTitle: "1. Rules", text: "A boat with a vet on board needs no contact with us" }] });
    expect(review.item(FENCE)).toMatchObject({ state: "built", opposite: [] });
    review.act({ do: "accept", ...ids(review, VET) });
    expect(review.item(VET)).toMatchObject({ state: "built", open: [] });
    expect(review.item(VET).opposite).toHaveLength(1);
  });

  it("opens an accepted rule again only when the text came after the accept", () => {
    const review = open();
    review.act({ do: "accept", ...ids(review, VET) });
    review.act({ do: "accept", ...ids(review, FENCE) });
    review.find();
    expect(review.item(VET)).toMatchObject({ state: "decision", open: ["opposite"], choice: { isAccepted: true } });
    expect(review.item(FENCE).open).toEqual([]);
    review.act({ do: "accept", ...ids(review, VET) });
    expect(review.item(VET).open).toEqual([]);
  });

  it("asks nothing about a rule that the person left out, and asks again after a set back", () => {
    const review = open();
    review.act({ do: "leave-out", ...ids(review, VET) });
    review.find();
    expect(review.item(VET)).toMatchObject({ state: "left-out", open: [], opposite: [] });
    review.act({ do: "set-back", id: review.item(VET).id });
    expect(review.item(VET).open).toEqual(["opposite"]);
  });

  it("is a question of its own, and not one of a group", () => {
    const review = open(TEXT, { ...REPLIES, "- Decline a": [decline(VET, "VetYN", { untested: "a boat", untestedKinds: ["remark"] })] });
    review.find();
    const { groups, singles, toMake } = decisionGroups(review.now(), () => []);
    expect(groups.flatMap(({ members }) => members.flatMap(({ itemIds }) => itemIds))).not.toContain(review.item(VET).id);
    expect(singles.map(({ itemId }) => itemId)).toEqual([review.item(VET).id]);
    expect(toMake).toBe(1);
  });
});

describe("the choice of an action", () => {
  // The text gives no action, so the person chooses one.
  const REPLY: Replies = { "- Decline a": [refer(VET, "VetYN", { authorityLevel: 1, untested: "It gives no action.", untestedKinds: ["doubt"] })] };

  it("does not answer the question about the other text", () => {
    const review = open(TEXT, REPLY);
    review.find();
    expect(review.item(VET).open).toEqual(["opposite", "untested"]);
    review.act({ do: "action", ...ids(review, VET), action: "decline" });
    expect(review.item(VET)).toMatchObject({ rule: { result: { kind: "decline" } }, open: ["opposite"], can: { accept: true } });
    review.act({ do: "accept", ...ids(review, VET) });
    expect(review.item(VET)).toMatchObject({ rule: { result: { kind: "decline" } }, open: [] });
  });

  it("keeps an earlier answer about the other text", () => {
    const review = open(TEXT, REPLY);
    review.find();
    review.act({ do: "action", ...ids(review, VET), action: "decline" });
    review.act({ do: "accept", ...ids(review, VET) });
    review.act({ do: "action", ...ids(review, VET), action: "refer" });
    expect(review.item(VET).open).toEqual([]);
  });
});

describe("the other text is a rule too", () => {
  const over = (quote: string, more: string, name = "Dogs") => given(quote, { anyOf: [[test(name, "more-than", more)]], reason: quote, authorityLevel: 1 });
  const [TEN, FIFTEEN] = ["Refer over 10 dogs", "Refer a boat with over 15 dogs"];
  const BOTH: [string, OppositeKind, string][] = [[TEN, "other-amount", FIFTEEN], [FIFTEEN, "other-amount", TEN]];
  // The second one also tests another question, so the review has no pair for the two.
  const apart: Replies = { "- Refer over": [over(TEN, "10")], "- Refer a": [given(FIFTEEN, { anyOf: [[test("Fee", "more-than", "15")]], reason: FIFTEEN, authorityLevel: 1 })] };

  it("asks one time when each rule names the other one", () => {
    const review = open(listSpec(TEN, FIFTEEN), apart, BOTH);
    review.find();
    expect(review.now().items.map(({ open: why }) => why)).toEqual([["opposite"], []]);
  });

  it("names the rule of the other text while that rule stays", () => {
    const review = open(listSpec(TEN, FIFTEEN), apart, [[TEN, "other-amount", FIFTEEN]]);
    review.find();
    const other = review.item(FIFTEEN);
    expect(other.state).toBe("built");
    expect(review.item(TEN).opposite).toMatchObject([{ rules: [{ id: other.id, words: other.words, isOpen: false }] }]);
    expect(open().item(VET)).toBeTruthy();
    const alone = open();
    alone.find();
    expect(alone.item(VET).opposite).toMatchObject([{ rules: [] }]);
  });

  describe("build only this rule", () => {
    const only = (review: ReturnType<typeof open>) => review.act({ do: "only", id: review.item(TEN).id, others: review.item(TEN).opposite.flatMap(({ rules }) => rules.map(({ id }) => id)) });
    const start = (replies = apart, text = listSpec(TEN, FIFTEEN)) => open(text, replies, [[TEN, "other-amount", FIFTEEN]]);

    it("is one action, and its undo brings back the question and the two rules", () => {
      const review = start();
      review.act({ do: "level", ...ids(review, FIFTEEN), level: 4 });
      review.act({ do: "accept", ...ids(review, FIFTEEN) });
      review.find();
      const before = review.now().items;
      only(review);
      expect([review.item(TEN), review.item(FIFTEEN)]).toMatchObject([{ state: "built", open: [] }, { state: "left-out" }]);
      review.act({ do: "set-back", id: review.item(TEN).id });
      expect(review.now().items.map((item) => ({ ...item, back: [] }))).toEqual(before);
      expect(review.now().items.map(({ back }) => back.length)).toEqual([0, 1]);
      expect(review.item(TEN).open).toEqual(["opposite"]);
      // The next answer is about another rule, so the rule is no longer new on the page.
      review.act({ do: "accept", ...ids(review, TEN) });
      expect(review.now().items.flatMap(({ back }) => back)).toEqual([]);
    });

    it("brings back the other rule when the person then leaves out this one", () => {
      const review = start();
      review.find();
      only(review);
      review.act({ do: "leave-out", ...ids(review, TEN) });
      expect([review.item(TEN).state, review.item(FIFTEEN).state]).toEqual(["left-out", "built"]);
    });

    const changed = (more: object) => ({ ...apart, "- Refer over": [given(TEN, { anyOf: [[test("Dogs", "more-than", "10"), test("VetYN", "is", "Yes")]], reason: TEN, authorityLevel: 1, ...more })] });

    it("keeps the other rule out while the rule that stays is open after a new reading, and gives it back when the person leaves that rule out", () => {
      const review = start();
      review.find();
      only(review);
      review.read(changed({}));
      expect([review.item(TEN).open.includes("changed"), review.item(FIFTEEN).state]).toEqual([true, "left-out"]);
      review.act({ do: "leave-out", ...ids(review, TEN) });
      expect([review.item(TEN), review.item(FIFTEEN)]).toMatchObject([{ state: "left-out" }, { state: "built", back: [expect.any(String)] }]);
      const again = start();
      again.find();
      only(again);
      again.read(changed({}));
      again.act({ do: "accept", ...ids(again, TEN) });
      expect([again.item(TEN).state, again.item(FIFTEEN).state]).toEqual(["built", "left-out"]);
    });

    it("gives the other rule back when a new reading gives no rule for the one that stays", () => {
      const review = start();
      review.find();
      only(review);
      review.read({ ...apart, "- Refer over": [] });
      expect(review.item(TEN)).toBeUndefined();
      expect(review.item(FIFTEEN)).toMatchObject({ state: "built", back: [expect.any(String)] });
    });

    it("gives the other rule back when the rule that stays loses a pair", () => {
      const third = "Decline a boat with over 10 dogs";
      const review = start({ ...apart, "- Decline a": [decline(third, "Dogs", { anyOf: [[test("Dogs", "more-than", "10")]] })] }, listSpec(TEN, FIFTEEN, third));
      review.find();
      only(review);
      expect(review.item(FIFTEEN).state).toBe("left-out");
      review.act({ do: "pair", pairId: review.now().pairs[0]!.id, keep: review.item(third).id });
      expect([review.item(TEN).state, review.item(FIFTEEN).state, review.item(third).state]).toEqual(["left-out", "built", "built"]);
    });

    it("keeps the other rule out when the person leaves out the two rules in one action", () => {
      const review = start();
      review.find();
      only(review);
      review.act({ do: "leave-out", ids: [review.item(TEN).id, review.item(FIFTEEN).id] });
      expect([review.item(TEN).state, review.item(FIFTEEN).state]).toEqual(["left-out", "left-out"]);
    });

    it("does not set back a rule that the person left out before, or decided about later", () => {
      const review = start();
      review.act({ do: "leave-out", ...ids(review, FIFTEEN) });
      review.find();
      review.act({ do: "only", id: review.item(TEN).id, others: [review.item(FIFTEEN).id] });
      review.act({ do: "set-back", id: review.item(TEN).id });
      expect(review.item(FIFTEEN).state).toBe("left-out");
      const later = start();
      later.find();
      only(later);
      later.act({ do: "accept", ...ids(later, FIFTEEN) });
      later.act({ do: "leave-out", ...ids(later, FIFTEEN) });
      later.act({ do: "set-back", id: later.item(TEN).id });
      expect(later.item(FIFTEEN).state).toBe("left-out");
    });
  });

  it("names the wider rule that has the rule of the other text", () => {
    const WIDE = "Refer each boat with dogs or a fee";
    const fee = (quote: string, more: ReturnType<typeof test>[] = []) => given(quote, { anyOf: [[test("Fee", "more-than", "15"), ...more]], reason: quote, authorityLevel: 1 });
    const review = open(listSpec(TEN, FIFTEEN, WIDE), { "- Refer over": apart["- Refer over"]!, "- Refer a": [fee(FIFTEEN, [test("VetYN", "is", "Yes")])], "- Refer each": [fee(WIDE)] }, [[TEN, "other-amount", FIFTEEN]]);
    review.find();
    expect(review.item(FIFTEEN)).toBeUndefined();
    const wide = review.item(WIDE);
    expect(review.item(TEN).opposite).toMatchObject([{ rules: [{ id: wide.id, words: wide.words, isOpen: false, isWider: true }] }]);
    review.act({ do: "leave-out", ...ids(review, WIDE) });
    expect(review.item(TEN).opposite).toMatchObject([{ rules: [{ id: review.item(FIFTEEN).id, isWider: false }] }]);
  });

  it("asks nothing after the person left out one of the two", () => {
    const review = open(listSpec(TEN, FIFTEEN), apart, BOTH);
    review.find();
    review.act({ do: "leave-out", ...ids(review, FIFTEEN) });
    expect(review.item(TEN)).toMatchObject({ state: "built", opposite: [] });
    review.act({ do: "set-back", id: review.item(FIFTEEN).id });
    review.act({ do: "leave-out", ...ids(review, TEN) });
    expect(review.item(FIFTEEN)).toMatchObject({ state: "built", opposite: [] });
  });

  it("does not ask when the review has a pair for the two", () => {
    const review = open(listSpec(TEN, FIFTEEN), { "- Refer over": [over(TEN, "10")], "- Refer a": [over(FIFTEEN, "15")] }, BOTH);
    expect(review.now().pairs).toHaveLength(1);
    review.find();
    expect(review.now().items.flatMap(({ opposite }) => opposite)).toEqual([]);
  });

  it("does not answer the question with the choice for a pair of the rule", () => {
    const [first, second, third] = [TEN, FIFTEEN, "Twelve dogs is the limit for a boat."];
    const review = open(listSpec(first, second, third), { "- Refer over": [over(first, "10")], "- Refer a": [over(second, "15")] }, [[first, "other-amount", third]]);
    review.find();
    review.act({ do: "pair", pairId: review.now().pairs[0]!.id, keep: "both" });
    expect(review.item(first).open).toEqual(["opposite"]);
  });
});
