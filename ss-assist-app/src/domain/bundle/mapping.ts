import type { EnvironmentName } from "../environments";
import { isNotesLookupName } from "../notes/table";
import { byDocumentName, DOCUMENT_ACTION_TYPES, DOCUMENT_NAME } from "../rules/document-actions";
import { largeLookupsNotLoaded, LOOKUP_POST_MAX_BYTES, lookupCreateBytes } from "./large-lookups";
import { endorsementRecordTitle } from "./endorsement-label";
import { ENDORSEMENT_ACTIONS } from "./rules";
import { pickedRiskGroup, riskGroupByName } from "./risk-group-map";
import { LOOKUP_UNMOVED_TEXT, REFERENCE_REASON } from "./scheme";
import { refreshRatingSlots } from "./ratings";
import { CORE_SET_IDS } from "./slots";
import { bundleRiskGroupIds } from "./template-ids";
import { clearUnheldTemplates, unheldTemplateIds } from "./unheld-templates";
import { clearUnusedLookups, unreadLookupIds } from "./unused-lookups";
import { renamedType } from "./type-table";
import type { TargetType } from "./type-table";
import { sourceSchemeId, sourceSchemeName } from "./origin";
import {
  REFERENCE_KINDS,
  type BundleInsurer,
  type BundleRecord,
  type IdKind,
  type Manifest,
  type Reference,
  type ReasonCode,
  type ReferenceLookup,
  type SourceId,
  type UnitKey,
} from "./types";

// The mapping review of an import. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 7, and
// "Id switching, for every task".
// Every id in a bundle is a source id. It means nothing on the target. The review maps each id kind of the bundle:
// - Insurers and lookups by name, against the lists that Assist read from the target. An exact single match is
//   matched. A case or space variant, or two exact matches, needs a choice. Names prove nothing alone, so the person
//   sees each match before Confirm.
// - A lookup that matches by exact name is used again only with the same columns (Nic, 2026-11-29).
// - The primary category and the condition and action types keep the source id: SAME_ID_KINDS.
// - The scheme, the held endorsements, risk groups, and templates, and the ids that Core sets: the import creates them.
//   Later tasks find their target ids at write time. The review lists them, so that the coverage shows.
// An id with no mapping blocks the units that need it. It never falls back to the source value. A nonzero insurer never
// becomes insurer 0. Insurer 0 means any insurer and stays 0.
// The review holds ids and names only. It sends nothing and writes nothing to browser storage.

// title: the title of a target endorsement, from the target read, for its label (endorsement-label.ts).
export type TargetItem = { id: number; name: string; title?: string };

// The id kinds whose target id equals the source id, by a recorded rule. This is the exception of rule 4 of "Id
// switching, for every task": "unless the import map says that the target id is equal".
// - primary-category: the scheme type. Its ids are the same on every environment and site (Nic, 2026-11-29).
// - secondary-category: a scheme type too, so its ids are the same on every environment (Nic, 2026-11-30, Task 10a).
// - condition-type and action-type: the ids of [dbo].[MethodWrappers] are the same on every environment (Nic,
//   2026-11-29). A labs bundle gave 23 type pairs against the dev table: 21 with the same id and name, and 2 with the
//   same id and a new name, a rename that reached one environment first. So the review checks the name where it knows
//   the table of the target, and never maps a type by name to another id.
export const SAME_ID_KINDS: ReadonlySet<IdKind> = new Set<IdKind>(["primary-category", "secondary-category", "condition-type", "action-type"]);

export const CATEGORY_REASON = "The scheme type ids are the same on every environment (Nic, 2026-11-29).";

// What Assist read from the target, or knows of it.
export type MappingTarget = {
  environment: EnvironmentName;
  insurers: readonly TargetItem[];
  lookups: readonly TargetItem[];
  // The columns of each target lookup that Assist read, by id. "unread" when the read failed.
  lookupColumns: ReadonlyMap<number, readonly unknown[] | "unread">;
  // The type table of the target, or undefined when Assist does not know it.
  types: readonly TargetType[] | undefined;
  // Slice 10 Task 6: the risk groups of the existing target scheme, read in this session. Set only in existing mode. A
  // risk group of the bundle then maps by exact name to one of them, or to the person's pick (risk-group-map.ts).
  riskGroups?: readonly TargetItem[];
  // The risk groups of the import map of an earlier run, by mapping key (mappedRiskGroups). They win over a name match.
  mappedRiskGroups?: ReadonlyMap<string, TargetItem>;
  // The rows on the target of each lookup whose columns Assist read, by id (slice 19 Task 28).
  lookupRows?: ReadonlyMap<number, number>;
  // The largest create body of a lookup. The default is LOOKUP_POST_MAX_BYTES. Tests set a small limit.
  lookupPostMaxBytes?: number;
};

// - matched: the id has a target id.
// - choice: the person must choose a target item.
// - create: the import creates the item, and a later task finds its target id at write time.
// - unresolved: no target id and no create. It blocks the units that need it.
// - broken: the reference is broken on the source too (Nic, 2026-11-30). It has no target id and does not block. A
//   reference by name moves as the source text. The import plan leaves out a unit that needs a broken id, because a
//   source id is never sent.
export const MAPPING_STATES = ["matched", "choice", "create", "unresolved", "broken"] as const;
export type MappingState = (typeof MAPPING_STATES)[number];

// A unit of the bundle that needs the id, with a label for the panel. The label holds ids and names of the bundle only.
export type MappingUse = { unit: UnitKey; label: string };

// Slice 19 Task 8, P5. gone: the source has no such item. refused: the account of the export may not read it.
// other-insurer: the identifier is only under another insurer.
export type BrokenCause = "gone" | "refused" | "other-insurer";

