import { formNames } from "../question-set/names";
import { parseQuestionSet } from "../question-set/parse";
import { byDocumentName } from "../rules/document-actions";
import type { Rule } from "../rules/types";
import { BatchOrderError, DEFAULT_BATCH_LIMITS, isBatchLimits, planBatches } from "./batch";
import { cutQuestionSet, ratingInCut, type RatingCut } from "./cut";
import { HISTORIC_TEXT, historicLeftOut, ruleSignal, type HistoricCut, type HistoricItem } from "./historic";
import { endorsementRecord, lookupRecord, type LookupRead } from "./library";
import { buildManifest, type BuildManifestResult } from "./manifest";
import { ratingRecord } from "./ratings";
import { questionSetRecords, questionSetReferences, questionSetSlots, riskGroupIdsOf, UNMOVED_TEXT } from "./question-set";
import { documentNames, endorsementIdentifiers, ruleRecord } from "./rules";
import { isUnreadTemplate, TEMPLATE_UNMOVED_TEXT, templateRecord, UNREAD_TEMPLATE_TEXT, type TemplateRead, type UnreadTemplate } from "./templates";
import {
  BUNDLE_KINDS,
  REFERENCE_KINDS,
  type BatchLimits,
  type BundleInsurer,
  type BundleKind,
  type BundleProblem,
  type BundleRecord,
  type BundleScheme,
  type BundleSource,
  type CutItem,
  type LookupFrom,
  type LookupSources,
  type ManifestRating,
  type Reference,
  type ReasonCode,
  type ReferenceKind,
  type SourceId,
  type SourceIdSlot,
  type Unmoved,
} from "./types";

export type { LookupRead, TemplateRead, UnreadTemplate };

// The export of a scheme: the question set, rules, endorsements, lookups, and templates, with a cut by risk group and by
// insurer. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Tasks 4 and 13. Spec: "Cuts and batches".
// The function is pure. The caller reads every rule by id, the endorsement library, and each lookup that the whole set
// or a rule names, and gives them here. A change of the cut builds the bundle again from the same reads.
//
// The cut:
// - Question set: the chosen risk groups and every main page, as cutQuestionSet gives.
// - Rules: with no insurer chosen, every rule. Else the rules of the chosen insurers, plus every rule under any
//   insurer (0). A rule that SchemeServe did not find, or that does not parse, goes in `unmoved`.
// - Endorsements: with the kind chosen, the endorsements of the chosen insurers (every endorsement with no insurer
//   chosen), plus each endorsement that a held rule names. Without the kind, none.
// - Lookups: with the kind chosen, each lookup that a held page, the held set, or a held rule names. Without the kind,
//   none. A lookup that SchemeServe did not find is not held.
// - Templates (Task 13): with the kind chosen, each template of the scheme's list that Assist read, under the chosen
//   insurers and any insurer (every template with no insurer chosen), plus each template that a held unit names. A
//   template under an insurer that is not on the scheme, that no held unit names, is historic. Without the kind, none.
//   Each template that Assist read and that the bundle does not hold goes in `unmoved` with the reason, so the bundle
//   accounts for every template read.
// - Ratings (slice 12 Tasks 2 and 3): with the kind chosen, each rating of the ratings list that Assist read, as
//   ratingInCut gives: the main ratings, each rating of a risk group that the cut holds, under the chosen insurers and
//   any insurer. A cut by risk group needs the question set, because the choices come from it. A failed read or a read
//   in another form goes in `unmoved`. Without the kind, none.
// - The person can exclude a lookup, an endorsement, or a template. It is then not held.
// The risk-group filter of the spec for rules, endorsements, and lookups is not in this task. A cut by risk group cuts
// the question set and the ratings only.
//
// References: every item that a held unit names, by kind and source id, with its name and whether the bundle holds it.
// An endorsement identifier or a document name with no source item in the match is a reference by name: its source id
// is null, byName is true, and `reason` says why. In a cut by insurer, a rule under any insurer takes in the
// endorsements of the chosen insurers and of insurer 0 only. An endorsement of another insurer that it names is listed
// as not held, with the reason.
// Condition and action types are never held. Import maps them by name. A template is held only with the Templates kind.
//
// Batches: planBatches (batch.ts) splits each kind under the limits, in the order of import: lookups, endorsements,
// templates, the question set, rules, then ratings. A batch depends on each earlier batch that holds an item that it names. An empty batch is
// not made, apart from the question set, which always has its settings unit.

// The first batch of each kind.
export const LOOKUPS_BATCH = "lookups-1.json";
export const ENDORSEMENTS_BATCH = "endorsements-1.json";
export const RULES_BATCH = "rules-1.json";

export const RULE_UNMOVED_TEXT = {
  notFound: "SchemeServe did not find the rule when Assist read it by id. Someone may have deleted it after Assist read the list.",
  unreadable: "SchemeServe sent the rule in a form that Assist does not expect.",
  lookupTestValue:
    "The rule has an In_File or Not_In_File condition whose test value is not a lookup id and holds no DATALOOKUP_ID_ token. Assist cannot map the lookup on the target.",
  typeWithoutName: "The rule has a condition or an action type with no name. Import maps each type by name, so Assist cannot map it.",
} as const;

