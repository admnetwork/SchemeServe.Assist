import { describe, expect, it } from "vitest";
import { caseOf, house } from "../../../../test/rating-case";
import { specItems, specSet } from "../../../../test/rating-items";
import type { QuestionSet } from "../../question-set/types";
import type { RatingBody } from "../../change/rating-names";
import { buildRating } from "./build-rating";
import type { PriceCase } from "./case";
import { priceDifferences } from "./compare-prices";
import { expectedPrice } from "./expected-price";
import type { RatingItem } from "./items";
import { prepareSet } from "./prepare-set";
import { priceRating } from "./price";
import { ratedQuestions } from "./questions";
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
const questions = ratedQuestions(specSet());

// The answers that a factor can need: each option, and each end of each band with the number on each side of it.
function answersOf(item: RatingItem, index: number): string[] {
  const { question, kind } = item.factors[index];
  if (kind === "answers") return questions.get(question)?.answers ?? [];
  const step = questions.get(question)?.controlType === "Number" ? 1 : 0.01;
  const ends = item.cells.flatMap(({ when }) => (when[index].kind === "range" ? [when[index].from, when[index].to] : [])).flatMap((end) => (end === undefined ? [] : [Number(end)]));
  const near = ends.flatMap((end) => [end - step, end, end + step]).filter((value) => value >= 0);
  return [...new Set(near.map((value) => String(Math.round(value * 100) / 100)))];
}

function casesOf(item: RatingItem): PriceCase[] {
  const all = item.factors.reduce<Record<string, string>[]>((sets, { question }, index) => sets.flatMap((one) => answersOf(item, index).map((value) => ({ ...one, [question]: value }))), [{}]);
  return ["90000", "294117.65", "731313.13"].flatMap((sum) =>
    all.map((answers) => {
      const priced = caseOf([house({ BuildingsSI: sum, ContentsCover: "Yes", ContentsSI: "12345.67" }), house({ PropertyType: "Flat" })]);
      for (const [name, value] of Object.entries(answers)) {
        if (name.startsWith("MP_")) priced.properties[0][name] = value;
        else priced.answers[name] = value;
      }
      return priced;
    }),
  );
}
const CASES = spec.items.filter(({ factors }) => factors.length > 0).map((item) => [item.id, casesOf(item)] as const);

// 250 / 0.9 / 0.00085 = 326,797.39: the sum that gives the policy minimum, with the discount for no claims.
const AROUND_MINIMUM = ["0", "1", "100000", "326790", "326797.39", "326800", "326830"].map((sum) => caseOf([house({ BuildingsSI: sum })]));

function differences({ set, body, settings }: Setup, priced: PriceCase): string[] {
  const calculated = priceRating(body, set, priced);
  const expected = expectedPrice(spec, priced, { iptRate: "12", settings });
  if (!calculated.ok || !expected.ok) throw new Error("no price");
  return priceDifferences(calculated.price, expected.price);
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

  it("agree for ten properties", () => {
    const ten = Array.from({ length: 10 }, (_, n) => house({ BuildingsSI: String(123456.78 + n * 7777.77), Listed: n % 2 === 0 ? "Grade II" : "Not listed", Security: n % 3 === 0 ? "No" : "Yes" }));
    expect(differences(setup(change), caseOf(ten, { ClaimCount: "2", TotalClaims: "8000" }))).toEqual([]);
  });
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
  ])("makes them differ: %s", (_, fault) => {
    const wrong = structuredClone(base);
    fault(wrong.body);
    expect([...AROUND_MINIMUM, ...CASES.flatMap(([, cases]) => cases)].some((priced) => differences(wrong, priced).length > 0)).toBe(true);
  });
});
