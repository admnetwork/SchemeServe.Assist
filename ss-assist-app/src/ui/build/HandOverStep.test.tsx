// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { reviewSet, withoutInsurer } from "../../../test/rules-review";
import { buildIds } from "../../domain/build/built-bundle";
import { withParts } from "../../domain/build/built-parts";
import { handOver } from "../../domain/build/hand-over";
import type { LeftOutRule } from "../../domain/build/rules/decision-groups";
import { HandOverStep, STEP_TEXT } from "./HandOverStep";
import { LAST_LOOK_TEXT, LastLook } from "./LastLook";
import { RULES_TEXT } from "./rules-review-text";

afterEach(cleanup);

// The choice "Import with no rules" (slice 18 Task 9, review R1).
it("offers the import with no rules only when the build has a review of the rules, and gives the choice to the caller", () => {
  const build = withParts({ set: withoutInsurer(reviewSet()), lookups: [] }, { rules: () => ({}) });
  const state = handOver({ result: { build, importState: { reasons: [] } }, stopped: false, schemeName: "Kennels", fileKind: "specification" });
  const actions = { environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport: vi.fn() };
  const step = (more: object) => <HandOverStep build={build} reference={undefined} file="k.txt" fileKind="specification" name="Kennels" suggested={false} onName={vi.fn()} state={state} actions={actions} {...more} />;
  const { rerender } = render(step({}));
  expect(screen.queryByRole("checkbox", { name: STEP_TEXT.withoutRules })).toBeNull();
  const onChange = vi.fn();
  rerender(step({ withoutRules: { chosen: false, onChange } }));
  const box = screen.getByRole<HTMLInputElement>("checkbox", { name: STEP_TEXT.withoutRules });
  expect(box.checked).toBe(false);
  fireEvent.click(box);
  expect(onChange).toHaveBeenCalledWith(true);
  expect(screen.queryByRole("checkbox", { name: STEP_TEXT.withoutRatings })).toBeNull();
  const onRatings = vi.fn();
  rerender(step({ withoutRatings: { chosen: false, onChange: onRatings } }));
  fireEvent.click(screen.getByRole("checkbox", { name: STEP_TEXT.withoutRatings }));
  expect(onRatings).toHaveBeenCalledWith(true);
});

it("shows what the person left out, with the declines first, and the endorsements that an underwriter adds by hand", () => {
  const text = (quote: string) => [{ quote, sectionTitle: "2. Rules", reference: "R4" }];
  const leftOut: LeftOutRule[] = [
    { itemId: "1", kind: "refer", words: [], isLostPair: false, texts: text("Refer more than 20 dogs") },
    { itemId: "2", kind: "unread", words: [], isLostPair: false, texts: text("A text that failed") },
    { itemId: "3", kind: "endorsement", words: [], isLostPair: false, texts: text("| K-02 | Tin |") },
    { itemId: "4", kind: "decline", words: [], isLostPair: true, texts: text("Decline a thatch roof") },
    { itemId: "5", kind: "warning", words: [], isLostPair: false, texts: text("Warn about the roof") },
  ];
  const byHand = [{ identifier: "K-01", title: "Turf", isRuleLeftOut: true }, { identifier: "K-03", title: "Lead", isRuleLeftOut: false, onlyFor: [5] }];
  const { rerender } = render(<LastLook leftOut={leftOut} unbuilt={[{ itemId: "6", texts: text("Decline a bad vet") }]} byHand={byHand} insurers={[{ id: 5, name: "Aldgate" }]} />);
  const lines = within(screen.getByRole("list", { name: LAST_LOOK_TEXT.leftOut(5) })).getAllByRole("listitem").map(({ textContent }) => textContent!);
  expect(lines.map((line) => line.split(":")[0])).toEqual(["Decline", "Referral", "Warning", "Endorsement", "Text that Assist did not read"]);
  expect(lines[0]).toContain("“Decline a thatch roof”");
  expect(lines[0]).toContain(LAST_LOOK_TEXT.lostPair);
  expect(lines[1]).not.toContain(LAST_LOOK_TEXT.lostPair);
  expect(screen.getByText(LAST_LOOK_TEXT.declines(1))).toBeTruthy();
  const unbuilt = screen.getByRole("list", { name: LAST_LOOK_TEXT.unbuilt(1) });
  expect(unbuilt.textContent).toContain("“Decline a bad vet”");
  const hands = within(screen.getByRole("list", { name: RULES_TEXT.byHand(2) })).getAllByRole("listitem").map(({ textContent }) => textContent);
  expect(hands[0]).toContain(RULES_TEXT.byHandWhy.leftOut);
  expect(hands[1]).toContain(RULES_TEXT.byHandFor(["Aldgate"]));
  rerender(<LastLook leftOut={[]} unbuilt={[]} byHand={[]} insurers={[]} />);
  expect(screen.queryByRole("list")).toBeNull();
});

it("names what the zip holds", () => {
  expect(STEP_TEXT.downloadParts({ rules: true, rating: true })).toContain("the questions, the lookups, the rules, the endorsements, the rating, and the documents of the build");
  expect(STEP_TEXT.downloadParts({ rules: false, rating: false })).toContain("the questions, the lookups, and the documents of the build");
});
