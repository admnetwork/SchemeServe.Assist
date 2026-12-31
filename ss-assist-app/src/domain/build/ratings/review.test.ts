import { describe, expect, it } from "vitest";
import { PRICE_AMOUNTS } from "./rate-base";
import { caseOf, house } from "../../../../test/rating-case";
import { itemOf, specItems, specSet } from "../../../../test/rating-items";
import { checkItems } from "./check-items";
import { changeCovers, changeResult, leaveOut, type RatingEdit } from "./edits";
import { caseForCell, exampleCases } from "./example-cases";
import type { CellState, RatingSpec } from "./items";
import { EXAMPLE_IPT_RATE, reviewRating, settingEffects, withTax } from "./review";
import { RATING_SETTINGS } from "./settings";

// The example prices before and after a change (slice 12 Part B Task 20). The case is T1 of the draft key: a house with a
// buildings sum of 400,000 and no claims. By hand: 400 x 0.85 = 340.00, less 10% = 306.00, IPT of 12% = 36.72, and the
// fee of 50.00 give 392.72.

const set = specSet();
const T1 = [{ id: "t1", label: "T1", priced: caseOf([house()]) }];
const change = (id: string, label: string, to: CellState, edits: readonly RatingEdit[] = []) => {
  const read = specItems();
  return changeResult(read, edits, id, itemOf(read, id).cells.findIndex((cell) => cell.label === label), to);
};
const built = (value: string, more = {}): CellState => ({ state: "built", value, ...more });
const review = (edits: readonly RatingEdit[], { settings = RATING_SETTINGS, cases = T1, read = specItems() } = {}) => reviewRating({ read, set, edits, settings, cases });
const totals = ({ examples: [one] }: ReturnType<typeof review>) => ({ before: one!.before.kind === "price" || one!.before.kind === "part" ? one!.before.amounts.total : one!.before.text, now: one!.now.kind === "price" || one!.now.kind === "part" ? one!.now.amounts.total : one!.now.text, change: one!.change });

describe("The example prices", () => {
  it("are the same before a change", () => {
    expect(totals(review([]))).toEqual({ before: "392.72", now: "392.72", change: "0.00" });
  });

  it.each([
    // 400 x 0.95 = 380.00, less 10% = 342.00. IPT 41.04. 342.00 + 41.04 + 50.00.
    ["a rate", change("buildings-rate", "House", built("0.95")), "433.04", "40.32"],
    // 340.00 less 5% = 323.00. IPT 38.76.
    ["a discount", change("claims", "No claims in last 5 years", built("5", { discount: true })), "411.76", "19.04"],
    // 340.00 plus 10% = 374.00. IPT 44.88.
    ["a discount that is a loading now", change("claims", "No claims in last 5 years", built("10")), "468.88", "76.16"],
    // The discount does not change buildings: 340.00 + 40.80 + 50.00.
    ["the covers of a loading", changeCovers(specItems(), [], "claims", ["Contents"]), "430.80", "38.08"],
    ["an item that is left out", leaveOut(specItems(), [], "claims"), "430.80", "38.08"],
    // IPT of 10% on 306.00 = 30.60.
    ["the IPT rate", change("tax", "IPT", built("10")), "386.60", "-6.12"],
    ["the fee", change("fee", "New business policy fee", built("45")), "387.72", "-5.00"],
    // The minimum of 400: IPT 48.00.
    ["the minimum", change("policy-minimum", "Minimum policy premium", built("400")), "498.00", "105.28"],
  ])("show the change of %s", (_name, edits, now, difference) => {
    expect(totals(review(edits))).toEqual({ before: "392.72", now, change: difference });
  });

  it("show a case that refers with no price and no amount", () => {
    const one = review(change("buildings-rate", "House", { state: "refer" })).examples[0]!;
    expect(one.now).toMatchObject({ kind: "none", text: "Refers, no price." });
    expect(one.now).not.toHaveProperty("amounts");
    expect(one.change).toBeNull();
  });

  it("say that Assist has no price when a check fails", () => {
    const read = specItems();
    const found = review(change("buildings-rate", "House", built("0.95")), { read: { ...read, items: read.items.map((item) => (item.id === "alarm" ? { ...item, factors: [{ question: "MP_Nothing", kind: "answers" as const }] } : item)) } });
    expect(found.examples[0]!.now).toMatchObject({ kind: "unknown", text: "Assist has no price for this.", reasons: ["Alarm discount: The question set has no question MP_Nothing."] });
    expect(found.faults).toMatchObject([{ item: "alarm" }]);
  });
});