// Why a lookup of the cut is not in the bundle. Fixed text, never record text.
export const LOOKUP_UNMOVED_TEXT = {
  unstableOrder:
    "The lookup has more rows than one SchemeServe page holds. Two rows have the same first value, or a row has no first value. SchemeServe does not keep the order of the rows between pages, so Assist could not prove that it read each row once.",
  // Core gives 403 when the lookup belongs to another master account and is not shared to the user's master account
  // (DataLookupsController.cs:122-127, CrudOperationAuthHandler.cs:43-47).
  forbidden:
    "SchemeServe refused the read of this lookup (403). The lookup may belong to another account, and that account did not share it with this account.",
  notFound: "SchemeServe did not find this lookup (404). It may have been deleted.",
  referenceOnly:
    "The person exported this lookup as a reference only: its name and columns, with no rows. Import must find a lookup with the same name and columns on the target.",
  // Assist reads each lookup that the set or any rule names, before the cut. The cut can leave out every item that
  // names a lookup, for example the historic rules.
  notNamed: "Assist read this lookup, but no item of the bundle names it. Only items that the cut leaves out name it, so the bundle does not need it.",
  // Slice 10 Task 17. The source id of such an item is the name that the rating gives, because no lookup id exists.
  ratingMissing:
    "A rating names this lookup, and the account has no lookup with that name. Quoting on the target can fail until someone makes the lookup there.",
  ratingAmbiguous:
    "A rating names this lookup, and the account has more than one lookup with that name. A name in another case or with other trailing spaces counts as the same name. The rating engine reads one of them, and Assist cannot know which one. Pick the lookup by hand.",
} as const;

// Slice 12 Task 2: why a rating of the list is not in the bundle. Fixed text, never record text.
export const RATING_UNMOVED_TEXT = {
  readFailed: "Assist could not read this rating from SchemeServe. The rating is not in the bundle.",
  unreadable: "SchemeServe sent this rating in a form that Assist does not expect. The rating is not in the bundle.",
} as const;

// The size of the rows of a lookup, as the length of their JSON text. The plan shows it, so the person can choose which
// lookups to export as a reference only. The rows do not change after the read, so each size is worked out once.
const lookupSizes = new WeakMap<LookupRead, number>();
function lookupSize(read: LookupRead): number {
  let size = lookupSizes.get(read);
  if (size === undefined) {
    size = JSON.stringify(read.rows).length;
    lookupSizes.set(read, size);
  }
  return size;
}

// A lookup that SchemeServe found, but whose rows are not in the bundle.
// "unstable-order": the read over more than one page could not prove that it gave each row once (readDataLookup).
// "forbidden": SchemeServe refused the read with 403.
export type UnreadLookup = "unstable-order" | "forbidden";

const UNREAD_LOOKUP_REASON: Record<UnreadLookup, string> = {
  "unstable-order": LOOKUP_UNMOVED_TEXT.unstableOrder,
  forbidden: LOOKUP_UNMOVED_TEXT.forbidden,
};

function isUnread(read: LookupRead | null | UnreadLookup | undefined): read is UnreadLookup {
  return read === "unstable-order" || read === "forbidden";
}

// Why the bundle does not hold an item that a rule names. Fixed text, never record text.
export const REFERENCE_REASON = {
  noEndorsement: "No endorsement of the source library has this identifier.",
  otherInsurer: "An endorsement with this identifier exists only under another insurer, so the rule does not use it.",
  outsideCut:
    "The endorsement is of an insurer outside the cut. A rule under any insurer can use it on a case of that insurer, so import must find it on the target.",
  noTemplate: "No document template of the scheme has this name.",
  templatesUnread: "Assist could not read the template list, so it did not check this name.",
  noTemplateId: "No document template of the scheme has this id, so the bundle does not hold it. Import must find it on the target.",
} as const;

// The text of each reason code (REASON_CODES in types.ts). The export writes the code beside the text, so that import
// reads the code. reasonCodeOf gives the code of a text, and undefined for a text that has no code.
export const REASON_TEXT: Readonly<Record<ReasonCode, string>> = {
  "endorsement:no-endorsement": REFERENCE_REASON.noEndorsement,
  "endorsement:other-insurer": REFERENCE_REASON.otherInsurer,
  "endorsement:outside-cut": REFERENCE_REASON.outsideCut,
  "template:no-template": REFERENCE_REASON.noTemplate,
  "template:templates-unread": REFERENCE_REASON.templatesUnread,
  "template:no-template-id": REFERENCE_REASON.noTemplateId,
  "lookup:unstable-order": LOOKUP_UNMOVED_TEXT.unstableOrder,
  "lookup:forbidden": LOOKUP_UNMOVED_TEXT.forbidden,
  "lookup:not-found": LOOKUP_UNMOVED_TEXT.notFound,
  "lookup:reference-only": LOOKUP_UNMOVED_TEXT.referenceOnly,
  "lookup:not-named": LOOKUP_UNMOVED_TEXT.notNamed,
  "lookup:rating-missing": LOOKUP_UNMOVED_TEXT.ratingMissing,
  "lookup:rating-ambiguous": LOOKUP_UNMOVED_TEXT.ratingAmbiguous,
  "rule:not-found": RULE_UNMOVED_TEXT.notFound,
  "rule:unreadable": RULE_UNMOVED_TEXT.unreadable,
  "rule:lookup-test-value": RULE_UNMOVED_TEXT.lookupTestValue,
  "rule:type-without-name": RULE_UNMOVED_TEXT.typeWithoutName,
  "template:not-found": TEMPLATE_UNMOVED_TEXT.notFound,
  "template:forbidden": TEMPLATE_UNMOVED_TEXT.forbidden,
  "template:unreadable": TEMPLATE_UNMOVED_TEXT.unreadable,
  "template:no-file": TEMPLATE_UNMOVED_TEXT.noFile,
  "template:bad-link": TEMPLATE_UNMOVED_TEXT.badLink,
  "template:file-unreadable": TEMPLATE_UNMOVED_TEXT.fileUnreadable,
  "template:excluded": TEMPLATE_UNMOVED_TEXT.excluded,
  "template:outside-cut": TEMPLATE_UNMOVED_TEXT.outsideCut,
  "page:no-page-id": UNMOVED_TEXT.noPageId,
  "page:same-page-id": UNMOVED_TEXT.samePageId,
  "page:lost-page-trigger": UNMOVED_TEXT.lostPageTrigger,
  "page:lost-question-trigger": UNMOVED_TEXT.lostQuestionTrigger,
  "page:lost-validator": UNMOVED_TEXT.lostValidator,
  "historic:other-insurer": HISTORIC_TEXT["other-insurer"],
  "historic:disabled": HISTORIC_TEXT.disabled,
  "historic:missing-question": HISTORIC_TEXT["missing-question"],
  "historic:other-insurer-endorsement": HISTORIC_TEXT["other-insurer-endorsement"],
  "historic:other-insurer-template": HISTORIC_TEXT["other-insurer-template"],
  "rating:read-failed": RATING_UNMOVED_TEXT.readFailed,
  "rating:unreadable": RATING_UNMOVED_TEXT.unreadable,
};

