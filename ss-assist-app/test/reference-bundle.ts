import { DEFAULT_BATCH_LIMITS, planBatches } from "../src/domain/bundle/batch";
import { buildManifest } from "../src/domain/bundle/manifest";
import { questionSetRecords, questionSetReferences, riskGroupIdsOf } from "../src/domain/bundle/question-set";
import type { LoadedFile } from "../src/domain/bundle/read";
import { bundleDownloads } from "../src/domain/bundle/shape";
import type { BatchLimits, BundleRecord, BundleScheme, Manifest, Unmoved } from "../src/domain/bundle/types";
import type { QuestionSet } from "../src/domain/question-set/types";
import { REFERENCE_SOURCE, referenceSet, withFixedPage } from "./acturis-reference";

// The export of the synthetic reference scheme (slice 11 Task 15). No value comes from inputs/.

export const REFERENCE_INSURER = { sourceId: 5, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null };

export const REFERENCE_SCHEME: BundleScheme = {
  primaryCategory: { sourceId: 4, name: "Synth Category" },
  insurers: [REFERENCE_INSURER],
  templateInsurers: [{ ...REFERENCE_INSURER, sourceId: 32, name: "Synth Template Insurer" }],
  fields: [{ name: "allowMonthly", value: true }],
  settings: [{ key: "DaysQuoteValid", value: "30" }],
};

export const REFERENCE_LOOKUP_ID = 812;
export const REFERENCE_LOOKUP = "Synth Versions";

export function referenceLookup(rows = 3, sourceId = REFERENCE_LOOKUP_ID, name = REFERENCE_LOOKUP): BundleRecord {
  return {
    unit: { kind: "lookup", sourceId },
    sourceIds: [{ path: "dataLookupId", idKind: "lookup", sourceId }],
    body: { displayName: name, organiseDirectory: null, columns: [{ position: 1, name: "Answer", dataType: "VarChar" }], rows: Array.from({ length: rows }, (_, index) => ({ rowNumber: index + 1, items: [`V${index + 1}`] })) },
  };
}

// The reference set with a question of a copied page on a lookup.
export function setOnLookup(lookupId = REFERENCE_LOOKUP_ID): QuestionSet {
  return withFixedPage("Rate Versions", (page) => ({ ...page, questions: page.questions.map((question) => ({ ...question, controlType: "FileLookup", fileLookup: String(lookupId) })) }));
}

type Options = { set?: QuestionSet; scheme?: BundleScheme; lookups?: BundleRecord[]; limits?: BatchLimits; cut?: string[]; insurerCut?: string[]; unmoved?: Unmoved[] };

export async function referenceBundle({ set = referenceSet(), scheme = REFERENCE_SCHEME, lookups = [], limits = DEFAULT_BATCH_LIMITS, cut = [], insurerCut = [], unmoved = [] }: Options = {}): Promise<{ manifest: Manifest; files: Map<string, Uint8Array> }> {
  const own = { ...set, schemeId: REFERENCE_SOURCE.schemeId };
  const { records } = questionSetRecords(own);
  const names = new Map(lookups.map(({ unit, body }) => [unit.sourceId, (body as { displayName: string }).displayName]));
  const references = questionSetReferences(records, scheme).map((reference) => {
    const name = reference.kind === "lookup" && reference.sourceId !== null ? names.get(reference.sourceId) : undefined;
    return name === undefined ? reference : { ...reference, name, held: true };
  });
  const bundleId = REFERENCE_SOURCE.bundleId;
  const batches = planBatches({ bundleId, limits, lookups, endorsements: [], questionSet: { records, riskGroups: [...riskGroupIdsOf(own)] }, rules: [] });
  const result = await buildManifest({
    bundleId,
    source: { environment: "labs", schemeId: REFERENCE_SOURCE.schemeId, schemeName: REFERENCE_SOURCE.schemeName, questionSetVersion: "saved", readAt: "2026-12-20T10:00:00.000Z" },
    scheme,
    cut: { kinds: ["question-set", "lookups"], riskGroups: cut.map((name, index) => ({ sourceId: index + 1, name })), insurers: insurerCut.map((name, index) => ({ sourceId: index + 5, name })) },
    batches,
    references,
    unmoved,
  });
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return { manifest: result.manifest, files: new Map(result.files) };
}

export function loadedFile(name: string, bytes: Uint8Array): LoadedFile {
  return { name, arrayBuffer: async () => bytes.slice().buffer };
}

export async function zipOf({ manifest, files }: { manifest: Manifest; files: Map<string, Uint8Array> }, name = "reference.zip"): Promise<Uint8Array> {
  for await (const item of bundleDownloads(files, manifest, { shape: "zip", zipName: name })) return new Uint8Array(await (item.content as Blob).arrayBuffer());
  throw new Error("no zip");
}

export async function referenceFile(options?: Options): Promise<LoadedFile> {
  return loadedFile("reference.zip", await zipOf(await referenceBundle(options)));
}
