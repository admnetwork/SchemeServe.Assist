import type { EnvironmentName } from "../environments";

// A bundle is the output of one export: one manifest and one or more batch files.
// Every id in a bundle is a source id. It means nothing on the target environment.
// Each source id stays in its own field, apart from the record body, so that import can map it.

export const BUNDLE_FORMAT = { name: "schemeserve-assist-bundle", version: 1 } as const;

export type BundleFormat = { name: string; version: number };

// The kinds that a person can choose for a cut.
export const BUNDLE_KINDS = ["question-set", "rules", "endorsements", "lookups", "templates", "ratings"] as const;
export type BundleKind = (typeof BUNDLE_KINDS)[number];

// The kinds of unit. A unit is the smallest item that the manifest lists.
// "question-set" holds the settings of the set. "page" holds one page and its questions.
// "rating" holds one rating, GET /ratings/{id}. A rating is one unit. It never splits over batches (slice 12).
export const UNIT_KINDS = ["question-set", "page", "rule", "endorsement", "lookup", "template", "rating"] as const;
export type UnitKind = (typeof UNIT_KINDS)[number];

export const KIND_OF_UNIT: Readonly<Record<UnitKind, BundleKind>> = {
  "question-set": "question-set",
  page: "question-set",
  rule: "rules",
  endorsement: "endorsements",
  lookup: "lookups",
  template: "templates",
  rating: "ratings",
};

// A source id as Core gave it. A number and the same digits as text are different ids.
export type SourceId = number | string;

// One unit. A unit that splits over batches, such as the rows of a large lookup, has parts 0 to n-1. Each part holds
// `part` and the part count `parts`, so that the check can find a missing part. A unit with no `part` is whole.
// `parts` is not part of the unit key: unitKeyText leaves it out, and the parts check compares it.
export type UnitKey = { kind: UnitKind; sourceId: SourceId; part?: number; parts?: number };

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
  "secondary-category",
  "question-set",
  "page",
  "question",
  "rule",
  "condition",
  "action",
  "parameter",
] as const;
export type IdKind = (typeof ID_KINDS)[number];

// One source id that a record body holds, as a value or inside text.
// The body keeps the source value at `path` without change. Export does not remove it or replace it.
// So import must replace every slot of a record before a write, and plan rule 4 scans the final write body.
// `path` names the place in the body. Its parts are separated by ".", and a number is an array index,
// such as "pages.0.riskGroupId".
// `name` is the source name of the item, when import maps it by name, such as a condition type name.
// `match` and `at` are present together when the id is inside a string. `match` is the exact text that
// holds the id, such as "DOCUMENTTEMPLATE_ID_31" or a test value. `at` is the character offset of `match`
// in the string, so that "3" in "13,3" is the one at offset 3 and not the one inside 13.
// Import replaces only the text at that offset. It refuses the slot if the text there differs from `match`.
// checkBundle and buildManifest refuse the same slot, and two text slots on one path whose ranges overlap.
// When `match` and `at` are absent, the whole value at `path` is the id. The body must then hold the source id at
// `path`. It may hold no value there only for an id that Core sets on create (CORE_SET_IDS in slots.ts) or for the id
// of the unit itself.
// A slot of an id that Core sets on create, such as a risk-group id, names a field that the body no longer holds.
// Import never sends it, and finds the target id after the write, by name.
export type SourceIdSlot = {
  path: string;
  idKind: IdKind;
  sourceId: SourceId;
  name?: string;
  match?: string;
  at?: number;
};

// One record in a batch file: the record as Core gave it, less the fields that Core sets on create.
// `cleared` is set by the import when it loads the record, never in a batch file: each template field that import sends
// empty, because it names a template that the bundle does not hold on a question that is not a document control
// (unheld-templates.ts). `unusedLookups` is the same for each lookup that a rule of the question set names and does not use
// (unused-lookups.ts).
export type BundleRecord<Body = unknown> = { unit: UnitKey; sourceIds: SourceIdSlot[]; body: Body; cleared?: { path: string; sourceId: SourceId }[]; unusedLookups?: { path: string; sourceId: SourceId }[] };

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

// The kinds of file that a build reads.
export const BUILT_FILE_KINDS = ["acturis", "specification"] as const;
export type BuiltFileKind = (typeof BUILT_FILE_KINDS)[number];

