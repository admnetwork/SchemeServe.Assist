import { buildImportPlan, NO_EDITS, type ImportEdits, type ImportPlan } from "../src/domain/bundle/import-plan";
import type { ImportMap } from "../src/domain/bundle/import-map";
import { buildMappings, reviewMappings, type MappingChoice } from "../src/domain/bundle/mapping";
import type { TargetScheme } from "../src/domain/bundle/target-scheme";
import type { BundleRecord, Manifest, SourceId } from "../src/domain/bundle/types";
import { MANIFEST, OFFSET, RECORDS, TARGET } from "./import-plan";

// A synthetic existing target scheme for slice 10 Task 4, and a plan of the fixture of test/import-plan.ts into it.
// No value comes from inputs/. Every target id differs from its source id by OFFSET, so that a leaked source id fails
// a test. The target scheme has one insurer: Synth Insurer (source 7, target 1007).

export const TARGET_SCHEME_ID = 501 + OFFSET;

export const TARGET_SCHEME: TargetScheme = {
  schemeId: TARGET_SCHEME_ID,
  name: "Synth Home Dev",
  insurers: [7 + OFFSET],
  published: ["Town", "Zone"],
  saved: ["Town", "Zone", "Extra"],
  // Slice 12 Task 6: the names that a rating post accepts in the saved set: the form names, and the rate names of risk
  // group 1011.
  ratingNames: ["Town", "Zone", "Extra", ...["Basic", "Net", "Commission", "CommissionFromInsurer"].map((prefix) => `${prefix}_${11 + OFFSET}`)],
  riskGroups: [{ id: 11 + OFFSET, name: "Buildings" }],
  rules: [],
  endorsements: [],
  templates: [],
  // Slice 12 Task 6: the scheme has no live rating.
  ratings: { ok: true, list: [] },
};

// Rule 47 in rules-2.json, under insurer 7. It tests question Town, which the published set has, and question Roof,
// which it does not have.
export const RULE_47: BundleRecord = {
  unit: { kind: "rule", sourceId: 47 },
  sourceIds: [
    { path: "ruleId", idKind: "rule", sourceId: 47 },
    { path: "insurerId", idKind: "insurer", sourceId: 7 },
  ],
  body: {
    insurerId: 7,
    conditions: [{ conditionTypeId: 4, parameters: [{ name: "QuestionName", value: "Town" }, { name: "QuestionName2", value: "Roof" }] }],
    actions: [],
  },
};

export const MANIFEST_47: Manifest = { ...MANIFEST, units: [...MANIFEST.units, { kind: "rule", sourceId: 47, batch: "rules-2.json" }] };

export type ExistingPlanInput = {
  manifest?: Manifest;
  records?: BundleRecord[];
  choices?: (keyOf: (idKind: string, sourceId: SourceId | null) => string) => [string, MappingChoice][];
  edits?: Partial<ImportEdits>;
  // Null: Assist has not read the target scheme.
  scheme?: TargetScheme | null;
  map?: ImportMap;
  // Slice 10 Task 7: the target rules that Assist read by id.
  ruleReads?: ReadonlyMap<number, unknown>;
};

// The plan of the fixture into the existing target scheme.
export function existingPlan({ manifest = MANIFEST, records = RECORDS, choices = () => [], edits = {}, scheme = TARGET_SCHEME, map, ruleReads }: ExistingPlanInput = {}): ImportPlan {
  const mappings = buildMappings(manifest, records, TARGET);
  const key = (idKind: string, sourceId: SourceId | null) => {
    const found = mappings.find((item) => item.idKind === idKind && item.sourceId === sourceId);
    if (!found) throw new Error(`no mapping ${idKind} ${String(sourceId)}`);
    return found.key;
  };
  const review = reviewMappings(mappings, new Map(choices(key)), TARGET);
  return buildImportPlan({
    manifest,
    records,
    review,
    environment: "dev",
    targetInsurers: TARGET.insurers,
    settingsReadable: true,
    edits: { ...NO_EDITS, ...edits },
    ...(map ? { map } : {}),
    ...(scheme ? { targetScheme: scheme } : {}),
    ...(ruleReads ? { ruleReads } : {}),
  });
}
