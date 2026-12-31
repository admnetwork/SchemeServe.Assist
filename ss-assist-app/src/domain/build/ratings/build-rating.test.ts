import { describe, expect, it } from "vitest";
import { baseItems, itemOf, specItems, specSet, STANDARD } from "../../../../test/rating-items";
import { checkedQuestionNames, rebuildLimits, unknownItemNames, type RatingRowBody } from "../../change/rating-names";
import { ratingNamesOf } from "../../bundle/target-scheme";
import { buildRating, OPEN_END, per1000ToPercent, type BuiltRating, type BuildRatingOptions } from "./build-rating";
import type { RatingSpec } from "./items";
import { prepareSet } from "./prepare-set";
import { RATING_SETTINGS, type RatingSettings } from "./settings";

// Slice 12 Task 17: the First Premium rating of the rating items.

function run(spec: RatingSpec, options: BuildRatingOptions = {}) {
  const result = prepareSet(specSet(), spec, options.settings);
  if (!result.ok) throw new Error(result.reason);
  return { prepared: result.prepared, result: buildRating(spec, result.prepared, options) };
}
function built(spec: RatingSpec = baseItems(), options: BuildRatingOptions = { iptRate: "12" }): BuiltRating {
  const { result } = run(spec, options);
  if (!result.ok) throw new Error(result.reasons.join(" "));
  return result.built;
}
const text = (row: RatingRowBody) =>
  [row.conditions, row.actions].map((items) => items.map(({ name, parameter, value }) => `${name}:${parameter} = ${value}`).join(", ")).join(" -> ");
const tableOf = (rating: BuiltRating, item: string) => rating.body.tables[rating.rows.find((row) => row.item === item)?.table ?? -1];

describe("per1000ToPercent", () => {
  it.each([["0.85", "0.085"], ["1.40", "0.14"], ["2", "0.2"], ["12.345", "1.2345"], ["0.05", "0.005"], ["100", "10"], ["0", "0"]])("moves the point of %s one place and keeps each decimal", (rate, percent) => {
    expect(per1000ToPercent(rate)).toBe(percent);
  });
});