// The origin of a built bundle (slice 11 Task 9): the file that Assist built it from. A built bundle has no source
// environment and no source scheme, so it has an `origin` in place of `source`.
// `reference` names the bundle that gave the scheme record and the copied pages. Those items keep the source ids of the
// reference bundle. `reference.schemeId` is its scheme id, so that the write check can refuse it (write-check.ts).
// Absent means that the person built with no reference scheme (slice 11 Task 15).
// `bundleId` of a built bundle is new for each build. It is the source id of the scheme in the import map (origin.ts).
// A built bundle holds the question set, the lookups, and the parts of a specification (build/built-parts.ts). An endorsement, a rule,
// or a template copied from the reference bundle holds the scheme id of the reference in its slot. That id has no
// mapping, so the import plan blocks the unit.
export type BuiltOrigin = {
  kind: "built";
  file: string;
  fileKind: BuiltFileKind;
  schemeName: string;
  reference?: { bundleId: string; schemeId: SourceId };
  builtAt: string;
  // Slice 18 Task 9: the person chose to import with no rules of the specification.
  withoutRules?: true;
  // Slice 12 Part B Task 21: the person chose to import with no ratings of the specification.
  withoutRatings?: true;
};

// Each bundle has one of the two: an export has `source`, and a built bundle has `origin`.
export type BundleFrom = { source: BundleSource; origin?: undefined } | { source?: undefined; origin: BuiltOrigin };

// A source id with the source name of the item.
export type NamedSourceId = { sourceId: SourceId; name: string };

// An insurer of the source scheme, with the fields that import needs to create it on the target.
// The logo does not move.
export type BundleInsurer = {
  sourceId: SourceId;
  name: string;
  prefix: string;
  policyRefPrefix: string;
  fullname: string;
  regulator: string | null;
  tradeDeclaration: string | null;
};

// The scheme record: the fields that import needs to create the scheme, apart from its name.
// The source scheme id and name are in `source`. A built bundle has them in `origin`.
// The scheme and its insurers are in the manifest and are not units, because the person does not pick them for a cut.
// Task 10a adds the base fields and the settings of the scheme, as GET /schemes/{id} gives them, filtered to what
// POST /schemes/ takes (schemeRecord in scheme-record.ts). Each is optional, so that a bundle from before Task 10a
// still loads. The secondary category is a source id, so it stays in its own field, apart from `fields`.
// Slice 10 Task 12: `templateInsurers` holds the record of each insurer of a held template that is not an insurer of the
// source scheme, so that the mapping review can create it. The new scheme does not get these insurers. The list is
// optional, so that a bundle from before Task 12 still loads.
export type BundleScheme = {
  primaryCategory: NamedSourceId;
  insurers: BundleInsurer[];
  templateInsurers?: BundleInsurer[];
  secondaryCategory?: NamedSourceId;
  fields?: SchemeField[];
  settings?: SchemeSetting[];
  leftOut?: SchemeLeftOut[];
};

// One base field of the scheme, by its camelCase name in Core's JSON. A list, not an object, so that the keys of the
// manifest stay fixed and no field name such as `emailOnCreation` becomes a key.
export type SchemeField = { name: string; value: string | number | boolean };

// One scheme setting, as Core gives it on read and takes on create (SchemesApi/Models/Schemes/SchemeSetting.cs:10-15).
export type SchemeSetting = { key: string; value: string | null };

// Why the export left out a field or a setting of the scheme. SCHEME_LEFT_OUT_TEXT in scheme-record.ts gives the text.
export const SCHEME_LEFT_OUT_CODES = [
  "scheme:user-id",
  "scheme:email-setting",
  "scheme:template-setting",
  "scheme:unknown-meaning",
  "scheme:duplicate-setting",
  "scheme:unknown-setting",
  "scheme:email-value",
  "scheme:unreadable-value",
] as const;
export type SchemeLeftOutCode = (typeof SCHEME_LEFT_OUT_CODES)[number];

// A field or a setting of the scheme that the export left out. `name` is the field name or the setting key, never the
// value. `reason` is fixed text from code.
export type SchemeLeftOut = { item: "field" | "setting"; name: string; code: SchemeLeftOutCode; reason: string };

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

