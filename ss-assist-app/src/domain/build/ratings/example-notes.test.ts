import { describe, expect, it } from "vitest";
import { yesNo } from "../../../../test/rating-fixed";
import { COVERS, cover, school, schoolSet } from "../../../../test/rating-school";
import { exampleCases } from "./example-cases";
import { reviewRating, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// What an example price says about the covers with no price and about the smallest premium (slice 12 Part B Task 24).

const base = schoolSet();
const set = { ...base, questionPages: base.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, yesNo("TrailersYN"), yesNo("VetsYN")] } : page)) };
const notesOf = (covers = COVERS, least = "100") => {
  const { spec } = school((items) => items.map((item) => (item.basis === "minimum" ? { ...item, cells: item.cells.map((cell) => ({ ...cell, value: least })) } : item)), undefined, covers, set, (text) => text.replace("policy is £100", `policy is £${least}`));
  const read = withTax(spec);
  const found = reviewRating({ read, set, edits: [], settings: RATING_SETTINGS, cases: exampleCases(read, set), rules: { levels: [7] } });
  return found.examples.map(({ id, now }) => [id, "notes" in now ? now.notes : now]);
};

describe("An example price", () => {
  it("says nothing when each cover has a price above the smallest premium", () => {
    expect(notesOf().every(([, notes]) => Array.isArray(notes) && notes.length === 0)).toBe(true);
  });

  it("names the covers with no price in the examples of each cover", () => {
    const notes = Object.fromEntries(notesOf([...COVERS, cover("Trailers", null, "TrailersYN"), cover("Vets", null, "VetsYN")]));
    expect(notes["one-cover"]).toEqual([]);
    expect(notes["each-cover"]).toEqual(["This example leaves out Trailers and Vets, because the rating has no price for them."]);
  });

  it("says that the price has the smallest premium", () => {
    // The stables are 400,000 x 2 / 1,000 = 800.
    expect(Object.fromEntries(notesOf(COVERS, "5000"))["one-cover"]).toEqual(["The covers come to £800.00. The price has the smallest premium of the policy, £5,000.00."]);
  });
});
