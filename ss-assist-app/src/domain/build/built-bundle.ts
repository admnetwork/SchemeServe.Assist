import { DEFAULT_BATCH_LIMITS, planBatches } from "../bundle/batch";
import { sha256Hex } from "../bundle/hash";
import { buildManifest } from "../bundle/manifest";
import { questionSetRecords, questionSetReferences, riskGroupIdsOf } from "../bundle/question-set";
import type { BundleRecord, BundleScheme, BuiltFileKind, BuiltOrigin, Manifest, Reference, SourceId } from "../bundle/types";
import type { HandOverBuild } from "./hand-over";
import { newSchemeFields, type LoadedReference } from "./reference-bundle";

// The bundle of a build (slice 11 Tasks 15 and 22). The import panel takes it in memory, and the download gives the same
// files as a zip. The code makes no request and stores nothing.

// All that a bundle holds, apart from its id and its time.
export type BuiltContent = {
  origin: Omit<BuiltOrigin, "builtAt">;
  scheme: BundleScheme;
  questionSet: BundleRecord[];
  riskGroups: SourceId[];
  lookups: BundleRecord[];
  references: Reference[];
};

export type BuiltBundle = { manifest: Manifest; files: Map<string, Uint8Array> };

// The scheme record of a build with no reference scheme. The mapping review asks for the category, and the person adds the
// insurers in the import proposal. The empty texts are there for the reason that newSchemeFields gives.
const NO_SCHEME_RECORD: BundleScheme = { primaryCategory: { sourceId: 0, name: "" }, insurers: [], fields: [...newSchemeFields([]), { name: "taxName", value: "" }] };

// An Acturis build copies the fixed pages of the reference, and a specification build starts from its whole set. So each
// one takes the lookups of the pages that it has.
export function builtContent({ build, reference, file, fileKind = "acturis", schemeName }: { build: HandOverBuild; reference?: LoadedReference; file: string; fileKind?: BuiltFileKind; schemeName: string }): BuiltContent {
  const { records } = questionSetRecords(build.set);
  const scheme = reference?.scheme ?? NO_SCHEME_RECORD;
  const lookups = [...build.lookups.map((lookup) => lookup.record), ...((fileKind === "acturis" ? reference?.lookups : reference?.setLookups) ?? [])];
  return {
    origin: {
      kind: "built",
      file,
      fileKind,
      schemeName: schemeName.trim(),
      ...(reference === undefined ? {} : { reference: { bundleId: reference.source.bundleId, schemeId: reference.source.schemeId } }),
    },
    scheme,
    questionSet: records,
    riskGroups: [...riskGroupIdsOf(build.set)],
    lookups,
    references: referencesOf(records, scheme, lookups, reference?.references ?? []),
  };
}

// The lookups in the bundle are held. Another item keeps the name that the reference bundle gives. The bundle does not
// hold that item, so the mapping review asks for it.
function referencesOf(records: readonly BundleRecord[], scheme: BundleScheme, lookups: readonly BundleRecord[], known: readonly Reference[]): Reference[] {
  const held = new Map(lookups.map(({ unit, body }) => [unit.sourceId, (body as { displayName: string }).displayName]));
  return questionSetReferences(records, scheme).map((own): Reference => {
    if (own.held || own.sourceId === null) return own;
    const name = own.kind === "lookup" ? held.get(own.sourceId) : undefined;
    if (name !== undefined) return { ...own, name, held: true };
    const source = known.find((item) => item.kind === own.kind && item.sourceId === own.sourceId);
    if (source === undefined) return own;
    return source.held ? { ...own, name: source.name } : source;
  });
}

// One key for one content. The bundle id is not in it.
export function contentKey(content: BuiltContent): Promise<string> {
  return sha256Hex(new TextEncoder().encode(JSON.stringify(content)));
}

export type BuildId = { bundleId: string; builtAt: string };
export type BuildIds = { idFor(key: string): BuildId; all(): BuildId[] };

// The import map uses the bundle id, so the id decides if an import goes on with an earlier one:
// - The same content keeps its id. A double click, a return to the build, and an import after a download then use one
//   import map, and the import goes on with the scheme that it made.
// - Another content gets a new id, so its import never goes on in the import map of the earlier build. A changed name is
//   another content.
// The ids stay in memory. After a reload, a build gets a new id. The import then stops before the create when the target has
// a scheme of the same name.
export function buildIds(newId: () => string = () => crypto.randomUUID(), now: () => string = () => new Date().toISOString()): BuildIds {
  const known = new Map<string, BuildId>();
  return {
    idFor(key) {
      const id = known.get(key) ?? { bundleId: newId(), builtAt: now() };
      known.set(key, id);
      return id;
    },
    all: () => [...known.values()],
  };
}

export async function builtBundle({ origin, scheme, questionSet, riskGroups, lookups, references }: BuiltContent, { bundleId, builtAt }: BuildId): Promise<BuiltBundle> {
  const limits = DEFAULT_BATCH_LIMITS;
  const batches = planBatches({ bundleId, limits, lookups, endorsements: [], questionSet: { records: questionSet, riskGroups }, rules: [] });
  const result = await buildManifest({
    bundleId,
    origin: { ...origin, builtAt },
    scheme,
    cut: { kinds: lookups.length > 0 ? ["question-set", "lookups"] : ["question-set"], riskGroups: [], insurers: [] },
    batches,
    references,
    unmoved: [],
    limits,
  });
  // handOver() gave no reason before this, so a problem here is a fault of Assist.
  if (!result.ok) throw new Error(`The built bundle has problems: ${result.problems.map(({ kind }) => kind).join(", ")}`);
  return { manifest: result.manifest, files: new Map(result.files) };
}