const CODE_OF_TEXT: ReadonlyMap<string, ReasonCode> = new Map(Object.entries(REASON_TEXT).map(([code, text]) => [text, code as ReasonCode]));

export function reasonCodeOf(text: string): ReasonCode | undefined {
  return CODE_OF_TEXT.get(text);
}

// The item with the code of its reason, when the reason has one.
function withCode<T extends { reason?: string }>(item: T): T & { code?: ReasonCode } {
  const code = item.reason === undefined ? undefined : reasonCodeOf(item.reason);
  return code === undefined ? item : { ...item, code };
}

const RULE_FAILURE_TEXT = {
  unreadable: RULE_UNMOVED_TEXT.unreadable,
  "lookup-test-value": RULE_UNMOVED_TEXT.lookupTestValue,
  "type-without-name": RULE_UNMOVED_TEXT.typeWithoutName,
} as const;

// One rule of the list: its id and insurer from GET /rules?Schemes={id}, and its single read from GET /rules/{id}.
// `raw` is undefined when SchemeServe did not find the rule.
export type RuleRead = { ruleId: number; insurerId: number; raw: unknown };

// A lookup, an endorsement, or a template that the person excludes from the bundle.
export type ExcludedItem = { kind: "lookup" | "endorsement" | "template"; sourceId: SourceId };

// A lookup, an endorsement, or a template that the cut holds, or would hold with no exclusion, with its name. A lookup
// also has its row count and the size of its rows. An excluded lookup is a reference only (Task 5b).
// An endorsement choice also carries its insurer, because the library can hold one code under more than one insurer.
// A template choice carries its insurer and the size of its file in bytes (Task 13).
export type ExclusionChoice = ExcludedItem & { name: string; excluded: boolean; rows?: number; bytes?: number; insurer?: string };

// A document template of the scheme, for the template names. DocumentTemplateListItem.cs:12-16.
export type TemplateName = { documentTemplateId: number; name: string | null; insurerId: number };

export type SchemeBundleInput = {
  bundleId: string;
  source: BundleSource;
  scheme: BundleScheme;
  kinds: readonly BundleKind[];
  // The question set as Core returned it. Read for every cut, for the names of the risk groups.
  set: unknown;
  // The names of the chosen risk groups. None means every risk group.
  riskGroups?: readonly string[];
  // The ids of the chosen insurers. None means every insurer.
  insurers?: readonly SourceId[];
  rules?: readonly RuleRead[];
  // The items of the endorsement library as Core returned them.
  endorsements?: readonly unknown[];
  // Each lookup that the export read, by id. null means that SchemeServe did not find it. An UnreadLookup says why
  // Assist has no rows for a lookup that SchemeServe found.
  lookups?: ReadonlyMap<number, LookupRead | null | UnreadLookup>;
  // The name of each lookup of the account, by id.
  lookupNames?: ReadonlyMap<number, string>;
  templates?: readonly TemplateName[];
  // The read of each template of the list, by id, with the Templates kind (Task 13). An UnreadTemplate says why Assist
  // has no file for it.
  templateReads?: ReadonlyMap<number, TemplateRead | UnreadTemplate>;
  // Slice 10 Task 12: the record of each insurer of a template that is not on the scheme, as the export read it. The
  // bundle holds the ones that a held template names. An insurer with no record here goes as a reference with no name.
  templateInsurers?: readonly BundleInsurer[];
  excluded?: readonly ExcludedItem[];
  // The historic groups that the cut leaves out, and the items put back. None leaves nothing out.
  historic?: HistoricCut;
  // The batch limits. None means DEFAULT_BATCH_LIMITS.
  limits?: BatchLimits;
  // Slice 10 Task 17: with the Lookups kind, the lookups that a rating names or that the person picked, by id, with
  // where each came from. The bundle holds each one as a lookup unit, as if a held unit named it. `unresolved` holds
  // each name of a rating that Assist could not find in the account list, with why. `ratings` says whether Assist read
  // every rating of the scheme.
  lookupSources?: ExportLookupSources;
  // Slice 12 Task 2: with the Ratings kind, each rating of the ratings list, in the order of the list.
  ratings?: readonly RatingExportRead[];
};

// Slice 12 Task 2: one rating of the ratings list. `raw` is the JSON of GET /ratings/{id}. "read-failed" says that the
// read failed. A rating that SchemeServe did not find (404) has no entry, because it was deleted after the list read.
export type RatingExportRead = { ratingId: number; raw: unknown } | { ratingId: number; unread: "read-failed" };

export type ExportLookupSources = {
  ratings: "read" | "unread";
  lookups: ReadonlyMap<number, readonly LookupFrom[]>;
  unresolved: readonly { name: string; why: "missing" | "ambiguous" }[];
};

