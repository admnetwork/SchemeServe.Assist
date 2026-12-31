import { describe, expect, it } from "vitest";
import { answers, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { readOf } from "../../../../test/rating-fixed";
import { caseOf, COVERS, rate, set } from "../../../../test/rating-school";
import { reviewRating, withTax } from "./review";
import type { GivenCover, GivenItem, GivenMatch } from "./reply";
import { RATING_SETTINGS } from "./settings";

// A loading for more than one cover, when one of these covers has a fault (slice 12 Part B Task 24). The other covers keep the loading. A
// charge that Assist cannot build gives a question, because the price of its covers is then wrong with no word.

const TEXT = `# Riding School Scheme

## 1. Rates

- The stables: £2.00 for each £1,000 of the value
- Saddles: 0.50% of the value of the saddles
- Tickets: £3.00 for each £1,000 of the ticket sales
- Previous claims: 10% loading on stables, saddles and tickets
- The least we charge for saddles is £25

## 2. Premiums

- A policy has a fee of £30
- Commission is 20% of the premium
`;
const claims = (id: UnitId, question: string | null, covers = ["Stables", "Saddles", "Tickets"]): GivenItem =>
  givenItem("Previous claims", "loading", [givenCell(id("- Previous"), "Claims", "10", [answers("Yes")]), givenCell(id("- Previous"), "None", null, [answers("No")], { result: "no-change" })], { covers, factors: [{ question, fact: "How the horses are kept" }] });
const read = (covers: GivenCover[], more: (id: UnitId) => GivenItem[]) =>
  readOf(TEXT, set, (id) => ({
    covers,
    items: [
      rate("Stables", "rate-per-1000", id("- The stables"), "2.00"),
      rate("Saddles", "percent-of-sum-insured", id("- Saddles"), "0.50"),
      rate("Tickets", "rate-per-1000", id("- Tickets"), "3.00"),
      ...more(id),
      givenItem("Policy fee", "fee", [givenCell(id("- A policy"), "Policy fee", "30")]),
      givenItem("Commission", "commission", [givenCell(id("- Commission"), "Commission", "20")]),
    ],
  }));
const review = ({ spec }: ReturnType<typeof read>, edits: Parameters<typeof reviewRating>[0]["edits"] = []) => reviewRating({ read: withTax(spec), set, edits, settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } });
const absent = (found: ReturnType<typeof review>) => found.open.filter(({ does }) => does === "Use the price without it");
// Horses is a number question, so it is no sum insured.
const BAD = COVERS.map((cover) => (cover.name === "Tickets" ? { ...cover, sumInsured: "Horses" } : cover));

describe("A loading for three covers", () => {
  it("stays on the good covers when one cover has a fault", () => {
    const got = read(BAD, (id) => [claims(id, "ClaimsYN")]);
    expect(got.wrong.map(({ given }) => given.label)).toEqual(["Tickets"]);
    expect(got.spec.items.find(({ label }) => label === "Previous claims")?.covers).toEqual(["Stables", "Saddles"]);
    expect(review(got).noPrice.map(({ cover, state }) => [cover, state])).toEqual([["Tickets", "refers"]]);
  });

  it("has the fault when each of its covers has one", () => {
    const got = read(BAD, (id) => [claims(id, "ClaimsYN", ["Tickets"])]);
    expect(got.wrong.map(({ given }) => given.label)).toEqual(["Tickets", "Previous claims"]);
    // The case with the cover refers, so there is no wrong price to ask about.
    expect(absent(review(got))).toEqual([]);
  });

  it("asks with a block when Assist cannot build it, and names the covers that have a price", () => {
    const got = read(BAD, (id) => [claims(id, null)]);
    const [one, ...more] = absent(review(got));
    expect([more, one?.label, one?.blocks]).toEqual([[], "Previous claims", true]);
    expect(one?.reason).toContain("The price of Stables and Saddles does not have it.");
    expect(one?.reason).toContain("No question asks this: How the horses are kept");
    const agreed = review(got, [{ kind: "agree", item: one!.item, reason: one!.agreeTo!, label: one!.label }]);
    expect([absent(agreed), agreed.agreed.map(({ label }) => label)]).toEqual([[], ["Previous claims"]]);
  });
});

