// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { decline, listSpec, refer, reviewSet, runMatch } from "../../../test/rules-review";
import { matchedUnits } from "../../domain/build/rules/match";
import { checkOpposites, comparedRules, type Opposite } from "../../domain/build/rules/opposite";
import type { OppositeKind } from "../../domain/build/rules/opposite-reply";
import { buildReview, type ReviewItem } from "../../domain/build/rules/review";
import { decide, NO_CHOICES, type ReviewAction } from "../../domain/build/rules/review-choice";
import { specSections } from "../../domain/build/spec-sections";
import { OppositesLine } from "./RulesReview";
import { RulesReviewItem, type ItemContext } from "./RulesReviewItem";
import { RULES_TEXT } from "./rules-review-text";

// The words of the check against the whole specification, on the page (slice 18). Synthetic values only.

configure({ reactStrictMode: true });
afterEach(cleanup);

const SET = reviewSet();
const [VET, OTHER] = ["Decline a boat with a vet for 3 days", "A boat with a vet for 5 days needs no contact with us"];
const SECTIONS = specSections(listSpec(VET, OTHER));
const UNITS = matchedUnits(runMatch(SECTIONS, { "- Decline a": [decline(VET, "VetYN")] }, SET), SET);
// The other text gives a rule too, with another question.
const TWO = matchedUnits(runMatch(SECTIONS, { "- Decline a": [decline(VET, "VetYN")], "- A boat": [refer(OTHER, "FenceYN", { authorityLevel: 1 })] }, SET), SET);
const itemAfter = (kind: OppositeKind, before: ReviewAction["do"][] = [], after: ReviewAction["do"][] = [], units = UNITS): ReviewItem => {
  const { found } = checkOpposites(comparedRules(units, SET, SECTIONS), SECTIONS, { rules: [{ id: "rule-1", against: [{ kind, quote: OTHER }] }] });
  let choices = NO_CHOICES;
  const reviewWith = (opposites: readonly Opposite[]) => buildReview({ units, set: SET, endorsements: { built: [], refused: [], unread: [] }, sections: SECTIONS, pictures: [], toPlain: (html) => html, opposites }, choices);
  const run = (actions: ReviewAction["do"][], opposites: readonly Opposite[]) => {
    for (const action of actions) choices = decide(choices, reviewWith(opposites), { do: action, ids: [reviewWith(opposites).items[0]!.id] } as ReviewAction);
  };
  run(before, []);
  run(after, found);
  return reviewWith(found).items[0]!;
};
function show(item: ReviewItem, more: Partial<ItemContext> = {}) {
  const [accept, leaveOut, buildOnly] = [vi.fn(), vi.fn(), vi.fn()];
  const context = { accept, leaveOut, buildOnly, run: (_row: unknown, _words: string, action: () => void) => action(), names: new Map(), pages: new Map(), insurers: [], titles: new Map(), suggestions: [], notAdded: [], groupOf: new Map(), questionDrafts: new Map(), places: [], canAsk: true, canRead: true, ...more } as unknown as ItemContext;
  render(<RulesReviewItem row={{ ...item, suggestionIds: [] }} label="The rule" isBroken={false} context={context} />);
  return { accept, leaveOut, buildOnly, own: within(screen.getByRole("group", { name: "The rule" })) };
}

it.each<[OppositeKind, string]>([
  ["opposite", `Another text of the specification gives another outcome for the same case: “${OTHER}”. From the section "1. Rules".`],
  ["other-amount", `Another text of the specification gives another amount for the same limit: “${OTHER}”. From the section "1. Rules".`],
])("asks about a text of the kind %s with its words and its section", (kind, words) => {
  const { own, accept } = show(itemAfter(kind));
  expect(own.getByText(RULES_TEXT.why.opposite)).toBeTruthy();
  expect(own.getByText(words)).toBeTruthy();
  expect(own.queryByText(RULES_TEXT.oppositeLater)).toBeNull();
  fireEvent.click(own.getByRole("button", { name: `${RULES_TEXT.acceptOpposite}: The rule` }));
  expect(accept).toHaveBeenCalledTimes(1);
  expect(own.getByRole("button", { name: /^Leave/ })).toBeTruthy();
});