export type SchemeBundleResult =
  | (Extract<BuildManifestResult, { ok: true }> & { choices: ExclusionChoice[]; historic: HistoricItem[] })
  | { ok: false; reason: "set-unreadable" | "no-risk-groups" | "unknown-risk-group" | "bundle-problems" | "bad-limits"; problems: BundleProblem[] };

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function idKey(kind: string, sourceId: SourceId): string {
  return JSON.stringify([kind, typeof sourceId, sourceId]);
}

// The name of each risk group of the whole source set, by id.
function riskGroupNames(set: unknown): Map<SourceId, string> {
  const names = new Map<SourceId, string>();
  const groups = isObject(set) && Array.isArray(set.riskGroups) ? set.riskGroups : [];
  for (const group of groups) {
    if (isObject(group) && isPositiveInteger(group.id) && typeof group.name === "string") names.set(group.id, group.name);
  }
  return names;
}

// Each lookup id that the slots name, once each, in order.
function lookupIdsOfSlots(slots: readonly SourceIdSlot[]): SourceId[] {
  const ids = new Map<string, SourceId>();
  for (const slot of slots) if (slot.idKind === "lookup" && !ids.has(idKey("lookup", slot.sourceId))) ids.set(idKey("lookup", slot.sourceId), slot.sourceId);
  return [...ids.values()];
}

// Each lookup id that the records name, once each, in order.
function lookupIdsOf(records: readonly BundleRecord[]): SourceId[] {
  return lookupIdsOfSlots(records.flatMap(({ sourceIds }) => sourceIds));
}

// Each lookup that the whole set or a live part of a rule names, once each, in order. The export reads these. With no
// question set in the kinds, the caller gives undefined for the set.
export function lookupIdsToRead(set: unknown, rules: readonly RuleRead[]): number[] {
  const records: BundleRecord[] = isObject(set) ? questionSetRecords(set).records : [];
  for (const { raw } of rules) {
    const built = raw === undefined ? undefined : ruleRecord(raw);
    // Lookup slots do not depend on the risk-group ids, so the rules need none here.
    if (built?.ok) records.push(built.record);
  }
  return lookupIdsOf(records).filter(isPositiveInteger);
}

// Each lookup that the whole set names, once each, in order: the settings and every page, also a page that export
// cannot name. Slice 7 Task 20: the Lookups card of the open scheme lists them. A value that is not a set gives none.
export function lookupIdsOfSet(set: unknown): number[] {
  return isObject(set) ? lookupIdsOfSlots(questionSetSlots(set)).filter(isPositiveInteger) : [];
}

type LibraryItem = { id: number; insurerId: number; identifier: string | null; raw: unknown };

function libraryItems(endorsements: readonly unknown[]): LibraryItem[] {
  const seen = new Set<number>();
  const items: LibraryItem[] = [];
  for (const raw of endorsements) {
    if (!isObject(raw) || !isPositiveInteger(raw.endorsementLibId) || seen.has(raw.endorsementLibId)) continue;
    seen.add(raw.endorsementLibId);
    const insurerId = typeof raw.insurerId === "number" ? raw.insurerId : 0;
    items.push({ id: raw.endorsementLibId, insurerId, identifier: typeof raw.identifier === "string" ? raw.identifier : null, raw });
  }
  return items;
}

// The endorsements that one identifier of a rule names. The rules engine matches the identifier within the rule's
// insurer, and within the case's main insurer for a rule under any insurer (the experiment's docs/api-shape.md). So a
// rule under any insurer can name the endorsement of any insurer. An endorsement under any insurer matches every rule.
function endorsementsNamed(rule: Rule, identifier: string, library: readonly LibraryItem[]): LibraryItem[] {
  return library.filter(
    (item) => item.identifier === identifier && (rule.insurerId === 0 || item.insurerId === 0 || item.insurerId === rule.insurerId),
  );
}

// The references of one rule by name: endorsements by identifier, and templates by document name.
// sourceId is null when no source item is in the match. `reason` says why the bundle cannot hold the item.
// `pull` is true for an endorsement that the cut takes in because the rule names it.
type NamedReference = { kind: "endorsement" | "template"; sourceId: SourceId | null; name: string; reason?: string; pull?: true };

function namedReferences(
  rule: Rule,
  library: readonly LibraryItem[],
  templates: readonly TemplateName[] | undefined,
  inCut: (insurerId: number) => boolean,
): NamedReference[] {
  const references: NamedReference[] = [];
  for (const identifier of endorsementIdentifiers(rule)) {
    const found = endorsementsNamed(rule, identifier, library);
    if (found.length === 0) {
      const elsewhere = library.some((item) => item.identifier === identifier);
      references.push({ kind: "endorsement", sourceId: null, name: identifier, reason: elsewhere ? REFERENCE_REASON.otherInsurer : REFERENCE_REASON.noEndorsement });
    }
    // In a cut by insurer, a rule under any insurer does not take in the endorsement of an insurer outside the cut.
    for (const item of found) {
      if (inCut(item.insurerId)) references.push({ kind: "endorsement", sourceId: item.id, name: identifier, pull: true });
      else references.push({ kind: "endorsement", sourceId: item.id, name: identifier, reason: REFERENCE_REASON.outsideCut });
    }
  }
  for (const name of documentNames(rule)) {
    if (templates === undefined) {
      references.push({ kind: "template", sourceId: null, name, reason: REFERENCE_REASON.templatesUnread });
      continue;
    }
    const found = byDocumentName(templates, name);
    if (found.length === 0) references.push({ kind: "template", sourceId: null, name, reason: REFERENCE_REASON.noTemplate });
    for (const template of found) references.push({ kind: "template", sourceId: template.documentTemplateId, name });
  }
  return references;
}

type HeldRule = { record: BundleRecord; rule: Rule; named: NamedReference[] };

