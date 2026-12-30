import { expect, it } from "vitest";
import { notBuilt } from "../../src/domain/build/rules/not-built";
import { loadE4 } from "./build";

// The parts of the specification of E4 that Assist does not build yet (slice 18 Task 2). src/ must not import from eval/.

it("names the rules, the warnings, and the endorsements of the specification with their counts", () => {
  const { sections } = loadE4();
  const titleOf = (id: string) => sections.find((section) => section.id === id)!.title;
  const { parts, noBuild } = notBuilt(sections);
  expect(parts.map(({ kinds, rows, sectionIds }) => [kinds.join(), rows, sectionIds.map(titleOf)])).toEqual([
    ["referral", 22, ["7.1 Referral Rules"]],
    ["decline", 12, ["7.2 Decline Rules"]],
    ["warning", 6, ["7.3 Validation Warnings"]],
    ["endorsement", 20, ["8. Endorsements", "8.1 Endorsement Trigger Rules"]],
  ]);
  expect(noBuild.map(titleOf)).toEqual(["1. Purpose of this Specification"]);
});
