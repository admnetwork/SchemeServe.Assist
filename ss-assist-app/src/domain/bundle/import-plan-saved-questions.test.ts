import { describe, expect, it } from "vitest";
import { OFFSET, RECORDS } from "../../../test/import-plan";
import { existingPlan, MANIFEST_47, RULE_47, TARGET_SCHEME, TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { planUnitKey, type ImportPlan } from "./import-plan";
import { emptyImportMap, type ImportMap } from "./import-map";
import { existingTargetEntry } from "./target-scheme";

// Slice 10 Task 16: a later batch or a resumed run into the same target scheme starts with the question-name choices
// that the import map saved. Rule 47 tests Roof, which the published set of the target does not have. Every value is
// synthetic.

const rule = (id: number) => planUnitKey({ kind: "rule", sourceId: id });
const ON_SCHEME = (key: (idKind: string, sourceId: number | null) => string): [string, { kind: "use"; target: { id: number; name: string } } | { kind: "create" }][] => [
  [key("insurer", 9), { kind: "use", target: { id: 7 + OFFSET, name: "Synth Insurer" } }],
  [key("lookup", 14), { kind: "create" }],
];
const BASE = { leftOutUnits: [rule(45)] };
const SCHEME = { ...TARGET_SCHEME, published: ["Town", "Zone", "roof"], saved: ["Town", "Zone", "roof"] };

function mapWith(questionNames: ImportMap["questionNames"]): ImportMap {
  const map = emptyImportMap(MANIFEST_47.bundleId, "dev");
  return { ...map, entries: [existingTargetEntry(MANIFEST_47, { schemeId: TARGET_SCHEME_ID, name: "Synth Home Dev" })], ...(questionNames ? { questionNames } : {}) };
}

function plan47(map: ImportMap, edits: Record<string, unknown> = {}, scheme = SCHEME): ImportPlan {
  return existingPlan({ manifest: MANIFEST_47, records: [...RECORDS, RULE_47], choices: ON_SCHEME, edits: { ...BASE, ...edits }, scheme, map });
}

describe("buildImportPlan: saved question-name choices", () => {
  it("starts with the saved choice, does not block on it, and shows it as saved", () => {
    const plan = plan47(mapWith([{ schemeId: TARGET_SCHEME_ID, name: "Roof", target: "roof" }]));
    expect(plan.blocked).toEqual([]);
    expect(plan.ready).toBe(true);
    expect(plan.questions?.map).toEqual({ Roof: "roof" });
    expect(plan.questions?.rows).toEqual([{ name: "Roof", rules: [{ key: rule(47), label: "Rule 47" }], suggestions: ["roof"], target: "roof", earlier: { target: "roof", usable: true } }]);
  });

  it("uses the choice of the person over the saved choice", () => {
    const plan = plan47(mapWith([{ schemeId: TARGET_SCHEME_ID, name: "Roof", target: "roof" }]), { questionNames: { Roof: "Zone" } });
    expect(plan.ready).toBe(true);
    expect(plan.questions?.map).toEqual({ Roof: "Zone" });
    expect(plan.questions?.rows[0]).toMatchObject({ target: "Zone", earlier: { target: "roof", usable: true } });
  });

  it("blocks again when the person sets a saved name to Not mapped", () => {
    const plan = plan47(mapWith([{ schemeId: TARGET_SCHEME_ID, name: "Roof", target: "roof" }]), { questionNames: { Roof: "" } });
    expect(plan.ready).toBe(false);
    expect(plan.questions?.map).toEqual({});
    expect(plan.questions?.rows[0].target).toBeUndefined();
  });

  it("gives no choice for a saved target name that the published set does not have, and the row says why", () => {
    const plan = plan47(mapWith([{ schemeId: TARGET_SCHEME_ID, name: "Roof", target: "Roof Type" }]));
    expect(plan.ready).toBe(false);
    expect(plan.questions?.map).toEqual({});
    expect(plan.blocked.find(({ key }) => key === rule(47))?.open.map(({ name }) => name)).toEqual(["Roof"]);
    expect(plan.questions?.rows[0]).toMatchObject({ name: "Roof", earlier: { target: "Roof Type", usable: false } });
    expect(plan.questions?.rows[0].target).toBeUndefined();
  });

  it("gives no saved choice from the map of another target scheme", () => {
    const plan = plan47(mapWith([{ schemeId: TARGET_SCHEME_ID + 1, name: "Roof", target: "roof" }]));
    expect(plan.ready).toBe(false);
    expect(plan.questions?.map).toEqual({});
    expect(plan.questions?.rows[0].earlier).toBeUndefined();
  });

  it("gives no choice for a saved source name that the published set now has", () => {
    const plan = plan47(mapWith([{ schemeId: TARGET_SCHEME_ID, name: "Roof", target: "roof" }]), {}, { ...SCHEME, published: [...SCHEME.published, "Roof"] });
    expect(plan.ready).toBe(true);
    expect(plan.questions?.map).toEqual({});
    expect(plan.questions?.rows).toEqual([]);
  });

  it("lists each name that the person set to Not mapped, also when its rules are left out", () => {
    const plan = plan47(mapWith([{ schemeId: TARGET_SCHEME_ID, name: "Roof", target: "roof" }]), { questionNames: { Roof: "" }, leftOutUnits: [rule(45), rule(47)] });
    expect(plan.questions?.rows).toEqual([]);
    expect(plan.questions?.cleared).toEqual(["Roof"]);
  });
});