// Build the bundle of the cut: the manifest and the batches of each kind that holds a unit, under the limits.
export async function buildSchemeBundle(input: SchemeBundleInput): Promise<SchemeBundleResult> {
  const limits = input.limits ?? DEFAULT_BATCH_LIMITS;
  if (!isBatchLimits(limits)) return { ok: false, reason: "bad-limits", problems: [] };
  const kinds = BUNDLE_KINDS.filter((kind) => input.kinds.includes(kind));
  const want = (kind: BundleKind) => kinds.includes(kind);
  const excluded = new Set((input.excluded ?? []).map(({ kind, sourceId }) => idKey(kind, sourceId)));
  const chosenInsurers = new Set(input.insurers ?? []);
  const insurerIn = (id: number) => chosenInsurers.size === 0 || id === 0 || chosenInsurers.has(id);
  const templates = input.templates ?? [];
  // The risk-group ids of the whole source set, for the commission names in the set and in the rules.
  const sourceRiskGroupIds = riskGroupIdsOf(input.set);
  // Within a cut by insurer, the insurers whose endorsements a rule under any insurer can take in.
  const endorsementInCut = (id: number) => chosenInsurers.size === 0 || id === 0 || chosenInsurers.has(id);
  // Historic items. The question names come from the whole set that the export read. With no readable set, the
  // missing-question signal is not checked.
  const schemeInsurers = new Set<SourceId>(input.scheme.insurers.map(({ sourceId }) => sourceId));
  const schemeInsurerNames = new Map<SourceId, string>(input.scheme.insurers.map((insurer) => [insurer.sourceId, insurer.name]));
  // The insurer of a library item, for its label. Insurer 0 applies to every insurer (namedReferences).
  const insurerText = (insurerId: number): string =>
    insurerId === 0 ? "every insurer" : schemeInsurerNames.get(insurerId) || `insurer ${String(insurerId)}`;
  const parsedSet = parseQuestionSet(input.set);
  const questionNames = parsedSet.ok ? formNames(parsedSet.set) : undefined;
  const historicOut = historicLeftOut(input.historic ?? { leftOut: [], kept: [] });
  const historic: HistoricItem[] = [];

  // The question set.
  let setRecords: BundleRecord[] = [];
  const unmoved: Unmoved[] = [];
  let cutRiskGroups: CutItem[] = [];
  let leftOut: CutItem[] = [];
  if (want("question-set")) {
    const parsed = parseQuestionSet(input.set);
    if (!parsed.ok || !isObject(input.set)) return { ok: false, reason: "set-unreadable", problems: [] };
    if (parsed.set.riskGroups.length === 0) return { ok: false, reason: "no-risk-groups", problems: [] };
    const cut = cutQuestionSet(input.set, input.riskGroups ?? []);
    if (!cut.ok) return { ok: false, reason: cut.reason, problems: [] };
    const built = questionSetRecords(cut.set, sourceRiskGroupIds);
    setRecords = built.records;
    unmoved.push(...built.unmoved, ...cut.lost);
    cutRiskGroups = cut.cut;
    leftOut = cut.leftOut;
  }
  // A risk group is held when the held set holds it: its id slot in the settings unit has its name.
  const heldRiskGroups = new Set(
    setRecords.flatMap(({ unit, sourceIds }) =>
      unit.kind === "question-set" ? sourceIds.filter((slot) => slot.idKind === "risk-group" && slot.name !== undefined).map((slot) => idKey("risk-group", slot.sourceId)) : [],
    ),
  );

  // Rules.
  const library = libraryItems(input.endorsements ?? []);
  const heldRules: HeldRule[] = [];
  if (want("rules")) {
    for (const read of input.rules ?? []) {
      if (!insurerIn(read.insurerId)) continue;
      if (read.raw === undefined) {
        unmoved.push({ kind: "rule", sourceId: read.ruleId, reason: RULE_UNMOVED_TEXT.notFound });
        continue;
      }
      const built = ruleRecord(read.raw, sourceRiskGroupIds);
      if (!built.ok) {
        unmoved.push({ kind: "rule", sourceId: read.ruleId, reason: RULE_FAILURE_TEXT[built.reason] });
        continue;
      }
      // The single read gives the insurer of the record. A rule that moved to another insurer after the list read
      // follows the cut by its single read.
      if (!insurerIn(built.rule.insurerId)) continue;
      const signal = ruleSignal(built.rule, schemeInsurers, questionNames);
      const ruleOut = historicOut("rule", read.ruleId, signal);
      if (signal !== undefined) historic.push({ kind: "rule", sourceId: read.ruleId, signal, name: "", leftOut: ruleOut });
      if (signal !== undefined && ruleOut) {
        unmoved.push({ kind: "rule", sourceId: read.ruleId, reason: HISTORIC_TEXT[signal] });
        continue;
      }
      heldRules.push({ record: built.record, rule: built.rule, named: namedReferences(built.rule, library, input.templates, endorsementInCut) });
    }
  }
  const ruleRecords = heldRules.map(({ record }) => record);

  // Endorsements: the candidates, then the held ones less each exclusion.
  const namedEndorsements = new Set(heldRules.flatMap(({ named }) => named.filter((item) => item.kind === "endorsement" && item.pull).map((item) => item.sourceId)));
  const inCutEndorsements = want("endorsements")
    ? library.filter((item) => (chosenInsurers.size === 0 || chosenInsurers.has(item.insurerId)) || namedEndorsements.has(item.id))
    : [];
  // An endorsement under an insurer that is not on the scheme, and that no held rule names, is historic.
  const endorsementCandidates = inCutEndorsements.filter((item) => {
    if (item.insurerId === 0 || schemeInsurers.has(item.insurerId) || namedEndorsements.has(item.id)) return true;
    const leftOut = historicOut("endorsement", item.id, "other-insurer-endorsement");
    historic.push({ kind: "endorsement", sourceId: item.id, signal: "other-insurer-endorsement", name: item.identifier ?? "", insurer: insurerText(item.insurerId), leftOut });
    if (leftOut) unmoved.push({ kind: "endorsement", sourceId: item.id, reason: HISTORIC_TEXT["other-insurer-endorsement"] });
    return !leftOut;
  });
  const heldEndorsementItems = endorsementCandidates.filter((item) => !excluded.has(idKey("endorsement", item.id)));
  const endorsementRecords = heldEndorsementItems.map((item) => endorsementRecord(item.raw)).filter((record): record is BundleRecord => record !== undefined);
  const heldEndorsements = new Set(endorsementRecords.map(({ unit }) => idKey("endorsement", unit.sourceId)));

  // Lookups: each lookup that a held unit of the set or a held rule names, and that SchemeServe gave. A lookup whose
  // rows Assist could not prove goes in `unmoved`.
  const lookupReads = input.lookups ?? new Map<number, LookupRead | null | UnreadLookup>();
  // Slice 10 Task 17: also each lookup that a rating names or that the person picked, after the lookups of the units.
  const extraLookups = want("lookups") ? (input.lookupSources?.lookups ?? new Map<number, readonly LookupFrom[]>()) : new Map<number, readonly LookupFrom[]>();
  const unitLookups = want("lookups") ? lookupIdsOf([...setRecords, ...ruleRecords]) : [];
  const namedLookups: SourceId[] = [...unitLookups, ...[...extraLookups.keys()].filter((id) => !unitLookups.includes(id))];
  const lookupCandidates = namedLookups
    .map((id) => (typeof id === "number" ? lookupReads.get(id) : undefined))
    .filter((read): read is LookupRead => read !== undefined && read !== null && !isUnread(read));
  // The reason for each named lookup that SchemeServe found but whose rows Assist does not have, by id key.
  const unreadLookups = new Map<string, string>();
  for (const id of namedLookups) {
    if (typeof id !== "number") continue;
    const read = lookupReads.get(id);
    if (read !== null && !isUnread(read)) continue;
    const reason = read === null ? LOOKUP_UNMOVED_TEXT.notFound : UNREAD_LOOKUP_REASON[read];
    unreadLookups.set(idKey("lookup", id), reason);
    unmoved.push({ kind: "lookup", sourceId: id, reason });
  }
  // The name of a lookup, from the account list or from its read.
  const lookupName = (id: SourceId): string => {
    if (typeof id !== "number") return "";
    const read = lookupReads.get(id);
    return input.lookupNames?.get(id) ?? (typeof read === "object" && read !== null ? read.displayName : "");
  };
  // Each lookup that Assist read and that no held unit names. With this, each lookup read is held, a reference, or in
  // `unmoved`, so the bundle accounts for every read.
  if (want("lookups")) {
    const named = new Set(namedLookups.map(String));
    for (const id of [...lookupReads.keys()].sort((a, b) => a - b)) {
      if (!named.has(String(id))) {
        const name = lookupName(id);
        unmoved.push(name === "" ? { kind: "lookup", sourceId: id, reason: LOOKUP_UNMOVED_TEXT.notNamed } : { kind: "lookup", sourceId: id, name, reason: LOOKUP_UNMOVED_TEXT.notNamed });
      }
    }
  }
  // Each name of a rating that Assist could not find in the account list. The name stands for the source id.
  if (want("lookups")) {
    for (const { name, why } of input.lookupSources?.unresolved ?? []) {
      unmoved.push({ kind: "lookup", sourceId: name, reason: why === "missing" ? LOOKUP_UNMOVED_TEXT.ratingMissing : LOOKUP_UNMOVED_TEXT.ratingAmbiguous });
    }
  }
  const heldLookupReads = lookupCandidates.filter((read) => !excluded.has(idKey("lookup", read.dataLookupId)));
  const lookupRecords = heldLookupReads.map(lookupRecord);
  const heldLookups = new Set(lookupRecords.map(({ unit }) => idKey("lookup", unit.sourceId)));

  // Templates (Task 13). Each template that a held unit names: by a slot in the set or a rule, or by DocumentName.
  const namedTemplates = new Set<string>([
    ...[...setRecords, ...ruleRecords].flatMap(({ sourceIds }) => sourceIds.filter((slot) => slot.idKind === "template").map((slot) => idKey("template", slot.sourceId))),
    ...heldRules.flatMap(({ named }) => named.flatMap((item) => (item.kind === "template" && item.sourceId !== null ? [idKey("template", item.sourceId)] : []))),
  ]);
  const templateReads = input.templateReads ?? new Map<number, TemplateRead | UnreadTemplate>();
  // The reason for each template that Assist read and the bundle does not hold, by id key.
  const templateReasons = new Map<string, string>();
  const templateCandidates: { item: TemplateName; read: TemplateRead }[] = [];
  const templateRecords: BundleRecord[] = [];
  if (want("templates")) {
    for (const item of templates) {
      const id = item.documentTemplateId;
      const read = templateReads.get(id);
      // Assist did not read this template, so the bundle has nothing of it to account for.
      if (read === undefined) continue;
      const key = idKey("template", id);
      const name = item.name ?? "";
      const leave = (reason: string) => {
        templateReasons.set(key, reason);
        unmoved.push(name === "" ? { kind: "template", sourceId: id, reason } : { kind: "template", sourceId: id, name, reason });
      };
      const named = namedTemplates.has(key);
      if (!named && !insurerIn(item.insurerId)) {
        leave(TEMPLATE_UNMOVED_TEXT.outsideCut);
        continue;
      }
      // A template under an insurer that is not on the scheme, that no held unit names, is historic. A template that
      // only left-out rules name is one of these, or a template of the scheme that goes on its own.
      if (!named && item.insurerId !== 0 && !schemeInsurers.has(item.insurerId)) {
        const out = historicOut("template", id, "other-insurer-template");
        historic.push({ kind: "template", sourceId: id, signal: "other-insurer-template", name, insurer: insurerText(item.insurerId), leftOut: out });
        if (out) {
          leave(HISTORIC_TEXT["other-insurer-template"]);
          continue;
        }
      }
      if (isUnreadTemplate(read)) {
        leave(UNREAD_TEMPLATE_TEXT[read]);
        continue;
      }
      templateCandidates.push({ item, read });
      if (excluded.has(key)) {
        leave(TEMPLATE_UNMOVED_TEXT.excluded);
        continue;
      }
      templateRecords.push(templateRecord(read));
    }
  }
  const heldTemplates = new Set(templateRecords.map(({ unit }) => idKey("template", unit.sourceId)));
  // Slice 10 Task 12: the record of each insurer of a held template that is not on the scheme.
  const heldTemplateInsurers = new Set(
    templateRecords.flatMap(({ sourceIds }) => sourceIds.filter((slot) => slot.idKind === "insurer" && !schemeInsurers.has(slot.sourceId)).map((slot) => idKey("insurer", slot.sourceId))),
  );
  const templateInsurers = (input.templateInsurers ?? []).filter((insurer) => heldTemplateInsurers.has(idKey("insurer", insurer.sourceId)));
  const scheme: BundleScheme = templateInsurers.length === 0 ? input.scheme : { ...input.scheme, templateInsurers };
  const listedTemplates = new Set(templates.map(({ documentTemplateId }) => idKey("template", documentTemplateId)));

  // Ratings (slice 12 Tasks 2 and 3). Each rating read that gives a record and that the cut keeps is held. As for a
  // rule of an insurer that the cut leaves out, a rating that the cut leaves out gets no unmoved entry. A failed read
  // gives no insurer or risk group, so the cut cannot place it: it goes in `unmoved` with the reason in every cut, as
  // does a read in another form. Main always goes with the cut (cutQuestionSet), so the main ratings always go.
  const ratingRecords: BundleRecord[] = [];
  const ratingEntries: ManifestRating[] = [];
  if (want("ratings")) {
    const ratingCut: RatingCut = {
      leftOutRiskGroups: new Set(leftOut.map(({ sourceId }) => sourceId).filter((id) => id !== 0)),
      mainKept: true,
      insurers: chosenInsurers,
    };
    for (const read of input.ratings ?? []) {
      if ("unread" in read) {
        unmoved.push({ kind: "rating", sourceId: read.ratingId, reason: RATING_UNMOVED_TEXT.readFailed });
        continue;
      }
      const built = ratingRecord(read.raw, sourceRiskGroupIds, input.source.readAt);
      if (!built.ok) {
        unmoved.push({ kind: "rating", sourceId: read.ratingId, reason: RATING_UNMOVED_TEXT.unreadable });
        continue;
      }
      if (!ratingInCut(built.entry, ratingCut)) continue;
      ratingRecords.push(built.record);
      ratingEntries.push(built.entry);
    }
  }

  // References.
  const templateName = (id: SourceId): string => templates.find((template) => template.documentTemplateId === id)?.name ?? "";
  const riskNames = riskGroupNames(input.set);
  const insurerNames = new Map<SourceId, string>([...input.scheme.insurers, ...templateInsurers].map((insurer) => [insurer.sourceId, insurer.name]));
  const endorsementNames = new Map<SourceId, string>(library.map((item) => [item.id, item.identifier ?? ""]));

  const references: Reference[] = [];
  const seen = new Set<string>();
  const add = (reference: Reference) => {
    const key = reference.sourceId === null ? JSON.stringify([reference.kind, null, reference.name]) : idKey(reference.kind, reference.sourceId);
    if (seen.has(key)) return;
    seen.add(key);
    references.push(reference);
  };
  const ofSlot = (kind: ReferenceKind, sourceId: SourceId, name?: string): Reference => {
    switch (kind) {
      case "insurer":
        return { kind, sourceId, name: insurerNames.get(sourceId) ?? "", held: insurerNames.has(sourceId) };
      case "lookup":
        {
          const reason = unreadLookups.get(idKey(kind, sourceId));
          if (reason !== undefined) return { kind, sourceId, name: lookupName(sourceId), held: false, reason };
        }
        {
          // A lookup that the person excluded is a reference only: its columns and row count go with the reference.
          const read = typeof sourceId === "number" ? lookupReads.get(sourceId) : undefined;
          if (excluded.has(idKey(kind, sourceId)) && typeof read === "object" && read !== null) {
            return {
              kind,
              sourceId,
              name: lookupName(sourceId),
              held: false,
              reason: LOOKUP_UNMOVED_TEXT.referenceOnly,
              lookup: { columns: [...read.columns], rowCount: read.rows.length },
            };
          }
        }
        return { kind, sourceId, name: lookupName(sourceId), held: heldLookups.has(idKey(kind, sourceId)) };
      case "template": {
        const key = idKey(kind, sourceId);
        if (heldTemplates.has(key)) return { kind, sourceId, name: templateName(sourceId), held: true };
        // With the Templates kind, a template that the bundle does not hold has a reason: why the export left it out,
        // or that the scheme has no template of that id.
        const reason = want("templates") ? (templateReasons.get(key) ?? (listedTemplates.has(key) ? undefined : REFERENCE_REASON.noTemplateId)) : undefined;
        return reason === undefined ? { kind, sourceId, name: templateName(sourceId), held: false } : { kind, sourceId, name: templateName(sourceId), held: false, reason };
      }
      case "endorsement":
        return { kind, sourceId, name: endorsementNames.get(sourceId) ?? "", held: heldEndorsements.has(idKey(kind, sourceId)) };
      case "risk-group":
        return { kind, sourceId, name: riskNames.get(sourceId) ?? name ?? "", held: heldRiskGroups.has(idKey(kind, sourceId)) };
      default:
        return { kind, sourceId, name: name ?? "", held: false };
    }
  };

  // The question set first, as questionSetReferences gives, with the names and held lookups of this export.
  if (setRecords.length > 0) {
    for (const reference of questionSetReferences(setRecords, input.scheme, leftOut)) {
      if ((reference.kind === "lookup" || reference.kind === "template") && reference.sourceId !== null) add(ofSlot(reference.kind, reference.sourceId));
      else add(reference);
    }
  }
  const referenceKinds: ReadonlySet<string> = new Set(REFERENCE_KINDS);
  for (const record of [...lookupRecords, ...endorsementRecords, ...templateRecords, ...ruleRecords, ...ratingRecords]) {
    for (const slot of record.sourceIds) {
      // The id slot of the unit itself names the unit, not a reference.
      if (slot.path === "dataLookupId" || slot.path === "endorsementLibId" || slot.path === "documentTemplateId") continue;
      if (referenceKinds.has(slot.idKind)) add(ofSlot(slot.idKind as ReferenceKind, slot.sourceId, slot.name));
    }
  }
  // Slice 10 Task 17: each lookup that a rating names or that the person picked is a reference too, held or not.
  for (const id of extraLookups.keys()) add(ofSlot("lookup", id));
  for (const { named } of heldRules) {
    for (const item of named) {
      if (item.sourceId === null) add({ kind: item.kind, sourceId: null, byName: true, name: item.name, held: false, ...(item.reason === undefined ? {} : { reason: item.reason }) });
      else {
        const reference = { ...ofSlot(item.kind, item.sourceId), name: item.name };
        add(reference.held || item.reason === undefined ? reference : { ...reference, reason: item.reason });
      }
    }
  }

  // Batches, in the order of import, under the limits. A batch depends on each earlier batch that holds an item that
  // it names: a lookup, a template, or a risk group by its slot, an endorsement by its identifier, or a template by its
  // document name.
  const heldRiskGroupIds = setRecords.flatMap(({ unit, sourceIds }) =>
    unit.kind === "question-set" ? sourceIds.filter((slot) => slot.idKind === "risk-group" && slot.name !== undefined).map((slot) => slot.sourceId) : [],
  );
  let batches;
  try {
    batches = planBatches({
      bundleId: input.bundleId,
      limits,
      lookups: lookupRecords,
      endorsements: endorsementRecords,
      templates: templateRecords,
      ...(want("question-set") ? { questionSet: { records: setRecords, riskGroups: heldRiskGroupIds } } : {}),
      rules: heldRules.map(({ record, named }) => ({
        record,
        endorsements: named.flatMap((item) => (item.kind === "endorsement" && item.sourceId !== null ? [item.sourceId] : [])),
        templates: named.flatMap((item) => (item.kind === "template" && item.sourceId !== null ? [item.sourceId] : [])),
      })),
      ratings: ratingRecords,
    });
  } catch (error) {
    if (!(error instanceof BatchOrderError)) throw error;
    return { ok: false, reason: "bundle-problems", problems: [{ kind: "dependency-order", file: error.file, dependsOn: error.dependsOn }] };
  }

  const cutInsurers: CutItem[] = (input.insurers ?? []).map((sourceId) => ({ sourceId, name: insurerNames.get(sourceId) ?? "" }));
  const result = await buildManifest({
    bundleId: input.bundleId,
    source: input.source,
    scheme,
    cut: { kinds, riskGroups: cutRiskGroups, insurers: cutInsurers },
    batches,
    references: references.map(withCode),
    unmoved: unmoved.map(withCode),
    limits,
    ...(want("lookups") && input.lookupSources !== undefined ? { lookupSources: lookupSourcesOf(input.lookupSources, extraLookups) } : {}),
    ratings: ratingEntries,
  });
  if (!result.ok) return { ok: false, reason: "bundle-problems", problems: result.problems };

  const choices: ExclusionChoice[] = [
    // The lookups largest first, so that the person sees first the ones that make the bundle large.
    ...[...lookupCandidates]
      .sort((a, b) => lookupSize(b) - lookupSize(a))
      .map((read) => ({
        kind: "lookup" as const,
        sourceId: read.dataLookupId,
        name: lookupName(read.dataLookupId),
        excluded: excluded.has(idKey("lookup", read.dataLookupId)),
        rows: read.rows.length,
        bytes: lookupSize(read),
      })),
    // The endorsements by code, then by insurer, so that the items with one code sit together.
    ...endorsementCandidates
      .map((item) => ({
        kind: "endorsement" as const,
        sourceId: item.id,
        name: item.identifier ?? "",
        insurer: insurerText(item.insurerId),
        excluded: excluded.has(idKey("endorsement", item.id)),
      }))
      .sort((a, b) => byText(a.name, b.name) || byText(a.insurer, b.insurer) || a.sourceId - b.sourceId),
    // The templates in the order of the list, by id.
    ...templateCandidates.map(({ item, read }) => ({
      kind: "template" as const,
      sourceId: item.documentTemplateId,
      name: item.name ?? "",
      insurer: insurerText(item.insurerId),
      excluded: excluded.has(idKey("template", item.documentTemplateId)),
      bytes: read.file.bytes.byteLength,
    })),
  ];
  return { ...result, choices, historic };
}

function lookupSourcesOf(sources: ExportLookupSources, lookups: ReadonlyMap<number, readonly LookupFrom[]>): LookupSources {
  return { ratings: sources.ratings, lookups: [...lookups].map(([sourceId, from]) => ({ sourceId, from: [...from] })) };
}

function byText(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true });
}
