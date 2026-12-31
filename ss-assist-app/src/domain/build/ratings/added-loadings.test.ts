import { describe, expect, it } from "vitest";
import { answers, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { caseOf, netsOf, rate, review, set, COVERS } from "../../../../test/rating-school";
import { readOf } from "../../../../test/rating-fixed";
import type { GivenItem } from "./reply";
import { RATING_SETTINGS } from "./settings";

// The loadings of one section that add, when the other loadings multiply (slice 12 Part B Task 24). Each text is made up. The hand
// calculations are in the comments.

const yes = (id: UnitId, name: string, start: string, value: string, question: string, when: [string, string], isDiscount = false): GivenItem =>
  givenItem(name, "loading", [givenCell(id(start), when[0], value, [answers(when[0])], { isDiscount }), givenCell(id(start), when[1], null, [answers(when[1])], { result: "no-change" })], { factors: [{ question, fact: name }] });
const read = (yardWords: string, groomWords = "") => readOf(`# Riding School Scheme\n\n## 1. Rates\n\n- The stables: £2.00 for each £1,000 of the value\n- Saddles: 0.50% of the value of the saddles\n\n## 2. Loadings of the yard\n\n- An alarm: 20% discount\n- Jumping: 50% loading\n\n${yardWords}\n\n## 3. Loadings of the past\n\n- Previous claims: 10% loading\n${groomWords}`, set, (id) => ({
  covers: [COVERS[0]!, COVERS[1]!],
  items: [
    rate("Stables", "rate-per-1000", id("- The stables"), "2.00"), rate("Saddles", "percent-of-sum-insured", id("- Saddles"), "0.50"),
    yes(id, "Alarm", "- An alarm", "20", "Yard_Alarm", ["Fitted", "None"], true), yes(id, "Jumping", "- Jumping", "50", "Discipline", ["Jumping", "Dressage"]), yes(id, "Previous claims", "- Previous", "10", "ClaimsYN", ["Yes", "No"]),
  ],
}));
const WORDS = "We sum these loadings and discounts together, and then we use the result.";
const cases = [caseOf({ ClaimsYN: "Yes", SaddlesYN: "No" }, [{ Yard_StableSI: "200000", Yard_Alarm: "Fitted" }]), caseOf({ ClaimsYN: "Yes" }, [{ Yard_StableSI: "200000", Yard_Alarm: "None" }])];
const asked = (found: ReturnType<typeof review>) => found.open.filter(({ label }) => label === "Loadings that add").map(({ reason, does, blocks }) => [reason, does, blocks]);

describe("A section whose loadings add", () => {
  it("adds them, multiplies the other ones, and asks with the words of the text", () => {
    const got = read(WORDS);
    expect([got.aside, got.wrong]).toEqual([[], []]);
    const found = review(cases, got);
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    // 400 x (1 - 0.20 + 0.50) x 1.10 = 572. Without the alarm: 400 x 1.50 x 1.10 = 660, and the saddles are 40 x 1.50 x 1.10 = 66.
    expect(netsOf(found)).toEqual(["572.00", "726.00"]);
    expect(asked(found)).toEqual([['The specification says: "We sum these loadings and discounts together, and then we use the result". The rating adds these percentages, and then uses the total once: Alarm and Jumping. Each other loading multiplies the premium. Say if this is correct.', "Add them", true]]);
  });

  it("can multiply all when the person chooses it", () => {
    const found = review(cases, read(WORDS), { ...RATING_SETTINGS, addAsText: false });
    // 400 x 0.80 x 1.50 x 1.10 = 528.
    expect(netsOf(found)).toEqual(["528.00", "726.00"]);
    expect(asked(found)).toEqual([]);
  });

  it("adds all with the switch for all the loadings", () => {
    const found = review(cases, read(WORDS), { ...RATING_SETTINGS, loadings: "add" });
    // 400 x (1 - 0.20 + 0.50 + 0.10) = 560. 440 x 1.60 = 704.
    expect(netsOf(found)).toEqual(["560.00", "704.00"]);
    expect([found.notEqual, asked(found)]).toEqual([[], []]);
  });

  it.each(["We do not sum these loadings together.", "Add the premiums of the covers together.", "Each loading is on the premium after the one before."])("multiplies when the text does not say it: %s", (words) => {
    const found = review(cases, read(words));
    expect(netsOf(found)).toEqual(["528.00", "726.00"]);
    expect(asked(found)).toEqual([]);
  });

  it("keeps two such sections apart", () => {
    const got = readOf(`# Riding School Scheme\n\n## 1. Rates\n\n- The stables: £2.00 for each £1,000 of the value\n\n## 2. Loadings of the yard\n\n- An alarm: 20% discount\n- Jumping: 50% loading\n\n${WORDS}\n\n## 3. Loadings of the past\n\n- Previous claims: 10% loading\n- Tickets sold: 30% loading\n\nThese percentages are added up.\n`, set, (id) => ({
      covers: [COVERS[0]!],
      items: [
        rate("Stables", "rate-per-1000", id("- The stables"), "2.00"), yes(id, "Alarm", "- An alarm", "20", "Yard_Alarm", ["Fitted", "None"], true), yes(id, "Jumping", "- Jumping", "50", "Discipline", ["Jumping", "Dressage"]),
        yes(id, "Previous claims", "- Previous", "10", "ClaimsYN", ["Yes", "No"]), yes(id, "Tickets sold", "- Tickets sold", "30", "TicketsYN", ["Yes", "No"]),
      ],
    }));
    const found = review([cases[0]!], got);
    expect([found.faults, found.notEqual]).toEqual([[], []]);
    // 400 x (1 - 0.20 + 0.50) x (1 + 0.10 + 0.30).
    expect(netsOf(found)).toEqual(["728.00"]);
    expect(asked(found)).toHaveLength(2);
  });
});
