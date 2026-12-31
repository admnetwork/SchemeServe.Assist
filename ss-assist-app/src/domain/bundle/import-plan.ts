import type { CheckResult, Finding } from "../checks/types";
import { ENVIRONMENTS, type EnvironmentName } from "../environments";
import { byDocumentName } from "../rules/document-actions";
import type { Destination, Issue, Proposal, RecordValues, Source, Step } from "../proposal";
import { ADD_PAGES_TEXT, addedPageKey, pageIdOfRecord, pageTriggerRecords, planAddedPages, publishedPageKey, savedPageRenames, type QuestionClash } from "./add-pages";
import { endorsementLabel } from "./endorsement-label";
import { endorsementCreateOpen } from "./endorsement-create-check";
import { endorsementMatchesOf, endorsementOpenOf, importMapTarget, withEndorsementMatches, type EndorsementMatch } from "./endorsement-update";
import { emptyImportMap, entryOf, postedRatingOf, postedSourceOf, type ImportMap } from "./import-map";
import { firstSaveOf } from "./import-set";
import { LARGE_LOOKUP_TEXT, largeLookupOf, type LargeLookup } from "./large-lookups";
import { createdScheme, doneBatches, earlierBatchProblems, laterScheme } from "./later-batch";
import { CORE_SET_IDS } from "./slots";
import { isNotesLookupName } from "../notes/table";
import { isOwnSlot, mappingKey, namedByRule, NOTES_LOOKUP_TEXT, SAME_ID_KINDS, type MappingReview, type MappingState, type ReviewedMapping, type TargetItem } from "./mapping";
import { isSchemeField, SCHEME_LEFT_OUT_TEXT } from "./scheme-record";
import { mapResolver } from "./remap";
import { includedIdentifiers, NO_INCLUDE_TEXT, REMOVED_TEXT, removedIdentifiers, stayingIdentifiers, STAYS_TEXT } from "./removed-endorsements";
import { needsWordingMark, WORDING_NEEDED } from "./wording-needed";
import { planRuleMatch, RULE_MATCH_TEXT, type RuleChoice, type RuleMatchRow } from "./rule-match";
import { keptSchemeSettings, leaveOutSettings, leftOutSettingNote, type LeftOutSetting } from "./settings-access";
import { questionReview, questionTargetsOf, QUESTION_MAP_TEXT, type QuestionNameRow } from "./question-map";
import { hasNoLiveRating, NO_RATING_TEXT, planRatings, RATING_PLAN_TEXT, ratingTargets, type PlannedRating } from "./rating-plan";
import { bundleRatingNames, indexStripKey } from "./rating-strip";
import { RATING_IMPORT_TEXT } from "./rating-import";
import { chosenQuestionNames, clearedQuestionNames, savedQuestionNames } from "./question-name-choices";
import { existingNeedsOf, isExistingTarget, TARGET_TEXT, targetMode, testedQuestionNames, type TargetRatingsRead, type TargetScheme } from "./target-scheme";
import { templateInsurerCreates, templateInsurerKeys, templateInsurerNote } from "./template-insurers";
import { renamedInTemplate, TEMPLATE_TEXT, templateWordings } from "./template-text";
import { templateFileOf } from "./templates";
import { fileTypeChange, TEMPLATE_TYPE_TEXT, withFileType } from "./template-type";
import { bundleRiskGroupIds, planTemplateIds, templateIdNotes, type TemplateIdResult } from "./template-ids";
import { pickConflicts } from "./template-pick";
import { NO_RATINGS_TEXT, NO_RULES_TEXT, sourceSchemeId, sourceSchemeName } from "./origin";
import { SCHEME_NAME_MAX, schemeNameFault } from "./scheme-name";
import { REFERENCE_KINDS, type BundleRecord, type IdKind, type Manifest, type SchemeField, type SchemeSetting, type SourceId, type UnitKey, type UnitKind } from "./types";

// The import proposal, slice 7 Task 8. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 8, and
// "Id switching, for every task". Spec: "The loop" (import), and Nic's answers of 2026-11-29 and 2026-11-30.
// Code builds the proposal from the bundle and the reviewed mappings. It has one step per kind per batch, in this order:
// insurers, the scheme, lookups, endorsements, templates, the question-set save, Publish (off by default), and rules.
// Task 14 added the template step before the question set (Nic, 2026-11-30). A held template is created there. A unit
// that names a template that the bundle does not hold is blocked, or does not block when the reference is broken on
// the source too, as Task 8 decided.
// The person can rename the scheme, add or remove insurers, leave out a step, and leave out single units. A unit that
// needs an item that is left out is left out too, with the reason. A unit that needs an id with no mapping is blocked.
// The plan writes nothing. Tasks 10, 14, and 11 add the writes. The plan holds ids and names only.
// Task 12: with the import map of earlier runs, the plan skips each batch that the map records as done, and a need that
// the map gives a target id for needs no unit of the plan. When the map holds the scheme that an earlier run created,
// the plan is a later batch: it adds to that scheme and has no insurer or scheme step.
// Slice 10 Task 4: an import into an existing scheme is a mode of the later batch (target-scheme.ts). It has no scheme,
// question-set, or Publish step. Each question-set and page unit is left out with the reason.
// Slice 10 Task 18 (Nic, 2026-12-21): in that mode, each page that the saved set of the target does not have is added.
// One step saves them all, and Publish follows. The pure part is in add-pages.ts.

export type ImportEdits = {
  // Undefined keeps the name of the source scheme.
  schemeName?: string;
  // The mapping keys of the insurers that the new scheme does not get. Each unit of such an insurer is left out.
  removedInsurers: readonly string[];
  // Target insurers that the new scheme gets too.
  addedInsurers: readonly TargetItem[];
  // The keys of the steps that the person leaves out.
  leftOutSteps: readonly string[];
  // The keys of the units that the person leaves out, as planUnitKey gives.
  leftOutUnits: readonly string[];
  // True to publish the saved question set. Off by default (Nic, 2026-11-29).
  publish: boolean;
  // Task 12, review R1: true when the person chose "Import only these batches", so that the batch files that are neither
  // loaded nor done stay out. Without it, such files block the proposal.
  onlyLoaded?: boolean;
  // Slice 10 Task 13: the keys of the template units (planUnitKey) whose type the person sets to that of the file.
  templateTypes?: readonly string[];
  // Slice 10 Task 3: true when the person chose "Create the scheme without its settings" at load. The scheme step then
  // sends no setting, and the plan lists each one as left out (settings-access.ts).
  withoutSettings?: boolean;
  // Slice 10 Task 7, in existing mode: the person's Add or Skip for a rule (planUnitKey), over the default of the rule
  // match, and the priority of an added rule. Without an entry, a rule takes the default and the source priority.
  ruleChoices?: Readonly<Record<string, RuleChoice>>;
  rulePriorities?: Readonly<Record<string, number>>;
  // Slice 10 Task 5: the person's map of a question name that the published set of the existing target does not have,
  // to a question of that set (question-map.ts).
  questionNames?: Readonly<Record<string, string>>;
  // Slice 10 Task 18: the new name of each question of an added page whose name the target set has, by the bundle name
  // of the question (add-pages.ts). questionNamesScheme holds its target scheme too.
  pageRenames?: Readonly<Record<string, string>>;
  // Slice 2a Task 13, review N1: the target scheme of the question names. Browser storage keeps the names with it, and
  // drops them when the target scheme changes. The plan does not read it.
  questionNamesScheme?: number;
  // Slice 10 Task 9: the keys of the matched endorsement units (planUnitKey) that the person chose to update. The default
  // uses a matched endorsement as it is.
  endorsementUpdates?: readonly string[];
  // Slice 12 Task 10d: the keys of the rating units (planUnitKey) whose historic tables the person keeps. A kept rating
  // goes in the rating files. The default strips the historic tables before the post (rating-strip.ts).
  keptRatings?: readonly string[];
  // Slice 12 Task 10d: the tables with an IndexLevel name that the person strips before the post (indexStripKey of
  // rating-strip.ts). The default keeps them. See Core request R23.
  indexStrips?: readonly string[];
  // Slice 12 Part B Task 21: the keys of the rating units (planUnitKey) that the person takes as a file, in place of the post.
  fileRatings?: readonly string[];
  // The live ratings that the person lets Assist replace, although somebody can have changed them (postOverKey of rating-plan.ts).
  postRatings?: readonly string[];
};

export const NO_EDITS: ImportEdits = { removedInsurers: [], addedInsurers: [], leftOutSteps: [], leftOutUnits: [], publish: false };

export { SCHEME_NAME_MAX };

export type ImportStepKind = "insurers" | "scheme" | "empty-lookups" | "lookups" | "endorsements" | "endorsement-updates" | "templates" | "question-set" | "publish" | "rules" | "ratings";

// A source id that a step needs, with its mapping. `open` is true when it has no mapping that the import can use.
export type NeededId = {
  key: string;
  idKind: IdKind;
  sourceId: SourceId | null;
  name: string;
  state: MappingState | "missing";
  target?: TargetItem;
  open: boolean;
  // Fixed text from code: why the id is open, or the reason of the mapping.
  reason?: string;
};

// Why a unit is left out:
// - you: the person left out the unit or a step that holds it.
// - dependency: the unit needs an item that is left out.
// - insurer: the person removed the insurer of the unit from the new scheme.
// - broken: the unit needs an id that is broken on the source too. A source id is never sent.
// - target: an import into an existing scheme does not change what its question set already has (slice 10 Task 4, Nic,
//   2026-12-03).
// - match: the rule equals a rule of the existing target scheme, and the person did not choose Add (slice 10 Task 7).
export type LeftOutBy = "you" | "dependency" | "insurer" | "broken" | "target" | "match";

export type LeftOutUnit = { key: string; label: string; by: LeftOutBy; reason: string };

export type BlockedUnit = { key: string; label: string; open: NeededId[] };

export type BrokenReference = { key: string; idKind: IdKind; sourceId: SourceId | null; name: string; reason: string; uses: string[] };

export type ImportStep = {
  n: number;
  key: string;
  kind: ImportStepKind;
  batch: string | null;
  title: string;
  // The units that the step writes, or would write when it is left out as a whole.
  count: number;
  // The held lookups of a lookup step that the target has already. They are used again, not created.
  reused?: number;
  // Each source id that the units of the step need, once.
  needs: NeededId[];
  // The needs with no mapping, of the units that are not left out.
  open: NeededId[];
  dependsOn: number[];
  included: boolean;
  leftOut?: { by: "you" | "dependency" | "off"; reason: string };
  // The values that the step creates or saves. Target ids only, apart from SAME_ID_KINDS. An item that the import
  // creates shows as "new: <name>" until the target gives it an id.
  after: RecordValues | null;
  // Slice 10 Task 9: the values before an update, from the target record. Only the endorsement update step has them.
  before?: RecordValues;
  // Notes for the person, fixed text from code and names from the bundle. The scheme step lists the counts of the
  // fields and settings, and each item that the export left out (Task 10a).
  notes?: string[];
  // On the publish step only: why Publish is required and the person cannot turn it off (Task 11, Nic, 2026-11-30).
  required?: string;
};

// The fields and settings of the new scheme, from the bundle (Task 10a). Each passed isSchemeField or isSchemeSetting
// again, so that the create can send only what the export may hold. Each setting key is here once.
// `shared` holds the note of a scheme that the create marks shared (isSharedScheme true), so that the proposal shows it
// apart from the other notes.
export type PlanScheme = { fields: SchemeField[]; settings: SchemeSetting[]; leftOutSettings?: LeftOutSetting[]; secondaryCategory?: TargetItem; notes: string[]; shared?: string };

export type SchemeInsurer = { key: string; name: string; target?: TargetItem; create?: true; added?: true; open: boolean };

export type ImportPlan = {
  bundleId: string;
  environment: EnvironmentName;
  schemeName: string;
  primaryCategory?: TargetItem;
  scheme: PlanScheme;
  insurers: SchemeInsurer[];
  // The insurers of the source scheme that the person removed, so that the panel can put them back.
  removedInsurers: { key: string; name: string; target?: TargetItem }[];
  // Slice 10 Task 12: the insurers of held templates that the import creates. The new scheme does not get them.
  templateInsurers?: SchemeInsurer[];
  steps: ImportStep[];
  leftOut: LeftOutUnit[];
  blocked: BlockedUnit[];
  broken: BrokenReference[];
  checks: CheckResult[];
  issues: Issue[];
  ready: boolean;
  // Task 12: the scheme that an earlier run of the bundle created, when this plan adds to it.
  // `insurers` holds the target insurers of that scheme, read from the target (review R3).
  // Slice 10 Task 4: `existing` is true when the person picked an existing scheme of the target.
  later?: { schemeId: number; schemeName: string; insurers?: number[]; existing?: true };
  // Task 12, review R1: the batch files of the manifest that are neither loaded nor done in the import map.
  notLoaded: string[];
  // Task 12, review O1: the steps (by n) that hold each unit of the plan, by planUnitKey. A held lookup that the person
  // creates empty is held by the empty-lookups step.
  unitSteps: Record<string, number[]>;
  // Slice 10 Task 13: each template whose file is a PDF, DOC, or DOCX file under another type. `set` is true when the
  // person sets the type to that of the file. The template step then sends that type.
  templateTypes?: TemplateTypeOffer[];
  // Slice 10 Task 14: the source id tokens in the file of each kept held template, with each change and warning. A DOC
  // or PDF template is listed as not checked.
  templateIds?: TemplateIdResult[];
  // Slice 10 Task 7, in existing mode: the match of each rule against the rules of the target scheme (rule-match.ts).
  ruleMatch?: { rows: RuleMatchRow[]; unverified: number[]; targetRuleIds: number[]; priorities: Record<string, number>; setByYou: string[] };
  // Slice 10 Task 5, existing mode only: the question names that the published set does not have, and the usable map of
  // the person. The rules step rewrites the names of `map` in the QuestionName parameters only.
  // Slice 10 Task 16: `cleared` holds each name that the person set to "Not mapped". The run removes its saved choice.
  questions?: { rows: QuestionNameRow[]; map: Record<string, string>; cleared?: string[] };
  // Slice 10 Task 9: each kept held endorsement that maps to an endorsement of the existing target scheme.
  endorsementMatches?: EndorsementMatch[];
  // Slice 12 Task 5: each kept rating, with its targets, its group, and its mapping (rating-plan.ts). Absent when the
  // loaded batches hold no rating.
  ratings?: PlannedRating[];
  // True when the target scheme has no live rating at the time of the proposal.
  isUnrated?: true;
  // Slice 10 Task 18, existing mode only: the pages that the import adds to the target. `basis` is the saved set of the
  // target that the proposal read. The step saves only when the saved set still equals it. `pending` holds the pages that
  // an earlier run saved and did not publish. `renames` holds the valid new names, by bundle question name, and
  // `renameTargets` adds each derived name.
  addedPages?: AddedPages;
  // Slice 19 Task 28: the lookups that the import creates empty, because they are too large to send.
  largeLookups?: LargeLookup[];
};

