import { describe, expect, it } from "vitest";
import { kennelSet, kennelSpec, kennelSpecOthers } from "../../../../test/rating-kennel";
import { ratingCsv } from "../../bundle/rating-csv";
import { ratingCsvItems } from "../../bundle/rating-lookups";
import type { RatingBody } from "../../change/rating-names";
import { changeResult } from "./edits";
import { exampleCases } from "./example-cases";
import { expectedPrice } from "./expected-price";
import type { RatingSpec } from "./items";
import { priceRating } from "./price";
import { ratingOf, reviewRating, withTax } from "./review";
import { RATING_SETTINGS, type RatingSettings } from "./settings";
import type { QuoteType } from "./quote-types";

// The Adjustment and the Renewal rating (slice 12 Part B Task 26). The kennel specification has 1.20 for each £1,000 of brick buildings and
// 2.50 for each £1,000 of the contents of a boarding kennel. The fees are 35, 25, and 50, and the uplift is 5%.

const SET = kennelSet();
const READ = withTax(kennelSpecOthers());
const [ONE, EACH] = exampleCases(READ, SET);

function rated(type: QuoteType, { spec = READ, settings = RATING_SETTINGS, iptRate = "12" }: { spec?: RatingSpec; settings?: RatingSettings; iptRate?: string } = {}) {
  const { rating, prepared } = ratingOf(spec, SET, settings, iptRate, type);
  if (!rating.ok || prepared === undefined) throw new Error(rating.ok ? "no set" : rating.reasons.join(" "));
  return { body: rating.built.body, set: prepared.set };
}
const actionsOf = ({ tables }: RatingBody) => tables.flatMap(({ rows }) => rows).flatMap(({ actions }) => actions);
const valuesOf = (body: RatingBody, parameter: string) => actionsOf(body).filter((one) => one.parameter === parameter).map(({ name, value }) => [name, value]);
const isUplift = ({ parameter }: { parameter?: string | null }) => String(parameter).startsWith("RenewalUplift");

describe("The rating of each type", () => {
  it("has its own record type and its own fee", () => {
    const found = (["new-business", "adjustment", "renewal"] as const).map((type) => {
      const { body } = rated(type);
      return [body.recordType, valuesOf(body, "PolicyFee")];
    });
    expect(found).toEqual([
      ["First Premium", [["SetFee", "35"]]],
      ["Adjustment", [["SetFee", "25"]]],
      ["Renewal", [["SetFee", "50"]]],
    ]);
  });

  it("uses the fee of a new policy when the specification gives no other one", () => {
    const spec = withTax(kennelSpec());
    expect(valuesOf(rated("adjustment", { spec }).body, "PolicyFee")).toEqual([["SetFee", "35"]]);
  });

  it("has the price of the current rates and then the uplift, for a renewal only", () => {
    const totals = (["new-business", "renewal"] as const).map((type) => {
      const { body, set } = rated(type);
      return [ONE, EACH].map(({ priced }) => {
        const price = priceRating(body, set, priced);
        const expected = expectedPrice(READ, priced, { iptRate: "12", type });
        expect(expected.ok && price.ok && expected.price.total).toBe(price.ok && price.price.total);
        return price.ok ? price.price.total : price.reason;
      });
    });
    // Buildings 400 x 1.20 = 480.00, and contents 50 x 2.50 = 125.00.
    // New: 480.00 + 57.60 + 35 = 572.60, and 605.00 + 72.60 + 35 = 712.60.
    // Renewal: 504.00 + 60.48 + 50 = 614.48, and 635.25 + 76.23 + 50 = 761.48.
    expect(totals).toEqual([["572.60", "712.60"], ["614.48", "761.48"]]);
  });

  it("reads back from its file as the same rating", () => {
    for (const type of ["adjustment", "renewal"] as const) {
      const { body } = rated(type);
      const file = ratingCsv(body);
      const cells = body.tables.flatMap(({ rows }) => rows).flatMap(({ conditions, actions }) => [...conditions, ...actions].map(({ name, parameter, value }) => ({ name, parameter, value })));
      expect(file.ok && ratingCsvItems(file.csv).map(({ name, parameter, value }) => ({ name, parameter, value }))).toEqual(cells);
    }
  });

  it("changes in each of the three when the person changes a rate of a new policy", () => {
    const read = READ;
    const { spec } = reviewRating({ read, set: SET, edits: changeResult(read, [], "kennel-buildings", 0, { state: "built", value: "1.30" }), settings: RATING_SETTINGS, cases: [] });
    for (const type of ["new-business", "adjustment", "renewal"] as const) expect(JSON.stringify(rated(type, { spec }).body)).toContain('"0.13"');
  });
});

describe("The uplift when two loadings add", () => {
  const settings: RatingSettings = { ...RATING_SETTINGS, loadings: "add" };

  it("is a rate on the premium with its loadings, and it comes last", () => {
    const priced = { ...ONE!.priced, properties: ONE!.priced.properties.map((row) => ({ ...row, MP_NumberOfDogs: "30" })) };
    const { body, set } = rated("renewal", { settings });
    // 480.00 x 1.15 x 1.05 = 579.60. IPT 69.55, fee 50.
    expect(priceRating(body, set, priced)).toMatchObject({ ok: true, price: { net: "579.60", total: "699.15" } });
    expect(expectedPrice(READ, priced, { iptRate: "12", type: "renewal", settings })).toMatchObject({ ok: true, price: { net: "579.60", total: "699.15" } });
    expect(actionsOf(body).filter(isUplift).map(({ name, value }) => [name, value]).slice(-2)).toEqual([["SetRate", "5"], ["SetRate", "5"]]);
    const names = set.riskGroups.find(({ name }) => name === "Buildings")!.modifiers.map(({ formName }) => formName);
    expect(names.at(-1)).toMatch(/^RenewalUplift/);
  });
});

describe("The Adjustment rating", () => {
  it("does not touch the uplift, because the case of a renewed policy has it", () => {
    expect(actionsOf(rated("adjustment").body).some(isUplift)).toBe(false);
    expect(actionsOf(rated("new-business").body).filter(isUplift).map(({ value }) => value)).toEqual(["0", "0"]);
  });

  // Core takes the difference of each charge. For IPT it uses the rate, and an amount with no rate stays the IPT of the full term.
  it("sets IPT as a rate, also when IPT is on the fee", () => {
    const settings = { ...RATING_SETTINGS, iptOnFee: true };
    expect(valuesOf(rated("adjustment", { settings }).body, "IPT")).toEqual([["SetRate", "12"]]);
    expect(valuesOf(rated("renewal", { settings }).body, "IPT")[0]![0]).toBe("SetFee");
  });
});

describe("The example prices", () => {
  const others = (edits = changeResult(READ, [], "none", 0, { state: "refer" })) => reviewRating({ read: READ, set: SET, edits, settings: RATING_SETTINGS, cases: exampleCases(READ, SET) }).others;
  const totals = (edits?: Parameters<typeof others>[0]) => others(edits).map(({ type, now, change }) => [type, "amounts" in now ? now.amounts.total : now.text, change]);

  it("have one case for each type", () => {
    // The adjustment adds the contents for half of the year: 125.00 / 2 = 62.50. IPT 7.50, fee 25.
    expect(totals()).toEqual([["adjustment", "95.00", "0.00"], ["renewal", "761.48", "0.00"]]);
  });

  it("show what a change of a fee does", () => {
    expect(totals(changeResult(READ, [], "adjustment-fee", 0, { state: "built", value: "30" }))).toEqual([["adjustment", "100.00", "5.00"], ["renewal", "761.48", "0.00"]]);
  });
});