describe("buildRating", () => {
  it("makes a First Premium rating of the main risk groups", () => {
    const { prepared, result } = run(baseItems(), { iptRate: "12" });
    expect(result.ok && result.built.body).toMatchObject({ riskGroupId: 0, recordType: "First Premium", insurerId: prepared.insurerId });
  });

  it("orders the tables: reset, cover and rate, loadings, minimum, fee, IPT, commission", () => {
    expect(built(specItems()).tables).toEqual([
      "Reset", "Sum insured of Buildings", "Buildings base rate", "Sum insured of Contents", "Contents base rate", "Alarm discount", "No minimum security", "Unoccupied property",
      "Flat roof", "Listed building", "Claims history", "Minimum policy premium", "New business policy fee", "IPT", "Commission",
    ]);
  });

  it("resets each charge and each loading before a table can have no match", () => {
    const { prepared, result } = run(specItems(), { iptRate: "12" });
    if (!result.ok) throw new Error("refused");
    const [reset] = result.built.body.tables;
    expect(reset.rows).toHaveLength(1);
    expect(reset.rows[0].conditions).toEqual([]);
    expect(reset.rows[0].actions.map(({ name, parameter, value }) => [name, parameter, value])).toEqual([
      ...prepared.groups.flatMap(({ charge }) => [["SetCover", charge, "0"], ["SetRate", charge, "0"]]),
      ...prepared.loads.map(({ name }) => ["SetRate", name, "0"]),
      ["SetFee", "AutoLoad_Total_Main", "0"],
    ]);
  });

  it("sets the sum insured only when the client wants the cover, and the rate with each decimal", () => {
    const rating = built();
    expect(rating.body.tables[1].rows.map(text)).toEqual(["Answer:MP_BuildingsCover = Yes -> SetCover:MP_BuildingsSICalc = [MP_BuildingsSI_Cover]"]);
    expect(text(tableOf(rating, "buildings-rate").rows[0])).toBe(`Answer:MP_PropertyType = House, Answer:MP_Construction = ${STANDARD} -> SetRate:MP_BuildingsSICalc = 0.085`);
  });

  it("uses a range for a number, with a large end for an open band, and never text only", () => {
    const rating = built(specItems());
    const conditions = tableOf(rating, "unoccupied").rows.map((row) => row.conditions[1]);
    expect(conditions).toEqual([
      { name: "Answer", parameter: "MP_EmptyDays", value: "31-90", columnIndex: 1, rangeMin: 31, rangeMax: 90 },
      { name: "Answer", parameter: "MP_EmptyDays", value: "91-180", columnIndex: 1, rangeMin: 91, rangeMax: 180 },
    ]);
    const spec = specItems();
    Object.assign(itemOf(spec, "claims").cells[4], { state: "built", value: "25" });
    itemOf(spec, "claims").source.text += " 25%";
    const open = tableOf(built(spec), "claims").rows.flatMap((row) => row.conditions).find(({ rangeMin }) => rangeMin === 3);
    expect(open).toMatchObject({ value: `3-${OPEN_END}`, rangeMax: OPEN_END });
  });

  it("makes a discount a loading with a negative number, on each cover of the loading", () => {
    const rows = tableOf(built(specItems()), "claims").rows;
    expect(rows[0].actions.map(({ parameter, value }) => [parameter, value])).toEqual([["Claims_Buildings", "-10"], ["Claims_Contents", "-10"]]);
    expect(rows[0].conditions[1]).toMatchObject({ parameter: "TotalClaims", value: "NOT_USED" });
  });

  it("makes one row for each answer of a cell", () => {
    const spec = baseItems();
    const rate = itemOf(spec, "contents-rate");
    rate.cells.splice(1, 1);
    rate.cells[0].when = [{ kind: "answers", answers: ["Let residential", "Let commercial"] }];
    expect(tableOf(built(spec), "contents-rate").rows.slice(0, 2).map((row) => [row.conditions[0].value, row.actions[0].value])).toEqual([["Let residential", "0.2"], ["Let commercial", "0.2"]]);
  });

  it("names the cell of each row, and makes no row for a cell that is not built", () => {
    const spec = specItems();
    const rating = built(spec);
    rating.body.tables.forEach((table, t) => expect(rating.rows.filter((row) => row.table === t)).toHaveLength(table.rows.length));
    const states = rating.rows.flatMap(({ item, cell }) => (item === undefined || cell === undefined ? [] : [itemOf(spec, item).cells[cell].state]));
    expect(new Set(states)).toEqual(new Set(["built"]));
    const cells = new Set(rating.rows.map(({ item, cell }) => `${item} ${cell}`));
    for (const item of spec.items) item.cells.forEach((cell, index) => expect(cells.has(`${item.id} ${index}`), `${item.id} ${cell.label}`).toBe(cell.state === "built"));
  });

  it("does not set IPT when nobody gave the rate, so the rate of the scheme stays", () => {
    const rating = built(baseItems(), {});
    expect(JSON.stringify(rating.body)).not.toContain('"IPT"');
    expect(JSON.stringify(built().body)).toContain('"IPT"');
  });

  it("gives the insurer commission of each risk group", () => {
    const { prepared, result } = run(baseItems());
    if (!result.ok) throw new Error("refused");
    const actions = tableOf(result.built, "commission").rows[0].actions.map(({ name, parameter, value }) => [name, parameter, value]);
    expect(actions).toEqual([prepared.mainId, ...prepared.groups.map(({ id }) => id)].map((id) => ["SetRate", `CommissionFromInsurer_${id}`, "25"]));
  });

  it("builds loadings that add: each one is an amount on the charge of the property", () => {
    const settings = { ...RATING_SETTINGS, loadings: "add" as const };
    const rating = built(specItems(), { iptRate: "12", settings });
    const amounts = (item: string) => tableOf(rating, item).rows[0].actions.map(({ name, parameter, value }) => [name, parameter, value]);
    expect(amounts("unoccupied")).toEqual([["SetFee", "MP_UnoccupiedBuildings", "[MP_BuildingsSICalc_Result]*25/100"], ["SetFee", "MP_UnoccupiedContents", "[MP_ContentsSICalc_Result]*25/100"]]);
    expect(amounts("claims")).toEqual([["SetFee", "MP_ClaimsBuildings", "0-[MP_BuildingsSICalc_Result]*10/100"], ["SetFee", "MP_ClaimsContents", "0-[MP_ContentsSICalc_Result]*10/100"]]);
    expect(tableOf(rating, "alarm").rows[1].actions[0].value).toBe("0-[MP_ContentsSICalc_Result]*75/1000");
  });

  it("builds IPT on the premium and the fee, after the fee", () => {
    const settings = { ...RATING_SETTINGS, iptOnFee: true };
    const rating = built(specItems(), { iptRate: "12", settings });
    expect(rating.body.tables[rating.tables.indexOf("IPT")].rows.map(text)).toEqual([" -> SetFee:IPT = RoundUp(([TotalPremiumNet_Result]+[PolicyFee_Result])*12/100, 2)"]);
    expect(rating.tables.indexOf("IPT")).toBeGreaterThan(rating.tables.indexOf("New business policy fee"));
  });

  it("sets the minimum only when there is a premium, and clears the old one first", () => {
    const rating = built();
    expect(rating.body.tables[rating.tables.indexOf("Minimum policy premium")].rows).toEqual([
      { conditions: [{ name: "Result", parameter: "TotalPremiumNet", value: `0.01-${OPEN_END}`, columnIndex: 0, rangeMin: 0.01, rangeMax: OPEN_END }], actions: [{ name: "SetMinNet", parameter: null, value: "250", columnIndex: 1 }] },
    ]);
    expect(rating.body.tables[0].rows[0].actions.at(-1)).toMatchObject({ name: "SetFee", parameter: "AutoLoad_Total_Main", value: "0" });
  });

  it.each<[string, Partial<RatingSettings>]>([["the defaults", {}], ["loadings that add and IPT on the fee", { loadings: "add", iptOnFee: true }]])("passes the checks of Part A against the prepared set, with no empty value: %s", (_, change) => {
    const { prepared, result } = run(specItems(), { iptRate: "12", settings: { ...RATING_SETTINGS, ...change } });
    if (!result.ok) throw new Error("refused");
    const { body } = result.built;
    expect(unknownItemNames(body)).toEqual([]);
    expect(rebuildLimits({ ratingId: 1, isMainRiskGroup: true, runIndexes: body.tables.map((_, index) => index), body })).toEqual([]);
    const names = new Set(ratingNamesOf(prepared.set).map((name) => name.toLowerCase()));
    expect(checkedQuestionNames(body).filter((name) => !names.has(name.toLowerCase()))).toEqual([]);
  });

  it.each([
    ["IPT on the fee with no IPT rate", { settings: { ...RATING_SETTINGS, iptOnFee: true } }, "Give the IPT rate. Without it, Assist cannot put IPT on the policy fee."],
    ["an IPT rate that is not a number", { iptRate: "12%" }, "The IPT rate 12% is not a plain number."],
  ])("refuses %s", (_, options, reason) => {
    expect(run(specItems(), options).result).toEqual({ ok: false, reasons: [reason] });
  });

  it("refuses items with a fault, and a fixed price for a cover with a sum insured", () => {
    const faulty = specItems();
    Object.assign(itemOf(faulty, "contents-rate").cells[0], { value: "2.01" });
    expect(run(faulty).result).toEqual({ ok: false, reasons: ["contents-rate: The source text does not give 2.01."] });
    const fixed = baseItems();
    itemOf(fixed, "contents-rate").basis = "fixed";
    expect(run(fixed).result).toEqual({ ok: false, reasons: ["contents-rate: Contents has a sum insured, so it cannot have a fixed price."] });
  });
});