export type AddedPage = { key: string; sourceId: SourceId; label: string };

export type AddedPages = {
  schemeId: number;
  basis: unknown;
  pages: AddedPage[];
  pending: AddedPage[];
  // The source ids of the kept new pages that the import map names as added. The run drops those entries first, and
  // adds the pages again (review O1).
  stale: SourceId[];
  clashes: QuestionClash[];
  renames: Record<string, string>;
  renameTargets: Record<string, string>;
  triggers: number;
};

export type TemplateTypeOffer = { key: string; name: string; from: string; to: string; set: boolean };

export type ImportPlanInput = {
  manifest: Manifest;
  records: readonly BundleRecord[];
  review: MappingReview;
  environment: EnvironmentName;
  // The insurers that Assist read from the target. The person can add one of these to the new scheme.
  targetInsurers: readonly TargetItem[];
  edits: ImportEdits;
  // The keys of leftOutUnits that the person left out in an earlier session (useMapping.ts). They change the reason only.
  earlierLeftOut?: readonly string[];
  // True when the user can read every scheme setting: an AdmSuperUser (Task 10a, review R2). Core gives each new
  // setting the access group AdmSuperUsers (SchemesApi/Models/Schemes/SchemeSetting.cs:14), so no other user can read
  // the settings back. A bundle with settings then blocks Confirm, unless the person leaves out the scheme step.
  settingsReadable: boolean;
  // Task 12: the import map of the earlier runs of this bundle on this environment.
  map?: ImportMap;
  // Task 12, review R3: the target insurers of the scheme of the map, which the panel reads before a later batch.
  schemeInsurers?: readonly number[];
  // The live ratings of the scheme of the map that an earlier run created. Undefined while Assist has not read them.
  schemeRatings?: TargetRatingsRead;
  // Slice 10 Task 4: the existing scheme of the target that the person picked, as Assist read it in this session. Its
  // insurers are the insurers of the scheme, and its published set gives the question names that a rule may test.
  targetScheme?: TargetScheme;
  // Slice 10 Task 7: the rules of the target scheme that Assist read by id in this session (R9).
  ruleReads?: ReadonlyMap<number, unknown>;
};

// One key for each unit, without the part, so that the parts of a split lookup are one unit.
export function planUnitKey(unit: Pick<UnitKey, "kind" | "sourceId">): string {
  return JSON.stringify([unit.kind, typeof unit.sourceId, unit.sourceId]);
}

export const PLAN_TEXT = {
  // Slice 18 Task 9.
  noInsurerRating: (names: readonly string[]) => `The scheme has ${names.length === 1 ? "an insurer" : "insurers"} with no rating: ${names.join(", ")}. The bundle has a rating for one insurer only.`,
  wordingNeeded: (names: readonly string[]) => `${WORDING_NEEDED}: ${names.join(", ")}. The specification gives only a summary. The text starts with "${WORDING_NEEDED}", and a document prints that too. Write the full text in SchemeServe before you use the scheme.`,
  clearedTemplates: (count: number, ids: readonly string[]) =>
    `Import sends ${plural(count, "template field", "template fields")} empty. ${ids.length === 1 ? "Each names template" : "They name templates"} ${and(ids)}, which the bundle does not hold, on questions that are not document controls. Only a Download Documents or a Privacy, Terms & Conditions question uses these fields (Nic, 2026-11-30).`,
  unusedLookups: (count: number, ids: readonly string[]) =>
    `Import sends the lookup of ${plural(count, "display or validation rule", "display or validation rules")} empty. ${ids.length === 1 ? "The rules name lookup" : "The rules name lookups"} ${and(ids)}, which the export could not read. Each rule tests for a value and not for a lookup, so the quote API of SchemeServe does not use the lookup. Test these questions on the new scheme.`,
  missing: "The mapping review has no mapping for this id.",
  badTemplate: "Leave out this template and each unit that needs it, or export the template again.",
  brokenLookup: (label: string) =>
    `Needs ${label}, which is broken on the source too. Assist never sends a source id, and no lookup of the target is picked for it. Pick a lookup in the mapping review to keep this unit.`,
  insurer: (name: string) => `The new scheme does not get the insurer ${name}.`,
  removedNamed: (name: string, where: string, questionSet: boolean) =>
    `The new scheme does not get the insurer ${name}, but ${where}. Put the insurer back, or leave out ${questionSet ? "the question-set step" : "this unit"}.`,
  needs: (label: string) => `Needs ${label}, which is left out.`,
  you: "You left out this unit.",
  // The choice came from browser storage (import-choices.ts).
  youEarlier: "You left out this unit in an earlier session.",
  youStep: (n: number) => `You left out step ${n}.`,
  nothing: "No step is included, so the import has nothing to do.",
  otherMap: "The import map is of another bundle or another environment. Load the import map of this bundle on this environment, or press Start a new import map under Import map.",
  mapScheme: (id: number) =>
    `The import map names scheme ${id} as matched, not as created by an earlier run of this bundle. A later batch adds only to the scheme that the first batch created. Press Start a new import map under Import map.`,
  notLoaded: (files: readonly string[]) =>
    `${and(files)} ${files.length === 1 ? "is" : "are"} not loaded and not done in the import map. Choose Import only these batches to import the loaded batches alone, or load the missing batch files.`,
  notLoadedOne: (file: string) => `${file} is not loaded and not done in the import map. The import leaves out its units.`,
  schemeInsurers: (id: number) => `Assist has not read the insurers of scheme ${id} on the target. A later batch keeps the insurers of that scheme.`,
  notOnScheme: (name: string, id: number) => `The scheme ${id} on the target does not have the insurer ${name}. An earlier run removed it, or it was not on the scheme.`,
  publishLater: (groups: readonly string[]) =>
    `Publish is required. The loaded batches name risk group ${and(groups)} by id, and the import map has the saved question set with no id for ${groups.length === 1 ? "it" : "them"}. The import publishes the saved set, reads the ids by exact name, and then creates the rules. The scheme ends published.`,
  earlierBatches: (items: readonly { file: string; missing: readonly string[] }[]) =>
    `${items.map(({ file, missing }) => `${file} needs ${and(missing)}, which ${missing.length === 1 ? "is" : "are"} not loaded and not done in the import map.`).join(" ")} Load the missing batch files with it, or load the import map of the earlier run.`,
  noSchemeSettings: "The bundle does not hold the fields and settings of the source scheme, because an older export made it. The new scheme gets the defaults of SchemeServe.",
  settingsAccess:
    "Only an AdmSuperUser can import scheme settings: SchemeServe gives each new setting to AdmSuperUsers only, so an Administrator cannot read them back. Choose \"Create the scheme without its settings\" in the bundle summary, leave out the scheme step, or ask an AdmSuperUser to run the import.",
  // Task 11: SchemeServe creates a risk group record, and so its id, only on Publish (QuestionSetsApi/DAL/
  // QuestionSetsData.cs:467-500). The save writes the file only (:123-131). Nic, 2026-11-30: Publish is then required.
  publishRequired: (groups: readonly string[], twoPass: boolean) =>
    `Publish is required. The bundle names risk group ${and(groups)} by id, and SchemeServe gives a new risk group its id only on Publish. ${
      twoPass
        ? "The import saves the set without the parts that hold these ids, publishes it, reads the new ids, saves the whole set with them, and publishes again."
        : "The import saves the set, publishes it, and reads the new ids before it creates the rules."
    } The new scheme ends published.`,
  shared: (environment: string) =>
    `Shared on the source. Import creates the new scheme as not shared, because a shared scheme shows in the shared schemes list of every account on ${environment}. Tick Shared scheme on ${environment} by hand if this copy must be shared.`,
  existingSet: "Import into an existing scheme does not change what its question set already has.",
  // Slice 10 Task 18.
  pageAdded: "An earlier run of this import added this page to the target.",
  pagesNotLive: "Publish is off. Import saves the new pages and does not publish them. The new pages are saved and not live.",
  schemeCounts: (fields: number, settings: number) => `${plural(fields, "field", "fields")} and ${plural(settings, "setting", "settings")} from the source.`,
} as const;

// The kinds of unit that belong to the scheme. Each needs the scheme that the import creates. Lookups belong to the
// account.
const SCHEME_UNITS: ReadonlySet<UnitKind> = new Set<UnitKind>(["question-set", "page", "endorsement", "rule", "template"]);

