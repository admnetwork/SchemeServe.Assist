import { expect, it } from "vitest";
import type { NoPriceView } from "../../domain/build/rules/no-price-rules";
import { noPriceLine } from "./rating-editor-words";

// The line of a charge that is not in the rating (slice 12 Part B Task 24).

type Refers = Extract<NoPriceView, { state: "refers" }>;
const view: Refers = { cover: "Young firms", chosenBy: [], state: "refers", level: 3, source: { reference: null } as Refers["source"] };

it("says what the rule tests, when Assist chose the question", () => {
  expect(noPriceLine({ ...view, about: 'The rule tests the question "Start".' })).toBe('A case with this cover or charge refers to an underwriter with the authority level 3. The rule tests the question "Start".');
  expect(noPriceLine(view)).toBe("A case with this cover or charge refers to an underwriter with the authority level 3.");
});

it("has its own words for a smallest premium", () => {
  expect(noPriceLine({ ...view, isMinimum: true })).toBe("A new policy or a renewal with a lower premium for this cover refers to an underwriter with the authority level 3.");
  expect(noPriceLine({ cover: "Least", chosenBy: [], state: "without", isMinimum: true })).toBe("A case can get a lower premium for this cover, and no rule refers it.");
});
