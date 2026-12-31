import { describe, expect, it } from "vitest";
import { given } from "../../../../test/rule-match";
import { listSpec, reviewSet, runMatch } from "../../../../test/rules-review";
import { ruleResult, test } from "../../../../test/rule-result";
import { wordsText } from "../../rules/words";
import { specSections } from "../spec-sections";
import { decisionGroups } from "./decision-groups";
import { specEndorsements } from "./endorsement-record";
import { matchedUnits } from "./match";
import type { GivenResult } from "./match-reply";
import { ALL_ROWS_TEXT, checkResult } from "./result";
import { buildReview } from "./review";
import { NO_CHOICES } from "./review-choice";

// A rule on the rows of a table, when its text can be about all rows (slice 18). Synthetic values only.

const set = reviewSet();
const NO_HEAT = test("Kennels_HeatedYN", "is", "No");
const NO_ROOF = test("Kennels_Roof", "is-not", "Tile");
const rule = (quote: string, more: Partial<GivenResult> = {}) => given(quote, { kind: "decline", anyOf: [[NO_HEAT, NO_ROOF]], reason: "No heat and no roof", authorityLevel: null, ...more });

function review(quote: string, one: GivenResult) {
  const sections = specSections(listSpec(quote));
  const units = matchedUnits(runMatch(sections, { "- ": [one] }, set), set);
  return buildReview({ units, set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (text) => text }, NO_CHOICES);
}
const isAsked = (quote: string, one = rule(quote)) => review(quote, one).items[0]!.open.includes("untested");

describe("a decline on the rows of a table", () => {
  it.each(["Decline a site with neither heat nor a roof", "Decline when no kennel has heat", "Decline when none has heat", "Decline when not one kennel has heat", "Decline when all kennels are cold", "Decline when every kennel is cold", "Decline when there is not any heat"])("asks about all rows, with the effect in plain words: %s", (quote) => {
    const now = review(quote, rule(quote));
    expect(now.items[0]).toMatchObject({ state: "decision", open: ["untested"], question: "partly-tested", sources: [{ untested: ALL_ROWS_TEXT, untestedKinds: ["all-rows"] }] });
    expect(decisionGroups(now, () => []).groups).toMatchObject([{ kind: "partly-tested" }]);
  });

  it("keeps the words of the model, and adds the effect one time", () => {
    const quote = "Decline neither heat nor a roof, unless agreed";
    expect(review(quote, rule(quote, { untested: "An agreement.", untestedKinds: ["exception"] })).items[0]!.sources[0]).toMatchObject({ untested: `An agreement. ${ALL_ROWS_TEXT}`, untestedKinds: ["exception", "all-rows"] });
    const said = rule(quote, { untested: "It applies when one row matches.", untestedKinds: ["all-rows"] });
    expect(review(quote, said).items[0]!.sources[0]!.untested).toBe("It applies when one row matches.");
  });

  it("does not ask for a plain text, for a referral, or for a question outside a table", () => {
    expect(isAsked("Decline a kennel that is cold")).toBe(false);
    expect(isAsked("Decline a notice about nothing")).toBe(false);
    expect(isAsked("Refer neither heat nor a roof", rule("Refer neither heat nor a roof", { kind: "refer" }))).toBe(false);
    expect(isAsked("Decline when no vet visits", rule("Decline when no vet visits", { anyOf: [[test("VetYN", "is", "No")]] }))).toBe(false);
    expect(isAsked("Decline when there are no kennels", rule("Decline when there are no kennels", { anyOf: [[{ ...test("Kennels", "is", "0"), measure: "row-count" }]] }))).toBe(false);
  });
});

it("keeps the kind all-rows when the model gives no text for it", () => {
  const checked = (untested: string | null) => checkResult(ruleResult([[NO_HEAT]], { untested, untestedKinds: ["all-rows", "remark"] }), { set, endorsements: [] });
  for (const text of [null, " "]) expect(checked(text)).toMatchObject({ ok: true, result: { untested: ALL_ROWS_TEXT, untestedKinds: ["all-rows"] } });
});

it("says in the words of a rule on a column that one row is sufficient", () => {
  const wordsOf = (one: GivenResult) => review(one.quote, one).items[0]!.words.map((words) => wordsText(words!));
  expect(wordsOf(rule("Decline a kennel that is cold", { anyOf: [[NO_HEAT]] }))).toEqual(["Declines when the answer to “The HeatedYN” in “The Kennels” is No, in one or more rows"]);
  expect(wordsOf(rule("Decline when no vet visits", { anyOf: [[test("VetYN", "is", "No")]] }))).toEqual(["Declines when the answer to “The VetYN” is No"]);
});
