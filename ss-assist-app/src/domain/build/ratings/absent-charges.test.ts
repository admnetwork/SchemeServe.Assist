import { describe, expect, it } from "vitest";
import { answers, givenCell, givenItem, type UnitId } from "../../../../test/rating-read";
import { readOf } from "../../../../test/rating-fixed";
import { COVERS, rate, set } from "../../../../test/rating-school";
import { reviewRating, withTax } from "./review";
import type { GivenCover, GivenItem } from "./reply";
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
    const agreed = review(got, [{ kind: "agree", item: one!.item, reason: one!.reason, label: one!.label }]);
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
