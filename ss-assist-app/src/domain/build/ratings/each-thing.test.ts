import { describe, expect, it } from "vitest";
import { list } from "../../../../test/rating-fixed";
import { answers, anyAnswer, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { caseOf, cover, COVERS, netsOf, review, school, set as schoolSet } from "../../../../test/rating-school";
import type { QuestionSet } from "../../question-set/types";
import type { GivenItem } from "./reply";
import { withTax, reviewRating } from "./review";
import { RATING_SETTINGS } from "./settings";

// An amount for each thing, times the answer of a number question (slice 12 Part B Task 24). The hand calculations are in the comments.

const set: QuestionSet = { ...schoolSet, questionPages: schoolSet.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions, list("VetLimit", "Low", "High")] } : page)) };
const TABLE = "\nThe vet cover costs this much for each horse:\n\n| Limit | Premium |\n| --- | --- |\n| Low | £12.50 |\n| High | £40 |";
const vets = (id: UnitId, more: Partial<GivenItem> = {}) =>
  givenItem("Vets", "flat-premium", [givenCell(id("| Low"), "Low", "12.50", [answers("Low"), anyAnswer]), givenCell(id("| High"), "High", "40", [answers("High"), anyAnswer])], { target: "cover", cover: "Vets", factors: [{ question: "VetLimit", fact: "The limit" }, { question: "Horses", fact: "The number of horses" }], alsoFrom: [id("The vet")], ...more });
const read = (item: (id: UnitId) => GivenItem = vets, text = TABLE) => school((items, id) => [...items.filter(({ label }) => label !== "Tickets"), item(id)], text, [...COVERS.slice(0, 2), cover("Vets", null, "TicketsYN")], set);
const nets = (spec: ReturnType<typeof read>["spec"], ...own: Record<string, string>[]) => netsOf(review(own.map((one) => caseOf({ SaddlesYN: "No", ...one })), { spec }, RATING_SETTINGS, set));

describe("An amount for each thing", () => {
  const { spec, aside, wrong } = read();

  it("is times the number, and works together with a limit", () => {
    expect([aside, wrong]).toEqual([[], []]);
    expect(spec.items.find(({ label }) => label === "Vets")).toMatchObject({ basis: "fixed", each: "Horses", factors: [{ question: "VetLimit" }] });
    // The stables are 400. 4 x 12.50, 4 x 40, 11 x 40, no horses, no vets, and 4 x 40 with the claims: 400 x 1.10 + 160. By default, a
    // loading does not change a fixed price.
    expect(nets(spec, { VetLimit: "Low" }, { VetLimit: "High" }, { VetLimit: "High", Horses: "11" }, { VetLimit: "High", Horses: "0" }, { VetLimit: "High", TicketsYN: "No" }, { VetLimit: "High", ClaimsYN: "Yes" })).toEqual(["450.00", "560.00", "840.00", "400.00", "400.00", "600.00"]);
  });

  it("gives equal prices in both calculations, and says which number it uses", () => {
    const own = reviewRating({ read: withTax(spec), set, edits: [], settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } });
    expect(own.faults).toEqual([]);
    expect(own.notEqual).toEqual([]);
    expect(own.open.filter(({ label }) => label === "Vets")).toEqual([expect.objectContaining({ kind: "check", does: "Use this number", reason: "The specification gives this premium for each one. The rating multiplies it by the answer of Horses." })]);
  });

  it("works with no limit", () => {
    const own = read((id) => givenItem("Vets", "flat-premium", [givenCell(id("The vet"), "Vets", "15", [anyAnswer])], { target: "cover", cover: "Vets", factors: [{ question: "Horses", fact: "The number of horses" }] }), "\nThe vet cover costs £15 for each horse.");
    expect(own.aside).toEqual([]);
    expect(nets(own.spec, {}, { Horses: "10" })).toEqual(["460.00", "550.00"]);
  });

  it.each([
    ["the number question is about another thing", vets, TABLE.replace("each horse", "each rider"), "rider"],
    ["the model named no number question", (id: UnitId) => vets(id, { factors: [{ question: "VetLimit", fact: "The limit" }], cells: vets(id).cells.map((cell) => ({ ...cell, when: cell.when.slice(0, 1) })) }), TABLE, "horse"],
  ])("does not build it when %s", (_, item, text, thing) => {
    expect(read(item, text).aside.map(({ reasons }) => reasons)).toEqual([[`The specification gives this premium for each ${thing}, and Assist can build a fixed premium for the policy only.`]]);
  });
});
