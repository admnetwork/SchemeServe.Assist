import { describe, expect, it } from "vitest";
import { AROUND_MINIMUM, COVER_OFF, itemCases, OLD_QUOTES, TEN_PROPERTIES } from "../../../../test/rating-compare";
import { caseOf, house } from "../../../../test/rating-case";
import { specItems, specSet } from "../../../../test/rating-items";
import type { QuestionSet } from "../../question-set/types";
import type { RatingBody } from "../../change/rating-names";
import { buildRating } from "./build-rating";
import type { PriceCase } from "./case";
import { priceDifferences } from "./compare-prices";
import { expectedPrice } from "./expected-price";
import { prepareSet } from "./prepare-set";
import { priceRating } from "./price";
import { RATING_SETTINGS, type RatingSettings } from "./settings";

// Slice 12 Task 18: the two calculations agree for each cell, at each end of each band, and around the minimum. A fault in
// the rating makes them differ. This finds a fault of the builder, not a wrong idea of the engine (engine-facts.ts).

const spec = specItems();
type Setup = { set: QuestionSet; body: RatingBody; settings: RatingSettings };
function setup(change: Partial<RatingSettings>): Setup {
  const settings = { ...RATING_SETTINGS, ...change };
  const prepared = prepareSet(specSet(), spec, settings);
  if (!prepared.ok) throw new Error(prepared.reason);
  const built = buildRating(spec, prepared.prepared, { iptRate: "12", settings });
  if (!built.ok) throw new Error(built.reasons.join(" "));
  return { set: prepared.prepared.set, body: built.built.body, settings };
}
const CASES = itemCases(spec, specSet());

// Each case runs as a new case and as a second quote, because SchemeServe keeps the values of the quote before (F26).
function differences({ set, body, settings }: Setup, priced: PriceCase): string[] {
  const expected = expectedPrice(spec, priced, { iptRate: "12", settings });
  return OLD_QUOTES.flatMap((old) => {
    const calculated = priceRating(body, set, priced, { old });
    if (!calculated.ok || !expected.ok) throw new Error("no price");
    return priceDifferences(calculated.price, expected.price);
  });
}

// Nic, 2026-12-31: the person can switch each choice that SchemeServe can do.
const SWITCHES: [string, Partial<RatingSettings>][] = [
  ["the defaults", {}],
  ["loadings that add", { loadings: "add" }],
  ["IPT on the policy fee", { iptOnFee: true }],
  ["loadings on buildings only", { loadingCovers: ["Buildings"], theftExposedCovers: ["Buildings"] }],
  ["each switch at the same time", { loadings: "add", iptOnFee: true, loadingCovers: ["Contents"], theftExposedCovers: ["Buildings", "Contents"] }],
];

describe.each(SWITCHES)("the two calculations with %s", (_name, change) => {
  it.each(CASES)("agree for each cell and each band end of %s", (_, cases) => {
    const made = setup(change);
    expect(cases.length).toBeGreaterThan(5);
    for (const priced of cases) expect(differences(made, priced), JSON.stringify(priced)).toEqual([]);
  });

  it("agree at zero, and below, at, and above the minimum of the policy", () => {
    const made = setup(change);
    for (const priced of AROUND_MINIMUM) expect(differences(made, priced), priced.properties[0].MP_BuildingsSI).toEqual([]);
  });

  // 6 x 0.85 / 1000 = 0.0051. The rating rounds it to 0.01 and sets the minimum, and the items round it to 0.00.
  it("agree for a premium of less than one penny", () => {
    const made = setup(change);
    for (const sum of ["2", "5", "6", "11", "12", "13", "17", "18"]) expect(differences(made, caseOf([house({ BuildingsSI: sum })])), sum).toEqual([]);
  });

  it("agree for ten properties", () => {
    expect(differences(setup(change), TEN_PROPERTIES)).toEqual([]);
  });

  it("agree for a cover that is off and still has a sum", () => {
    const made = setup(change);
    for (const priced of COVER_OFF) expect(differences(made, priced), JSON.stringify(priced)).toEqual([]);
  });
});

