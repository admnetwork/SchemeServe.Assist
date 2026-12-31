import { describe, expect, it } from "vitest";
import { baseItems, itemOf, specItems, specSet } from "../../../../test/rating-items";
import { questionSetRecords } from "../../bundle/question-set";
import { ratingNamesOf } from "../../bundle/target-scheme";
import type { RatingSpec } from "./items";
import { FIRST_GROUP_ID, prepareSet, SOURCE_INSURER_ID, type PreparedSet } from "./prepare-set";
import { RATING_SETTINGS } from "./settings";

// Slice 12 Task 16: the risk groups, the charges, and the loadings that the rating needs.

function prepared(spec: RatingSpec = specItems(), set = specSet(), settings = RATING_SETTINGS): PreparedSet {
  const result = prepareSet(set, spec, settings);
  if (!result.ok) throw new Error(result.reason);
  return result.prepared;
}
const properties = ({ set }: PreparedSet) => set.questionPages[0].questions[0];

describe("prepareSet", () => {
  it("gives the same set as today when there is no rating item", () => {
    const set = specSet();
    expect(prepared({ covers: [], items: [] }, set).set).toEqual(set);
  });

  it("adds a group and a charge for each cover, and the loading of the policy minimum", () => {
    const base = prepared(baseItems());
    expect(base.set.riskGroups.map(({ name, position }) => [name, position])).toEqual([["Main", 0], ["Buildings", 1], ["Contents", 2]]);
    expect(properties(base).charges).toEqual([
      { coverSourceColumnName: "setInRatingFile", rateOrFixedAmount: "Rate", defaultValue: 0, cancellationAction: "ProRata", riskGroup: "Buildings", name: "Buildings SI", formName: "BuildingsSICalc" },
      { coverSourceColumnName: "setInRatingFile", rateOrFixedAmount: "Rate", defaultValue: 0, cancellationAction: "ProRata", riskGroup: "Contents", name: "Contents SI", formName: "ContentsSICalc" },
    ]);
    expect(properties(base).modifiers).toEqual([]);
    expect(base.set.riskGroups[0].modifiers).toEqual([
      { text: "AutoLoad_Total", formName: "AutoLoad_Total_Main", isRate: false, isFee: true, insurerValues: null, cancellationCalculation: "ProRata", type: "Load" },
    ]);
  });

  it("gives each group a source id and the source insurer, and keeps an id that the set has", () => {
    expect(prepared().set.riskGroups.map(({ id, defaultInsurer }) => [id, defaultInsurer])).toEqual([0, 1, 2].map((n) => [FIRST_GROUP_ID + n, SOURCE_INSURER_ID]));
    const set = specSet();
    set.riskGroups[0] = { ...set.riskGroups[0], id: 8111, defaultInsurer: 8107 };
    const kept = prepared(specItems(), set).set.riskGroups;
    expect(kept.map(({ id, defaultInsurer }) => [id, defaultInsurer])).toEqual([[8111, 8107], [FIRST_GROUP_ID, 8107], [FIRST_GROUP_ID + 1, 8107]]);
  });

  it("puts a loading on the property when one of its questions is a column, and on the group when not", () => {
    const all = prepared();
    expect(properties(all).modifiers.map(({ formName, riskGroup }) => [formName, riskGroup])).toEqual([
      ["AlarmContents", "Contents"],
      ["SecurityBuildings", "Buildings"],
      ["SecurityContents", "Contents"],
      ["UnoccupiedBuildings", "Buildings"],
      ["UnoccupiedContents", "Contents"],
      ["FlatRoofBuildings", "Buildings"],
      ["FlatRoofContents", "Contents"],
      ["ListedBuildings", "Buildings"],
      ["ListedContents", "Contents"],
    ]);
    expect(all.set.riskGroups.slice(1).map(({ modifiers }) => modifiers.map(({ formName, isRate, isFee, type }) => [formName, isRate, isFee, type]))).toEqual([
      [["Claims_Buildings", true, false, "Load"]],
      [["Claims_Contents", true, false, "Load"]],
    ]);
    expect(all.loads.find(({ item, cover }) => item === "alarm" && cover === "Contents")?.name).toBe("MP_AlarmContents");
  });

  it("takes the covers of a loading from the item, then from the settings", () => {
    const spec = specItems();
    itemOf(spec, "listed").covers = ["Buildings"];
    const loads = prepared(spec, specSet(), { ...RATING_SETTINGS, theftExposedCovers: ["Buildings", "Contents"] }).loads;
    expect(loads.filter(({ item }) => item === "listed").map(({ cover }) => cover)).toEqual(["Buildings"]);
    expect(loads.filter(({ item }) => item === "alarm").map(({ cover }) => cover)).toEqual(["Buildings", "Contents"]);
  });

  it("puts each loading on the property when the loadings add, because each one is an amount on the charge of the property", () => {
    const added = prepared(specItems(), specSet(), { ...RATING_SETTINGS, loadings: "add" });
    expect(added.loads.every(({ level }) => level === "property")).toBe(true);
    expect(added.loads.filter(({ item }) => item === "claims").map(({ name }) => name)).toEqual(["MP_ClaimsBuildings", "MP_ClaimsContents"]);
    expect(added.set.riskGroups.slice(1).flatMap(({ modifiers }) => modifiers)).toEqual([]);
  });

  it("uses no name that the set has already", () => {
    const set = specSet();
    const [table] = set.questionPages[0].questions;
    table.columns.push({ ...table.columns[2], formName: "buildingssicalc" });
    set.questionPages[0].questions[1].formName = "Claims_Buildings";
    const result = prepared(specItems(), set);
    expect(properties(result).charges[0].formName).toBe("BuildingsSICalc2");
    expect(result.groups[0].charge).toBe("MP_BuildingsSICalc2");
    expect(result.set.riskGroups[1].modifiers[0].formName).toBe("Claims2_Buildings");
    const names = ratingNamesOf(result.set).map((name) => name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });

  it("uses a group of the set that has the name of the cover", () => {
    const set = specSet();
    set.riskGroups.push({ ...set.riskGroups[0], name: "buildings", position: 1 });
    expect(prepared(specItems(), set).set.riskGroups.map(({ name }) => name)).toEqual(["Main", "buildings", "Contents"]);
  });

  it("gives each made-up id a slot of the bundle, so that the import can map it", () => {
    const { records } = questionSetRecords(prepared().set);
    const slots = records.flatMap(({ sourceIds }) => sourceIds).filter(({ idKind }) => idKind === "risk-group" || idKind === "insurer");
    expect(slots.filter(({ path }) => /^riskGroups\.\d\.id$/.test(path)).map(({ sourceId }) => sourceId)).toEqual([0, 1, 2].map((n) => FIRST_GROUP_ID + n));
    expect(slots.filter(({ idKind }) => idKind === "insurer").map(({ sourceId }) => sourceId)).toEqual([SOURCE_INSURER_ID, SOURCE_INSURER_ID, SOURCE_INSURER_ID]);
  });

  it("does not change the set that it gets, and refuses a cover that is not a column", () => {
    const set = specSet();
    prepared(specItems(), set);
    expect(set).toEqual(specSet());
    const spec = specItems();
    spec.covers[0].sumInsured = "TotalClaims";
    expect(prepareSet(set, spec)).toEqual({ ok: false, reason: "TotalClaims is not a column of the properties, so Assist cannot add a charge for Buildings." });
  });
});