export type Mapping = {
  // One key for each mapping. The choices of the person use it.
  key: string;
  idKind: IdKind;
  // Null for an item that the bundle names by name only, and for the ids that Core sets.
  sourceId: SourceId | null;
  name: string;
  // The title of a held endorsement, from its record, for its label (endorsement-label.ts).
  title?: string;
  state: MappingState;
  // The target item of a match.
  target?: TargetItem;
  // The target items of a choice, or the near item of a mapping that is not resolved.
  candidates: TargetItem[];
  // Fixed text from code that says why, never record text.
  reason?: string;
  // Why the reference is broken on the source too. Only for the state broken.
  broken?: BrokenCause;
  // For a type matched by the same id: Assist does not know the type table of the target, so it did not check the name.
  nameNotChecked?: true;
  // For a type matched by the same id: SchemeServe renamed it (type-table.ts).
  renamed?: true;
  // The source record of an insurer of the source scheme, for a create.
  insurer?: BundleInsurer;
  // The columns and row count of a reference-only lookup.
  referenceOnly?: ReferenceLookup;
  // The source columns of a lookup, held or reference-only, to compare with a target lookup. Absent when the bundle
  // has none.
  columns?: unknown[];
  // The row count of a held lookup, over all of its parts. Absent when the bundle holds no lookup record.
  rowCount?: number;
  // The create body of a held lookup is over the limit, so the import creates it empty (large-lookups.ts).
  tooLarge?: { bytes: number };
  // The batches of a held lookup that is not loaded and can be too large to send (large-lookups.ts).
  notLoaded?: readonly string[];
  // The target lookups among the candidates whose columns Assist read and found to differ. The panel offers no "Use"
  // for them.
  otherColumns?: number[];
  // True when the bundle holds the item.
  held: boolean;
  // For the ids that Core sets: the count of source ids of the kind.
  count?: number;
  uses: MappingUse[];
};

// The fields of an insurer create, as the body of POST /insurers/ (InsurerCreateBody in src/client/insurers.ts).
export type InsurerFields = Omit<BundleInsurer, "sourceId">;
export type InsurerField = keyof InsurerFields;
export type FieldProblem = { field: InsurerField; text: string };

// A choice of the person:
// - use: map the id to this target item. For an insurer that matched by name, another insurer is a re-target.
// - create: create the insurer from its source record, with the fields as the person changed them, or create a
//   reference-only lookup empty, with its columns. With empty, create a held lookup empty, with its columns and none of
//   its rows (Nic, 2026-11-30: a lookup too large for one request to Core).
// - held (slice 10 Task 11): use this held template of the bundle, by its mapping key, in place of a template id that
//   the bundle does not hold. template-pick.ts checks it.
export type MappingChoice = { kind: "use"; target: TargetItem } | { kind: "create"; insurer?: InsurerFields; empty?: boolean } | { kind: "held"; key: string };

// What a later task creates for a mapping.
// held-template (slice 10 Task 11): the template step creates the held template `key`, and its target id is used in
// place of the id of the mapping (template-pick.ts).
export type MappingCreate =
  | { kind: "insurer"; fields: InsurerFields }
  | { kind: "lookup" }
  // manual: the lookup is too large to send, so the person uploads its rows. Absent for an empty lookup that the person chose.
  | { kind: "empty-lookup"; columns: unknown[]; manual?: true }
  | { kind: "held-template"; key: string; sourceId: SourceId; name: string };

export type ReviewedMapping = Mapping & {
  // The state from the names, before the choice of the person.
  byName: MappingState;
  choice?: MappingChoice;
  create?: MappingCreate;
  // The problems of the insurer fields of a create. A create with a problem is not resolved.
  problems: FieldProblem[];
  // True when the person chose the target, not the name match.
  chosen?: true;
  // True when the person mapped an insurer that matched by name to another insurer.
  retarget?: true;
  // True when the person gave a primary category id that is not the source id.
  ownId?: true;
  // For an insurer create: each target insurer that already has the name of the create.
  sameName?: TargetItem[];
};

export type MappingReview = { mappings: ReviewedMapping[]; counts: Record<MappingState, number> };

// The insurer that means any insurer.
export const ANY_INSURER: TargetItem = { id: 0, name: "Any insurer" };

// The kinds of id that Core sets on create, in the order of the review. Risk groups have their own group.
const CORE_SET_KINDS: readonly IdKind[] = ["question-set", "page", "question", "rule", "condition", "action", "parameter"].filter((kind) =>
  CORE_SET_IDS.has(kind as IdKind),
) as IdKind[];

// The order of the groups in the review.
const ORDER: readonly IdKind[] = [
  "insurer",
  "lookup",
  "template",
  "endorsement",
  "condition-type",
  "action-type",
  "primary-category",
  "secondary-category",
  "risk-group",
  "scheme",
  ...CORE_SET_KINDS,
];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTargetId(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 1;
}

export function mappingKey(idKind: IdKind, sourceId: SourceId | null, name = ""): string {
  return JSON.stringify(sourceId === null ? [idKind, null, name] : [idKind, typeof sourceId, sourceId]);
}

// The records of every batch file of a checked bundle, in the order of the manifest. A file that does not parse gives
// no records: checkBundle has refused such a bundle before the review. Each template field that names a template the
// bundle does not hold, on a question that is not a document control, is cleared here (Nic, 2026-11-30,
// unheld-templates.ts), so that the review, the proposal, and the steps all see the same body. An unread lookup that a
// trigger rule names and does not use is cleared in the same way (unused-lookups.ts).
// Slice 12 Task 10h: each rating record gets the item slots of this build (refreshRatingSlots), so that a bundle of an
// earlier build gets the slots of the newer risk group forms. The source risk group ids are those of the references and
// of the slots of the bundle (bundleRiskGroupIds). An id that neither names has no name, so the import could not map it.
export function bundleRecords(files: { get(name: string): Uint8Array | undefined }, manifest: Manifest): BundleRecord[] {
  const records = storedRecords(files, manifest);
  if (!records.some(({ unit }) => unit.kind === "rating")) return records;
  const riskGroupIds = bundleRiskGroupIds(manifest, records);
  return records.map((record) => refreshRatingSlots(record, riskGroupIds));
}

function storedRecords(files: { get(name: string): Uint8Array | undefined }, manifest: Manifest): BundleRecord[] {
  const unheld = unheldTemplateIds(manifest);
  const unread = unreadLookupIds(manifest);
  const records: BundleRecord[] = [];
  const decoder = new TextDecoder();
  for (const batch of manifest.batches) {
    const bytes = files.get(batch.file);
    if (!bytes) continue;
    try {
      const value: unknown = JSON.parse(decoder.decode(bytes));
      if (isObject(value) && Array.isArray(value.records)) for (const record of value.records) records.push(clearUnusedLookups(clearUnheldTemplates(record as BundleRecord, unheld).record, unread));
    } catch {
      // checkBundle refused the file.
    }
  }
  return records;
}

