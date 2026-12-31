import { describe, expect, it } from "vitest";
import { kennelRuleSet, ruleResult, test } from "../../../../test/rule-result";
import { listSpec, refer, reviewSet, runMatch, withoutInsurer } from "../../../../test/rules-review";
import { specSections } from "../spec-sections";
import { specEndorsements } from "./endorsement-record";
import { matchedUnits } from "./match";
import { noPriceReferrals, noPriceRules, noPriceText, specReferrals, type NoPriceCover, type NoPriceInput } from "./no-price-rules";
import { bundleRules, type RuleSource } from "./record";
import { checkResult, type RuleResult } from "./result";
import { buildReview } from "./review";
import { decide, NO_CHOICES } from "./review-choice";

// The referral of each cover that has no price in the rating (slice 12 Part B Task 26b). All values are synthetic.

const set = kennelRuleSet();
const FENCE: NoPriceCover = { name: "Employers liability", chosenBy: [{ question: "FenceYN", answer: "Yes" }] };
const NO_QUESTION: NoPriceCover = { name: "Terrorism", chosenBy: [] };
const viewsOf = (covers: NoPriceCover[], more: Partial<NoPriceInput> = {}) => noPriceRules({ covers, set, rules: { levels: [7] }, pricedWithout: [], level: undefined, ...more });
const given = (result: RuleResult, more: Partial<RuleSource> = {}): RuleSource => {
  const checked = checkResult(result, { set, endorsements: [] });
  if (!checked.ok) throw new Error(JSON.stringify(checked.faults));
  return { result: checked.result, reference: "R8", ...more };
};

describe("the referral of a cover with no price", () => {
  it("is on by default, says why, and has the level of the person", () => {
    const views = viewsOf([FENCE]);
    expect(views).toMatchObject([{ cover: "Employers liability", state: "refers", level: 7 }]);
    const [built, ...others] = bundleRules(noPriceReferrals(views), { set, authorityLevel: 0 });
    expect(others).toEqual([]);
    expect(built!.record.body).toMatchObject({
      insurerId: 0,
      enabled: true,
      caseRecordType: "All",
      caseRecordStatus: "Quotation",
      conditions: [{ operator: "Equal_To", testValue: "Yes", parameters: [{ name: "QuestionName", value: "FenceYN" }] }],
      actions: [{ parameters: [{ name: "AuthLevel", value: "7" }, { name: "Reason", value: "Employers liability has no price in the rating. An underwriter must set it." }] }],
    });
  });

  it("gives one rule for each question that chooses the cover", () => {
    const two = { ...FENCE, chosenBy: [...FENCE.chosenBy, { question: "AlarmYN", answer: "Yes" }] };
    expect(noPriceReferrals(viewsOf([two])).map(({ result }) => result.rules.length)).toEqual([2]);
  });

  it("goes away with the switch of the cover, in each case of the letters", () => {
    const views = viewsOf([FENCE], { pricedWithout: ["employers Liability"] });
    expect(views).toMatchObject([{ state: "without" }]);
    expect(noPriceReferrals(views)).toEqual([]);
  });

  it.each([
    ["none", undefined],
    ["more than one", { levels: [5, 7] }],
  ])("asks for the level when the person chose %s, and takes the answer", (_, rules) => {
    expect(viewsOf([FENCE], { rules })).toMatchObject([{ state: "needs-level" }]);
    expect(viewsOf([FENCE], { rules, level: 6 })).toMatchObject([{ state: "refers", level: 6 }]);
    expect(viewsOf([FENCE], { rules, level: 11 })).toMatchObject([{ state: "needs-level" }]);
  });

  it("makes no second rule when a rule of the specification refers the same answer", () => {
    const same = given(ruleResult([[test("FenceYN", "is", "Yes")]]));
    const views = viewsOf([FENCE], { rules: { levels: [7], accepted: [same] } });
    expect(views).toMatchObject([{ state: "refers-already", references: ["R8"] }]);
    expect(noPriceReferrals(views)).toEqual([]);
    // The rule refers the case also when the person gives a price without the cover.
    expect(viewsOf([FENCE], { rules: { accepted: [same] }, pricedWithout: [FENCE.name] })).toMatchObject([{ state: "refers-already" }]);
  });

  it.each([
    ["with one more condition", given(ruleResult([[test("FenceYN", "is", "Yes"), test("AlarmYN", "is", "Yes")]]))],
    ["for another answer", given(ruleResult([[test("FenceYN", "is", "No")]]))],
    ["for one insurer", given(ruleResult([[test("FenceYN", "is", "Yes")]]), { insurerId: 7 })],
    ["that declines", given(ruleResult([[test("FenceYN", "is", "Yes")]], { kind: "decline", authorityLevel: null }))],
  ])("still makes the rule beside a rule %s", (_, one) => {
    expect(viewsOf([FENCE], { rules: { levels: [7], accepted: [one] } })).toMatchObject([{ state: "refers" }]);
  });

  it("gives no rule for a cover with no question, or with a question that no rule can test", () => {
    const wrong = { name: "Fire", chosenBy: [{ question: "GoneYN", answer: "Yes" }] };
    const views = viewsOf([NO_QUESTION, wrong]);
    expect(views).toMatchObject([{ state: "no-rule", reason: expect.stringContaining("no question") }, { state: "no-rule", reason: expect.stringContaining("GoneYN") }]);
    expect(noPriceReferrals(views)).toEqual([]);
  });

  it("gives no rule with the import with no rules", () => {
    const rules = { withoutRules: true, levels: [7], accepted: [given(ruleResult([[test("FenceYN", "is", "Yes")]]))] };
    expect(viewsOf([FENCE], { rules })).toMatchObject([{ state: "no-rule" }]);
    expect(viewsOf([FENCE], { rules, pricedWithout: [FENCE.name] })).toMatchObject([{ state: "without" }]);
  });

  it("has a text that names the cover", () => expect(noPriceText("Fire")).toBe("Fire has no price in the rating. An underwriter must set it."));
});

it("takes the level that the person chose in the review, and not a level of the specification", () => {
  const sections = specSections(listSpec("A rule", "B rule"));
  const reviewed = withoutInsurer(reviewSet());
  const units = matchedUnits(runMatch(sections, { "- A": [refer("A rule", "VetYN", { authorityLevel: null })], "- B": [refer("B rule", "FenceYN", { authorityLevel: 3 })] }, reviewed), reviewed);
  const reviewOf = (choices = NO_CHOICES) => buildReview({ units, set: reviewed, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (html) => html }, choices);
  expect(specReferrals(reviewOf()).levels).toEqual([]);
  const id = reviewOf().items.find(({ open }) => open.includes("level"))!.id;
  const now = specReferrals(reviewOf(decide(NO_CHOICES, reviewOf(), { do: "level", ids: [id], level: 6 })));
  expect(now.levels).toEqual([6]);
  expect(now.accepted).toHaveLength(2);
});
