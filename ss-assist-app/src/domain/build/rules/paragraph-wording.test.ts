import { expect, it } from "vitest";
import { adds, reviewSet, runMatch, wording } from "../../../../test/rules-review";
import { specSections } from "../spec-sections";
import { specEndorsements } from "./endorsement-record";
import { matchedUnits } from "./match";
import { buildReview } from "./review";
import { NO_CHOICES } from "./review-choice";

// A trigger table with only the title, and the wording in a paragraph (slice 18). Synthetic values only.

it("is the record of the endorsement, also when the model names the endorsement at the row of the trigger too", () => {
  const set = reviewSet();
  const text = "## 5. Endorsements\n\n### 5.1 When they apply\n\n| Ref | Title | Goes on when |\n| --- | --- | --- |\n| K1 | Night alarm | No alarm |\n\n### 5.2 The wordings\n\nK1 Night alarm. Set the alarm each night.\n";
  const sections = specSections(text);
  const replies = { "| K1": [wording("| K1 | Night alarm |", "K1"), adds("No alarm", "K1")], "K1 Night": [wording("K1 Night alarm.", "K1")] };
  const { items } = buildReview({ units: matchedUnits(runMatch(sections, replies, set), set), set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (html) => html }, NO_CHOICES);
  expect(items.filter(({ kind }) => kind !== "unit").map(({ kind, state, can, endorsement }) => [kind, state, can.wording, endorsement?.text])).toEqual([["rule", "built", false, undefined], ["endorsement", "built", false, "Set the alarm each night."]]);
});