describe("The open decisions", () => {
  it("give the missing IPT rate first, with the rate of the examples as the default", () => {
    const found = review([]);
    expect(EXAMPLE_IPT_RATE).toBe("12");
// Each decision of the checks is in the list one time.
    expect(found.open.filter(({ item }) => item !== PRICE_AMOUNTS).map(({ item }) => item).sort()).toEqual(checkItems(specItems(), set).decisions.map(({ item }) => item).sort());
    expect(found.open).toContainEqual(expect.objectContaining({ item: "contents-rate", kind: "cell", cell: 6 }));
    expect(found.open[0]).toMatchObject({ kind: "ipt", cell: 0 });
    // The rating itself has no IPT until the person gives it.
    expect(found.rating.ok && found.rating.built.tables).not.toContain("IPT");
    const given = review(change("tax", "IPT", built("12")));
    expect(given.open.map(({ item }) => item)).not.toContain("tax");
    expect(given.rating.ok && given.rating.built.tables).toContain("IPT");
  });

  it("asks for the IPT rate also when the specification has no word of it", () => {
    const read: RatingSpec = { ...specItems(), items: specItems().items.filter(({ basis }) => basis !== "tax") };
    expect(review([], { read }).open[0]).toMatchObject({ kind: "ipt", item: "ipt" });
    const edits = changeResult(withTax(read), [], "ipt", 0, built("10"));
    expect(totals(review(edits, { read }))).toMatchObject({ now: "386.60" });
  });
});

describe("The effect of each default", () => {
  it("gives the other choice in pounds", () => {
    // IPT also on the fee: 42.72 in place of 36.72. Question 7 without Buildings: 430.80.
    const effects = settingEffects({ read: specItems(), set, edits: [], settings: RATING_SETTINGS, cases: T1 });
    expect(effects.iptOnFee).toEqual({ change: "6.00", example: "T1" });
    expect(effects.loadingCovers.Buildings).toEqual({ change: "38.08", example: "T1" });
    expect(effects.loadings).toEqual({ change: "0.00", example: "T1" });
  });
});

describe("The example cases", () => {
  it("have a price from both calculations, and one has two or more loadings", () => {
    const cases = exampleCases(specItems(), set);
    expect(cases.map(({ id }) => id)).toEqual(["one-cover", "each-cover", "loadings", "loadings-discount"]);
    const { examples } = review([], { cases });
    expect(examples.map(({ now }) => now.kind)).toEqual(["price", "price", "price", "price"]);
    const { loadings } = settingEffects({ read: specItems(), set, edits: [], settings: RATING_SETTINGS, cases });
    expect(loadings).not.toBeNull();
    expect(loadings?.change).not.toBe("0.00");
  });

  // "Two claims or total claims GBP 10,000 to GBP 25,000" is one sentence with one number, and it gives two rows that meet.
  // With two numbers the checks find an overlap, so the person must change both rows.
  // It makes a review for each cell, which is about 4 s of work. The limit has room for a machine with other work.
  it("have a case that uses each cell, so each change of a rate shows", { timeout: 60_000 }, () => {
    const read = specItems();
    const missed = read.items.filter(({ basis }) => basis !== "tax" && basis !== "commission").flatMap((item) =>
      item.cells.flatMap((cell, index) => {
        if (cell.state !== "built") return [];
        const edits = changeResult(read, [], item.id, index, { ...cell, value: String(Number(cell.value) + 1) });
        const priced = caseForCell(read, set, item.id, index)!;
        const [one] = review(edits, { cases: [{ id: "row", label: "row", priced }] }).examples;
        return one!.change === null || one!.change === "0.00" ? [`${item.id}: ${cell.label}`] : [];
      }),
    );
    expect(missed).toEqual(["claims: Two claims", "claims: Total claims GBP 10,000 to GBP 25,000"]);
    const both = [2, 3].reduce<RatingEdit[]>((edits, index) => changeResult(read, edits, "claims", index, built("20", { alsoRefers: true })), []);
    expect(review(both, { cases: [{ id: "row", label: "row", priced: caseForCell(read, set, "claims", 2)! }] }).examples[0]!.change).toMatch(/^[1-9]/);
  });
});
