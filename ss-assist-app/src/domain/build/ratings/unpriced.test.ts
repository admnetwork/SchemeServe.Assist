import { describe, expect, it } from "vitest";
import { COVERS, cover, review, school, set } from "../../../../test/rating-school";
import type { QuestionSet } from "../../question-set/types";
import { question } from "../../../../test/question-set-builder";
import { ruleItems } from "../rules/record";
import { ratingReferrals } from "./hand-over-ratings";
import type { GivenCover } from "./reply";
import { withTax, reviewRating } from "./review";
import { RATING_SETTINGS } from "./settings";
import { EACH_CASE } from "./unpriced";

// The covers with no price and no question that chooses them, in a rating that has other prices (slice 12 Part B Task 26b). The scheme is made up.

const withCovers = (...more: GivenCover[]) => school(undefined, undefined, [...COVERS, ...more]);
const testsOf = (own: ReturnType<typeof review>, name: string) => {
  const sources = ratingReferrals(own).filter(({ result }) => result.reason?.startsWith(name));
  return ruleItems(sources, { set, authorityLevel: 1 }).flatMap(({ rules }) => rules.map(({ rule }) => rule.conditions.map(({ conditionTypeName, testValue }) => [conditionTypeName, testValue])));
};

describe("A cover with no price and no question", () => {
  const { spec } = withCovers(cover("Trophies", null, null), cover("Hats", null, null));

  it("gets a rule that always applies, and does not block", () => {
    const own = review([], { spec });
    expect(own.noPrice.map(({ cover: name, state, always }) => [name, state, always])).toEqual([["Trophies", "refers", true], ["Hats", "refers", true]]);
    expect(testsOf(own, "Trophies")).toEqual([[["Always Run", "true"]]]);
    expect(own.open.filter(({ label }) => label === "Trophies" || label === "Hats")).toEqual([]);
  });

  it("says one time that each case refers, with the covers that cause it", () => {
    const asked = review([], { spec }).open.filter(({ label }) => label === EACH_CASE);
    expect(asked).toEqual([expect.objectContaining({ does: "Refer each case", reason: "Each case of this scheme refers to an underwriter, because Trophies and Hats have no price, and no question says that the client wants them. You can take out the rule of each cover." })]);
    expect(asked[0]!.blocks).toBeUndefined();
  });

  it("goes when the person takes the rules out", () => {
    const read = withTax(spec);
    const own = reviewRating({ read, set, edits: [], settings: { ...RATING_SETTINGS, pricedWithout: ["Trophies", "Hats"] }, cases: [], rules: { levels: [7] } });
    expect(own.noPrice.map(({ state }) => state)).toEqual(["without", "without"]);
    expect(own.open.filter(({ label }) => label === EACH_CASE)).toEqual([]);
  });

  it("still blocks when the person imports with no rules", () => {
    const own = reviewRating({ read: withTax(spec), set, edits: [], settings: RATING_SETTINGS, cases: [], rules: { withoutRules: true } });
    expect(own.open.filter(({ label, blocks }) => blocks && label === "Trophies")).toHaveLength(1);
  });
});

describe("A cover with no price and an amount question", () => {
  const amounts: QuestionSet = { ...set, questionPages: set.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, question("TrophyValue", "Money")] } : page)) };
  const viewsOf = (own: QuestionSet, ...more: GivenCover[]) => reviewRating({ read: withTax(school(undefined, undefined, [...COVERS, ...more], own).spec), set: own, edits: [], settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } });

  it("refers when the amount is above zero, and also when it is empty", () => {
    const own = viewsOf(amounts, cover("Trophies", "TrophyValue", null));
    expect(own.noPrice).toMatchObject([{ cover: "Trophies", state: "refers" }]);
    expect(own.noPrice[0]!.always).toBeUndefined();
    const [source] = ratingReferrals(own);
    expect(source!.result.rules.map((tests) => tests.map(({ question: name, operator, testValue }) => [name, operator, testValue]))).toEqual([[["TrophyValue", "Greater_Than", "0"]], [["TrophyValue", "Equal_To", ""]]]);
    expect(own.open.filter(({ label }) => label === EACH_CASE)).toEqual([]);
  });

  it.each([
    ["another cover has the same question", cover("Trophies", "SaddleValue", null)],
    ["the question holds no money", cover("Trophies", "Horses", null)],
  ])("always applies when %s", (_, one) => {
    expect(viewsOf(amounts, one).noPrice).toMatchObject([{ cover: "Trophies", state: "refers", always: true }]);
  });
});