// The items that import maps on the target. Risk groups and condition and action types are mapped by name.
// The primary category is in `scheme`.
export const REFERENCE_KINDS = ["insurer", "lookup", "template", "endorsement", "risk-group", "condition-type", "action-type"] as const;
export type ReferenceKind = (typeof REFERENCE_KINDS)[number];

// An item that a unit refers to. `held` is true when the bundle holds the item.
// A unit can name an item by name only, such as an endorsement identifier or a document name in a rule. When no source
// item of that name is in the match, `sourceId` is null and `byName` is true. A source id of 0 is never such a mark,
// because insurer 0 means any insurer.
// `reason` is fixed text from code, never record text. It says why the bundle does not hold the item, when that is not
// clear from the kind.
// `lookup` is set on a reference-only lookup (Task 5b): its columns as Core sent them, and its row count at export.
// The bundle holds no rows of it, and import must find a lookup of the same name and columns on the target.
export type ReferenceLookup = { columns: unknown[]; rowCount: number };

// The machine code of each fixed reason text of the export, so that import reads a code, not a text. The code is
// optional in format version 1: a bundle from before the codes has the text only, and import then matches the text.
// REASON_TEXT in scheme.ts gives the text of each code. The prefix names the kind of item that the reason is about, or
// "historic" for a historic signal.
export const REASON_CODES = [
  "endorsement:no-endorsement",
  "endorsement:other-insurer",
  "endorsement:outside-cut",
  "template:no-template",
  "template:templates-unread",
  "template:no-template-id",
  "lookup:unstable-order",
  "lookup:forbidden",
  "lookup:not-found",
  "lookup:reference-only",
  "lookup:not-named",
  "lookup:rating-missing",
  "lookup:rating-ambiguous",
  "rule:not-found",
  "rule:unreadable",
  "rule:lookup-test-value",
  "rule:type-without-name",
  "template:not-found",
  "template:forbidden",
  "template:unreadable",
  "template:no-file",
  "template:bad-link",
  "template:file-unreadable",
  "template:excluded",
  "template:outside-cut",
  "page:no-page-id",
  "page:same-page-id",
  "page:lost-page-trigger",
  "page:lost-question-trigger",
  "page:lost-validator",
  "historic:other-insurer",
  "historic:disabled",
  "historic:missing-question",
  "historic:other-insurer-endorsement",
  "historic:other-insurer-template",
  "rating:read-failed",
  "rating:unreadable",
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];
export type Reference = {
  kind: ReferenceKind;
  sourceId: SourceId | null;
  byName?: true;
  name: string;
  held: boolean;
  reason?: string;
  // The code of `reason`, when the export knows one. Absent in a bundle from before the codes.
  code?: ReasonCode;
  lookup?: ReferenceLookup;
};

// A part of a unit that the export can leave out while the unit goes: a trigger or a validator that lost its target.
export const UNMOVED_ITEMS = ["page-trigger", "question-trigger", "validator"] as const;
export type UnmovedItem = (typeof UNMOVED_ITEMS)[number];

// An item of the cut that the export left out. `reason` is fixed text from code, never record text.
// With no `item`, the whole unit is left out, and `name` can name the unit. With `item`, the unit goes, less that
// part, and `name` names its target.
// `code` is the code of `reason`, when the export knows one. Absent in a bundle from before the codes.
export type Unmoved = { kind: UnitKind; sourceId: SourceId; item?: UnmovedItem; name?: string; reason: string; code?: ReasonCode };

// The limits that the export used to split the batches. Plan: Task 5.
// - maxRules: the most rules in one batch.
// - maxBytes: the most bytes of one batch file. A unit larger than this alone gets its own batch. The question set
//   never splits, because SchemeServe saves the whole set at once.
// - maxLookupRows: the most rows in one part of a lookup.
export type BatchLimits = { maxRules: number; maxBytes: number; maxLookupRows: number };

// Slice 10 Task 17: why the export took in a lookup that no unit of the bundle has to name. "rating": a rating of the
// scheme names it. "rating-file": a rating file that the person gave names it. "picked": the person picked it.
export const LOOKUP_FROM = ["rating", "rating-file", "picked"] as const;
export type LookupFrom = (typeof LOOKUP_FROM)[number];

