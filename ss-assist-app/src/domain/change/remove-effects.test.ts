import { describe, expect, it } from "vitest";
import { validSet } from "../../../test/question-set-builder";
import { removeEffects } from "./remove-effects";

// The fixture: question trigger 1 on Page1 targets StockItems and tests ShopType. Validator 1 on Page1 tests ShopName.
// Page trigger 1 tests ShopType.

function kinds(formName: string): string[] {
  return removeEffects(validSet(), formName).map((effect) => `${effect.kind} ${effect.index}`);
}

describe("removeEffects", () => {
  it("finds a question trigger whose target is the question", () => {
    expect(kinds("StockItems")).toEqual(["trigger-target 0"]);
  });

  it("finds a question trigger and a page trigger whose rule tests the question", () => {
    expect(kinds("ShopType")).toEqual(["trigger-test 0", "page-trigger-test 0"]);
  });

  it("matches a rule of a trigger without case, as Core resolves a test question", () => {
    expect(kinds("shoptype")).toEqual(["trigger-test 0", "page-trigger-test 0"]);
  });

  it("finds a validator whose rule tests the question, with an exact match", () => {
    expect(kinds("ShopName")).toEqual(["validator 0"]);
    expect(kinds("shopname")).toEqual([]);
  });
});