// The same text with no case and no extra spaces, to find a case or space variant.
export function folded(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

type NameMatch = { exact: TargetItem[]; variants: TargetItem[] };

function matchName(name: string, items: readonly TargetItem[]): NameMatch {
  const key = folded(name);
  const exact = items.filter((item) => item.name === name);
  const variants = items.filter((item) => item.name !== name && folded(item.name) === key);
  return { exact, variants };
}

// The source columns of each held lookup, by mapping key, from the lookup records. Each part of a split lookup holds the
// same columns.
function heldLookupColumns(records: readonly BundleRecord[]): Map<string, unknown[]> {
  const columns = new Map<string, unknown[]>();
  for (const { unit, body } of records) {
    if (unit.kind === "lookup" && isObject(body) && Array.isArray(body.columns)) columns.set(mappingKey("lookup", unit.sourceId), body.columns);
  }
  return columns;
}

// How the import creates a held lookup, with the row count when the bundle holds the lookup record.
export function heldCreateText(count: number | undefined): string {
  if (count === 0) return "The import creates it with its columns and no rows.";
  if (count === undefined) return "The import creates it with its rows.";
  return `The import creates it with its ${count === 1 ? "1 row" : `${count} rows`}.`;
}

// The row count of each held lookup, by mapping key. A split lookup holds a run of its rows in each part, so the count
// adds the rows of all parts.
function heldLookupRows(records: readonly BundleRecord[]): Map<string, number> {
  const rows = new Map<string, number>();
  for (const { unit, body } of records) {
    if (unit.kind !== "lookup" || !isObject(body) || !Array.isArray(body.rows)) continue;
    const key = mappingKey("lookup", unit.sourceId);
    rows.set(key, (rows.get(key) ?? 0) + body.rows.length);
  }
  return rows;
}

// The create body bytes of each held lookup that is too large to send, by mapping key.
function largeLookupBytes(records: readonly BundleRecord[], max: number): Map<string, number> {
  const parts = new Map<string, BundleRecord[]>();
  for (const record of records) {
    if (record.unit.kind !== "lookup") continue;
    const key = mappingKey("lookup", record.unit.sourceId);
    parts.set(key, [...(parts.get(key) ?? []), record]);
  }
  return new Map([...parts].map(([key, list]) => [key, lookupCreateBytes(list)] as const).filter(([, bytes]) => bytes > max));
}

// How the import creates a held lookup. One that is too large to send is created empty.
const heldCreate = ({ tooLarge, columns }: Mapping): MappingCreate => (tooLarge ? { kind: "empty-lookup", columns: [...(columns ?? [])], manual: true } : { kind: "lookup" });

// The target lookups whose columns the review needs: each one that is the single exact name match of a held lookup with
// columns, or of a reference-only lookup. Once each, in the order of the references.
export function columnReadsNeeded(manifest: Manifest, lookups: readonly TargetItem[], records: readonly BundleRecord[] = [], maxBytes = LOOKUP_POST_MAX_BYTES): number[] {
  const ids: number[] = [];
  const held = heldLookupColumns(records);
  // Assist needs the row count of a large lookup whose batches are not loaded.
  const away = largeLookupsNotLoaded(manifest, records, maxBytes);
  for (const reference of manifest.references) {
    if (reference.kind !== "lookup" || reference.name === "" || reference.sourceId === null) continue;
    if (!reference.lookup && !(reference.held && (held.has(mappingKey("lookup", reference.sourceId)) || away.has(reference.sourceId)))) continue;
    const { exact } = matchName(reference.name, lookups);
    if (exact.length === 1 && !ids.includes(exact[0].id)) ids.push(exact[0].id);
  }
  return ids;
}

// The columns by position, with the name and the data type only, as text to compare.
function columnsText(columns: readonly unknown[]): string {
  const list = columns.map((column) =>
    isObject(column) ? { position: column.position, name: column.name ?? null, dataType: column.dataType ?? null } : { position: null, name: null, dataType: null },
  );
  list.sort((a, b) => (typeof a.position === "number" && typeof b.position === "number" ? a.position - b.position : 0));
  return JSON.stringify(list.map(({ name, dataType }) => [name, dataType]));
}

// The labels of the uses. The question of a slot inside "questions" is the last object of the path in such a list.
function useLabel(record: BundleRecord, path: string): string {
  const { unit, body } = record;
  switch (unit.kind) {
    case "rule":
      return `Rule ${String(unit.sourceId)}`;
    case "question-set":
      return "The question-set settings";
    case "endorsement": {
      const identifier = isObject(body) && typeof body.identifier === "string" && body.identifier !== "" ? body.identifier : String(unit.sourceId);
      return `Endorsement ${identifier}`;
    }
    case "page": {
      const pageName = isObject(body) && typeof body.name === "string" && body.name !== "" ? body.name : String(unit.sourceId);
      let value: unknown = body;
      let parentKey: string | undefined;
      let question: string | undefined;
      for (const part of path.split(".")) {
        if (Array.isArray(value)) {
          value = value[Number(part)];
          if (parentKey === "questions" && isObject(value) && typeof value.name === "string") question = value.name;
          parentKey = undefined;
        } else if (isObject(value)) {
          value = value[part];
          parentKey = part;
        } else break;
      }
      return question === undefined ? `Page ${pageName}` : `Question ${question} on page ${pageName}`;
    }
    default:
      return `${unit.kind.charAt(0).toUpperCase()}${unit.kind.slice(1)} ${String(unit.sourceId)}`;
  }
}

// The id slot of the unit itself names the unit, not a use. The question-set unit takes the scheme id as its own id.
export function isOwnSlot(record: BundleRecord, idKind: IdKind, sourceId: SourceId): boolean {
  if (sourceId !== record.unit.sourceId) return false;
  return idKind === record.unit.kind || (record.unit.kind === "question-set" && idKind === "scheme");
}

// The endorsement identifiers and the document names that a rule names by name, with no slot. The type name of an
// action is in the slot of its type id. EndorsementValue splits on "," and "/", as in rules.ts.
export function namedByRule(record: BundleRecord): { endorsements: string[]; templates: string[] } {
  const endorsements: string[] = [];
  const templates: string[] = [];
  const actions = isObject(record.body) && Array.isArray(record.body.actions) ? record.body.actions : [];
  actions.forEach((action, index) => {
    const typeName = record.sourceIds.find((slot) => slot.path === `actions.${index}.actionTypeId`)?.name ?? "";
    const parameters = isObject(action) && Array.isArray(action.parameters) ? action.parameters : [];
    for (const parameter of parameters) {
      if (!isObject(parameter) || typeof parameter.value !== "string" || parameter.value === "") continue;
      if (ENDORSEMENT_ACTIONS.has(typeName) && parameter.name === "EndorsementValue") {
        for (const part of parameter.value.split(/[,/]/)) if (part !== "" && !endorsements.includes(part)) endorsements.push(part);
      }
      if (DOCUMENT_ACTION_TYPES.has(typeName) && parameter.name === DOCUMENT_NAME && !templates.includes(parameter.value)) templates.push(parameter.value);
    }
  });
  return { endorsements, templates };
}

type Found = { idKind: IdKind; sourceId: SourceId | null; name: string; reference?: Reference; insurer?: BundleInsurer; held: boolean };

// The reasons of the export that say a reference is broken on the source too (Nic, 2026-11-30): an endorsement
// identifier that exists only under another insurer or not in the library, a document name that no template of the
// scheme has, and a lookup that the export could not read (403 or 404). Import reads the reason code. It matches the
// text only for a bundle from before the codes, which has no code.
type Causes = ReadonlyMap<string, BrokenCause>;
const BROKEN_CODES: ReadonlyMap<ReasonCode, BrokenCause> = new Map<ReasonCode, BrokenCause>([
  ["endorsement:other-insurer", "other-insurer"],
  ["endorsement:no-endorsement", "gone"],
  ["template:no-template", "gone"],
  ["lookup:forbidden", "refused"],
  ["lookup:not-found", "gone"],
]);
const BROKEN_BY_NAME: ReadonlyMap<IdKind, Causes> = new Map<IdKind, Causes>([
  ["endorsement", new Map<string, BrokenCause>([[REFERENCE_REASON.otherInsurer, "other-insurer"], [REFERENCE_REASON.noEndorsement, "gone"]])],
  ["template", new Map<string, BrokenCause>([[REFERENCE_REASON.noTemplate, "gone"]])],
]);
const BROKEN_LOOKUP: Causes = new Map<string, BrokenCause>([[LOOKUP_UNMOVED_TEXT.forbidden, "refused"], [LOOKUP_UNMOVED_TEXT.notFound, "gone"]]);

export const BROKEN_TEXT = {
  byName: "Broken on the source too. It moves as the source text, with no id mapped for it. It does not block.",
  lookup:
    "Broken on the source too: the export could not read this lookup. Assist never sends its source id, so the import leaves out each unit that needs it. Pick a lookup to keep those units.",
} as const;

// The reason of the export and its cause when a reference is broken on the source too, or undefined.
function brokenOf(item: Found, manifest: Manifest): { reason: string; cause: BrokenCause } | undefined {
  const broken = (entry: { reason?: string; code?: ReasonCode } | undefined, texts: Causes | undefined) => {
    if (!entry || entry.reason === undefined) return undefined;
    const ownCode = entry.code?.startsWith(`${item.idKind}:`) ? entry.code : undefined;
    const cause = entry.code === undefined ? texts?.get(entry.reason) : ownCode && BROKEN_CODES.get(ownCode);
    return cause && { reason: entry.reason, cause };
  };
  if (item.sourceId === null) return broken(item.reference, BROKEN_BY_NAME.get(item.idKind));
  if (item.idKind !== "lookup" || item.held) return undefined;
  const fromReference = broken(item.reference, BROKEN_LOOKUP);
  if (fromReference) return fromReference;
  for (const entry of manifest.unmoved) {
    const found = entry.kind === "lookup" && entry.sourceId === item.sourceId ? broken(entry, BROKEN_LOOKUP) : undefined;
    if (found) return found;
  }
  return undefined;
}

// Slice 13 Task 28.
export const NOTES_LOOKUP_TEXT = "This lookup holds the notes of the source scheme. A note belongs to one scheme of one account, so Assist does not import it.";

const REFERENCE_KIND_SET: ReadonlySet<string> = new Set(REFERENCE_KINDS);

// Build the mappings of a checked bundle against the target, before any choice of the person.
export function buildMappings(manifest: Manifest, records: readonly BundleRecord[], target: MappingTarget): Mapping[] {
  const env = target.environment;
  const found = new Map<string, Found>();
  const add = (item: Found) => {
    const key = mappingKey(item.idKind, item.sourceId, item.name);
    const known = found.get(key);
    if (!known) found.set(key, item);
    else {
      if (known.name === "" && item.name !== "") known.name = item.name;
      known.reference ??= item.reference;
      known.insurer ??= item.insurer;
      known.held ||= item.held;
    }
  };

  // The insurers of the source scheme, with their records.
  for (const insurer of manifest.scheme.insurers) add({ idKind: "insurer", sourceId: insurer.sourceId, name: insurer.name, insurer, held: true });
  // Slice 10 Task 12: the insurers of held templates that are not on the source scheme, with their records.
  for (const insurer of manifest.scheme.templateInsurers ?? []) add({ idKind: "insurer", sourceId: insurer.sourceId, name: insurer.name, insurer, held: true });
  // The references of the manifest.
  for (const reference of manifest.references) {
    add({ idKind: reference.kind, sourceId: reference.sourceId, name: reference.name, reference, held: reference.held });
  }

  // The uses, from the slots of the records, and the held units. A slot of a reference kind with no reference still
  // gets a mapping, so that no id of the bundle goes without one.
  const uses = new Map<string, MappingUse[]>();
  const coreSet = new Map<IdKind, Set<string>>();
  const countCoreSet = (idKind: IdKind, sourceId: SourceId) => {
    let ids = coreSet.get(idKind);
    if (!ids) coreSet.set(idKind, (ids = new Set()));
    ids.add(JSON.stringify([typeof sourceId, sourceId]));
  };
  const addUse = (key: string, record: BundleRecord, label: string) => {
    const list = uses.get(key) ?? [];
    if (!list.some((use) => use.label === label)) list.push({ unit: { kind: record.unit.kind, sourceId: record.unit.sourceId }, label });
    uses.set(key, list);
  };
  for (const record of records) {
    const { unit } = record;
    if (unit.kind === "rule") {
      // An item that the rule names by name: its mapping has no source id, so the use is keyed by the name.
      const named = namedByRule(record);
      const label = useLabel(record, "");
      for (const name of named.endorsements) addUse(mappingKey("endorsement", null, name), record, label);
      for (const name of named.templates) addUse(mappingKey("template", null, name), record, label);
    }
    if (CORE_SET_KINDS.includes(unit.kind as IdKind)) countCoreSet(unit.kind as IdKind, unit.sourceId);
    if (unit.kind === "lookup" || unit.kind === "endorsement" || unit.kind === "template") {
      const body = isObject(record.body) ? record.body : {};
      const name = unit.kind === "lookup" ? body.displayName : unit.kind === "endorsement" ? body.identifier : body.name;
      add({ idKind: unit.kind, sourceId: unit.sourceId, name: typeof name === "string" ? name : "", held: true });
    }
    for (const slot of record.sourceIds) {
      if (CORE_SET_KINDS.includes(slot.idKind)) {
        countCoreSet(slot.idKind, slot.sourceId);
        continue;
      }
      if (isOwnSlot(record, slot.idKind, slot.sourceId)) continue;
      if (!REFERENCE_KIND_SET.has(slot.idKind)) continue;
      add({ idKind: slot.idKind, sourceId: slot.sourceId, name: slot.name ?? "", held: false });
      addUse(mappingKey(slot.idKind, slot.sourceId), record, useLabel(record, slot.path));
    }
  }

  const heldColumns = heldLookupColumns(records);
  const heldRows = heldLookupRows(records);
  const maxBytes = target.lookupPostMaxBytes ?? LOOKUP_POST_MAX_BYTES;
  const largeBytes = largeLookupBytes(records, maxBytes);
  const awayLookups = largeLookupsNotLoaded(manifest, records, maxBytes);
  const titles = new Map(records.flatMap((record) => {
    const title = endorsementRecordTitle(record);
    return title === undefined ? [] : [[mappingKey("endorsement", record.unit.sourceId), title] as const];
  }));
  // A template id that import clears on every question that names it needs no mapping (unheld-templates.ts). The
  // proposal of the question set names it.
  const cleared = new Set(records.flatMap(({ cleared: fields }) => (fields ?? []).map(({ sourceId }) => mappingKey("template", sourceId))));
  const unusedLookups = new Set(records.flatMap(({ unusedLookups: fields }) => (fields ?? []).map(({ sourceId }) => mappingKey("lookup", sourceId))));
  const heldTemplates = [...found.values()].filter((item) => item.idKind === "template" && item.sourceId !== null && item.held);
  const mappings: Mapping[] = [];
  for (const item of found.values()) {
    const key = mappingKey(item.idKind, item.sourceId, item.name);
    if (item.idKind === "template" && !item.held && cleared.has(key) && !uses.has(key)) continue;
    if (item.idKind === "lookup" && !item.held && unusedLookups.has(key) && !uses.has(key)) continue;
    // A bundle of an earlier build says that no template has the name when only a space at the end differs. The held
    // template is the one that the rule names, so the name is not broken (byDocumentName).
    if (item.idKind === "template" && item.sourceId === null && byDocumentName(heldTemplates, item.name).length > 0) continue;
    const base: Mapping = {
      key,
      idKind: item.idKind,
      sourceId: item.sourceId,
      name: item.name,
      state: "unresolved",
      candidates: [],
      held: item.held,
      uses: uses.get(item.sourceId === null ? mappingKey(item.idKind, null, item.name) : mappingKey(item.idKind, item.sourceId)) ?? [],
      ...(item.insurer ? { insurer: item.insurer } : {}),
      ...(titles.has(key) ? { title: titles.get(key) } : {}),
      ...(item.reference?.lookup ? { referenceOnly: item.reference.lookup } : {}),
    };
    if (item.idKind === "lookup" && item.sourceId !== null) {
      const columns = item.reference?.lookup?.columns ?? (item.held ? heldColumns.get(key) : undefined);
      if (columns) base.columns = [...columns];
      const rowCount = item.held ? heldRows.get(key) : undefined;
      if (rowCount !== undefined) base.rowCount = rowCount;
      const bytes = item.held ? largeBytes.get(key) : undefined;
      const away = item.held ? awayLookups.get(item.sourceId) : undefined;
      if (away) base.notLoaded = away;
      else if (bytes !== undefined) base.tooLarge = { bytes };
    }
    // A bundle of an older Assist can hold the notes lookup. It is not held here, and it has no columns, so no choice creates
    // it. The person can pick an ordinary lookup for a unit that names it.
    if (item.idKind === "lookup" && isNotesLookupName(item.name)) {
      const { referenceOnly: _only, columns: _columns, rowCount: _count, tooLarge: _large, ...plain } = base;
      mappings.push({ ...plain, held: false, reason: NOTES_LOOKUP_TEXT });
      continue;
    }
    const broken = brokenOf(item, manifest);
    if (broken) {
      mappings.push({ ...base, state: "broken", reason: `${item.sourceId === null ? BROKEN_TEXT.byName : BROKEN_TEXT.lookup} ${broken.reason}`, broken: broken.cause });
      continue;
    }
    mappings.push(mapOne(base, item, target, env));
  }

  // The primary category: the same id, by the rule of SAME_ID_KINDS. A source with no category id needs a choice.
  const category = manifest.scheme.primaryCategory;
  const categoryId = typeof category.sourceId === "number" && isTargetId(category.sourceId) ? category.sourceId : undefined;
  mappings.push({
    key: mappingKey("primary-category", category.sourceId),
    idKind: "primary-category",
    sourceId: category.sourceId,
    name: category.name,
    ...(categoryId === undefined
      ? { state: "choice" as const, reason: `${manifest.origin ? "The built bundle" : "The source scheme"} has no category id. Give the id of the category on ${env}.` }
      : { state: "matched" as const, target: { id: categoryId, name: category.name }, reason: CATEGORY_REASON }),
    candidates: [],
    held: false,
    uses: [],
  });
  // The secondary category (Task 10a): the same id, by the rule of SAME_ID_KINDS. Only a bundle that holds one has it.
  const secondary = manifest.scheme.secondaryCategory;
  if (secondary !== undefined) {
    const secondaryId = typeof secondary.sourceId === "number" && isTargetId(secondary.sourceId) ? secondary.sourceId : undefined;
    mappings.push({
      key: mappingKey("secondary-category", secondary.sourceId),
      idKind: "secondary-category",
      sourceId: secondary.sourceId,
      name: secondary.name,
      ...(secondaryId === undefined
        ? { state: "choice" as const, reason: `The source scheme has a secondary category that is not an id. Give the id of the category on ${env}.` }
        : { state: "matched" as const, target: { id: secondaryId, name: secondary.name }, reason: CATEGORY_REASON }),
      candidates: [],
      held: false,
      uses: [],
    });
  }
  // The scheme: the import creates it.
  mappings.push({
    key: mappingKey("scheme", sourceSchemeId(manifest)),
    idKind: "scheme",
    sourceId: sourceSchemeId(manifest),
    name: sourceSchemeName(manifest),
    state: "create",
    candidates: [],
    held: true,
    reason: `The import creates a new scheme on ${env}.`,
    uses: [],
  });
  // The ids that Core sets.
  for (const idKind of CORE_SET_KINDS) {
    const ids = coreSet.get(idKind);
    if (!ids) continue;
    mappings.push({
      key: mappingKey(idKind, null),
      idKind,
      sourceId: null,
      name: "",
      state: "create",
      candidates: [],
      held: true,
      count: ids.size,
      reason: "SchemeServe sets these ids on create. Assist never sends them, and reads the new ids back.",
      uses: [],
    });
  }
  return mappings.sort((a, b) => ORDER.indexOf(a.idKind) - ORDER.indexOf(b.idKind));
}

function byNameMatch(base: Mapping, match: NameMatch, what: string, env: string): Mapping | undefined {
  if (match.exact.length === 1) return { ...base, state: "matched", target: match.exact[0] };
  if (match.exact.length > 1) return { ...base, state: "choice", candidates: match.exact, reason: `${env} has ${match.exact.length} ${what}s with this name.` };
  if (match.variants.length > 0) return { ...base, state: "choice", candidates: match.variants, reason: `${env} has no ${what} with this exact name. A name differs only in case or spaces.` };
  return undefined;
}

function mapOne(base: Mapping, item: Found, target: MappingTarget, env: string): Mapping {
  const reason = item.reference?.reason;
  switch (item.idKind) {
    case "insurer": {
      if (item.sourceId === 0) return { ...base, state: "matched", target: ANY_INSURER };
      const noRecord = `The bundle holds no record of this insurer, because it is not an insurer of the source scheme. Pick an insurer of ${env}.`;
      if (base.name === "") return { ...base, state: "unresolved", reason: base.insurer ? `The insurer has no name. Create it from the source record, or pick an insurer of ${env}.` : noRecord };
      const matched = byNameMatch(base, matchName(base.name, target.insurers), "insurer", env);
      if (matched) return matched;
      return {
        ...base,
        state: "unresolved",
        reason: base.insurer ? `No insurer with this name on ${env}. Create it from the source record, or pick an insurer of ${env}.` : noRecord,
      };
    }
    case "lookup": {
      const match = matchName(base.name, target.lookups);
      if (match.exact.length === 1 && (base.referenceOnly || base.held)) {
        // A held or a reference-only lookup is used again only with the same columns (Nic, 2026-11-29). A mismatch of a
        // held lookup needs a choice: pick another lookup, or create it from the bundle.
        const other = base.referenceOnly || base.tooLarge ? "create it empty with its columns" : "create it from the bundle";
        const failed: MappingState = base.referenceOnly ? "unresolved" : "choice";
        if (!base.columns) {
          return { ...base, state: "choice", candidates: match.exact, reason: `The bundle holds no columns of this lookup, so Assist cannot check them. Pick a lookup of ${env}, or ${other}.` };
        }
        const columns = target.lookupColumns.get(match.exact[0].id);
        if (columns === undefined || columns === "unread") {
          return {
            ...base,
            state: failed,
            candidates: match.exact,
            reason: `Assist could not read the columns of the lookup of ${env} with this name. Pick a lookup of ${env}, or ${other}.`,
          };
        }
        if (columnsText(columns) !== columnsText(base.columns)) {
          return {
            ...base,
            state: failed,
            candidates: match.exact,
            otherColumns: [match.exact[0].id],
            reason: `The lookup of ${env} with this name has other columns. Pick a lookup of ${env}, or ${other}.`,
          };
        }
        return { ...base, state: "matched", target: match.exact[0] };
      }
      if (base.referenceOnly) {
        return (
          byNameMatch(base, match, "lookup", env) ?? {
            ...base,
            state: "unresolved",
            reason: `No lookup with this name on ${env}. The bundle holds its name and columns only. Pick a lookup of ${env}, or create it empty with its columns.`,
          }
        );
      }
      const matched = byNameMatch(base, match, "lookup", env);
      if (matched) return matched;
      if (base.held) return { ...base, state: "create", reason: `No lookup with this name on ${env}.${base.tooLarge ? "" : ` ${heldCreateText(base.rowCount)}`}` };
      return { ...base, state: "unresolved", reason: reason ?? `The bundle does not hold this lookup. Pick a lookup of ${env}.` };
    }
    case "condition-type":
    case "action-type": {
      // The same id on every environment (SAME_ID_KINDS). Never a match by name to another id.
      const what = item.idKind === "condition-type" ? "condition type" : "action type";
      if (typeof item.sourceId !== "number" || !isTargetId(item.sourceId)) return { ...base, state: "unresolved", reason: `The ${what} has no id, so Assist cannot map it.` };
      const id = item.sourceId;
      if (!target.types) {
        return {
          ...base,
          state: "matched",
          target: { id, name: base.name },
          nameNotChecked: true,
          reason: `Matched by the same id. Assist does not know the type table of ${env}, so it could not check the name on ${env}. The type ids are the same on every environment (Nic, 2026-11-29).`,
        };
      }
      const row = target.types.find((type) => type.id === id && type.kind === item.idKind);
      if (!row) return { ...base, state: "unresolved", reason: `${env} has no ${what} with id ${id}. Assist cannot create a type, and never maps a type to another id.` };
      if (row.name === base.name) return { ...base, state: "matched", target: { id, name: row.name } };
      if (renamedType(item.idKind, id, base.name, row.name)) {
        return {
          ...base,
          state: "matched",
          target: { id, name: row.name },
          renamed: true,
          reason: `On ${env}, ${what} ${id} has the name "${row.name}". The bundle names it "${base.name}". SchemeServe renamed this type. It has the same id and the same parameters, so Assist uses it with no confirmation.`,
        };
      }
      return {
        ...base,
        state: "choice",
        candidates: [{ id, name: row.name }],
        reason: `On ${env}, ${what} ${id} has the name "${row.name}". The bundle names it "${base.name}". Confirm the same id, or the rules that use it stay blocked.`,
      };
    }
    case "endorsement":
      return base.held
        ? { ...base, state: "create", reason: "The import creates it on the new scheme. Each rule finds it by identifier within the insurer." }
        : { ...base, state: "unresolved", reason: reason ?? "The bundle does not hold this endorsement." };
    case "risk-group":
      return base.held
        ? { ...base, state: "create", reason: "Publish creates it by name, from the risk groups of the saved set. Assist reads its new id after Publish." }
        : { ...base, state: "unresolved", reason: reason ?? "The bundle does not hold this risk group." };
    case "template":
      return base.held
        ? { ...base, state: "create", reason: "The import creates it on the new scheme." }
        : {
            ...base,
            state: "unresolved",
            // Slice 10 Task 11: a template id can get a template in its place (template-pick.ts).
            reason:
              item.sourceId === null
                ? (reason ?? "The bundle does not hold this template. Leave out each unit that needs it, or export the bundle again with the template.")
                : `${reason === undefined ? "The bundle does not hold this template." : reason} Leave out each unit that needs it, export the bundle again with the template, or pick a template to use in its place.`,
          };
    default:
      return { ...base, state: "unresolved", reason: reason ?? "Assist cannot map this id." };
  }
}

// The fields of an insurer create from its source record, as the bundle holds them. A required field is "" when Core
// sent none (toInsurerRecord in src/client/insurers.ts), and insurerFieldProblems refuses it.
export function insurerFieldsOf(record: BundleInsurer): InsurerFields {
  const { name, prefix, policyRefPrefix, fullname, regulator, tradeDeclaration } = record;
  return { name, prefix, policyRefPrefix, fullname, regulator, tradeDeclaration };
}

// Core's checks of InsurerBase (SchemeServe.InsurersApi/Models/Insurer.cs:36-50): the field, its label, whether it is
// required, and its largest length.
export const INSURER_FIELDS: readonly { field: InsurerField; label: string; required: boolean; max: number }[] = [
  { field: "name", label: "Name", required: true, max: 50 },
  { field: "prefix", label: "Prefix", required: true, max: 50 },
  { field: "policyRefPrefix", label: "PolicyRefPrefix", required: true, max: 50 },
  { field: "fullname", label: "Fullname", required: true, max: 256 },
  { field: "regulator", label: "Regulator", required: false, max: 256 },
  { field: "tradeDeclaration", label: "TradeDeclaration", required: false, max: 8000 },
];

// A letter or a decimal digit, as .NET char.IsLetterOrDigit gives for one UTF-16 code unit.
const LETTER_OR_DIGIT = /^[\p{Lu}\p{Ll}\p{Lt}\p{Lm}\p{Lo}\p{Nd}]$/u;

// True when the name passes AlphaNumericOrWhiteSpace: each UTF-16 code unit is a letter, a digit, or a space
// (SchemeServe.Libs/SchemeServe.Core.Data/Extensions/DataAttributeExtensions.cs:70-82). A tab is not a space.
export function insurerNameAllowed(name: string): boolean {
  for (let index = 0; index < name.length; index += 1) {
    const unit = name[index];
    if (unit !== " " && !LETTER_OR_DIGIT.test(unit)) return false;
  }
  return true;
}

// The problems of the fields of an insurer create, one for each field at most. [Required] refuses an empty value or a
// value of spaces only. [MaxLength] counts UTF-16 code units, as String.Length does.
export function insurerFieldProblems(fields: InsurerFields): FieldProblem[] {
  const problems: FieldProblem[] = [];
  for (const { field, label, required, max } of INSURER_FIELDS) {
    const value = fields[field] ?? "";
    if (required && value.trim() === "") problems.push({ field, text: `${label} is required. Give a value before create.` });
    else if (value.length > max) problems.push({ field, text: `${label} can have at most ${max} characters. Make it shorter before create.` });
    else if (field === "name" && !insurerNameAllowed(value)) {
      problems.push({ field, text: "Core allows only letters, digits, and spaces in a name. Change it before create." });
    }
  }
  return problems;
}

// The target item of a "use" choice, or undefined when the choice is not allowed for the mapping.
function usedTarget(mapping: Mapping, chosen: TargetItem, target: MappingTarget): TargetItem | undefined {
  if (!isTargetId(chosen.id)) return undefined;
  switch (mapping.idKind) {
    case "insurer":
      // Insurer 0 stays 0, and no other insurer becomes 0: isTargetId refuses 0.
      if (mapping.sourceId === 0) return undefined;
      return target.insurers.find((item) => item.id === chosen.id);
    case "lookup":
      return target.lookups.find((item) => item.id === chosen.id);
    case "condition-type":
    case "action-type":
      return mapping.candidates.find((item) => item.id === chosen.id);
    case "primary-category":
    case "secondary-category":
      return { id: chosen.id, name: chosen.name };
    case "risk-group":
      return pickedRiskGroup(chosen, target.riskGroups, target.mappedRiskGroups?.get(mapping.key));
    default:
      return undefined;
  }
}

// One mapping with the choice of the person. A choice that is not allowed leaves the mapping as the names gave it.
export function reviewMapping(given: Mapping, choice: MappingChoice | undefined, target: MappingTarget): ReviewedMapping {
  const mapping = given.idKind === "risk-group" && target.riskGroups ? riskGroupByName(given, target.riskGroups, target.mappedRiskGroups?.get(given.key)) : given;
  const plain: ReviewedMapping = {
    ...mapping,
    byName: mapping.state,
    problems: [],
    ...(mapping.state === "create" && mapping.idKind === "lookup" ? { create: heldCreate(mapping) } : {}),
  };
  if (!choice) return plain;
  // Slice 10 Task 11: a template pick stays on the mapping. withTemplatePicks (template-pick.ts) checks it against the
  // templates that the mode allows.
  if (mapping.idKind === "template") return mapping.sourceId !== null && !mapping.held && mapping.state === "unresolved" && choice.kind !== "create" ? { ...plain, choice } : plain;
  if (choice.kind === "held") return plain;
  if (choice.kind === "use") {
    const used = usedTarget(mapping, choice.target, target);
    if (!used) return plain;
    if (mapping.idKind === "lookup" && mapping.columns) {
      // A lookup that the person picks for a held or a reference-only lookup needs the same columns too.
      const other = mapping.referenceOnly || mapping.tooLarge ? "create it empty with its columns" : "create it from the bundle";
      const columns = target.lookupColumns.get(used.id);
      const { target: _matched, ...rest } = mapping;
      const held = { ...rest, byName: mapping.state, choice, problems: [], chosen: true as const, candidates: [used] };
      if (columns === undefined) return { ...held, state: "choice", reason: `Assist is reading the columns of the picked lookup of ${target.environment}.` };
      if (columns === "unread") {
        return { ...held, state: "unresolved", reason: `Assist could not read the columns of the picked lookup of ${target.environment}. Pick another lookup, or ${other}.` };
      }
      if (columnsText(columns) !== columnsText(mapping.columns)) {
        return {
          ...held,
          state: "unresolved",
          otherColumns: [used.id],
          reason: `The picked lookup of ${target.environment} has other columns. Pick another lookup, or ${other}.`,
        };
      }
    }
    // A category id that is not the source id is the person's id, not a re-target.
    const category = mapping.idKind === "primary-category" || mapping.idKind === "secondary-category";
    const ownId = category && used.id !== mapping.sourceId;
    const retarget = !category && mapping.state === "matched" && mapping.target !== undefined && mapping.target.id !== used.id;
    return {
      ...mapping,
      byName: mapping.state,
      state: "matched",
      target: used,
      choice,
      problems: [],
      chosen: true,
      ...(retarget ? { retarget: true } : {}),
      ...(ownId ? { ownId: true } : {}),
    };
  }
  if (mapping.idKind === "insurer" && mapping.insurer && mapping.sourceId !== 0) {
    const fields = choice.insurer ?? insurerFieldsOf(mapping.insurer);
    const problems = insurerFieldProblems(fields);
    const sameName = target.insurers.filter((item) => item.name === fields.name);
    const { target: _matched, ...rest } = mapping;
    return { ...rest, byName: mapping.state, state: problems.length === 0 ? "create" : "unresolved", choice, create: { kind: "insurer", fields }, problems, chosen: true, sameName };
  }
  if (mapping.idKind === "lookup" && mapping.referenceOnly) {
    const { target: _matched, ...rest } = mapping;
    return { ...rest, byName: mapping.state, state: "create", choice, create: { kind: "empty-lookup", columns: [...mapping.referenceOnly.columns] }, problems: [], chosen: true };
  }
  if (mapping.idKind === "lookup" && mapping.held && choice.empty && mapping.columns) {
    const { target: _matched, ...rest } = mapping;
    return { ...rest, byName: mapping.state, state: "create", choice, create: { kind: "empty-lookup", columns: [...mapping.columns] }, problems: [], chosen: true };
  }
  if (mapping.idKind === "lookup" && mapping.held) {
    const { target: _matched, ...rest } = mapping;
    return { ...rest, byName: mapping.state, state: "create", choice, create: heldCreate(mapping), problems: [], chosen: true };
  }
  return plain;
}

// Every mapping with the choices of the person, and the count of each state.
export function reviewMappings(mappings: readonly Mapping[], choices: ReadonlyMap<string, MappingChoice>, target: MappingTarget): MappingReview {
  const reviewed = mappings.map((mapping) => reviewMapping(mapping, choices.get(mapping.key), target));
  const counts: Record<MappingState, number> = { matched: 0, choice: 0, create: 0, unresolved: 0, broken: 0 };
  for (const mapping of reviewed) counts[mapping.state] += 1;
  return { mappings: reviewed, counts };
}

// The target lookups whose columns the review still needs: each lookup that the person picked for a held or a
// reference-only lookup, when Assist has not read its columns yet.
export function pendingColumnReads(review: MappingReview): number[] {
  const ids: number[] = [];
  for (const mapping of review.mappings) {
    if (mapping.idKind !== "lookup" || !mapping.columns || mapping.choice?.kind !== "use" || mapping.state !== "choice") continue;
    const id = mapping.choice.target.id;
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

// The id kinds of the question set that Core sets on create. An import into an existing scheme does not change its
// question set, so it creates none of them.
const SET_KINDS: ReadonlySet<IdKind> = new Set<IdKind>(["question-set", "page", "question"]);

// Slice 12 Task 10b: the mapping review as the panel shows it for an import into an existing scheme. The import adds to
// the target scheme, so the scheme row shows it as matched. With no read of the target scheme yet, the row asks the
// person to choose one. The rows of the question set, page, and question ids go. The import plan keeps the review of
// buildMappings: this view changes no mapping of the plan.
export function existingTargetReview(review: MappingReview, scheme: { schemeId: number; name: string } | undefined, env: string): MappingReview {
  const mappings = review.mappings
    .filter((mapping) => !(SET_KINDS.has(mapping.idKind) && mapping.sourceId === null))
    .map((mapping): ReviewedMapping => {
      if (mapping.idKind !== "scheme") return mapping;
      if (scheme === undefined) return { ...mapping, state: "choice", byName: "choice", reason: `The import adds to an existing scheme on ${env}. Choose the scheme under Import into.` };
      return { ...mapping, state: "matched", byName: "matched", target: { id: scheme.schemeId, name: scheme.name }, reason: `The import adds to this existing scheme of ${env}.` };
    });
  const counts: Record<MappingState, number> = { matched: 0, choice: 0, create: 0, unresolved: 0, broken: 0 };
  for (const mapping of mappings) counts[mapping.state] += 1;
  return { mappings, counts };
}