describe("Another charge that is not in the rating", () => {
  it("asks about the smallest premium of a cover", () => {
    const got = read(COVERS, (id) => [givenItem("Smallest saddles premium", "minimum", [givenCell(id("- The least"), "Smallest", "25")], { target: "cover", cover: "Saddles" })]);
    expect(absent(review(got)).map(({ label, blocks }) => [label, blocks])).toEqual([["Smallest saddles premium", true]]);
  });

  it("asks about a second rate of a cover, and not about a repeat", () => {
    const second = (value: string) => read(COVERS, (id) => [rate("Saddles", "percent-of-sum-insured", id("- Saddles"), value, { label: "Saddles again" })]);
    expect(absent(review(second("0.50")))).toEqual([]);
    const other = read(COVERS, (id) => [rate("Saddles", "rate-per-1000", id("- Tickets"), "3.00", { label: "Saddles at shows" })]);
    expect(absent(review(other)).map(({ label }) => label)).toEqual(["Saddles at shows"]);
  });
});

describe("A case with a charge that is not in the rating", () => {
  // The value has no plain number, so the loading is not in the rating.
  const bad = (id: UnitId, question: string, when: GivenMatch, more: GivenItem["cells"] = []) => givenItem("Extra", "loading", [givenCell(id("- Previous"), "Extra", "half as much again", [when]), ...more], { covers: ["Stables"], factors: [{ question, fact: "The extra" }] });
  const byAnswer = (id: UnitId) => bad(id, "ClaimsYN", answers("Yes"), [givenCell(id("- Previous"), "None", null, [answers("No")], { result: "no-change" })]);
  const byAmount = (id: UnitId) => bad(id, "Horses", { answers: null, from: null, to: null });
  const cases = (own: Record<string, string>[]) => own.map((one, index) => ({ id: String(index), label: "", priced: caseOf(one) }));
  const reviewOf = (more: (id: UnitId) => GivenItem, own: Record<string, string>[] = [], pricedWithout: string[] = []) =>
    reviewRating({ read: withTax(read(COVERS, (id) => [more(id)]).spec), set, edits: [], settings: { ...RATING_SETTINGS, pricedWithout }, cases: cases(own), rules: { levels: [7] } });
  const viewsOf = (found: ReturnType<typeof reviewOf>) => found.noPrice.map(({ cover, chosenBy, state }) => [cover, chosenBy, state]);

  it("refers when an answer shows it", () => {
    const found = reviewOf(byAnswer, [{ ClaimsYN: "Yes" }, { ClaimsYN: "No" }]);
    expect(viewsOf(found)).toEqual([["Extra", [{ question: "ClaimsYN", answer: "Yes" }], "refers"]]);
    expect(found.examples.map(({ now }) => now.reasons)).toEqual([["Extra has no price."], []]);
    const [one] = absent(found);
    expect([one?.blocks, one?.reason.endsWith("A case with it refers to an underwriter.")]).toEqual([true, true]);
  });

  it("refers when its amount is above 0", () => {
    const found = reviewOf(byAmount, [{ Horses: "4" }, { Horses: "0" }]);
    expect(viewsOf(found)).toEqual([["Extra", [], "refers"]]);
    expect(found.examples.map(({ now }) => now.reasons)).toEqual([["Extra has no price."], []]);
  });

  it("has a price with no referral after the choice of the person, and keeps the answer", () => {
    const first = absent(reviewOf(byAnswer))[0]!;
    const found = reviewOf(byAnswer, [{ ClaimsYN: "Yes" }], ["Extra"]);
    expect(viewsOf(found)[0]![2]).toBe("without");
    expect(found.examples[0]!.now.reasons).toEqual([]);
    expect(absent(found)[0]).toMatchObject({ agreeTo: first.agreeTo, reason: expect.stringContaining("You chose to price a case with it, with no referral.") });
  });

  it("says so when no question shows it", () => {
    const found = reviewOf((id) => claims(id, null));
    expect(found.noPrice).toEqual([]);
    expect(absent(found)[0]?.reason).toContain("Assist cannot see which cases have it, so none refers for it.");
  });

  const loading = (id: UnitId, label: string, question: string | null, cells: GivenItem["cells"]) => givenItem(label, "loading", cells, { covers: ["Stables"], factors: [{ question, fact: "The extra" }] });
  const BAD_VALUE = "half as much again";
  const two = (first: (id: UnitId) => GivenItem, second: (id: UnitId) => GivenItem) =>
    reviewRating({ read: withTax(read(COVERS, (id) => [first(id), second(id)]).spec), set, edits: [], settings: RATING_SETTINGS, cases: [], rules: { levels: [7] } });

  it("gives each of two charges with one label its own words", () => {
    const hidden = (id: UnitId) => loading(id, "Extra", "Horses", [givenCell(id("- Previous"), "Ten or more", BAD_VALUE, [{ answers: null, from: "10", to: null }])]);
    const found = two(byAnswer, hidden);
    expect(viewsOf(found)).toEqual([["Extra", [{ question: "ClaimsYN", answer: "Yes" }], "refers"]]);
    expect(absent(found).map(({ reason }) => /none refers for it\.$/.test(reason))).toEqual([false, true]);
    expect(new Set(absent(found).map(({ item, label }) => `${item} ${label}`)).size).toBe(2);
  });

  it("refers a charge that has the name of a cover with a price", () => {
    const found = reviewOf((id) => ({ ...byAnswer(id), label: "Saddles" }), [{ ClaimsYN: "Yes" }]);
    expect(viewsOf(found)).toEqual([["Saddles (2)", [{ question: "ClaimsYN", answer: "Yes" }], "refers"]]);
    expect(found.examples[0]!.now.reasons).toEqual(["Saddles (2) has no price."]);
    expect(absent(found).map(({ label, reason }) => [label, reason.endsWith("A case with it refers to an underwriter.")])).toEqual([["Saddles (2)", true]]);
  });

  const refer = (id: UnitId, label: string, when: GivenMatch[]) => givenCell(id("- Previous"), label, null, when, { result: "refer" });
  it("also refers the rows of the charge that refer", () => {
    const found = reviewOf((id) => loading(id, "Extra", "Discipline", [givenCell(id("- Previous"), "Dressage", BAD_VALUE, [answers("Dressage")]), refer(id, "Jumping", [answers("Jumping")])]), [{ Discipline: "Jumping" }]);
    expect(viewsOf(found)).toEqual([["Extra", ["Dressage", "Jumping"].map((answer) => ({ question: "Discipline", answer })), "refers"]]);
    expect(found.examples[0]!.now.reasons).toEqual(["Extra has no price."]);
  });

  it("names a row that refers on another question, because no rule refers it", () => {
    const ANY = { answers: null, from: null, to: null };
    const found = reviewOf((id) => ({
      ...loading(id, "Extra", "Discipline", [givenCell(id("- Previous"), "Dressage", BAD_VALUE, [answers("Dressage"), ANY]), refer(id, "Claims before", [ANY, answers("Yes")])]),
      factors: [{ question: "Discipline", fact: "The kind" }, { question: "ClaimsYN", fact: "Claims" }],
    }));
    expect(viewsOf(found)).toEqual([["Extra", [{ question: "Discipline", answer: "Dressage" }], "refers"]]);
    expect(absent(found)[0]?.reason).toMatch(/A case with it refers to an underwriter\. The specification also refers "Claims before", and this rule does not\.$/);
  });

  it("asks one question for an import with no rules", () => {
    const found = reviewRating({ read: withTax(read(COVERS, (id) => [byAnswer(id)]).spec), set, edits: [], settings: RATING_SETTINGS, cases: [], rules: { withoutRules: true } });
    expect(found.open.filter(({ label, blocks }) => blocks && label === "Extra").map(({ reason }) => reason)).toEqual([expect.stringContaining("No rule refers a case with it.")]);
  });
});
