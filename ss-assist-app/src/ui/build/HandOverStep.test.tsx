// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { reviewSet, withoutInsurer } from "../../../test/rules-review";
import { buildIds } from "../../domain/build/built-bundle";
import { withParts } from "../../domain/build/built-parts";
import { handOver } from "../../domain/build/hand-over";
import { HandOverStep, STEP_TEXT } from "./HandOverStep";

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

it("names what the zip holds", () => {
  expect(STEP_TEXT.downloadParts({ rules: true, rating: true })).toContain("the questions, the lookups, the rules, the endorsements, the rating, and the documents of the build");
  expect(STEP_TEXT.downloadParts({ rules: false, rating: false })).toContain("the questions, the lookups, and the documents of the build");
});
