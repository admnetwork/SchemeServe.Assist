import { joinLookupParts } from "../bundle/batch";
import { checkBundle, type BundleCheck } from "../bundle/check";
import { bundleRecords } from "../bundle/mapping";
import { questionSetSlots } from "../bundle/question-set";
import { manifestFormat, readBundleFiles, type LoadedFile, type LoadRefusal } from "../bundle/read";
import type { BundleRecord, BundleScheme, BundleSource, Reference, SchemeField, SourceId, Unmoved } from "../bundle/types";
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
  // Each lookup that any page uses and the bundle holds, whole. A specification build starts from the whole set.
  setLookups: BundleRecord[];
  // Each page of the scheme that the export could not put in the bundle: a page with no page id, or with the id of an
  // earlier page (questionSetRecords in question-set.ts). An entry with an item is a trigger or a validator whose target
  // does not exist. Core's read removes it too (dropLostLinks in cut.ts), so it is not in the list.
  unmovedPages: Unmoved[];
  // The insurers of an export with an insurer cut. The bundle then holds these only.
  insurerCut: string[];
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
  riskGroupCut: "This export holds only some of the risk groups, so its pages can miss questions. Export the scheme in full, with every risk group, and load that bundle.",
  unreadable: "Assist cannot read the question set of this bundle. Export the scheme again.",
} as const;

export async function readReferenceBundle(list: readonly LoadedFile[]): Promise<ReferenceRead> {
  const read = await readBundleFiles(list);
  if (!read.ok) return { ok: false, kind: "files", refusal: read.refusal };
  const check = await checkBundle(read.files);
  const { manifest } = check;
  if (manifest === undefined || check.problems.length > 0) return { ok: false, kind: "bundle", checked: { files: read.files, check, format: manifestFormat(read.files) } };
  if (manifest.origin) return { ok: false, kind: "unusable", text: REFERENCE_READ_TEXT.built };
  // A cut set does not have the questions of the other risk groups. A reference to one of them then looks as if it did not
  // work in the reference scheme, and nothing in the bundle tells the two apart.
  if (manifest.cut.riskGroups.length > 0) return { ok: false, kind: "unusable", text: REFERENCE_READ_TEXT.riskGroupCut };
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
      scheme: { ...scheme, fields: newSchemeFields(scheme.fields ?? []) },
      references: manifest.references,
      lookups: usedLookups(selectFixedPages(parsed.set).base, records),
      setLookups: usedLookups(parsed.set, records),
      unmovedPages: manifest.unmoved.filter(({ kind, item }) => kind === "page" && item === undefined),
      insurerCut: manifest.cut.insurers.map(({ name, sourceId }) => name || String(sourceId)),
    },
  };
}

// The texts that identify the other scheme, and the date when it went live. The new scheme does not get them. Core requires
// none of them: SchemeBase requires only Name (SchemesApi/Models/Schemes/Scheme.cs:62-63), and SchemeSetLiveDate is nullable
// (Scheme.cs:85). But Core inserts the whole row, and the database refused a missing ColourRef (import-steps.ts, schemeBody).
// Core does not show which other text columns accept no value. So the bundle gives an empty text, not a missing one.
const EMPTY_TEXTS = ["description", "schemeRef"];
const NOT_TAKEN: ReadonlySet<string> = new Set([...EMPTY_TEXTS, "schemeSetLiveDate"]);

export function newSchemeFields(fields: readonly SchemeField[]): SchemeField[] {
  return [...fields.filter(({ name }) => !NOT_TAKEN.has(name)), ...EMPTY_TEXTS.map((name) => ({ name, value: "" }))];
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
  const used = new Set<SourceId>(questionSetSlots(set).flatMap((slot) => (slot.idKind === "lookup" ? [slot.sourceId] : [])));
  return [...used].flatMap((sourceId) => {
    const own = records.filter(({ unit }) => unit.kind === "lookup" && unit.sourceId === sourceId);
    if (own.length <= 1) return own;
    // checkBundle found every part, so the parts join.
    const joined = joinLookupParts(own);
    return joined.ok ? [{ unit: { kind: "lookup" as const, sourceId }, sourceIds: own[0].sourceIds, body: joined.body }] : [];
  });
}
