import { describe, expect, it } from "vitest";
import { extraRule, MANIFEST, OFFSET, RECORDS, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME } from "../../../test/target-scheme";
import { buildImportPlan, NO_EDITS, planUnitKey, type ImportEdits, type ImportPlan } from "./import-plan";
import { buildMappings, reviewMappings, type MappingChoice } from "./mapping";
import { riskGroupItems } from "./risk-group-map";
import type { TargetScheme } from "./target-scheme";
import type { SourceId } from "./types";

// Slice 10 Task 6: the plan of an import into an existing scheme, with the risk groups of the target scheme in the
// mapping review. Every value is synthetic. Every target id differs from its source id by OFFSET.

const rule = (id: number) => planUnitKey({ kind: "rule", sourceId: id });

// Rule 48 under insurer 7 sets the commission of risk group 11 (Buildings).
const GROUP_RULE = extraRule(48, 7, [{ path: "actions.0.parameters.0.value", idKind: "risk-group", sourceId: 11, match: "11", at: 0 }], {
  actions: [{ actionTypeId: 9, parameters: [{ name: "RiskGroup", value: "11" }] }],
});
const MANIFEST_48 = { ...MANIFEST, units: [...MANIFEST.units, GROUP_RULE.unit] };
const RECORDS_48 = [...RECORDS, GROUP_RULE.record];

// Insurer 9 to the scheme insurer 1007, and the reference-only lookup 14 created empty. Rule 45 is under insurer 12,
// which is not on the scheme, so the person leaves it out.
type Choices = (key: (idKind: string, sourceId: SourceId | null) => string) => [string, MappingChoice][];
const ON_SCHEME: Choices = (key) => [
  [key("insurer", 9), { kind: "use", target: { id: 7 + OFFSET, name: "Synth Insurer" } }],
  [key("lookup", 14), { kind: "create" }],
];

function existingPlan({ scheme = TARGET_SCHEME, choices = ON_SCHEME, edits = {} }: { scheme?: TargetScheme; choices?: Choices; edits?: Partial<ImportEdits> } = {}): ImportPlan {
  const target = { ...TARGET, riskGroups: riskGroupItems(scheme) };
  const mappings = buildMappings(MANIFEST_48, RECORDS_48, target);
  const key = (idKind: string, sourceId: SourceId | null) => {
    const found = mappings.find((item) => item.idKind === idKind && item.sourceId === sourceId);
    if (!found) throw new Error(`no mapping ${idKind} ${String(sourceId)}`);
    return found.key;
  };
  return buildImportPlan({
    manifest: MANIFEST_48,
    records: RECORDS_48,
    review: reviewMappings(mappings, new Map(choices(key)), target),
    environment: "dev",
    targetInsurers: TARGET.insurers,
    settingsReadable: true,
    edits: { ...NO_EDITS, leftOutUnits: [rule(45)], ...edits },
    targetScheme: scheme,
  });
}

const OTHER_GROUPS: TargetScheme = { ...TARGET_SCHEME, riskGroups: [{ id: 77 + OFFSET, name: "Contents" }] };

describe("buildImportPlan: risk groups of an existing scheme", () => {
  it("keeps a rule whose risk group matches a risk group of the target scheme by exact name", () => {
    const plan = existingPlan();
    expect(plan.leftOut.map(({ key }) => key)).not.toContain(rule(48));
    expect(plan.blocked.map(({ key }) => key)).not.toContain(rule(48));
    expect(plan.ready).toBe(true);
    const step = plan.steps.find(({ kind, batch }) => kind === "rules" && batch === "rules-2.json");
    expect(step?.included).toBe(true);
  });

  it("blocks a rule whose risk group has no match, and names the risk group", () => {
    const plan = existingPlan({ scheme: OTHER_GROUPS });
    expect(plan.ready).toBe(false);
    expect(plan.leftOut.map(({ key }) => key)).not.toContain(rule(48));
    const open = plan.blocked.find(({ key }) => key === rule(48))?.open ?? [];
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ idKind: "risk-group", sourceId: 11, name: "Buildings", state: "choice", open: true });
  });

  it("is ready when the person picks a risk group of the target scheme", () => {
    const plan = existingPlan({
      scheme: OTHER_GROUPS,
      choices: (key) => [...ON_SCHEME(key), [key("risk-group", 11), { kind: "use", target: { id: 77 + OFFSET, name: "Contents" } }]],
    });
    expect(plan.blocked).toEqual([]);
    expect(plan.ready).toBe(true);
  });

  it("is ready when the person leaves out the rules that need the risk group", () => {
    const plan = existingPlan({ scheme: OTHER_GROUPS, edits: { leftOutUnits: [rule(45), rule(48)] } });
    expect(plan.blocked).toEqual([]);
    expect(plan.ready).toBe(true);
  });
});
