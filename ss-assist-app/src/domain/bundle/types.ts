import type { EnvironmentName } from "../environments";

// A bundle is the output of one export: one manifest and one or more batch files.
// Every id in a bundle is a source id. It means nothing on the target environment.
// Each source id stays in its own field, apart from the record body, so that import can map it.

export const BUNDLE_FORMAT = { name: "schemeserve-assist-bundle", version: 1 } as const;

export type BundleFormat = { name: string; version: number };

// The kinds that a person can choose for a cut.
export const BUNDLE_KINDS = ["question-set", "rules", "endorsements", "lookups", "templates"] as const;
export type BundleKind = (typeof BUNDLE_KINDS)[number];

// The kinds of unit. A unit is the smallest item that the manifest lists.
// "question-set" holds the settings of the set. "page" holds one page and its questions.
export const UNIT_KINDS = ["question-set", "page", "rule", "endorsement", "lookup", "template"] as const;
export type UnitKind = (typeof UNIT_KINDS)[number];

export const KIND_OF_UNIT: Readonly<Record<UnitKind, BundleKind>> = {
  "question-set": "question-set",
  page: "question-set",
  rule: "rules",
  endorsement: "endorsements",
  lookup: "lookups",
  template: "templates",
};

// A source id as Core gave it. A number and the same digits as text are different ids.
export type SourceId = number | string;

// One unit. A unit that splits over batches, such as the rows of a large lookup, has one part for each batch.
export type UnitKey = { kind: UnitKind; sourceId: SourceId; part?: number };

// The kinds of id that change between environments. See the plan, "Id switching, for every task".
export const ID_KINDS = [
  "scheme",
  "insurer",
  "risk-group",
  "lookup",
  "endorsement",
  "template",
  "condition-type",
  "action-type",
  "primary-category",
  "question-set",
  "page",
  "question",
  "rule",
  "condition",
  "action",
  "parameter",
] as const;
export type IdKind = (typeof ID_KINDS)[number];

// One source id that export took out of a record body.
// `path` names the place in the body where import puts the target id, such as "pages.0.riskGroupId".
export type SourceIdSlot = { path: string; idKind: IdKind; sourceId: SourceId };

// One record in a batch file: the record as Core gave it, less the fields that Core sets on create.
export type BundleRecord<Body = unknown> = { unit: UnitKey; sourceIds: SourceIdSlot[]; body: Body };

export type BatchFile = { format: BundleFormat; bundleId: string; file: string; records: BundleRecord[] };

export type QuestionSetVersion = "saved" | "published";

// The bundle records no user name, account, or token.
export type BundleSource = {
  environment: EnvironmentName;
  schemeId: SourceId;
  schemeName: string;
  questionSetVersion: QuestionSetVersion;
  readAt: string;
};

// A risk group or an insurer that the person chose for the cut.
export type CutItem = { sourceId: SourceId; name: string };

// An empty filter means no filter.
export type BundleCut = { kinds: BundleKind[]; riskGroups: CutItem[]; insurers: CutItem[] };

export type ManifestUnit = UnitKey & { batch: string };

export type ManifestBatch = {
  file: string;
  kinds: BundleKind[];
  unitCount: number;
  bytes: number;
  sha256: string;
  dependsOn: string[];
};

export const REFERENCE_KINDS = ["insurer", "lookup", "template", "endorsement"] as const;
export type ReferenceKind = (typeof REFERENCE_KINDS)[number];

// An item that a unit refers to. `held` is true when the bundle holds the item.
export type Reference = { kind: ReferenceKind; sourceId: SourceId; name: string; held: boolean };

// An item of the cut that the export left out. `reason` is fixed text from code, never record text.
export type Unmoved = { kind: UnitKind; sourceId: SourceId; name?: string; reason: string };

export type Manifest = {
  format: BundleFormat;
  bundleId: string;
  source: BundleSource;
  cut: BundleCut;
  units: ManifestUnit[];
  batches: ManifestBatch[];
  references: Reference[];
  unmoved: Unmoved[];
};

// A problem of a bundle. Each holds file names and unit keys only, never record values.
export type BundleProblem =
  | { kind: "unknown-format" }
  | { kind: "malformed-manifest" }
  | { kind: "missing-file"; file: string }
  | { kind: "duplicate-file"; file: string }
  | { kind: "changed-hash"; file: string }
  | { kind: "malformed-batch"; file: string }
  | { kind: "other-bundle"; file: string }
  | { kind: "unknown-dependency"; file: string; dependsOn: string }
  | { kind: "unit-without-batch"; unit: UnitKey }
  | UnitInTwoBatches
  | { kind: "unlisted-unit"; file: string; unit: UnitKey };

export type UnitInTwoBatches = { kind: "unit-in-two-batches"; unit: UnitKey; batches: string[] };

// The files of a bundle by name. The manifest is one of them.
export type BundleFiles = ReadonlyMap<string, Uint8Array>;

export const MANIFEST_FILE = "manifest.json";

// One key for each unit. It keeps the type of the source id.
export function unitKeyText(unit: UnitKey): string {
  return JSON.stringify([unit.kind, typeof unit.sourceId, unit.sourceId, unit.part ?? null]);
}

// The unit fields only, in a fixed order, with no part when the unit has none.
export function unitKeyOf(unit: UnitKey): UnitKey {
  return unit.part === undefined
    ? { kind: unit.kind, sourceId: unit.sourceId }
    : { kind: unit.kind, sourceId: unit.sourceId, part: unit.part };
}
