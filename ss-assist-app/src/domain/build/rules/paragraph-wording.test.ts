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

it("makes one item for each wording of a paragraph, each with its own words", () => {
  const set = reviewSet();
  const sections = specSections("## 5. Endorsements\n\n### 5.1 When they apply\n\n| Ref | Title | Goes on when |\n| --- | --- | --- |\n| K1 | Night alarm | No alarm |\n| K2 | Day alarm | No alarm |\n\n### 5.2 The wordings\n\nK1 Night alarm. Set the alarm each night.\nK2 Day alarm. Test the alarm each day.\n");
  const { items } = buildReview({ units: matchedUnits(runMatch(sections, { "K1 Night": [wording("K1 Night alarm.", "K1"), wording("K2 Day alarm.", "K2")] }, set), set), set, endorsements: specEndorsements(sections), sections, pictures: [], toPlain: (html) => html }, NO_CHOICES);
  const own = items.filter(({ kind }) => kind === "endorsement");
  expect(own.map(({ endorsement, sources }) => [endorsement!.identifier, sources[0]!.unit.text.slice(sources[0]!.quote?.start, sources[0]!.quote?.end)])).toEqual([["K1", "K1 Night alarm. Set the alarm each night."], ["K2", "K2 Day alarm. Test the alarm each day."]]);
  expect(new Set(items.map(({ id }) => id)).size).toBe(items.length);
});
