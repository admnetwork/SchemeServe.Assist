import { expect, it } from "vitest";
import { readOf } from "../../../../test/rating-fixed";
import { cover, rate, schoolSet } from "../../../../test/rating-school";
import { exampleCases } from "./example-cases";

// A made-up scheme with two covers on one sum insured (slice 12 Part B Task 24).

it("keeps the sum of the first cover when another cover uses it too", () => {
  const got = readOf("# Riding School Scheme\n\n## 1. Rates\n\n- Saddles: 0.50%\n- Theft of saddles: 0.10%\n", schoolSet(), (id) => ({
    covers: [cover("Saddles", "SaddleValue", "SaddlesYN"), cover("Theft", "SaddleValue", "TicketsYN")],
    items: [rate("Saddles", "percent-of-sum-insured", id("- Saddles"), "0.50"), rate("Theft", "percent-of-sum-insured", id("- Theft"), "0.10")],
  }));
  expect(exampleCases(got.spec, schoolSet())[0]?.priced.answers).toMatchObject({ SaddlesYN: "Yes", TicketsYN: "No", SaddleValue: "400000" });
});
