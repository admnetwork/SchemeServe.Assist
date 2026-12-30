import { expect, it } from "vitest";
import { NO_EDITS } from "../../domain/bundle/import-plan";
import { countEdits, withUnitsLeftOut } from "./edits";

it("counts each edit of the person one time, for the question before a leave", () => {
  expect(countEdits(NO_EDITS)).toBe(0);
  expect(countEdits({ ...NO_EDITS, schemeName: "Synth", publish: true })).toBe(2);
  expect(countEdits(withUnitsLeftOut({ ...NO_EDITS, schemeName: "Synth" }, ["a", "b"]))).toBe(3);
});