const REFERENCE_KIND_SET: ReadonlySet<string> = new Set([...REFERENCE_KINDS, "scheme"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

// The label of a unit for the panel: ids and names of the bundle only.
// The id of a built rating is made up, so its label is its record type.
function ratingLabel({ unit, body }: BundleRecord, isBuilt: boolean): string {
  const type = isObject(body) ? textOf(body.recordType) : undefined;
  return isBuilt && type !== undefined ? `The ${type} rating` : `Rating ${String(unit.sourceId)}`;
}

function unitLabel(record: BundleRecord, isBuilt: boolean): string {
  const { unit, body } = record;
  const value = isObject(body) ? body : {};
  switch (unit.kind) {
    case "rule":
      return `Rule ${String(unit.sourceId)}`;
    case "question-set":
      return "The question-set settings";
    case "page":
      return `Page ${textOf(value.name) ?? String(unit.sourceId)}`;
    case "endorsement":
      return `Endorsement ${endorsementLabel(textOf(value.identifier) ?? String(unit.sourceId), value.title)}`;
    case "lookup":
      return `Lookup ${textOf(value.displayName) ?? String(unit.sourceId)}`;
    case "template":
      return `Template ${textOf(value.name) ?? String(unit.sourceId)}`;
    case "rating":
      return ratingLabel(record, isBuilt);
  }
}

function mappingLabel(mapping: ReviewedMapping): string {
  const kind = mapping.idKind.replace("-", " ");
  const name = mapping.name !== "" ? mapping.name : String(mapping.sourceId);
  return `${kind.charAt(0).toUpperCase()}${kind.slice(1)} ${name}`;
}

export function and(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

// One unit of the plan. Insurers, the scheme, and empty lookups are units of the plan too, with their own keys.
type PlanUnit = {
  key: string;
  label: string;
  kind: UnitKind | "insurer" | "scheme" | "empty-lookup" | "publish";
  // The mapping keys that the unit needs.
  needs: string[];
  // Other units that the unit needs, by key.
  units: string[];
  // The mapping keys of the insurers of the unit, from its insurerId slot.
  insurers: string[];
  // The other insurer slots of the unit, such as the default insurer of a risk group: the mapping key, and the name of
  // the risk group when the slot is inside one.
  otherInsurers: { key: string; riskGroup?: string }[];
  // The steps that hold the unit, by step index.
  steps: number[];
  // For a lookup: the key of its own mapping.
  own?: string;
  // The mapping keys of the risk groups that the unit names by id inside text (Task 11). The write needs the target id,
  // which SchemeServe gives only on Publish.
  riskGroupText?: string[];
};

type Draft = { key: string; kind: ImportStepKind; batch: string | null; units: string[] };

type LeftState = { by: LeftOutBy; reason: string; causes: number[] };

export function buildImportPlan({ manifest, records: loaded, review: readReview, environment, targetInsurers, edits, earlierLeftOut, settingsReadable, map, schemeInsurers: laterInsurers, schemeRatings, targetScheme, ruleReads }: ImportPlanInput): ImportPlan {
  // Task 12: the map counts only when it is of this bundle and environment. The target scheme must be one that an
  // earlier run created, or (slice 10 Task 4) an existing scheme that the person picked.
  const mapOfBundle = map && map.bundleId === manifest.bundleId && map.environment === environment ? map : undefined;
  const mode = targetMode({ manifest, map: mapOfBundle, environment, ...(targetScheme ? { scheme: targetScheme } : {}) });
  const ownMap = mode.map;
  const isBuilt = manifest.origin !== undefined;
  const existing = mode.existing;
  // In existing mode the insurers of the scheme come from the target read of this session.
  const schemeInsurers = existing ? (existing.read ? targetScheme?.insurers : undefined) : laterInsurers;
  const schemeEntry = ownMap ? entryOf(ownMap, mappingKey("scheme", sourceSchemeId(manifest))) : undefined;
  const schemeNotCreated = schemeEntry !== undefined && schemeEntry.how !== "created" && !isExistingTarget(schemeEntry);
  const later = schemeNotCreated ? undefined : laterScheme(manifest, ownMap);
  const inMap = (key: string) => (ownMap ? entryOf(ownMap, key) : undefined);
  // The batch of each record, and the records of the batches that the map does not record as done.
  const unitBatch = new Map(manifest.units.map((unit) => [JSON.stringify([planUnitKey(unit), unit.part ?? null]), unit.batch]));
  const batchOf = (record: BundleRecord) => unitBatch.get(JSON.stringify([planUnitKey(record.unit), record.unit.part ?? null]));
  const done = new Set(doneBatches(manifest, ownMap));
  const records = loaded.filter((record) => !done.has(batchOf(record) ?? ""));
  const loadedBatches = [...new Set(loaded.map(batchOf).filter((file): file is string => file !== undefined))];
  const notLoaded = manifest.batches.map(({ file }) => file).filter((file) => !loadedBatches.includes(file) && !done.has(file));
  // Slice 10 Task 9: in existing mode a held endorsement maps to the target endorsement of the same identifier and
  // insurer (endorsement-update.ts). The target id comes from the target read of this session.
  const review = existing?.read && targetScheme ? withEndorsementMatches(readReview, records, targetScheme, importMapTarget(map, manifest.bundleId, environment)) : readReview;
  const endorsementMatches = existing?.read && targetScheme ? endorsementMatchesOf(review, records, targetScheme, edits.endorsementUpdates ?? []) : [];
  const matchedEndorsements = new Set(endorsementMatches.map(({ key }) => key));
  const byKey = new Map(review.mappings.map((mapping) => [mapping.key, mapping]));
  // The endorsement and template mappings with a source id, by kind and name, and the insurer of each held endorsement.
  const byName = new Map<string, ReviewedMapping[]>();
  const nameKey = (kind: "endorsement" | "template", name: string) => JSON.stringify([kind, kind === "template" ? name.trimEnd() : name]);
  // The note for the lookups that import sends empty in the units shown (unused-lookups.ts).
  const unusedLookupsOf = (shown: ReadonlySet<string>): string[] => {
    const unused = records.filter((record) => shown.has(planUnitKey(record.unit))).flatMap((record) => record.unusedLookups ?? []);
    return unused.length === 0 ? [] : [PLAN_TEXT.unusedLookups(unused.length, [...new Set(unused.map(({ sourceId }) => String(sourceId)))])];
  };
  for (const mapping of review.mappings) {
    if ((mapping.idKind !== "endorsement" && mapping.idKind !== "template") || mapping.sourceId === null) continue;
    const key = nameKey(mapping.idKind, mapping.name);
    byName.set(key, [...(byName.get(key) ?? []), mapping]);
  }
  const endorsementInsurer = new Map<string, unknown>();
  const templateInsurer = new Map<string, unknown>();
  for (const { unit, body } of records) {
    if (unit.kind === "endorsement") endorsementInsurer.set(mappingKey("endorsement", unit.sourceId), isObject(body) ? body.insurerId : undefined);
    if (unit.kind === "template") templateInsurer.set(mappingKey("template", unit.sourceId), isObject(body) ? body.insurerId : undefined);
  }
  const units = new Map<string, PlanUnit>();
  const removed = new Set(edits.removedInsurers);

  // The batch of each unit, and each record by unit key.
  const batchesOf = new Map<string, string[]>();
  for (const entry of manifest.units) {
    const key = planUnitKey(entry);
    const list = batchesOf.get(key) ?? [];
    if (!list.includes(entry.batch)) list.push(entry.batch);
    batchesOf.set(key, list);
  }

  // The units of the bundle and what each needs.
  const questionSetUnit = records.find(({ unit }) => unit.kind === "question-set");
  // Slice 10 Task 18: in existing mode, the pages that the saved set of the target does not have (add-pages.ts). Without
  // the sets of the target read, no page is added, as in Task 4.
  const pageRecords = records.filter(({ unit }) => unit.kind === "page");
  const pageKeysInMap = (keyOf: (sourceId: SourceId) => string) => new Set(pageRecords.filter((record) => inMap(keyOf(record.unit.sourceId)) !== undefined).map((record) => planUnitKey(record.unit)));
  // The first pass counts only the pages that the person left out. Which pages are new does not depend on that. The
  // final pass after the left-out units counts every page that does not run (review R1).
  const addPlanOf = (leftOut: ReadonlySet<string>) =>
    existing?.read && targetScheme?.sets
      ? planAddedPages({
          schemeId: existing.schemeId,
          pages: pageRecords.map((record) => ({ key: planUnitKey(record.unit), record })),
          settings: questionSetUnit,
          saved: targetScheme.sets.saved,
          published: targetScheme.sets.published,
          leftOut,
          added: pageKeysInMap(addedPageKey),
          publishedByMap: pageKeysInMap(publishedPageKey),
          renames: { ...savedPageRenames(ownMap, existing.schemeId), ...edits.pageRenames },
        })
      : undefined;
  const firstAdd = addPlanOf(new Set(edits.leftOutUnits));
  const newPages = new Set(firstAdd?.newPages ?? []);
  const schemeKey = mappingKey("scheme", sourceSchemeId(manifest));
  for (const record of records) {
    const key = planUnitKey(record.unit);
    let unit = units.get(key);
    if (!unit) {
      unit = { key, label: unitLabel(record, isBuilt), kind: record.unit.kind, needs: [], units: [], insurers: [], otherInsurers: [], steps: [] };
      if (record.unit.kind === "lookup") unit.own = mappingKey("lookup", record.unit.sourceId);
      // Slice 11 Task 15: a lookup of a built bundle waits for the scheme. When the scheme step stops, for example because the
      // target has a scheme of the name, the import then leaves no lookup without a scheme.
      if (SCHEME_UNITS.has(record.unit.kind) || (manifest.origin && record.unit.kind === "lookup")) unit.needs.push(schemeKey);
      // In existing mode a rule tests the question set of the target, so it does not need the question-set unit. An added
      // page does not need it either: the save body is the saved set of the target (slice 10 Task 18).
      if (questionSetUnit && !existing && (record.unit.kind === "page" || record.unit.kind === "rule")) unit.units.push(planUnitKey(questionSetUnit.unit));
      units.set(key, unit);
    }
    const need = (mapping: string) => {
      if (!unit.needs.includes(mapping)) unit.needs.push(mapping);
    };
    for (const slot of record.sourceIds) {
      // A risk group is a need: Publish creates a held one from the saved set, and Assist reads its id after Publish
      // (Task 11). One that the bundle does not hold blocks.
      if ((CORE_SET_IDS.has(slot.idKind) && slot.idKind !== "risk-group") || !REFERENCE_KIND_SET.has(slot.idKind)) continue;
      // The id slot of the unit itself names the unit. The question-set unit of a built bundle has the scheme id of the
      // reference bundle there. The unit already needs the scheme of this bundle (SCHEME_UNITS).
      if (isOwnSlot(record, slot.idKind, slot.sourceId)) continue;
      const mapping = mappingKey(slot.idKind, slot.sourceId);
      need(mapping);
      // Slice 12 Task 5: the risk group of a rating counts too. The post needs its target id, which Publish gives.
      if (slot.idKind === "risk-group" && (slot.match !== undefined || record.unit.kind === "rating")) {
        unit.riskGroupText ??= [];
        if (!unit.riskGroupText.includes(mapping)) unit.riskGroupText.push(mapping);
      }
      if (slot.idKind === "insurer" && slot.path === "insurerId" && !unit.insurers.includes(mapping)) unit.insurers.push(mapping);
      else if (slot.idKind === "insurer") unit.otherInsurers.push({ key: mapping, ...riskGroupOf(record.body, slot.path) });
    }
    if (record.unit.kind === "rule") {
      // Endorsements by identifier within the insurer of the rule, and templates by document name, as the export found
      // them (endorsementsNamed in scheme.ts).
      const ruleInsurer = isObject(record.body) ? record.body.insurerId : undefined;
      const named = namedByRule(record);
      for (const [kind, names] of [
        ["endorsement", named.endorsements],
        ["template", named.templates],
      ] as const) {
        for (const name of names) {
          // The spaces at the end of a document name do not count, but an exact name wins (byDocumentName).
          const listed = byName.get(nameKey(kind, name)) ?? [];
          const all = kind === "template" ? byDocumentName(listed, name) : listed;
          // A template by document name is matched within the insurer of the rule too (Nic, 2026-11-30): a case of the
          // new scheme has an insurer of the scheme, so a template of another insurer is never the one it generates.
          // When no template of the name fits, the rule needs every one, as before.
          const fitting = all.filter((mapping) => fitsInsurer(kind === "endorsement" ? endorsementInsurer : templateInsurer, mapping, ruleInsurer));
          const held = kind === "endorsement" || fitting.length > 0 ? fitting : all;
          for (const mapping of held) need(mapping.key);
          const named = byKey.get(mappingKey(kind, null, name));
          if (named && (held.length === 0 || named.state !== "broken")) need(named.key);
        }
      }
    }
  }

  // Slice 10 Task 18: an added page needs each id of its page triggers, which the question-set unit holds.
  for (const trigger of firstAdd ? pageTriggerRecords(questionSetUnit, new Set(pageRecords.filter((record) => newPages.has(planUnitKey(record.unit))).map(pageIdOfRecord))) : []) {
    const unit = units.get(planUnitKey({ kind: "page", sourceId: String((trigger.body as Record<string, unknown>).pageName) }));
    for (const slot of trigger.sourceIds) {
      if ((CORE_SET_IDS.has(slot.idKind) && slot.idKind !== "risk-group") || !REFERENCE_KIND_SET.has(slot.idKind)) continue;
      const mapping = mappingKey(slot.idKind, slot.sourceId);
      if (unit && !unit.needs.includes(mapping)) unit.needs.push(mapping);
    }
  }

  // Slice 10 spec, "Order of the steps": in existing mode, the plan creates an insurer only for an endorsement or a
  // template that needs one. Core does not ask that their insurer is on the scheme (target-scheme.ts, existingNeedsOf).
  // The insurer never joins the scheme (R12).
  const libraryInsurers = new Set(
    [...units.values()]
      .filter((unit) => (unit.kind === "endorsement" || unit.kind === "template") && !edits.leftOutUnits.includes(unit.key))
      .flatMap((unit) => [...unit.insurers, ...unit.otherInsurers.map(({ key }) => key)]),
  );
  // The insurers of the new scheme: the insurers of the source scheme less the removed ones, then the added ones.
  const insurers: SchemeInsurer[] = [];
  const removedInsurers: { key: string; name: string }[] = [];
  for (const insurer of manifest.scheme.insurers) {
    const key = mappingKey("insurer", insurer.sourceId);
    if (removed.has(key)) {
      const mapping = byKey.get(key);
      removedInsurers.push({ key, name: insurer.name || String(insurer.sourceId), ...(mapping?.state === "matched" && mapping.target ? { target: mapping.target } : {}) });
      continue;
    }
    const mapping = byKey.get(key);
    const create = mapping?.state === "create" && mapping.create?.kind === "insurer" && (!existing || libraryInsurers.has(key));
    const name = create && mapping.create?.kind === "insurer" ? mapping.create.fields.name : insurer.name;
    insurers.push({
      key,
      name,
      ...(mapping?.state === "matched" && mapping.target ? { target: mapping.target } : {}),
      ...(create ? { create: true as const } : {}),
      open: !mapping || !(mapping.state === "matched" || create),
    });
    if (create && (existing || !later)) units.set(`insurer:${key}`, { key: `insurer:${key}`, label: `Insurer ${name}`, kind: "insurer", needs: [], units: [], insurers: [], otherInsurers: [], steps: [] });
  }
  // Each insurer key that a unit names, apart from the units that the person left out.
  const personLeft = new Set(edits.leftOutUnits);
  const namedByKept = (key: string) =>
    [...units.values()].some((unit) => !personLeft.has(unit.key) && (unit.insurers.includes(key) || unit.otherInsurers.some((item) => item.key === key)));
  const templateInsurers = templateInsurerCreates(manifest, byKey, namedByKept, (key) => later !== undefined && inMap(key) !== undefined);
  const templateInsurerKeySet = templateInsurerKeys(manifest);
  for (const { key, name } of templateInsurers) units.set(`insurer:${key}`, { key: `insurer:${key}`, label: `Insurer ${name}`, kind: "insurer", needs: [], units: [], insurers: [], otherInsurers: [], steps: [] });
  const targetIds = new Set(insurers.flatMap(({ target }) => (target ? [target.id] : [])));
  // An added insurer must be an insurer that Assist read from the target. Any other id is refused, so that no source
  // id can join the scheme this way.
  for (const added of edits.addedInsurers) {
    const item = targetInsurers.find(({ id }) => id === added.id);
    if (!item || targetIds.has(item.id)) continue;
    targetIds.add(item.id);
    insurers.push({ key: `added:${item.id}`, name: item.name, target: item, added: true, open: false });
  }
  // The scheme needs the category and each insurer of the new scheme.
  const categoryKey = review.mappings.find(({ idKind }) => idKind === "primary-category")?.key;
  const secondaryKey = review.mappings.find(({ idKind }) => idKind === "secondary-category")?.key;
  if (!later) units.set("scheme", {
    key: "scheme",
    label: "The scheme",
    kind: "scheme",
    needs: [...(categoryKey ? [categoryKey] : []), ...(secondaryKey ? [secondaryKey] : []), ...insurers.filter(({ added }) => !added).map(({ key }) => key)],
    units: [],
    insurers: [],
    otherInsurers: [],
    steps: [],
  });
  // Each reference-only or held lookup that the person creates empty.
  for (const mapping of review.mappings) {
    if (mapping.state === "create" && mapping.create?.kind === "empty-lookup" && !(later && inMap(mapping.key))) {
      const key = `empty-lookup:${mapping.key}`;
      // The records of a lookup that is too large are a unit too. When the person left that unit out, the empty lookup stays out.
      const held = mapping.create.manual && mapping.sourceId !== null ? planUnitKey({ kind: "lookup", sourceId: mapping.sourceId }) : undefined;
      units.set(key, { key, label: `Lookup ${mapping.name}`, kind: "empty-lookup", needs: manifest.origin ? [schemeKey] : [], units: held !== undefined && units.has(held) ? [held] : [], insurers: [], otherInsurers: [], steps: [] });
    }
  }

  // Review R2 of Task 12: a later batch whose units name a risk group that the map has no id for, while the map has the
  // saved question set. The plan adds a Publish step, which gives the ids, as in the pass of Task 11.
  const setSource = manifest.units.find(({ kind }) => kind === "question-set")?.sourceId;
  // Nic, 2026-12-04: only a unit that the person keeps counts, and only a risk group that the bundle holds. Publish gives
  // no id to a risk group that the saved set does not have.
  const groupKeys = [
    ...new Set(
      [...units.values()]
        .filter(({ key }) => !edits.leftOutUnits.includes(key))
        .flatMap(({ needs }) => needs.filter((key) => (JSON.parse(key) as unknown[])[0] === "risk-group" && !inMap(key) && byKey.get(key)?.held === true)),
    ),
  ];
  const laterPublish = later !== undefined && !existing && !questionSetUnit && setSource !== undefined && inMap(mappingKey("question-set", setSource)) !== undefined && groupKeys.length > 0;
  if (laterPublish) units.set("later-publish", { key: "later-publish", label: "Publish the saved question set", kind: "publish", needs: [], units: [], insurers: [], otherInsurers: [], steps: [] });

  // The steps, in the order of import.
  const drafts: Draft[] = [];
  const insurerUnits = [...units.values()].filter(({ kind }) => kind === "insurer").map(({ key }) => key);
  if (insurerUnits.length > 0) drafts.push({ key: "insurers", kind: "insurers", batch: null, units: insurerUnits });
  if (!later) drafts.push({ key: "scheme", kind: "scheme", batch: null, units: ["scheme"] });
  const empty = [...units.values()].filter(({ kind }) => kind === "empty-lookup").map(({ key }) => key);
  if (empty.length > 0) drafts.push({ key: "empty-lookups", kind: "empty-lookups", batch: null, units: empty });
  const reusedIn = new Map<string, number>();
  const batchUnits = (file: string, kinds: readonly UnitKind[]) =>
    [...units.values()].filter((unit) => kinds.includes(unit.kind as UnitKind) && (batchesOf.get(unit.key) ?? []).includes(file)).map(({ key }) => key);
  const stepKinds: [ImportStepKind, UnitKind[]][] = [
    ["lookups", ["lookup"]],
    ["endorsements", ["endorsement"]],
    ["templates", ["template"]],
    ["question-set", ["question-set", "page"]],
    ["rules", ["rule"]],
    // Slice 12 Task 5: after Publish, which gives the risk group ids (spec, Core fact 14).
    ["ratings", ["rating"]],
  ];
  for (const [kind, unitKinds] of stepKinds) {
    // An import into an existing scheme has no question-set step and no Publish (slice 10 Task 4). Slice 10 Task 18: one
    // step adds the new pages, and Publish follows. Publish also follows the pages that an earlier run saved.
    if (existing && kind === "question-set") {
      const pages = (firstAdd?.newPages ?? []).filter((key) => units.has(key));
      if (pages.length > 0) drafts.push({ key: "add-pages", kind: "question-set", batch: null, units: pages });
      if (pages.length > 0 || (firstAdd?.pending.length ?? 0) > 0) drafts.push({ key: "publish", kind: "publish", batch: null, units: [] });
      continue;
    }
    for (const batch of manifest.batches) {
      let list = batchUnits(batch.file, unitKinds);
      if (kind === "lookups") {
        // A held lookup that matches a target lookup is used again, not created.
        const reused = list.filter((key) => byKey.get(units.get(key)?.own ?? "")?.state === "matched");
        if (reused.length > 0) reusedIn.set(batch.file, reused.length);
        list = list.filter((key) => !reused.includes(key));
        // A held lookup that the person creates empty is created by the empty-lookups step, without its rows.
        list = list.filter((key) => byKey.get(units.get(key)?.own ?? "")?.create?.kind !== "empty-lookup");
        // No step sends the rows of a lookup that is too large, also when an earlier run created it.
        list = list.filter((key) => !byKey.get(units.get(key)?.own ?? "")?.tooLarge);
      }
      // Slice 10 Task 9: a held endorsement that maps to a target endorsement is used, not created.
      if (kind === "endorsements") list = list.filter((key) => !matchedEndorsements.has(key));
      if (list.length > 0) drafts.push({ key: `${kind}:${batch.file}`, kind, batch: batch.file, units: list });
    }
    const updates = endorsementMatches.filter(({ update }) => update).map(({ key }) => key);
    if (kind === "endorsements" && updates.length > 0) drafts.push({ key: "endorsement-updates", kind: "endorsement-updates", batch: null, units: updates });
    if (kind === "question-set") {
      const save = drafts.filter((draft) => draft.kind === "question-set").pop();
      if (save) drafts.push({ key: "publish", kind: "publish", batch: null, units: [] });
      else if (laterPublish) drafts.push({ key: "publish", kind: "publish", batch: null, units: ["later-publish"] });
    }
  }
  drafts.forEach((draft, index) => {
    for (const key of draft.units) units.get(key)?.steps.push(index);
  });

  // The unit that creates the item of a mapping, when the import creates it.
  const creatorOf = (mapping: ReviewedMapping): string | undefined => {
    if (mapping.state !== "create") return undefined;
    switch (mapping.idKind) {
      case "insurer":
        // Part A adds no insurer to an existing scheme (R12). A rule's insurer must be an insurer of the scheme. Only an
        // endorsement or a template can have an insurer that the plan creates.
        return existing && !libraryInsurers.has(mapping.key) ? undefined : `insurer:${mapping.key}`;
      case "scheme":
        return "scheme";
      case "lookup":
        return mapping.create?.kind === "empty-lookup" ? `empty-lookup:${mapping.key}` : mapping.sourceId === null ? undefined : planUnitKey({ kind: "lookup", sourceId: mapping.sourceId });
      case "endorsement":
        return mapping.sourceId === null ? undefined : planUnitKey({ kind: "endorsement", sourceId: mapping.sourceId });
      case "template":
        // Slice 10 Task 11: a picked held template creates the item of the mapping (template-pick.ts).
        if (mapping.create?.kind === "held-template") return planUnitKey({ kind: "template", sourceId: mapping.create.sourceId });
        return mapping.sourceId === null ? undefined : planUnitKey({ kind: "template", sourceId: mapping.sourceId });
      case "risk-group":
        // The risk group comes from the saved set, which Publish turns into a record with an id. With no question-set
        // unit, nothing creates the risk group. The key names no unit, so the unit that needs it
        // is left out, as for a held endorsement or lookup with no record.
        // In existing mode the question set does not change, so nothing creates a risk group. The review maps it to a
        // risk group of the target scheme (Task 6, risk-group-map.ts), so it is not in the create state there.
        return questionSetUnit && !existing ? planUnitKey(questionSetUnit.unit) : laterPublish ? "later-publish" : "question-set:absent";
      default:
        return undefined;
    }
  };

  const leftSteps = new Set(edits.leftOutSteps);
  const leftUnits = new Set(edits.leftOutUnits);
  const earlierUnits = new Set(earlierLeftOut);
  // The held risk groups that a unit names by id inside text. Publish creates them from the saved set and gives their
  // ids (Task 11).
  const heldRiskGroupText = (unit: PlanUnit): ReviewedMapping[] =>
    (unit.riskGroupText ?? []).map((key) => byKey.get(key)).filter((mapping): mapping is ReviewedMapping => mapping?.state === "create");
  // The target id of an insurer key: from the map, else from a matched mapping. Insurer 0 is any insurer.
  const insurerTarget = (key: string): number | undefined => {
    if ((JSON.parse(key) as unknown[])[2] === 0) return 0;
    const mapping = byKey.get(key);
    return inMap(key)?.targetId ?? (mapping?.state === "matched" ? mapping.target?.id : undefined);
  };
  // The endorsements that each rule of a built bundle removes or adds.
  const ruleRecords = manifest.origin ? records.filter(({ unit }) => unit.kind === "rule").map((record) => ({ key: planUnitKey(record.unit), removes: removedIdentifiers([record]), adds: includedIdentifiers([record]) })) : [];
  const allRulesLoaded = manifest.units.every((unit) => unit.kind !== "rule" || units.has(planUnitKey(unit)));
  // Left-out units, to a fixed point. `match` gives the rules that the rule match skips. A page never depends on a
  // rule, so the left-out pages are the same with or without it (slice 10 Task 18, review R1).
  const leftOf = (match: ReturnType<typeof planRuleMatch> | undefined): Map<string, LeftState> => {
    const left = new Map<string, LeftState>();
    for (const unit of units.values()) {
      if (existing && (unit.kind === "question-set" || (unit.kind === "page" && !newPages.has(unit.key)))) {
        const added = unit.kind === "page" && pageRecords.some((record) => planUnitKey(record.unit) === unit.key && inMap(addedPageKey(record.unit.sourceId)) !== undefined);
        left.set(unit.key, { by: "target", reason: added ? PLAN_TEXT.pageAdded : PLAN_TEXT.existingSet, causes: [] });
        continue;
      }
      if (leftUnits.has(unit.key)) left.set(unit.key, { by: "you", reason: earlierUnits.has(unit.key) ? PLAN_TEXT.youEarlier : PLAN_TEXT.you, causes: [] });
      else {
        const step = unit.steps.find((index) => leftSteps.has(drafts[index].key));
        if (step !== undefined) left.set(unit.key, { by: "you", reason: PLAN_TEXT.youStep(step + 1), causes: [step + 1] });
      }
      if (left.has(unit.key)) continue;
      const skipped = match?.skipped.get(unit.key);
      if (skipped) {
        left.set(unit.key, { ...skipped, causes: [] });
        continue;
      }
      const gone = unit.insurers.find((key) => removed.has(key));
      if (gone !== undefined) {
        const mapping = byKey.get(gone);
        left.set(unit.key, { by: "insurer", reason: PLAN_TEXT.insurer(mapping ? mapping.name || String(mapping.sourceId) : ""), causes: [] });
        continue;
      }
      // Review R3: a later batch keeps the insurers of the scheme on the target. A unit that names any other insurer, in its
      // insurerId or in another insurer slot, is left out, so that it never shows ready and then fails at run time.
      if (later && schemeInsurers && !existing) {
        const off = [...unit.insurers, ...unit.otherInsurers.map(({ key }) => key)].find((key) => {
          // Slice 10 Task 12: a template of an insurer that is not on the source scheme keeps that insurer. Its target id
          // comes from the import map or from a pick of a target insurer (insurerTarget), never from the bundle.
          if (unit.kind === "template" && templateInsurerKeySet.has(key)) return false;
          const id = insurerTarget(key);
          return id !== undefined && id !== 0 && !schemeInsurers.includes(id);
        });
        if (off !== undefined) {
          const mapping = byKey.get(off);
          left.set(unit.key, { by: "insurer", reason: PLAN_TEXT.notOnScheme(mapping?.name || inMap(off)?.name || String(mapping?.sourceId ?? ""), later.targetId), causes: [] });
          continue;
        }
      }
      // Slice 13 Task 28: the notes lookup of the source scheme. No later run can move it either, so it is "broken", and its
      // batch can be done.
      const own = unit.own === undefined ? undefined : byKey.get(unit.own);
      if (own && own.state !== "matched" && isNotesLookupName(own.name)) {
        left.set(unit.key, { by: "broken", reason: NOTES_LOOKUP_TEXT, causes: [] });
        continue;
      }
      const broken = unit.needs.map((key) => byKey.get(key)).find((mapping) => mapping?.state === "broken" && mapping.sourceId !== null && !inMap(mapping.key));
      if (broken) left.set(unit.key, { by: "broken", reason: PLAN_TEXT.brokenLookup(mappingLabel(broken)), causes: [] });
    }
    for (let changed = true; changed; ) {
      changed = false;
      for (const unit of units.values()) {
        if (left.has(unit.key)) continue;
        // A removed insurer that the unit names outside its insurerId blocks the unit (openOf), so it is not followed here.
        const needed: { key: string; label: string; reason?: string }[] = [
          ...unit.needs.flatMap((key) => {
            const mapping = byKey.get(key);
            if (!mapping || removed.has(key)) return [];
            const creator = creatorOf(mapping);
            // An item that no unit of this plan creates and that the import map has comes from an earlier run (Task 12).
            if (creator !== undefined && !units.has(creator) && inMap(mapping.create?.kind === "held-template" ? mapping.create.key : key)) return [];
            // In existing mode nothing creates a risk group. A review without the risk groups of the target scheme leaves
            // it in the create state, and the reason names it.
            const reason = existing && mapping.idKind === "risk-group" ? { reason: TARGET_TEXT.riskGroupNotMapped(mapping.name || String(mapping.sourceId)) } : {};
            return creator !== undefined && creator !== unit.key ? [{ key: creator, label: units.get(creator)?.label ?? mappingLabel(mapping), ...reason }] : [];
          }),
          ...unit.units.map((key) => ({ key, label: units.get(key)?.label ?? "an item of the bundle" })),
        ];
        const gone = needed.find(({ key }) => left.has(key) || !units.has(key));
        if (gone === undefined) continue;
        const cause = left.get(gone.key);
        left.set(unit.key, { by: "dependency", reason: gone.reason ?? PLAN_TEXT.needs(gone.label), causes: cause ? cause.causes : [] });
        changed = true;
      }
    }
    // Slice 18 Task 11: in a built bundle, a rule that removes an endorsement goes out when each rule that adds it is out. A rule that the
    // target has already still counts, and so does a rule that is not loaded. Nothing depends on a rule, so one pass is enough.
    if (manifest.origin && allRulesLoaded) {
      const isGone = (key: string) => left.has(key) && !["target", "match"].includes(left.get(key)!.by);
      const added = new Set(ruleRecords.filter(({ key }) => !isGone(key)).flatMap(({ adds }) => adds));
      for (const { key, removes } of ruleRecords) {
        if (removes.length === 0 || left.has(key) || removes.some((identifier) => added.has(identifier))) continue;
        const causes = ruleRecords.filter(({ adds }) => adds.some((identifier) => removes.includes(identifier))).flatMap((rule) => left.get(rule.key)?.causes ?? []);
        left.set(key, { by: "dependency", reason: NO_INCLUDE_TEXT(removes), causes: [...new Set(causes)] });
      }
    }
    return left;
  };
  const addPlan = firstAdd ? addPlanOf(new Set([...leftOf(undefined).keys()].filter((key) => newPages.has(key)))) : undefined;
  // Slice 10 Task 7: in existing mode, each rule against the rules of the target scheme (rule-match.ts). The target ids
  // come from the import map, then from a matched mapping of the review. A target id never comes from the bundle.
  // Slice 10 Task 5: the usable map of the question names. The rule match and the rules step rewrite these names.
  // Slice 10 Task 16: the choices that the import map saved for this scheme apply, unless the person changed them.
  const earlierQuestions = existing?.read ? savedQuestionNames(ownMap, existing.schemeId) : {};
  const chosenTargets = existing?.read && targetScheme ? questionTargetsOf(chosenQuestionNames(edits.questionNames, earlierQuestions), targetScheme.published) : {};
  // Slice 10 Task 18: a rule or a rating of the import that names a renamed question of an added page gets the new name.
  // The names of the added pages count as names of the target set, so that a rule needs no question-name choice for them.
  const questionTargets: Record<string, string> = addPlan ? { ...chosenTargets, ...addPlan.renameTargets } : chosenTargets;
  const withAdded = (names: readonly string[] | null): readonly string[] | null => (addPlan ? [...(names ?? []), ...addPlan.addedNames] : names);
  const knownTarget = (idKind: IdKind, sourceId: SourceId): number | undefined => {
    const found = mapResolver(ownMap ?? emptyImportMap(manifest.bundleId, environment))(idKind, sourceId);
    if (found !== undefined) return found;
    const mapping = byKey.get(mappingKey(idKind, sourceId));
    return mapping?.state === "matched" ? mapping.target?.id : undefined;
  };
  const ruleMatch =
    existing?.read && targetScheme
      ? planRuleMatch({
          records,
          keyOf: (record) => planUnitKey(record.unit),
          labelOf: (record) => unitLabel(record, isBuilt),
          inMap: (record) => inMap(mappingKey("rule", record.unit.sourceId)) !== undefined,
          leftOut: (key) => leftUnits.has(key),
          resolve: knownTarget,
          schemeId: existing.schemeId,
          questions: questionTargets,
          targets: targetScheme.rules,
          reads: ruleReads ?? new Map(),
          mapped: new Set((ownMap?.entries ?? []).filter(({ idKind }) => idKind === "rule").map(({ targetId }) => targetId)),
          ...(edits.ruleChoices ? { choices: edits.ruleChoices } : {}),
          ...(edits.rulePriorities ? { priorities: edits.rulePriorities } : {}),
        })
      : undefined;
  const left = leftOf(ruleMatch);

  // The needs of a unit with their mappings.
  const neededId = (key: string): NeededId => {
    const mapping = byKey.get(key);
    // Task 12: the import map gives the target id of an item of an earlier run. It wins over the review.
    const entry = inMap(key);
    if (entry) {
      return { key, idKind: entry.idKind, sourceId: entry.sourceId, name: mapping?.name ?? entry.name, state: mapping?.state ?? "matched", target: { id: entry.targetId, name: entry.name }, open: false };
    }
    if (!mapping) {
      const [idKind, , sourceId] = JSON.parse(key) as [IdKind, string, SourceId | null];
      return { key, idKind, sourceId, name: "", state: "missing", open: true, reason: PLAN_TEXT.missing };
    }
    const base = { key, idKind: mapping.idKind, sourceId: mapping.sourceId, name: mapping.name, state: mapping.state };
    const open = mapping.state === "choice" || mapping.state === "unresolved";
    return { ...base, ...(mapping.target ? { target: mapping.target } : {}), open, ...(mapping.reason ? { reason: mapping.reason } : {}) };
  };
  // A removed insurer that the unit names outside its insurerId, such as the default insurer of a risk group. The unit
  // cannot go without it, so the person puts the insurer back or leaves out the unit (manager's decision, 2026-11-30).
  const removedNeeds = (unit: PlanUnit): NeededId[] => {
    const list: NeededId[] = [];
    for (const key of new Set(unit.otherInsurers.map((item) => item.key))) {
      if (!removed.has(key)) continue;
      const mapping = byKey.get(key);
      const name = mapping ? mapping.name || String(mapping.sourceId) : "";
      const groups = [...new Set(unit.otherInsurers.filter((item) => item.key === key && item.riskGroup !== undefined).map((item) => item.riskGroup as string))];
      const where = groups.length > 0 ? `${groups.length === 1 ? "Risk group" : "Risk groups"} ${and(groups)} ${groups.length === 1 ? "names" : "name"} it as the default insurer or in an insurer value` : `${unit.label} names it`;
      list.push({
        key,
        idKind: "insurer",
        sourceId: mapping?.sourceId ?? null,
        name,
        state: mapping?.state ?? "missing",
        open: true,
        reason: PLAN_TEXT.removedNamed(name, where, unit.kind === "question-set"),
      });
    }
    return list;
  };
  // The template units whose file the template step would refuse (review R1 of Task 14): the type, the file extension,
  // the base64, and the size. Each one is open on the unit itself, so the proposal is not ready until the person leaves
  // it out. The step runs the same check again before any write.
  // Slice 10 Task 13: when the file is a PDF, DOC, or DOCX file under another type, the person can set the type to that
  // of the file. The check then runs on the body with that type.
  const badFiles = new Map<string, NeededId>();
  const typeSet = new Set(edits.templateTypes ?? []);
  const templateTypes: TemplateTypeOffer[] = [];
  for (const record of records) {
    if (record.unit.kind !== "template") continue;
    const body = isObject(record.body) ? record.body : {};
    const name = textOf(body.name) ?? String(record.unit.sourceId);
    const key = planUnitKey(record.unit);
    const change = fileTypeChange(body);
    const set = change !== undefined && typeSet.has(key);
    if (change) templateTypes.push({ key, name, ...change, set });
    const file = templateFileOf(set ? withFileType(body) : body, `template ${name}`);
    if (file.ok) continue;
    const offer = change && !set ? ` ${TEMPLATE_TYPE_TEXT.offer(change.to)}` : "";
    badFiles.set(key, { key: `template-file:${key}`, idKind: "template", sourceId: record.unit.sourceId, name, state: "unresolved", open: true, reason: `${file.reason}${offer} ${PLAN_TEXT.badTemplate}` });
  }
  // Slice 10 Task 4, in existing mode: the needs of existingNeedsOf (target-scheme.ts). Each blocks the unit until the
  // person maps it or leaves out the unit.
  const ruleBodies = new Map(records.filter(({ unit }) => unit.kind === "rule").map((record) => [planUnitKey(record.unit), record.body]));
  const existingNeeds = (unit: PlanUnit): NeededId[] =>
    existing?.read && targetScheme
      ? existingNeedsOf(unit, ruleBodies.get(unit.key), {
          schemeId: existing.schemeId,
          schemeInsurers: targetScheme.insurers,
          published: withAdded(targetScheme.published),
          questionTargets,
          insurerTarget,
          mappingOf: (key) => {
            const mapping = byKey.get(key);
            const name = mapping?.name || inMap(key)?.name || "";
            return mapping ? { sourceId: mapping.sourceId, name, state: mapping.state, ...(mapping.target ? { target: mapping.target } : {}) } : inMap(key) ? { sourceId: inMap(key)?.sourceId ?? null, name, state: "matched" } : undefined;
          },
        })
      : [];
  // Slice 10 Task 9: a held endorsement that matches two target endorsements, or whose update would send an empty
  // field, is open on its own unit.
  const endorsementOpen = existing ? endorsementOpenOf(review, endorsementMatches) : new Map<string, NeededId>();
  // Nic, 2026-12-04: a held endorsement to create that SchemeServe would refuse is open on its own unit.
  const endorsementCreateOpenUnits = endorsementCreateOpen(records, review, planUnitKey);
  const openOf = (unit: PlanUnit): NeededId[] => {
    const removedList = removedNeeds(unit);
    const extra = existingNeeds(unit);
    const list = [
      ...removedList,
      ...unit.needs.filter((key) => !removedList.some((item) => item.key === key) && !extra.some((item) => item.key === key)).map(neededId).filter(({ open }) => open),
      ...extra,
    ];
    if (unit.own) {
      const own = neededId(unit.own);
      if (own.open) list.unshift(own);
    }
    const bad = badFiles.get(unit.key);
    if (bad) list.unshift(bad);
    const twoTargets = endorsementOpen.get(unit.key);
    if (twoTargets) list.unshift(twoTargets);
    const refused = endorsementCreateOpenUnits.get(unit.key);
    if (refused) list.unshift(refused);
    if (firstSaveOpen && unit.kind === "question-set") list.unshift(firstSaveOpen);
    // Slice 10 Task 18: the blocks of an added page.
    for (const item of addPlan?.blocks.get(unit.key) ?? []) list.push({ key: item.key, idKind: item.idKind, sourceId: null, name: item.name, state: "unresolved", open: true, reason: item.reason });
    return list;
  };
  const order = new Map(review.mappings.map((mapping, index) => [mapping.key, index]));
  const sortNeeds = (list: NeededId[]) => list.sort((a, b) => (order.get(a.key) ?? Infinity) - (order.get(b.key) ?? Infinity));

  // The steps with their state.
  let qsIndex = -1;
  drafts.forEach((draft, index) => {
    if (draft.kind === "question-set") qsIndex = index;
  });
  const publishIndex = drafts.findIndex((draft) => draft.kind === "publish");
  // Nic, 2026-11-30: when a kept unit names a held risk group by id, Publish is required. A page or the question-set
  // settings with such an id make the save two passes (import-steps.ts).
  const idUnits = [...units.values()].filter((unit) => !left.has(unit.key) && heldRiskGroupText(unit).length > 0);
  const idGroups = [...new Set(idUnits.flatMap((unit) => heldRiskGroupText(unit).map((mapping) => mapping.name || String(mapping.sourceId))))];
  const twoPass = idUnits.some(({ kind }) => kind === "page" || kind === "question-set");
  const laterGroups = groupKeys.map((key) => byKey.get(key)?.name || String((JSON.parse(key) as unknown[])[2]));
  const required = laterPublish ? PLAN_TEXT.publishLater(laterGroups) : publishIndex >= 0 && idUnits.length > 0 ? PLAN_TEXT.publishRequired(idGroups, twoPass) : undefined;
  // The first save of two runs firstSaveOf on the kept settings and pages, as the step does. When it would stop at run
  // time, the question-set settings are open with the reason, so that the proposal blocks before Confirm (re-review O2).
  let firstSaveOpen: NeededId | undefined;
  if (twoPass && questionSetUnit) {
    const keptPages = records.filter((record) => record.unit.kind === "page" && !left.has(planUnitKey(record.unit)));
    const first = firstSaveOf(questionSetUnit, keptPages);
    if (!first.ok) firstSaveOpen = { key: "first-save", idKind: "question-set", sourceId: null, name: "first save", state: "unresolved", open: true, reason: first.reason };
  }
  const addedBundleNames = new Set(addPlan?.bundleNames ?? []);
  const steps: ImportStep[] = [];
  drafts.forEach((draft, index) => {
    const n = index + 1;
    const members = draft.units.map((key) => units.get(key)).filter((unit): unit is PlanUnit => unit !== undefined);
    const kept = members.filter(({ key }) => !left.has(key));
    const needKeys = [...new Set(members.flatMap(({ needs, own }) => [...(own ? [own] : []), ...needs]))];
    const extra = new Map(kept.flatMap(existingNeeds).map((need) => [need.key, need]));
    const needs = sortNeeds([...needKeys.map((key) => extra.get(key) ?? neededId(key)), ...[...extra.values()].filter(({ key }) => !needKeys.includes(key))]);
    const openKeys = new Set(kept.flatMap((unit) => openOf(unit).map(({ key }) => key)));
    const open = needs.filter(({ key }) => openKeys.has(key));
    const depends = new Set<number>();
    // The kept units give the dependencies of a step that runs. A left-out unit does not run, so its needs must not
    // stop the step (Task 11: a page left out for its lookup kept the save from running).
    for (const unit of kept.length > 0 ? kept : members) {
      for (const key of [...unit.needs, ...(unit.own ? [unit.own] : [])]) {
        const mapping = byKey.get(key);
        const creator = mapping ? creatorOf(mapping) : undefined;
        if (creator === undefined || creator === unit.key) continue;
        for (const step of units.get(creator)?.steps ?? []) if (step !== index) depends.add(step + 1);
      }
      for (const key of unit.units) for (const step of units.get(key)?.steps ?? []) if (step !== index) depends.add(step + 1);
      // A later part of a split lookup needs the earlier parts.
      for (const step of unit.steps) if (step < index) depends.add(step + 1);
      // A rule or a rating that names a held risk group by id waits for Publish, which gives the id (Task 11).
      if ((unit.kind === "rule" || unit.kind === "rating") && publishIndex >= 0 && heldRiskGroupText(unit).length > 0) depends.add(publishIndex + 1);
      // Slice 10 Task 18: a rule that tests a question of an added page runs after the add step, and after Publish when
      // Publish is on. Only a step that runs counts (review R1): the names of a page that does not run are not added
      // names, so the rule gets the left-out-page warning and a question-name choice in its place.
      if (unit.kind === "rule" && addPlan && testedQuestionNames(ruleBodies.get(unit.key)).some((name) => addedBundleNames.has(name))) {
        if (qsIndex >= 0 && qsIndex !== index && steps[qsIndex]?.included) depends.add(qsIndex + 1);
        if (publishIndex >= 0 && publishIndex < index && steps[publishIndex]?.included) depends.add(publishIndex + 1);
      }
    }
    // Slice 10 Task 18: Publish of the pages that an earlier run saved does not wait for an add step that is left out.
    const pendingOnly = existing !== undefined && (addPlan?.pending.length ?? 0) > 0 && qsIndex >= 0 && steps[qsIndex]?.included === false;
    if (draft.kind === "publish" && qsIndex >= 0 && !pendingOnly) depends.add(qsIndex + 1);
    let leftOut: ImportStep["leftOut"];
    if (leftSteps.has(draft.key) && !(draft.kind === "publish" && required)) leftOut = { by: "you", reason: "You left out this step." };
    else if (draft.kind === "publish") {
      const save = steps[qsIndex];
      if (!edits.publish && !required) leftOut = { by: "off", reason: existing ? PLAN_TEXT.pagesNotLive : "Publish is off. Import saves the question set and does not publish it." };
      else if (save && !save.included && !pendingOnly) leftOut = { by: "dependency", reason: `Depends on step ${qsIndex + 1}, which is left out.` };
    } else if (members.length > 0 && kept.length === 0) {
      const states = members.map(({ key }) => left.get(key)).filter((state): state is LeftState => state !== undefined);
      const causes = [...new Set(states.flatMap(({ causes }) => causes))].filter((cause) => cause !== n).sort((a, b) => a - b);
      if (causes.length > 0 && states.every(({ causes: own }) => own.some((cause) => cause !== n))) {
        leftOut = { by: "dependency", reason: `Depends on ${causes.length === 1 ? "step" : "steps"} ${and(causes.map(String))}, which you left out.` };
      } else if (states.every(({ by }) => by === "you")) leftOut = { by: "you", reason: "You left out each unit of this step." };
      else leftOut = { by: "dependency", reason: "Each unit of this step is left out. The list of units left out gives each reason." };
    }
    const shown = leftOut ? members : kept;
    steps.push({
      n,
      key: draft.key,
      kind: draft.kind,
      batch: draft.batch,
      title: "",
      count: draft.kind === "publish" ? 1 : shown.length,
      ...(reusedIn.has(draft.batch ?? "") ? { reused: reusedIn.get(draft.batch ?? "") } : {}),
      needs,
      open: leftOut ? [] : open,
      dependsOn: [...depends].sort((a, b) => a - b),
      included: leftOut === undefined,
      ...(leftOut ? { leftOut } : {}),
      ...(draft.kind === "publish" && required ? { required } : {}),
      after: null,
    });
  });

  // The name, the category, and the values of each step.
  const schemeName = later ? later.name : (edits.schemeName ?? sourceSchemeName(manifest)).trim();
  const category = categoryKey ? byKey.get(categoryKey) : undefined;
  const primaryCategory = category?.state === "matched" ? category.target : undefined;
  const secondary = secondaryKey ? byKey.get(secondaryKey) : undefined;
  const scheme = planScheme(manifest, secondary?.state === "matched" ? secondary.target : undefined, environment, settingsReadable, edits.withoutSettings === true);
  const firstPart = (unit: PlanUnit, index: number) => unit.steps[0] === index;
  // Slice 10 Task 14: the source ids in the files of the kept held templates (template-ids.ts).
  const templateIds = planTemplateIds({
    records,
    unitKey: planUnitKey,
    isLeft: (key) => left.has(key),
    riskGroupIds: bundleRiskGroupIds(manifest, loaded),
    typeSet,
    mappingOf: (key) => byKey.get(key),
    inMap: (key) => inMap(key)?.targetId,
  });
  steps.forEach((step, index) => {
    const draft = drafts[index];
    const members = draft.units.map((key) => units.get(key)).filter((unit): unit is PlanUnit => unit !== undefined);
    const shown = step.leftOut ? members : members.filter(({ key }) => !left.has(key));
    const names = shown.map(({ label }) => label.replace(/^(Insurer|Lookup|Endorsement|Template) /, ""));
    const from = draft.batch ? ` from ${draft.batch}` : "";
    switch (draft.kind) {
      case "insurers":
        step.title = `Create ${plural(step.count, "insurer", "insurers")}`;
        step.after = { insurers: names };
        if (templateInsurers.length > 0) step.notes = [templateInsurerNote(templateInsurers.map(({ name }) => name))];
        break;
      case "scheme":
        step.title = "Create the scheme";
        step.after = {
          name: schemeName,
          primaryCategoryId: primaryCategory ? primaryCategory.id : "not resolved",
          ...(secondaryKey ? { secondaryCategoryId: scheme.secondaryCategory ? scheme.secondaryCategory.id : "not resolved" } : {}),
          insurers: insurers.map(({ target, create, name }) => (target ? target.id : create ? `new: ${name}` : `not resolved: ${name}`)),
          ...(hasSchemeRecord(manifest) ? { fields: scheme.fields.length, settings: scheme.settings.length } : {}),
        };
        {
          const chosen = [...(manifest.origin?.withoutRules ? [NO_RULES_TEXT] : []), ...(manifest.origin?.withoutRatings ? [NO_RATINGS_TEXT] : [])];
          step.notes = chosen.length > 0 ? [...(scheme.notes ?? []), ...chosen] : scheme.notes;
        }
        break;
      case "empty-lookups":
        step.title = `Create ${plural(step.count, "empty lookup", "empty lookups")}, with columns and no rows`;
        step.after = { lookups: names };
        break;
      case "lookups": {
        const created = shown.filter((unit) => firstPart(unit, index)).length;
        const added = shown.length - created;
        step.title = created > 0 ? `Create ${plural(created, "lookup", "lookups")}${from}` : `Add rows to ${plural(added, "lookup", "lookups")}${from}`;
        if (created > 0 && added > 0) step.title += `, and add rows to ${plural(added, "lookup", "lookups")}`;
        step.after = { lookups: names };
        break;
      }
      case "endorsements":
        step.title = `Create ${plural(step.count, "endorsement", "endorsements")}${from}`;
        step.after = { endorsements: names };
        {
          const shownKeys = new Set(shown.map(({ key }) => key));
          const marked = records.filter((record) => shownKeys.has(planUnitKey(record.unit)) && needsWordingMark(record)).map((record) => names[shown.findIndex(({ key }) => key === planUnitKey(record.unit))] ?? "");
          if (marked.length > 0) step.notes = [PLAN_TEXT.wordingNeeded(marked)];
        }
        break;
      case "endorsement-updates": {
        // Before from the target record, after from the bundle record (spec Part A, "Endorsement update", point 2).
        step.title = `Update ${plural(step.count, "endorsement", "endorsements")}`;
        const shownKeys = new Set(shown.map(({ key }) => key));
        const values = updateValues(endorsementMatches.filter(({ key }) => shownKeys.has(key)));
        step.before = values.before;
        step.after = values.after;
        break;
      }
      case "templates":
        step.title = `Create ${plural(step.count, "template", "templates")}${from}`;
        step.after = { templates: names };
        {
          // Only a kept template gets the change. A left-out step shows its members, so the check is on each unit.
          const keptKeys = new Set(members.filter(({ key }) => !left.has(key)).map(({ key }) => key));
          const typeNotes = templateTypes.filter(({ key, set }) => set && keptKeys.has(key)).map((offer) => TEMPLATE_TYPE_TEXT.plan(offer.name, offer));
          const idNotes = templateIds.filter(({ key }) => keptKeys.has(key)).flatMap(({ result }) => templateIdNotes(result, "plan"));
          const textNotes = records.filter((record) => record.unit.kind === "template" && keptKeys.has(planUnitKey(record.unit))).flatMap((record) => {
            const name = (isObject(record.body) ? textOf(record.body.name) : undefined) ?? String(record.unit.sourceId);
            const [places, renamed] = [templateWordings(record), renamedInTemplate(record, existing && addPlan ? addPlan.renames : {})];
            return [...(places.length > 0 ? [TEMPLATE_TEXT.wording(name, places)] : []), ...(renamed.length > 0 ? [TEMPLATE_TEXT.renamed(name, renamed)] : [])];
          });
          const notes = [...typeNotes, ...idNotes, ...textNotes];
          if (notes.length > 0) step.notes = notes;
        }
        break;
      case "question-set": {
        // Slice 10 Task 18: the pages that the import adds to the existing scheme.
        if (existing && addPlan) {
          step.title = `Add ${plural(step.count, "page", "pages")} to the question set of scheme ${existing.schemeId}`;
          step.after = { pages: shown.map(({ label }) => label.replace(/^Page /, "")), "page triggers": addPlan.triggers };
          const shownKeys = new Set(shown.map(({ key }) => key));
          const renamed = addPlan.clashes.filter((clash) => shownKeys.has(clash.page) && addPlan.renames[clash.name] !== undefined);
          const stale = shown.filter(({ key }) => addPlan.stale.includes(key)).map(({ label }) => label.replace(/^Page /, ""));
          const notes = [...renamed.map((clash) => ADD_PAGES_TEXT.renamedNote(clash.name, addPlan.renames[clash.name], clash.pageLabel)), ...stale.map((page) => ADD_PAGES_TEXT.stale(page, existing.schemeId)), ...unusedLookupsOf(shownKeys)];
          if (notes.length > 0) step.notes = notes;
          break;
        }
        const pages = shown.filter(({ kind }) => kind === "page").length;
        // Publish creates the risk groups of the saved set, not the save (Task 11, review R1).
        const groups = review.mappings.filter(({ idKind, state }) => idKind === "risk-group" && state === "create").length;
        step.title = twoPass ? `Save the question set in two passes, with a first Publish that creates the risk groups${from}` : `Save the question set${from}`;
        step.after = { pages, "risk groups that Publish creates": groups };
        const shownKeys = new Set(shown.map(({ key }) => key));
        const cleared = records.filter((record) => shownKeys.has(planUnitKey(record.unit))).flatMap((record) => record.cleared ?? []);
        const unused = unusedLookupsOf(shownKeys);
        const notes = [
          ...(cleared.length > 0 ? [PLAN_TEXT.clearedTemplates(cleared.length, [...new Set(cleared.map(({ sourceId }) => String(sourceId)))])] : []),
          ...unused,
        ];
        if (notes.length > 0) step.notes = notes;
        break;
      }
      case "publish":
        step.title = "Publish the saved question set";
        step.after = { published: true };
        break;
      case "ratings":
        step.title = `Move ${plural(step.count, "rating", "ratings")}${from}`;
        step.after = { ratings: step.count };
        break;
      case "rules":
        step.title = `Create ${plural(step.count, "rule", "rules")}${from}`;
        step.after = { rules: step.count };
        {
          // Slice 10 Task 7: each kept rule whose priority the person changed.
          const keptKeys = new Set(shown.map(({ key }) => key));
          const notes = (ruleMatch?.rows ?? [])
            .filter((row) => keptKeys.has(row.key) && row.priority !== row.sourcePriority)
            .map((row) => RULE_MATCH_TEXT.priorityNote(row.label, row.priority, row.sourcePriority));
          // Slice 18 Task 11. An export has the rules of its own scheme, so only a built bundle gets the note.
          const removed = manifest.origin ? removedIdentifiers(records.filter(({ unit }) => keptKeys.has(planUnitKey(unit)))) : [];
          if (removed.length > 0) notes.push(REMOVED_TEXT(removed));
          const isOut = (key: string) => left.has(key) && left.get(key)!.by !== "match";
          const stays = manifest.origin ? stayingIdentifiers(records.filter(({ unit }) => keptKeys.has(planUnitKey(unit))), records.filter(({ unit }) => isOut(planUnitKey(unit)))) : [];
          if (stays.length > 0) notes.push(STAYS_TEXT(stays));
          if (notes.length > 0) step.notes = notes;
        }
        break;
    }
  });

  // The units left out, the blocked units, and the broken references.
  const leftOut: LeftOutUnit[] = [...units.values()].flatMap((unit) => {
    const state = left.get(unit.key);
    return state ? [{ key: unit.key, label: unit.label, by: state.by, reason: state.reason }] : [];
  });
  const blocked: BlockedUnit[] = [...units.values()].flatMap((unit) => {
    if (left.has(unit.key)) return [];
    const open = sortNeeds(openOf(unit));
    return open.length > 0 ? [{ key: unit.key, label: unit.label, open }] : [];
  });
  const broken: BrokenReference[] = review.mappings
    .filter(({ state }) => state === "broken")
    .map((mapping) => ({ key: mapping.key, idKind: mapping.idKind, sourceId: mapping.sourceId, name: mapping.name, reason: mapping.reason ?? "", uses: mapping.uses.map(({ label }) => label) }));

  // The checks.
  const checks: CheckResult[] = [];
  const nameFindings: Finding[] = [];
  const nameFault = schemeNameFault(schemeName);
  if (nameFault !== undefined) nameFindings.push({ target: "name", message: nameFault });
  checks.push({
    id: "import:scheme-name",
    level: "fail",
    title: "The new scheme has a name that SchemeServe accepts",
    source: "SchemesApi/Models/Schemes/Scheme.cs:62-63, [Required][MaxLength(64)]",
    state: nameFindings.length > 0 ? "failed" : "passed",
    findings: nameFindings,
  });
  const openMappings = new Map<string, { need: NeededId; units: string[] }>();
  for (const unit of blocked) {
    for (const need of unit.open) {
      const entry = openMappings.get(need.key) ?? { need, units: [] };
      entry.units.push(unit.label);
      openMappings.set(need.key, entry);
    }
  }
  // Two items can share a name, such as one template of each insurer. Each such label also shows its id.
  const labelCounts = new Map<string, number>();
  for (const { need } of openMappings.values()) labelCounts.set(needLabel(need), (labelCounts.get(needLabel(need)) ?? 0) + 1);
  const shownLabel = (need: NeededId): string =>
    (labelCounts.get(needLabel(need)) ?? 0) > 1 && need.sourceId !== null ? `${needLabel(need)}, id ${String(need.sourceId)}` : needLabel(need);
  const mappingFindings: Finding[] = [...openMappings.values()].map(({ need, units: labels }) => ({
    target: need.key,
    message: `${shownLabel(need)}: ${need.reason ?? "not resolved."} Blocks ${plural(labels.length, "unit", "units")}: ${labels.slice(0, 10).join(", ")}${labels.length > 10 ? `, and ${labels.length - 10} more` : ""}.`,
  }));
  checks.push({
    id: "import:mappings",
    level: "fail",
    title: "Every id that a kept unit needs has a mapping",
    source: "Plan slice 7, Id switching, rule 2: an id with no mapping blocks the units that need it",
    state: mappingFindings.length > 0 ? "failed" : "passed",
    findings: mappingFindings,
  });
  const emptyFindings: Finding[] = review.mappings
    .filter((mapping) => mapping.state === "create" && mapping.create?.kind === "empty-lookup" && !mapping.create.manual)
    .map((mapping) => ({
      target: mapping.key,
      message: `Lookup ${mapping.name} is created empty. ${mapping.uses.length > 0 ? `Used by ${mapping.uses.map(({ label }) => label).join(", ")}.` : "No unit of the bundle uses it."} An In_File or Not_In_File test against an empty lookup gives a different result, with no error.`,
    }));
  checks.push({
    id: "import:empty-lookups",
    level: "warn",
    title: "Lookups created empty",
    source: "Nic, 2026-11-29: mark each empty create and name each rule and question that uses it",
    state: emptyFindings.length > 0 ? "failed" : "passed",
    findings: emptyFindings,
  });
  // Slice 19 Task 28: the lookups that this plan creates empty for their size.
  const largeLookups = review.mappings
    .filter(({ key, create }) => create?.kind === "empty-lookup" && create.manual && units.has(`empty-lookup:${key}`) && !left.has(`empty-lookup:${key}`) && !inMap(key))
    .map(largeLookupOf);
  checks.push({
    id: "import:large-lookups",
    level: "warn",
    title: "Lookups that you upload after the import",
    source: "Nic, 2026-12-31: the import drops what is too large, runs the rest, and names the files to upload manually",
    state: largeLookups.length > 0 ? "failed" : "passed",
    findings: largeLookups.map((lookup) => ({ target: lookup.key, message: LARGE_LOOKUP_TEXT.finding(lookup) })),
  });
  checks.push({
    id: "import:broken-on-source",
    level: "warn",
    title: "References broken on the source too",
    source: "Nic, 2026-11-30: a reference broken on the source moves as it is and does not block. A broken lookup id never moves",
    state: broken.length > 0 ? "failed" : "passed",
    findings: broken.map((item) => ({
      target: item.key,
      message: `${item.idKind === "lookup" ? "Lookup" : item.idKind === "endorsement" ? "Endorsement" : "Template"} ${item.name || String(item.sourceId)}${item.uses.length > 0 ? `, used by ${item.uses.join(", ")}` : ""}. ${item.idKind === "lookup" ? "Each unit that needs it is left out, because a source id is never sent." : "It moves as the source text and does not block."}`,
    })),
  });
  // A kept rule that tests a question of a left-out page goes with a warning, as the export keeps a rule with the
  // missing-question signal by default (manager's decision, 2026-11-30).
  const keptQuestions = new Set<string>();
  const leftQuestions = new Map<string, string>();
  for (const record of records) {
    if (record.unit.kind !== "page") continue;
    const unit = units.get(planUnitKey(record.unit));
    if (!unit) continue;
    if (existing && left.get(unit.key)?.by === "target") continue;
    for (const name of pageQuestions(record.body)) {
      if (left.has(unit.key)) leftQuestions.set(name, unit.label.replace(/^Page /, ""));
      else keptQuestions.add(name);
    }
  }
  const questionFindings: Finding[] = [];
  // In existing mode the pages of the bundle are left out, and the rules test the published set of the target.
  // Slice 10 Task 18: an added page that is left out for another reason than the target counts too. A name of the
  // target set does not count.
  const targetNames = new Set(existing ? (withAdded(targetScheme?.published ?? null) ?? []) : []);
  const targetOwnNames = new Set(existing ? (targetScheme?.published ?? []) : []);
  for (const record of existing && !addPlan ? [] : records) {
    if (record.unit.kind !== "rule") continue;
    const key = planUnitKey(record.unit);
    if (left.has(key)) continue;
    for (const name of testedQuestionNames(record.body)) {
      const page = leftQuestions.get(name);
      if (page !== undefined && !keptQuestions.has(name) && !targetNames.has(name)) {
        questionFindings.push({ target: key, message: `${units.get(key)?.label ?? "A rule"} tests question ${name} on page ${page}, which is left out. After import the rule tests a question that does not exist.` });
      } else if (existing && addPlan && page !== undefined && !keptQuestions.has(name) && targetOwnNames.has(name)) {
        // Slice 10 Task 18, review O5: the target has its own question of that name, so the rule silently tests it.
        questionFindings.push({ target: key, message: ADD_PAGES_TEXT.otherQuestion(units.get(key)?.label ?? "A rule", name, page, existing.schemeId) });
      }
    }
  }
  checks.push({
    id: "import:left-out-questions",
    level: "warn",
    title: "Rules that test a question on a left-out page",
    source: "Manager's decision of 2026-11-30, as the export keeps a rule with the missing-question signal (historic.ts)",
    state: questionFindings.length > 0 ? "failed" : "passed",
    findings: questionFindings,
  });
  checks.push({
    id: "import:not-loaded",
    level: "warn",
    title: "Batch files not loaded",
    source: "Task 12, review R1: a load of some batch files names each batch file that is neither loaded nor done",
    state: notLoaded.length > 0 ? "failed" : "passed",
    findings: notLoaded.map((file) => ({ target: file, message: PLAN_TEXT.notLoadedOne(file) })),
  });
  const documentsOfRule = new Map(records.filter(({ unit }) => unit.kind === "rule").map((record) => [planUnitKey(record.unit), namedByRule(record).templates.map((name) => TEMPLATE_TEXT.leftOutRule(name, isObject(record.body) ? textOf(record.body.caseRecordStatus) : undefined))]));
  checks.push({
    id: "import:left-out",
    level: "warn",
    title: "Units left out of the import",
    source: "Nic, 2026-11-30: the proposal lists each unit left out, with the reason",
    state: leftOut.length > 0 ? "failed" : "passed",
    findings: leftOut.map((item) => ({ target: item.key, message: [`${item.label}: ${item.reason}`, ...(documentsOfRule.get(item.key) ?? [])].join(" ") })),
  });
  // A rule finds its document by the name, and a file prints a question by its name. SchemeServe gives no error for a wrong one, so each has
  // a warning here, which the person sees with the step closed.
  if (existing?.read && targetScheme) {
    const kept = records.filter(({ unit }) => unit.kind === "template" && !left.has(planUnitKey(unit)));
    const nameOf = ({ unit, body }: BundleRecord) => (isObject(body) ? textOf(body.name) : undefined) ?? String(unit.sourceId);
    const plain = (name: string | null) => (name ?? "").trim().toLowerCase();
    const sameName = kept.filter((record) => {
      const { insurerId } = isObject(record.body) ? record.body : {};
      const insurer = typeof insurerId === "number" && insurerId > 0 ? insurerTarget(mappingKey("insurer", insurerId)) : 0;
      // An earlier run of this import can have made the template.
      const own = inMap(mappingKey("template", record.unit.sourceId))?.targetId;
      return targetScheme.templates.some((target) => target.id !== own && plain(target.name) === plain(nameOf(record)) && (insurer === 0 || target.insurerId === 0 || target.insurerId === insurer));
    });
    checks.push({
      id: "import:same-template",
      level: "warn",
      title: "Documents with the name of a document of the scheme",
      source: "A rule names its document by DocumentName (docs/specs/idea/build-documents-from-specification.md)",
      state: sameName.length > 0 ? "failed" : "passed",
      findings: sameName.map((record) => ({ target: planUnitKey(record.unit), message: TEMPLATE_TEXT.sameName(nameOf(record), existing.schemeId) })),
    });
    const renamed = kept.map((record) => ({ record, names: renamedInTemplate(record, addPlan?.renames ?? {}) })).filter(({ names }) => names.length > 0);
    checks.push({
      id: "import:renamed-in-template",
      level: "warn",
      title: "Documents that print a question with another name",
      source: "Import does not change the names in the file of a template (docs/specs/idea/build-documents-from-specification.md)",
      state: renamed.length > 0 ? "failed" : "passed",
      findings: renamed.map(({ record, names }) => ({ target: planUnitKey(record.unit), message: TEMPLATE_TEXT.renamed(nameOf(record), names) })),
    });
  }

  // Slice 10 Task 5: the question names of the kept rules in existing mode. Each warning names the question or the
  // parameter. It does not block.
  const questions = existing?.read && targetScheme
    ? questionReview({
        rules: [...ruleBodies].filter(([key]) => units.has(key) && !left.has(key)).map(([key, body]) => ({ key, label: units.get(key)?.label ?? key, body })),
        published: withAdded(targetScheme.published),
        saved: withAdded(targetScheme.saved),
        targets: questionTargets,
        earlier: earlierQuestions,
      })
    : undefined;
  if (questions) {
    // The exact change of each mapped name, on the rules step of each kept rule that tests it, for the Confirm view.
    for (const step of steps) {
      if (step.kind !== "rules") continue;
      const renamed = questions.rows.flatMap(({ name, target, rules }) => {
        const inStep = rules.filter(({ key }) => units.get(key)?.steps.includes(step.n - 1));
        return target !== undefined && inStep.length > 0 ? [QUESTION_MAP_TEXT.renamed(name, target, inStep.map(({ label }) => label))] : [];
      });
      if (renamed.length > 0) step.notes = [...(step.notes ?? []), ...renamed];
    }
    checks.push({
      id: "import:question-sets",
      level: "warn",
      title: "Tested questions in only one of the saved and published sets",
      source: "Slice 10 spec, Part A, Question names, point 1 (Nic, 2026-12-03): the check uses the published set, and the panel warns when the saved set differs",
      state: questions.differences.length > 0 ? "failed" : "passed",
      findings: questions.differences.map((item) => ({ target: `question:${item.name}`, message: QUESTION_MAP_TEXT.setDiffers(item.name, item.in, item.rules) })),
    });
    checks.push({
      id: "import:question-text",
      level: "warn",
      title: "Mapped question names in other text parameters",
      source: "Slice 10 spec, Part A, Question names, point 5: a mapped source name in another text parameter gets a warning that names the parameter",
      state: questions.otherText.length > 0 ? "failed" : "passed",
      findings: questions.otherText.map((item) => ({ target: item.key, message: QUESTION_MAP_TEXT.otherText(item.label, item.parameter, item.name) })),
    });
  }

  // Slice 12 Task 5: the kept ratings (rating-plan.ts). An item that a kept unit of this plan creates gets its target id
  // only at run time.
  const ratingRecords = records.filter(({ unit }) => unit.kind === "rating");
  const createdBy = (idKind: IdKind, sourceId: SourceId): ReviewedMapping | undefined => {
    const mapping = byKey.get(mappingKey(idKind, sourceId));
    const creator = mapping ? creatorOf(mapping) : undefined;
    return creator !== undefined && units.has(creator) ? mapping : undefined;
  };
  const bundleNames = ratingRecords.length > 0 ? bundleRatingNames(records, knownTarget) : undefined;
  const targets = ratingTargets(
    existing
      ? { existing: existing.read ? withAddedRatingNames(targetScheme, addPlan?.addedRatingNames) : undefined }
      : later
        ? { later: schemeInsurers, ratings: schemeRatings }
        : { insurers: targetIds, ...(createdScheme(manifest, ownMap) ? { inScheme: { ratings: schemeRatings } } : {}) },
  );
  const isUnrated = hasNoLiveRating(targets.targetRatings);
  const ratings =
    ratingRecords.length > 0
      ? planRatings({
          records: ratingRecords.filter((record) => !left.has(planUnitKey(record.unit))).map((record) => ({ key: planUnitKey(record.unit), label: unitLabel(record, isBuilt), record })),
          entries: manifest.ratings ?? [],
          resolve: knownTarget,
          pending: (idKind, sourceId) => {
            const mapping = createdBy(idKind, sourceId);
            return mapping ? mappingLabel(mapping) : undefined;
          },
          // In an existing scheme, an insurer that the import creates never joins the scheme (R12).
          refused: (idKind, sourceId) => {
            const mapping = existing && idKind === "insurer" ? createdBy(idKind, sourceId) : undefined;
            return mapping ? RATING_PLAN_TEXT.newInsurer(mapping.name || String(mapping.sourceId)) : undefined;
          },
          ...targets,
          postsOver: (choice) => edits.postRatings?.includes(choice) ?? false,
          // Slice 12 Task 10b: a name warning names the set of the existing target scheme.
          ...(existing ? { namesSet: RATING_IMPORT_TEXT.savedSet(existing.schemeId) } : {}),
          ...(ownMap ? { postedId: (sourceId: SourceId) => postedRatingOf(ownMap, sourceId), postedFor: (ratingId: number) => postedSourceOf(ownMap, ratingId) } : {}),
          questionNames: questionTargets,
          // Slice 12 Task 10: the post rule does not count a rating that the person left out.
          leftOut: (sourceId) => left.has(planUnitKey({ kind: "rating", sourceId })),
          // Slice 12 Task 10d: the person's Keep of the historic tables, and the person's strip of an IndexLevel table.
          kept: (ratingKey) => edits.keptRatings?.includes(ratingKey) ?? false,
          asFile: (ratingKey) => edits.fileRatings?.includes(ratingKey) ?? false,
          indexStrips: (ratingKey, table) => edits.indexStrips?.includes(indexStripKey(ratingKey, table)) ?? false,
          // Review item 2a: with no target names, the strip of the proposal uses the names of the bundle's set.
          ...(bundleNames === undefined ? {} : { stripNames: bundleNames }),
          // Slice 12 Task 10h: the warning of a risk group id with no slot.
          sourceRiskGroupIds: bundleRiskGroupIds(manifest, records),
        })
      : undefined;
  // Slice 12 Task 6: a rating whose target group Assist could not read gets a warning on the ratings step. It does not
  // block the plan, because the plan makes no rating write (plan, Task 6).
  if (ratings) {
    const unread = ratings.flatMap((rating) => (rating.target.state === "unread" ? [{ target: rating.key, message: RATING_PLAN_TEXT.unreadNote(rating.target.reason) }] : []));
    const step = steps.find(({ kind }) => kind === "ratings");
    const publishes = steps.some(({ kind, included }) => kind === "publish" && included);
    const isUnpriced = publishes && step?.included === true && ratings.every(({ post }) => !post.post) && isUnrated;
    // Only a built bundle: a scheme of SchemeServe can have an insurer with no rating on purpose.
    const rated = new Set(ratings.flatMap(({ insurer }) => ("id" in insurer ? [insurer.id] : [])));
    const unrated = manifest.origin && !later && !existing ? insurers.flatMap(({ name, target }) => (target && !rated.has(target.id) ? [name] : [])) : [];
    const notes = [...new Set(unread.map(({ message }) => message)), ...(isUnpriced ? [NO_RATING_TEXT] : []), ...(unrated.length > 0 ? [PLAN_TEXT.noInsurerRating(unrated)] : [])];
    if (step && notes.length > 0) step.notes = [...(step.notes ?? []), ...notes];
    checks.push({
      id: "import:target-ratings",
      level: "warn",
      title: "The live ratings of the target",
      source: "Slice 12 spec, Part A, Import plan, step 7: a post deletes the newest live rating of the same scheme, insurer, and risk group (Core fact 4)",
      state: unread.length > 0 ? "failed" : "passed",
      findings: unread,
    });
  }

  const issues: Issue[] = [];
  if (map && !mapOfBundle) issues.push({ id: "import:other-map", title: "Import map of another bundle", reason: PLAN_TEXT.otherMap, blocking: true });
  if (schemeEntry && schemeNotCreated) issues.push({ id: "import:map-scheme", title: "The scheme of the import map", reason: PLAN_TEXT.mapScheme(schemeEntry.targetId), blocking: true });
  if (mode.issue) issues.push(mode.issue);
  // Slice 10 Task 11: a template pick that the import map of an earlier run records with another target.
  issues.push(...pickConflicts(ownMap, review.mappings));
  const missingBatches = earlierBatchProblems(manifest, loadedBatches, ownMap).flatMap((problem) => (problem.kind === "earlier-batch-missing" ? [problem] : []));
  if (missingBatches.length > 0) issues.push({ id: "import:earlier-batches", title: "An earlier batch is missing", reason: PLAN_TEXT.earlierBatches(missingBatches), blocking: true });
  if (notLoaded.length > 0 && edits.onlyLoaded !== true) issues.push({ id: "import:not-loaded", title: "Batch files not loaded", reason: PLAN_TEXT.notLoaded(notLoaded), blocking: true });
  if (later && !schemeInsurers && !existing) issues.push({ id: "import:scheme-insurers", title: "The insurers of the scheme", reason: PLAN_TEXT.schemeInsurers(later.targetId), blocking: true });
  if (!settingsReadable && scheme.settings.length > 0 && steps.some(({ included, kind }) => included && kind === "scheme")) {
    issues.push({ id: "import:settings-access", title: "Scheme settings need an AdmSuperUser", reason: PLAN_TEXT.settingsAccess, blocking: true });
  }
  if (ruleMatch && ruleMatch.unverified.length > 0) issues.push({ id: "import:rule-reread", title: "The target rules of the rule match", reason: RULE_MATCH_TEXT.reread(ruleMatch.unverified.length), blocking: true });
  const badPriorities = (ruleMatch?.rows ?? []).filter((row) => row.choice === "add" && !row.priorityValid && !left.has(row.key)).map(({ label }) => label);
  if (badPriorities.length > 0) issues.push({ id: "import:rule-priority", title: "The priority of an added rule", reason: RULE_MATCH_TEXT.badPriority(badPriorities), blocking: true });
  // Slice 10 Task 18: in existing mode, a Publish of the pages that an earlier run saved is something to do.
  if (!steps.some(({ included, kind }) => included && (kind !== "publish" || existing !== undefined))) issues.push({ id: "import:nothing", title: "Nothing to import", reason: PLAN_TEXT.nothing, blocking: true });
  const ready = issues.length === 0 && checks.every(({ level, state }) => level !== "fail" || state === "passed");
  return {
    bundleId: manifest.bundleId,
    environment,
    schemeName,
    ...(primaryCategory ? { primaryCategory } : {}),
    scheme,
    insurers,
    removedInsurers,
    ...(templateInsurers.length > 0 ? { templateInsurers } : {}),
    steps,
    leftOut,
    blocked,
    broken,
    checks,
    issues,
    ready,
    ...(later ? { later: { schemeId: later.targetId, schemeName: later.name, ...(schemeInsurers ? { insurers: [...schemeInsurers] } : {}), ...(existing ? { existing: true as const } : {}) } } : {}),
    notLoaded,
    unitSteps: unitStepsOf(units),
    ...(largeLookups.length > 0 ? { largeLookups } : {}),
    templateTypes,
    templateIds: templateIds.map(({ result }) => result),
    ...(questions ? { questions: { rows: questions.rows, map: questionTargets, cleared: clearedQuestionNames(edits.questionNames) } } : {}),
    ...(endorsementMatches.length > 0 ? { endorsementMatches: endorsementMatches.filter(({ key }) => !left.has(key)) } : {}),
    ...(ratings ? { ratings } : {}),
    ...(ratings && isUnrated ? { isUnrated: true as const } : {}),
    ...(addPlan && existing ? { addedPages: addedPagesOf(addPlan, existing.schemeId, targetScheme?.sets?.saved, pageRecords, (key) => !left.has(key), units) } : {}),
    ...(ruleMatch ? { ruleMatch: { rows: ruleMatch.rows, unverified: ruleMatch.unverified, targetRuleIds: ruleMatch.targetRuleIds, priorities: ruleMatch.priorities, setByYou: ruleMatch.setByYou } } : {}),
  };
}

// Slice 10 Task 18: the added pages of the plan, for the step and the panel.
function addedPagesOf(
  addPlan: ReturnType<typeof planAddedPages>,
  schemeId: number,
  basis: unknown,
  pageRecords: readonly BundleRecord[],
  kept: (key: string) => boolean,
  units: ReadonlyMap<string, PlanUnit>,
): AddedPages {
  const page = (key: string): AddedPage[] => {
    const record = pageRecords.find((item) => planUnitKey(item.unit) === key);
    return record ? [{ key, sourceId: record.unit.sourceId, label: (units.get(key)?.label ?? "").replace(/^Page /, "") }] : [];
  };
  return {
    schemeId,
    basis,
    pages: addPlan.newPages.filter((key) => kept(key) && units.has(key)).flatMap(page),
    pending: addPlan.pending.flatMap(page),
    stale: addPlan.stale.filter((key) => kept(key) && units.has(key)).flatMap(page).map(({ sourceId }) => sourceId),
    clashes: addPlan.clashes,
    renames: addPlan.renames,
    renameTargets: addPlan.renameTargets,
    triggers: addPlan.triggers,
  };
}

// The target scheme with the rating names of the added pages, which the save adds to the saved set (slice 10 Task 18).
function withAddedRatingNames(scheme: TargetScheme | undefined, names: readonly string[] | undefined): TargetScheme | undefined {
  if (!scheme || !names || names.length === 0) return scheme;
  return { ...scheme, ratingNames: [...(scheme.ratingNames ?? []), ...names] };
}

// The values of the endorsement update step, by "<identifier>: <target title>".
function updateValues(matches: readonly EndorsementMatch[]): { before: RecordValues; after: RecordValues } {
  const before: RecordValues = {};
  const after: RecordValues = {};
  for (const match of matches) {
    const label = endorsementLabel(match.identifier, match.target.title);
    before[label] = Object.fromEntries(match.changes.map(({ field, before: value }) => [field, value]));
    after[label] = Object.fromEntries(match.changes.map(({ field, after: value }) => [field, value]));
  }
  return { before, after };
}

// The steps (by n) that hold each unit. A held lookup that the person creates empty has no step of its own: the
// empty-lookups step holds it (review O1 of Task 12).
function unitStepsOf(units: ReadonlyMap<string, PlanUnit>): Record<string, number[]> {
  const result: Record<string, number[]> = {};
  for (const unit of units.values()) {
    const empty = unit.steps.length === 0 && unit.own ? units.get(`empty-lookup:${unit.own}`) : undefined;
    result[unit.key] = (empty ? empty.steps : unit.steps).map((index) => index + 1);
  }
  return result;
}

// True when the bundle holds the fields or the settings of the source scheme. A bundle of an older export has neither.
function hasSchemeRecord(manifest: Manifest): boolean {
  return manifest.scheme.fields !== undefined || manifest.scheme.settings !== undefined;
}

// The fields that the scheme create sends. The hand-over step of a build shows the same values (reference-settings.ts).
// shared is true when the bundle has a shared scheme.
export function createdSchemeFields(fields: readonly SchemeField[]): { fields: SchemeField[]; shared: boolean } {
  const kept: SchemeField[] = [];
  let shared = false;
  for (const { name, value } of fields) {
    if (!isSchemeField(name, value) || kept.some((field) => field.name === name)) continue;
    // Nic, 2026-11-30: a copy is created as not shared. A shared scheme shows in the shared list of every account
    // (SchemesApi/DAL/SchemesDb.cs:179); another account can use it only after an approved sharing request
    // (SchemesDb.cs:221-246, SchemesController.cs:65-71, :126-150).
    const isShared = name === "isSharedScheme" && value === true;
    if (isShared) shared = true;
    kept.push({ name, value: isShared ? false : value });
  }
  return { fields: kept, shared };
}

// The fields and settings that the scheme create sends, and the notes of the scheme step (Task 10a). checkBundle has
// checked the bundle. Each item goes through isSchemeField or isSchemeSetting again, so that no field outside
// SCHEME_FIELDS, and no setting that the export may not hold, can reach the create. A second value of a field or a
// key is not kept. The note of each left-out item gives the fixed text of its code, never text from the bundle.
function planScheme(manifest: Manifest, secondaryCategory: TargetItem | undefined, environment: EnvironmentName, settingsReadable: boolean, withoutSettings: boolean): PlanScheme {
  const { settings = [], leftOut = [] } = manifest.scheme;
  const { fields: keptFields, shared } = createdSchemeFields(manifest.scheme.fields ?? []);
  // Slice 10 Task 3: "without its settings" leaves out each setting, with the reason code.
  const leftOutSettings = withoutSettings ? leaveOutSettings(keptSchemeSettings(settings)) : [];
  const keptSettings = withoutSettings ? [] : keptSchemeSettings(settings);
  const notes = hasSchemeRecord(manifest)
    ? [
        PLAN_TEXT.schemeCounts(keptFields.length, keptSettings.length),
        ...leftOut.map(({ item, name, code }) => `${item === "field" ? "Field" : "Setting"} ${name} left out: ${SCHEME_LEFT_OUT_TEXT[code]}`),
        ...leftOutSettings.map(leftOutSettingNote),
      ]
    : [PLAN_TEXT.noSchemeSettings];
  if (!settingsReadable && keptSettings.length > 0) notes.push(PLAN_TEXT.settingsAccess);
  return { fields: keptFields, settings: keptSettings, ...(leftOutSettings.length > 0 ? { leftOutSettings } : {}), ...(secondaryCategory ? { secondaryCategory } : {}), notes, ...(shared ? { shared: PLAN_TEXT.shared(environment) } : {}) };
}

function needLabel(need: NeededId): string {
  const kind = need.idKind.replace("-", " ");
  return `${kind.charAt(0).toUpperCase()}${kind.slice(1)} ${need.name !== "" ? need.name : String(need.sourceId)}`;
}

// True when a held endorsement fits the insurer of the rule that names it: the rule is under any insurer, the
// endorsement is under any insurer, or both have the same insurer. An endorsement that the bundle does not hold fits a
// rule under any insurer only.
function fitsInsurer(insurers: ReadonlyMap<string, unknown>, mapping: ReviewedMapping, ruleInsurer: unknown): boolean {
  if (ruleInsurer === 0) return true;
  if (!insurers.has(mapping.key)) return false;
  const insurer = insurers.get(mapping.key);
  return insurer === 0 || insurer === undefined || insurer === null || insurer === ruleInsurer;
}

// The name of the risk group that holds a slot path such as "riskGroups.0.defaultInsurer", from the record body.
function riskGroupOf(body: unknown, path: string): { riskGroup?: string } {
  const match = /^riskGroups\.(\d+)\./.exec(path);
  if (!match || !isObject(body) || !Array.isArray(body.riskGroups)) return {};
  const group: unknown = body.riskGroups[Number(match[1])];
  const name = isObject(group) ? textOf(group.name) : undefined;
  return name === undefined ? {} : { riskGroup: name };
}

// The names of the questions of a page body, at any depth of its "questions" lists.
function pageQuestions(body: unknown, into: string[] = []): string[] {
  if (Array.isArray(body)) for (const item of body) pageQuestions(item, into);
  else if (isObject(body)) {
    for (const [key, value] of Object.entries(body)) {
      if (key === "questions" && Array.isArray(value)) {
        // Core names a question by formName (QSA/Models/QuestionSets/Question.cs:107-108). Slice 10 Task 18: the older
        // fixtures use name, so both count.
        for (const question of value) {
          if (!isObject(question)) continue;
          const name = typeof question.formName === "string" ? question.formName : question.name;
          if (typeof name === "string") into.push(name);
        }
      }
      if (typeof value === "object" && value !== null) pageQuestions(value, into);
    }
  }
  return into;
}

export type ImportProposalInput = { manifest: Manifest; accountId: number | string; sources: Source[]; notRead: string[] };

export const IMPORT_OPERATION: Readonly<Record<ImportStepKind, Step["operation"]>> = {
  insurers: "create",
  scheme: "create",
  "empty-lookups": "create",
  lookups: "create",
  endorsements: "create",
  "endorsement-updates": "update",
  templates: "create",
  "question-set": "question-set.save",
  publish: "question-set.publish",
  rules: "create",
  ratings: "create",
};

// The plan as a proposal of the loop. Each step names its count in its target and its dependencies. No step runs in
// this task.
export function importProposal(plan: ImportPlan, { manifest, accountId, sources, notRead }: ImportProposalInput): Proposal {
  const destination: Destination = { environment: plan.environment, base: ENVIRONMENTS[plan.environment].base, accountId: String(accountId) };
  const steps: Step[] = plan.steps.map((step) => ({
    n: step.n,
    operation: IMPORT_OPERATION[step.kind],
    target: step.title,
    destination,
    before: step.before ?? null,
    after: step.after,
    checks: [{ name: "Every id that the step needs has a mapping", passed: step.open.length === 0 }],
    included: step.included,
    ...(step.dependsOn.length > 0 ? { dependsOn: step.dependsOn } : {}),
    ...(step.leftOut ? { comment: step.leftOut.reason } : {}),
  }));
  return {
    id: `import:${manifest.bundleId}`,
    title: `Import ${plan.schemeName || sourceSchemeName(manifest)}`,
    environment: plan.environment,
    accountId: String(accountId),
    context: { sources, notRead },
    action: {
      method: { kind: "code" },
      coverage: plan.steps.map((step) => ({ unit: `Step ${step.n}: ${step.title}`, covered: step.included, ...(step.leftOut ? { reason: step.leftOut.reason } : {}) })),
      evidence: [],
      questions: [],
      issues: plan.issues,
      checks: plan.checks,
    },
    change: { steps },
    result: null,
  };
}