describe("what the rating does not have", () => {
  const made = (change: (spec: ReturnType<typeof specItems>) => void, options: Parameters<typeof buildRating>[2] = { iptRate: "12" }) => {
    const spec = specItems();
    change(spec);
    const prepared = prepareSet(specSet(), spec);
    if (!prepared.ok) throw new Error(prepared.reason);
    const result = buildRating(spec, prepared.prepared, options);
    if (!result.ok) throw new Error(result.reasons.join(" "));
    return result;
  };
  const itemWith = (spec: ReturnType<typeof specItems>, id: string) => spec.items.find((one) => one.id === id)!;

  it("gives the open decisions", () => {
    expect(made(() => {}).decisions.map(({ item }) => item)).toEqual(["contents-rate", "tax"]);
    expect(made(() => {}).noRow).toEqual([]);
  });

  it("names each built cell with no row, and why", () => {
    const tax = (spec: ReturnType<typeof specItems>) => void Object.assign(itemWith(spec, "tax"), { cells: [{ label: "IPT", when: [], state: "built", value: "12" }], source: { section: "6.8", text: "IPT 12%" } });
    expect(made(tax).noRow).toEqual([]);
    expect(made(tax, {}).noRow).toEqual([{ item: "tax", label: "IPT", reason: "The rating does not set IPT. Give the IPT rate." }]);
    expect(made(tax, { iptRate: "10" }).noRow).toEqual([{ item: "tax", label: "IPT", reason: "The rating sets IPT of 10%, and the specification gives 12%." }]);
    expect(made((spec) => void (itemWith(spec, "listed").covers = [])).noRow).toEqual([{ item: "listed", label: "Grade II", reason: "The loading changes no cover of the rating." }]);
    const noContents = made((spec) => {
      spec.covers.pop();
      spec.items = spec.items.filter(({ id }) => id !== "contents-rate");
    });
    expect(noContents.noRow.map(({ item, label }) => [item, label])).toEqual([["alarm", "Monitored alarm"], ["alarm", "Police response alarm"]]);
  });
});