it("a group that differs from its cover in capitals only is the same group", () => {
  const { set, body } = setup({});
  const calculated = priceRating(body, set, COVER_OFF[0]);
  const expected = expectedPrice(spec, COVER_OFF[0], { iptRate: "12" });
  if (!calculated.ok || !expected.ok) throw new Error("no price");
  const groups = Object.fromEntries(Object.entries(calculated.price.groups).map(([name, amount]) => [name.toLowerCase(), amount]));
  expect(priceDifferences({ ...calculated.price, groups }, expected.price)).toEqual([]);
});

describe("a fault in the rating", () => {
  const base = setup({});
  const actionOf = (rating: RatingBody, name: string, parameter: string | null, value?: string) => {
    const found = rating.tables.slice(1).flatMap(({ rows }) => rows).flatMap(({ actions }) => actions).find((action) => action.name === name && action.parameter === parameter && (value === undefined || action.value === value));
    if (!found) throw new Error(`no action ${name} ${String(parameter)}`);
    return found;
  };
  it.each<[string, (rating: RatingBody) => void]>([
    ["a rate that is not converted", (rating) => void (actionOf(rating, "SetRate", "MP_BuildingsSICalc", "0.085").value = "0.85")],
    ["a rate on the wrong cover", (rating) => void (actionOf(rating, "SetRate", "MP_ContentsSICalc", "0.2").parameter = "MP_BuildingsSICalc")],
    ["a discount with no minus", (rating) => void (actionOf(rating, "SetRate", "Claims_Buildings", "-10").value = "10")],
    ["a loading on one cover only", (rating) => void (actionOf(rating, "SetRate", "MP_UnoccupiedContents", "25").parameter = "MP_UnoccupiedBuildings")],
    ["a band that starts one day late", (rating) => rating.tables.forEach(({ rows }) => rows.forEach(({ conditions }) => conditions.forEach((one) => void (one.rangeMin === 31 && (one.rangeMin = 32)))))],
    ["a minimum with another amount", (rating) => void (actionOf(rating, "SetMinNet", null).value = "200")],
    ["another policy fee", (rating) => void (actionOf(rating, "SetFee", "PolicyFee").value = "25")],
    ["another commission", (rating) => rating.tables.at(-1)!.rows[0].actions.forEach((action) => void (action.value = "20"))],
    ["a minimum that also raises a premium of zero", (rating) => rating.tables.forEach(({ rows }) => rows.forEach((row) => void (row.actions[0].name === "SetMinNet" && (row.conditions = []))))],
    ["no cover table", (rating) => void rating.tables.splice(1, 1)],
    ["the minimum before the loadings", (rating) => void rating.tables.splice(1, 0, ...rating.tables.splice(rating.tables.findIndex(({ rows }) => rows[0].actions[0].name === "SetMinNet"), 1))],
    ["a cover with no condition on its answer", (rating) => void (rating.tables.find(({ rows }) => rows[0].actions[0].name === "SetCover" && rows[0].conditions.length === 1 && rows[0].actions[0].parameter === "MP_ContentsSICalc")!.rows[0].conditions = [])],
    ["an alarm discount with an error of 1%", (rating) => void (actionOf(rating, "SetRate", "MP_AlarmContents", "-5").value = "-5.05")],
    ...base.body.tables[0].rows[0].actions.map((action, index): [string, (rating: RatingBody) => void] => [`no reset ${action.name} of ${String(action.parameter)}`, (rating) => void rating.tables[0].rows[0].actions.splice(index, 1)]),
  ])("makes them differ: %s", (_, fault) => {
    const wrong = structuredClone(base);
    fault(wrong.body);
    expect([...AROUND_MINIMUM, ...COVER_OFF, ...CASES.flatMap(([, cases]) => cases)].some((priced) => differences(wrong, priced).length > 0)).toBe(true);
  });
});