it("names the rule of the other text, says that it stays, and takes one answer for both rules", () => {
  const item = itemAfter("opposite", [], [], TWO);
  const [other] = item.opposite[0]!.rules;
  const { own, buildOnly, leaveOut } = show(item);
  expect(own.getByText(/^The other text also gives a rule: “Refers when .*”\. That rule stays, also when you leave out this one\.$/)).toBeTruthy();
  expect(own.getByRole("button", { name: `${RULES_TEXT.acceptOpposites}: The rule` })).toBeTruthy();
  expect(own.queryByRole("button", { name: `${RULES_TEXT.leaveOut}: The rule` })).toBeNull();
  fireEvent.click(own.getByRole("button", { name: `${RULES_TEXT.onlyThis}: The rule` }));
  expect(buildOnly.mock.calls).toEqual([[item.id, [other!.id]]]);
  fireEvent.click(own.getByRole("button", { name: `${RULES_TEXT.onlyOther}: The rule` }));
  expect(leaveOut.mock.lastCall).toEqual([[item.id]]);
});

it("names a wider rule that has the rule of the other text, and does not offer to leave it out", () => {
  const item = itemAfter("opposite", [], [], TWO);
  const { own } = show({ ...item, opposite: item.opposite.map((one) => ({ ...one, rules: one.rules.map((rule) => ({ ...rule, isWider: true })) })) });
  expect(own.getByText(/^A wider rule covers the rule of the other text: “Refers when .*”\. That rule stays, also when you leave out this one\.$/)).toBeTruthy();
  expect(own.queryByRole("button", { name: `${RULES_TEXT.onlyThis}: The rule` })).toBeNull();
  expect(own.getByRole("button", { name: `${RULES_TEXT.acceptOpposites}: The rule` })).toBeTruthy();
});

it("says that the scheme already has the rule when the import came before the other text", () => {
  const item = itemAfter("opposite");
  const inBundle = item.sources.map((source) => source.id);
  const texts = (imported: ItemContext["imported"], now = item) => {
    const { own } = show(now, { imported });
    const found = [RULES_TEXT.inScheme("Kennels"), RULES_TEXT.sentToImport].map((text) => own.queryByText(text) !== null);
    cleanup();
    return found;
  };
  expect(texts([{ sourceIds: inBundle, scheme: "Kennels" }])).toEqual([true, false]);
  expect(texts([{ sourceIds: inBundle, scheme: undefined }])).toEqual([false, true]);
  expect(texts([{ sourceIds: ["other"], scheme: "Kennels" }])).toEqual([false, false]);
  expect(texts(undefined)).toEqual([false, false]);
  // The person answered before the import, so the import has that answer.
  expect(texts([{ sourceIds: inBundle, scheme: "Kennels" }], itemAfter("opposite", [], ["accept"]))).toEqual([false, false]);
});

it("says why a rule that the person accepted is open again", () => {
  const { own } = show(itemAfter("opposite", ["accept"]));
  expect(own.getByText(RULES_TEXT.oppositeLater)).toBeTruthy();
  expect(own.getByRole("button", { name: `${RULES_TEXT.acceptOpposite}: The rule` })).toBeTruthy();
});

it("keeps the other text on the page after the answer, with no question", () => {
  const { own } = show(itemAfter("opposite", [], ["accept"]));
  expect(own.queryByText(RULES_TEXT.why.opposite)).toBeNull();
  expect(own.getByText(/gives another outcome for the same case/)).toBeTruthy();
  expect(own.queryByRole("button", { name: `${RULES_TEXT.acceptOpposite}: The rule` })).toBeNull();
});

it("has a line for the state of the check, and a button for another try", () => {
  const runAgain = vi.fn();
  const line = render(<OppositesLine opposites={undefined} />);
  expect(line.container.textContent).toBe("");
  line.rerender(<OppositesLine opposites={{ check: undefined, missing: 0, runAgain }} />);
  expect(line.container.textContent).toBe("");
  line.rerender(<OppositesLine opposites={{ check: "running", missing: 0, runAgain }} />);
  expect(line.container.textContent).toBe(RULES_TEXT.opposites.running);
  expect(screen.queryByRole("button")).toBeNull();
  line.rerender(<OppositesLine opposites={{ check: "failed", missing: 0, runAgain }} />);
  expect(line.container.textContent).toContain(RULES_TEXT.opposites.failed);
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.opposites.again }));
  line.rerender(<OppositesLine opposites={{ check: "done", missing: 2, runAgain }} />);
  expect(line.container.textContent).toContain("The model did not compare 2 rules with the whole specification.");
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.opposites.again }));
  expect(runAgain).toHaveBeenCalledTimes(2);
  line.rerender(<OppositesLine opposites={{ check: "done", missing: 0, runAgain }} />);
  expect(line.container.textContent).toBe(RULES_TEXT.opposites.done);
});
