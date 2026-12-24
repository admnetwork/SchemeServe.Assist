import { expect, it } from "vitest";
import { CAN_BUILD, canBuildText, cannotBuildText, PARTS_WITH_NO_CHANGE } from "./can-build";
import { OPS } from "./one-change";

// The text on what Assist can build follows the operations of the code (slice 13 Task 16).
it("has a place for each operation that the model can give", () => {
  expect(Object.keys(CAN_BUILD)).toEqual(expect.arrayContaining([...OPS]));
});

it("names the parts of a scheme that no operation changes", () => {
  expect(PARTS_WITH_NO_CHANGE).toEqual(["rule", "endorsement", "lookup", "rating", "document"]);
  expect(cannotBuildText()).toBe("a rule, an endorsement, a lookup, a rating, or a document");
});

it("names each change once, and nothing that is always blocked", () => {
  expect(canBuildText()).toMatch(/add a question.*change a system id/);
  expect(canBuildText()).not.toMatch(/clear|rule\b|endorsement/);
});
