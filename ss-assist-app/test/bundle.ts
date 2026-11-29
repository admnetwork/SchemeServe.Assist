import { buildManifest } from "../src/domain/bundle/manifest";

// A synthetic bundle for the import tests. No value comes from inputs/.
// Lookup 3 is split in two parts, in lookups-1.json and lookups-2.json. With `secondSplit`, lookup 5 is split in the
// same two batches.
export const BUNDLE_ID = "b-test-1";
export const BUNDLE_SCHEME = "Synth Home";
// The columns of each held lookup of the bundle.
export const SYNTH_COLUMNS = [{ position: 0, name: "Postcode", dataType: "NVarChar" }];

// With `referenceOnly`, lookup 14 is a reference only, with its columns and no rows, and rule 42 also uses it.
export async function syntheticBundle({ secondSplit = false, referenceOnly = false } = {}): Promise<Map<string, Uint8Array>> {
  const ruleSlots = [{ path: "conditions.0.testValue", idKind: "lookup" as const, sourceId: 3, match: "3", at: 0 }];
  const ruleConditions: { testValue: string }[] = [{ testValue: "3" }];
  if (referenceOnly) {
    ruleSlots.push({ path: "conditions.1.testValue", idKind: "lookup", sourceId: 14, match: "14", at: 0 });
    ruleConditions.push({ testValue: "14" });
  }
  const second = (part: number) => (secondSplit ? [{ unit: { kind: "lookup" as const, sourceId: 5, part, parts: 2 }, sourceIds: [], body: { rows: [["C"]] } }] : []);
  const result = await buildManifest({
    bundleId: BUNDLE_ID,
    source: { environment: "labs", schemeId: 501, schemeName: BUNDLE_SCHEME, questionSetVersion: "saved", readAt: "2026-11-27T10:00:00Z" },
    scheme: {
      primaryCategory: { sourceId: 4, name: "Synth Category" },
      insurers: [
        { sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null },
      ],
    },
    cut: { kinds: ["question-set", "rules", "lookups"], riskGroups: [{ sourceId: 11, name: "Buildings" }], insurers: [] },
    batches: [
      { file: "lookups-1.json", dependsOn: [], records: [{ unit: { kind: "lookup", sourceId: 3, part: 0, parts: 2 }, sourceIds: [], body: { displayName: "Synth Postcodes", columns: SYNTH_COLUMNS, rows: [["A"]] } }, ...second(0)] },
      {
        file: "lookups-2.json",
        dependsOn: ["lookups-1.json"],
        records: [{ unit: { kind: "lookup", sourceId: 3, part: 1, parts: 2 }, sourceIds: [], body: { displayName: "Synth Postcodes", columns: SYNTH_COLUMNS, rows: [["B"]] } }, ...second(1)],
      },
      {
        file: "question-set-1.json",
        dependsOn: [],
        records: [
          { unit: { kind: "question-set", sourceId: 900 }, sourceIds: [], body: {} },
          { unit: { kind: "page", sourceId: "p-1" }, sourceIds: [{ path: "riskGroupId", idKind: "risk-group", sourceId: 11 }], body: {} },
        ],
      },
      {
        file: "rules-1.json",
        dependsOn: ["lookups-1.json", "lookups-2.json", "question-set-1.json"],
        records: [{ unit: { kind: "rule", sourceId: 42 }, sourceIds: ruleSlots, body: { conditions: ruleConditions } }],
      },
    ],
    references: [
      { kind: "lookup", sourceId: 3, name: "Synth Postcodes", held: true },
      ...(secondSplit ? [{ kind: "lookup" as const, sourceId: 5, name: "Synth Towns", held: true }] : []),
      { kind: "risk-group", sourceId: 11, name: "Buildings", held: true },
      ...(referenceOnly
        ? [
            {
              kind: "lookup" as const,
              sourceId: 14,
              name: "Synth Flood",
              held: false,
              reason: "Reference only.",
              lookup: { columns: [{ position: 0, name: "Postcode", dataType: "NVarChar" }], rowCount: 400000 },
            },
          ]
        : []),
    ],
    unmoved: [],
  });
  if (!result.ok) throw new Error("expected a manifest");
  return new Map(result.files);
}

// The text of a JSON file of the bundle, changed by a function.
export function changedJson(bytes: Uint8Array | undefined, change: (value: Record<string, unknown>) => void): Uint8Array {
  const value = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
  change(value);
  return new TextEncoder().encode(JSON.stringify(value));
}