// Slice 10 Task 17: the lookups that a rating names or that the person picked, by source id, with where each came from.
// `ratings` is "read" when Assist read every rating of the scheme, and "unread" when a ratings read failed. The bundle
// can then miss a lookup that only a rating names. The references give the name of each lookup.
export type LookupSources = { ratings: "read" | "unread"; lookups: { sourceId: number; from: LookupFrom[] }[] };

// Slice 12 Task 1: the manifest entry of one rating. The ids are source ids. Risk group 0 is the main rating.
// The dates are as the read gave them. A rating with no date has no date field. `tables` counts the tables, and `rows`
// counts the rows of all tables. `expired` is true when the effective end date is before the export date.
export type ManifestRating = {
  sourceId: SourceId;
  insurerId: SourceId;
  riskGroupId: SourceId;
  recordType: string;
  effectiveFromDate?: string;
  effectiveToDate?: string;
  tables: number;
  rows: number;
  expired: boolean;
};

export type Manifest = BundleFrom & {
  format: BundleFormat;
  bundleId: string;
  scheme: BundleScheme;
  cut: BundleCut;
  units: ManifestUnit[];
  batches: ManifestBatch[];
  references: Reference[];
  unmoved: Unmoved[];
  // Absent in a bundle from before Task 5.
  limits?: BatchLimits;
  // Set with the Lookups kind. Absent in a bundle from before slice 10 Task 17.
  lookupSources?: LookupSources;
  // Slice 12 Task 1: each rating of the bundle. Absent in a bundle with no ratings.
  ratings?: ManifestRating[];
};

// The manifest of an export.
export type ExportedManifest = Extract<Manifest, { source: BundleSource }>;

// A problem of a bundle. Each holds file names and unit keys only, never record values.
export type BundleProblem =
  | { kind: "unknown-format" }
  | { kind: "malformed-manifest" }
  | { kind: "missing-file"; file: string }
  | { kind: "duplicate-file"; file: string }
  | { kind: "changed-hash"; file: string }
  // The hash of a batch file matches, but its byte count is not the byte count of its manifest entry.
  | { kind: "size-mismatch"; file: string }
  | { kind: "malformed-batch"; file: string }
  | { kind: "other-bundle"; file: string }
  | { kind: "unknown-dependency"; file: string; dependsOn: string }
  | { kind: "dependency-order"; file: string; dependsOn: string }
  | { kind: "unit-without-batch"; unit: UnitKey }
  | UnitInTwoBatches
  | { kind: "unlisted-unit"; file: string; unit: UnitKey }
  | { kind: "slot-mismatch"; file: string; unit: UnitKey; path: string }
  | { kind: "slot-overlap"; file: string; unit: UnitKey; path: string }
  // The parts of one unit are not parts 0 to n-1 with one part count, or the same unit is also whole.
  | { kind: "unit-parts"; unit: UnitKey }
  // The manifest entry of a batch gives a unit count or kinds that differ from the records of the batch file.
  | { kind: "batch-mismatch"; file: string }
  // Task 12: a loaded batch depends on batches that are neither loaded nor recorded done in the import map.
  | { kind: "earlier-batch-missing"; file: string; missing: string[] };

export type UnitInTwoBatches = { kind: "unit-in-two-batches"; unit: UnitKey; batches: string[] };

// The files of a bundle by name. The manifest is one of them. A Map is one. buildManifest gives one that makes the
// bytes of each batch file when a caller asks for them, so that the bytes of every batch are not in memory at once.
export interface BundleFiles extends Iterable<[string, Uint8Array]> {
  get(name: string): Uint8Array | undefined;
  keys(): Iterable<string>;
}

export const MANIFEST_FILE = "manifest.json";

// One key for each unit. It keeps the type of the source id.
export function unitKeyText(unit: UnitKey): string {
  return JSON.stringify([unit.kind, typeof unit.sourceId, unit.sourceId, unit.part ?? null]);
}

// The unit fields only, in a fixed order, with no part and no part count when the unit has none.
export function unitKeyOf(unit: UnitKey): UnitKey {
  return {
    kind: unit.kind,
    sourceId: unit.sourceId,
    ...(unit.part === undefined ? {} : { part: unit.part }),
    ...(unit.parts === undefined ? {} : { parts: unit.parts }),
  };
}
