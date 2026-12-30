import { buildManifest, type BuildManifestInput } from "../src/domain/bundle/manifest";
import { bundleRecords } from "../src/domain/bundle/mapping";
import { questionSetRecords, questionSetReferences } from "../src/domain/bundle/question-set";
import type { BundleRecord, BundleScheme, Manifest } from "../src/domain/bundle/types";

// A synthetic built bundle, slice 11 Task 9: a question set and one lookup, with the scheme record of a reference
// bundle. No value comes from inputs/.
// Every source id but the category is a four-digit number that starts with 8, and no other text holds such a number. So
// a test can search a whole write body for a leaked source id. The category keeps its id by a recorded rule
// (SAME_ID_KINDS).

export const BUILT_FILE = "Synth Property.xlsx";
export const BUILT_SCHEME = "Synth Property";
export const REFERENCE_SCHEME_ID = 8501;
export const SOURCE_ID_TEXT = /(?<![0-9])8[0-9]{3}(?![0-9])/;

export const BUILT_ORIGIN = {
  kind: "built",
  file: BUILT_FILE,
  fileKind: "acturis",
  schemeName: BUILT_SCHEME,
  reference: { bundleId: "b-reference-1", schemeId: REFERENCE_SCHEME_ID },
  builtAt: "2026-12-16T10:00:00.000Z",
} as const;

const SCHEME: BundleScheme = {
  primaryCategory: { sourceId: 4, name: "Synth Category" },
  insurers: [{ sourceId: 8107, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null }],
  fields: [{ name: "allowMonthly", value: true }],
  settings: [{ key: "DaysQuoteValid", value: "30" }],
};

// The set as a build makes it from the set of the reference bundle: the ids of the reference stay, and the export walk
// puts each one in its slot.
const SET = {
  schemeId: REFERENCE_SCHEME_ID,
  questionSetId: 8900,
  riskGroups: [{ id: 8111, name: "Main", defaultInsurer: 8107 }],
  pageTriggers: [],
  questionPages: [
    { questionPageId: "Page1", pageTitle: "Risk", questions: [{ name: "Trade", questionId: 8177, riskGroupId: 8111, fileLookup: "8103" }] },
  ],
};

const LOOKUP: BundleRecord = {
  unit: { kind: "lookup", sourceId: 8103 },
  sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId: 8103 }],
  body: { displayName: "Synth Trades", organiseDirectory: null, columns: [{ position: 0, name: "Trade", dataType: "NVarChar" }], rows: [{ rowNumber: 1, items: ["Baker"] }] },
};

export function builtInput(bundleId = "b-built-1"): BuildManifestInput {
  const { records } = questionSetRecords(structuredClone(SET));
  return {
    bundleId,
    origin: BUILT_ORIGIN,
    scheme: SCHEME,
    cut: { kinds: ["question-set", "lookups"], riskGroups: [], insurers: [] },
    batches: [
      { file: "lookups-1.json", dependsOn: [], records: [structuredClone(LOOKUP)] },
      { file: "question-set-1.json", dependsOn: ["lookups-1.json"], records },
    ],
    references: questionSetReferences(records, SCHEME).map((reference) => (reference.kind === "lookup" ? { ...reference, name: "Synth Trades", held: true } : reference)),
    unmoved: [],
  };
}

export type BuiltBundle = { manifest: Manifest; records: BundleRecord[]; files: Map<string, Uint8Array> };

export async function builtBundle(bundleId?: string): Promise<BuiltBundle> {
  const result = await buildManifest(builtInput(bundleId));
  if (!result.ok) throw new Error("expected a manifest");
  const files = new Map(result.files);
  return { manifest: result.manifest, records: bundleRecords(files, result.manifest), files };
}
