import { joinLookupParts } from "../bundle/batch";
import { checkBundle, type BundleCheck } from "../bundle/check";
import { bundleRecords } from "../bundle/mapping";
import { questionSetSlots } from "../bundle/question-set";
import { manifestFormat, readBundleFiles, type LoadedFile, type LoadRefusal } from "../bundle/read";
import type { BundleRecord, BundleScheme, BundleSource, Reference, SourceId } from "../bundle/types";
import { parseQuestionSet } from "../question-set/parse";
import type { QuestionSet } from "../question-set/types";
import type { ActurisReference } from "./acturis-result";
import { selectFixedPages } from "./fixed-pages";

// The reference scheme of a build, from a bundle that Assist exported (slice 11 Task 15). It uses the reader and the
// check of the import. It makes no request, and it stores nothing.

// The parts of the reference bundle that the build uses. The build copies no rule, endorsement, template, or rating.
export type LoadedReference = ActurisReference & {
  exported: Pick<BundleSource, "environment" | "questionSetVersion" | "readAt">;
  scheme: BundleScheme;
  // The references of the manifest, for the names of the items that a copied page uses.
  references: Reference[];
  // Each lookup that a copied page uses and the bundle holds, whole.
  lookups: BundleRecord[];
  // The risk groups of a cut export. The set then holds these and "Main" only.
  riskGroupCut: string[];
};

export type ReferenceRead =
  | { ok: true; reference: LoadedReference }
  | { ok: false; kind: "files"; refusal: LoadRefusal }
  // The check found problems. The fields are the fields that problemView of the import panel reads.
  | { ok: false; kind: "bundle"; checked: { files: Map<string, Uint8Array>; check: BundleCheck; format: { name: unknown; version: unknown } | undefined } }
  | { ok: false; kind: "unusable"; text: string };

export const REFERENCE_READ_TEXT = {
  built: "Assist built this bundle from a file, so it is not a reference scheme. Load the export of a scheme.",
  noSet: "This bundle holds no question set. Export the scheme again with its question set.",
  unreadable: "Assist cannot read the question set of this bundle. Export the scheme again.",
} as const;

export async function readReferenceBundle(list: readonly LoadedFile[]): Promise<ReferenceRead> {
  const read = await readBundleFiles(list);
  if (!read.ok) return { ok: false, kind: "files", refusal: read.refusal };
  const check = await checkBundle(read.files);
  const { manifest } = check;
  if (manifest === undefined || check.problems.length > 0) return { ok: false, kind: "bundle", checked: { files: read.files, check, format: manifestFormat(read.files) } };
  if (manifest.origin) return { ok: false, kind: "unusable", text: REFERENCE_READ_TEXT.built };
  const records = bundleRecords(read.files, manifest);
  const settings = records.find(({ unit }) => unit.kind === "question-set");
  if (settings === undefined) return { ok: false, kind: "unusable", text: REFERENCE_READ_TEXT.noSet };
  const { source } = manifest;
  const parsed = parseQuestionSet({
    schemeId: 0,
    masterAccountId: 0,
    ...withCoreIds(settings),
    questionPages: records.filter(({ unit }) => unit.kind === "page").map(withCoreIds),
  });
  if (!parsed.ok) return { ok: false, kind: "unusable", text: REFERENCE_READ_TEXT.unreadable };
  const { templateInsurers: _templateInsurers, ...scheme } = manifest.scheme;
  return {
    ok: true,
    reference: {
      source: { schemeName: source.schemeName, bundleId: manifest.bundleId, schemeId: source.schemeId },
      set: parsed.set,
      exported: { environment: source.environment, questionSetVersion: source.questionSetVersion, readAt: source.readAt },
      scheme,
      references: manifest.references,
      lookups: usedLookups(parsed.set, records),
      riskGroupCut: manifest.cut.riskGroups.map(({ name }) => name),
    },
  };
}

// The body of a record with the ids that the export took out of it. Such an id is only in its slot (question-set.ts). The
// build then has the ids of the source set, so its bundle has the slots of an export of the same pages.
function withCoreIds({ body, sourceIds }: BundleRecord): Record<string, unknown> {
  const copy = structuredClone(body) as Record<string, unknown>;
  for (const { path, match, sourceId } of sourceIds) {
    if (match !== undefined) continue;
    const parts = path.split(".");
    const last = parts.pop() ?? "";
    const parent = parts.reduce<unknown>((value, part) => (typeof value === "object" && value !== null ? (value as Record<string, unknown>)[part] : undefined), copy);
    if (typeof parent === "object" && parent !== null && !(last in parent)) (parent as Record<string, unknown>)[last] = sourceId;
  }
  return copy;
}

function usedLookups(set: QuestionSet, records: readonly BundleRecord[]): BundleRecord[] {
  const used = new Set<SourceId>(questionSetSlots(selectFixedPages(set).base).flatMap((slot) => (slot.idKind === "lookup" ? [slot.sourceId] : [])));
  return [...used].flatMap((sourceId) => {
    const own = records.filter(({ unit }) => unit.kind === "lookup" && unit.sourceId === sourceId);
    if (own.length <= 1) return own;
    // checkBundle found every part, so the parts join.
    const joined = joinLookupParts(own);
    return joined.ok ? [{ unit: { kind: "lookup" as const, sourceId }, sourceIds: own[0].sourceIds, body: joined.body }] : [];
  });
}
