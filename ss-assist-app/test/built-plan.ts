import { buildImportPlan, NO_EDITS, type ImportEdits, type ImportPlan } from "../src/domain/bundle/import-plan";
import { buildMappings, bundleRecords, reviewMappings, type MappingChoice, type MappingTarget } from "../src/domain/bundle/mapping";
import type { ImportMap } from "../src/domain/bundle/import-map";
import type { Manifest } from "../src/domain/bundle/types";
import { REFERENCE_INSURER } from "./reference-bundle";

// The import plan of a built bundle for an empty target account with one insurer (slice 11 Task 15). The person gives the
// category when the bundle has none.
export const PLAN_TARGET: MappingTarget = { environment: "dev", insurers: [{ id: 9001, name: REFERENCE_INSURER.name }], lookups: [], lookupColumns: new Map(), types: undefined };

export function builtPlan(files: ReadonlyMap<string, Uint8Array>, manifest: Manifest, map?: ImportMap, edits: Partial<ImportEdits> = {}): ImportPlan {
  const records = bundleRecords(files, manifest);
  const mappings = buildMappings(manifest, records, PLAN_TARGET);
  const category = mappings.find((mapping) => mapping.idKind === "primary-category" && mapping.state === "choice");
  const choices = new Map<string, MappingChoice>(category === undefined ? [] : [[category.key, { kind: "use", target: { id: 9004, name: "" } }]]);
  return buildImportPlan({ manifest, records, review: reviewMappings(mappings, choices, PLAN_TARGET), environment: "dev", targetInsurers: PLAN_TARGET.insurers, edits: { ...NO_EDITS, ...edits }, settingsReadable: true, ...(map === undefined ? {} : { map }) });
}
