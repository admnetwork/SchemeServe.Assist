import type { ApiClient } from "../../client/api";
import { isDigitsName, startsWithBracket } from "../../domain/bundle/scheme-name";
import { createDataLookup, createDataLookupFromFile, findDataLookups, LOOKUP_POST_MAX_BYTES, LOOKUP_UPLOAD_TIMEOUT_MS, lookupBodyBytes, NOT_FINISHED_MESSAGE, readDataLookupSummary, type DataLookupCreateBody } from "../../client/data-lookups";
import { createInsurer, getInsurer, listAccountInsurers, type InsurerCreateBody } from "../../client/insurers";
import { uploadFile, uploadFileName, type UploadIds } from "../../client/documents";
import {
  attachTemplateFile,
  createDocumentTemplate,
  getDocumentTemplates,
  getEndorsement,
  getEndorsementRecords,
  getTemplateRecord,
  createEndorsement,
  type EndorsementCreateBody,
  type TemplateCreateBody,
  type TemplateRecord,
  type TemplateUploadIds,
} from "../../client/library";
import { publishQuestionSet, saveQuestionSet } from "../../client/question-sets";
import { listSchemeRiskGroups } from "../../client/risk-groups";
import { createRule, getRule, getRules, type RuleCreateBody } from "../../client/rules";
import { createScheme, findSchemes, getQuestionSet, getScheme, type SchemeCreateBody } from "../../client/schemes";
import type { CreateResult, SaveIssue } from "../../client/write-issues";
import { joinLookupParts } from "../../domain/bundle/batch";
import { IMPORT_OPERATION, PLAN_TEXT, planUnitKey, type ImportPlan, type ImportStep } from "../../domain/bundle/import-plan";
import { isSchemeField, isSchemeSetting } from "../../domain/bundle/scheme-record";
import { isFirstPremium, ratingRoute } from "../../domain/bundle/rating-plan";
import { TARGET_TEXT, withExistingTarget } from "../../domain/bundle/target-scheme";
import { runEndorsementUpdates } from "./endorsement-update-step";
import { runAddPages, runAddPagesPublish, type AddPagesRun } from "./add-pages-step";
import { withoutStalePages, withSavedPageRenames } from "../../domain/bundle/add-pages";
import { TEMPLATE_FIELDS, templateFileOf } from "../../domain/bundle/templates";
import { fileTypeChange, TEMPLATE_TYPE_TEXT, withFileType } from "../../domain/bundle/template-type";
import { bundleRiskGroupIds, mapTemplateFile, templateIdNotes } from "../../domain/bundle/template-ids";
import type { DocumentTemplateItem } from "../../domain/rules/library";
import { addDoneBatch, addEntry, addPostedRating, entryOf, postedRatingOf, postedSourceOf, replacePostedRating, withTotal, type ImportMap, type ImportMapEntry } from "../../domain/bundle/import-map";
import { mappingKey, type MappingReview, type ReviewedMapping, type TargetItem } from "../../domain/bundle/mapping";
import { checkSet, FIRST_SAVE_TEXT, firstSaveOf, holdsRiskGroupText, questionSetSaveBody, sourceIdsLeft, type SaveBody, type SetBlock } from "../../domain/bundle/import-set";
import { refusesAnyInsurer, ruleShape, sameRule } from "../../domain/bundle/import-rules";
import { rewriteQuestionNames } from "../../domain/bundle/question-map";
import { withSavedQuestionNames } from "../../domain/bundle/question-name-choices";
import { templateInsurerKeys } from "../../domain/bundle/template-insurers";
import { sourceSchemeId } from "../../domain/bundle/origin";
import { mapResolver, remapRecord, type RemapBlock } from "../../domain/bundle/remap";
import { pickEntries, pickResolver, staleTemplateKeys } from "../../domain/bundle/template-pick";
import type { BundleRecord, IdKind, Manifest, SourceId, UnitKind } from "../../domain/bundle/types";
import type { QuestionSet } from "../../domain/question-set/types";
import { checkWriteBody, sourceIdIndex, type SourceIdIndex, type WriteRefusal } from "../../domain/bundle/write-check";
import { leftOutSettingNote } from "../../domain/bundle/settings-access";
import type { ReadBackRow, StepState } from "../../domain/proposal";
import type { StepFn, StepOutcome } from "../useConfirm";
import { failureText, notSent } from "../step-failure";
import { RATING_FILES_TEXT, ratingFilesOf, ratingsAtRun, settleRatingFiles, type RatingFiles, type RatingFilesInput, type RatingResults } from "./rating-files-step";
import { FIXED_PREMIUM_TEXT, fixedPremiums, lostPremiums } from "./fixed-premium-check";
import { RATING_POST_TEXT, runRatingPosts } from "./rating-post-step";

// The import steps for insurers, the scheme, lookups, and endorsements, slice 7 Task 10, and for templates, Task 14.
// Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Tasks 10 and 14, "Id switching, for every task", and
// Task 9's facts. Spec: Nic's answers of 2026-11-29 and 2026-11-30.
//
// The person's Confirm runs the steps of the proposal in order, through runSteps (useConfirm.ts). importRuns gives one
// StepFn for each step of the plan. The question set, Publish, and the rules come in a later task (Task 11): their
// functions write nothing.
//
// The rules of each step:
// - Each target id comes from the import map. Before step 1, the matched insurers and lookups of the mapping review join
//   the map. Each create adds its new id to the map at once, before the next write, and the map is saved each time.
// - An item that the map has already is not created again. A read confirms that it is still on the target. If it is
//   not, the step stops and names the item as missing. The person can create that one item again behind its own
//   Confirm (Nic, 2026-11-30): a run with `only`, which goes through every check of a create.
// - Before each create of an insurer, a lookup, or the scheme, Assist reads the target by name. An item of that name
//   that is not in the map, and not in the lists that the mapping review read, can be a copy that an earlier run left
//   after an unknown outcome. The step then stops (review R1). For an endorsement, Assist reads the endorsements of the
//   new scheme once at the start of the step, and stops on an endorsement of the same identifier and insurer that the
//   map does not have (review O1).
// - checkWriteBody checks each body before it goes (rule 4). A refusal stops the step, and the body is not sent.
// - Each create reads back its record and compares it with the bundle. The before and after values come from the
//   bundle and the record, never from model text.
// - A write is never sent again. A failure stops the step. runSteps then runs no step that depends on it.
// - After a failed create that may have been sent, Assist reads by name again (by identifier for an endorsement),
//   because the create may have left the item on the target (Task 9's facts). An item that it finds joins the map.
// - Every create of the run waits writeGapMs from the last create of the run (review O4).
// - A template (Task 14) goes in three writes: the upload of its file (POST /fileuploads/upload), the create of the
//   template, and the attach of the upload (POST /documenttemplates/{id}:uploaddocument). Assist checks the type and the
//   file extension before any write, and uploads first, so that a refused or too large file leaves no template. The
//   read-back compares the settings, and checks that Core gives a file link, which proves that the file is in storage
//   (DocumentTemplatesApi/DAL/DocumentTemplateData.cs:81-85). Assist does not fetch the link. A template of the map
//   that has no file gets the upload and the attach again on the next run, never a second template.
// - A lookup in parts is joined in the browser and sent in one create (Nic, 2026-11-30: Core has no route that adds
//   rows). Above 250,000 rows Core's read after the create gives 400, so Assist finds the lookup by name. The row count
//   comes from one paged read: Core counts every row of the table for any page (DataLookupsApi/DAL/DataLookupDb.cs:164-176).
// - Slice 10 Task 10: a lookup whose create body is over LOOKUP_POST_MAX_BYTES goes as a file. Assist uploads the body
//   (POST /fileuploads/upload), then sends POST /datalookups/fromfile with the two ids of the upload. Only the
//   not-finished 400 of fromfile gets a new send, after a wait (createDataLookupFromFile). The read-back compares the
//   row count with the bundle, because Core drops a row with fewer items than columns and gives no error
//   (DataLookupsApi/DAL/DataLookupDb.cs:352-361).
// - Task 12: the map records each loaded batch that the run completed, by its file name and the hash of its manifest
//   entry (doneBatchWatch). A later session skips such a batch.

export const STEP_TEXT = {
  laterTask: "This step comes in a later task. Assist did not run it.",
  refused: (label: string, refusals: readonly WriteRefusal[]) =>
    `Assist did not send ${label}. Its body holds a source id that the import map does not map: ${refusals
      .map(({ idKind, value, path, name }) => (value === "" ? `the field ${path}, which Core sets` : `${idKind} ${value}${name ? ` (${name})` : ""} at ${path}`))
      .join(", ")}.`,
  notOnTarget: (label: string, id: number) =>
    `The import map names ${label} as id ${id}, and SchemeServe did not find it. Assist did not create it again. You can create it again below, with its own Confirm.`,
  sameName: (name: string, ids: readonly number[]) =>
    `A scheme named ${name} is already on the target (id ${ids.join(", ")}), and the import map has no scheme. Assist did not create the scheme. Rename the new scheme, or load the import map of the earlier run.`,
  unmapped: (label: string, ids: readonly number[]) =>
    `The target has ${label} already (id ${ids.join(", ")}), and neither the import map nor the mapping review knows it. An earlier run may have created it with an unknown outcome. Assist did not create it again. Check the target, then pick it in the mapping review or remove it.`,
  lostSave: (identifier: string, id: number) =>
    `The new scheme has an endorsement ${identifier} of the same insurer already (id ${id}), and the import map does not have it. An earlier run may have created it and lost the save of the map. Assist created no endorsement in this step. Check the endorsements of the new scheme.`,
  tooMany: (name: string) => `More than 100 schemes match the name ${name}, so Assist cannot check that the name is new. Assist did not create the scheme.`,
  digitsOnly: (name: string) => `Assist cannot read the schemes of the target by the name ${name}, because it is digits only. Rename the new scheme.`,
  bracket: (name: string) => `Assist cannot read the schemes of the target by the name ${name}, because it starts with "[". Rename the new scheme.`,
  matchedChanged: (label: string) => `The import map names another target for ${label} than the mapping review. Assist did not start. Use the mapping of the earlier run, or start again with a new import map.`,
  readOnly: "This session is read-only. Assist did not start the import, and it wrote nothing.",
  otherMap: "The import map is for another bundle or environment. Assist did not start.",
  noJoin: (name: string) => `The parts of lookup ${name} do not join. Assist did not send it.`,
  sending: (name: string, rows: number) => `Lookup ${name}: sending ${rows} rows in one request`,
  sendingFile: (name: string, rows: number, bytes: number) => `Lookup ${name}: uploading ${rows} rows as a file of ${(bytes / (1024 * 1024)).toFixed(1)} MB`,
  uploadFailed: (label: string, failure: string) => `SchemeServe did not confirm the upload of the file of ${label}. ${failure} ${label.charAt(0).toUpperCase()}${label.slice(1)} was not created.`,
  notFinished: (label: string, tries: number) =>
    `SchemeServe did not finish the upload of the file of ${label}. Assist sent the create from the file ${tries} times, with a wait between the sends, and SchemeServe gave "${NOT_FINISHED_MESSAGE}" each time. ${label.charAt(0).toUpperCase()}${label.slice(1)} was not created.`,
  fileRoute: (name: string, bytes: number, ids: UploadIds) =>
    `Lookup ${name} went as an uploaded file of ${(bytes / (1024 * 1024)).toFixed(1)} MB, through POST /datalookups/fromfile: correlation id ${ids.correlationId}, message id ${ids.messageId}.`,
  rowCount: (name: string, bundle: number, target: number) =>
    `The read-back of lookup ${name} has ${target} rows, and the bundle has ${bundle}.${target < bundle ? " SchemeServe drops a row that has fewer items than columns, and gives no error." : ""}`,
  counting: (name: string) => `Lookup ${name}: reading back the row count`,
  onlyOther: "Assist created only the item that you asked for. This step had nothing to do.",
  recreateBlocked: (label: string, names: readonly string[]) =>
    `The import map holds items that depend on ${label}: ${names.slice(0, 10).join(", ")}${names.length > 10 ? `, and ${names.length - 10} more` : ""}. A new ${label} would leave them pointing at the old one. Assist did not create it. Download the import map, then start a new import map.`,
  settingsAccess: PLAN_TEXT.settingsAccess,
  schemeDiffers: (names: readonly string[]) => `The read-back of the scheme differs from the bundle: ${names.join(", ")}.`,
  lostTemplate: (name: string, id: number) =>
    `The new scheme has a template ${name} of the same insurer already (id ${id}), and the import map does not have it. An earlier run may have created it and lost the save of the map. Assist wrote no template in this step. Check the templates of the new scheme.`,
  fileTooLarge: (label: string, bytes: number, created: boolean) =>
    `SchemeServe refused the file of ${label} as too large (status 413). The file was ${(bytes / (1024 * 1024)).toFixed(1)} MB. ${created ? "The template is on the target with no file." : "The template was not created."}`,
  uploadIds: (label: string, ids: UploadIds) => `The file of ${label} is in the upload store of SchemeServe: correlation id ${ids.correlationId}, message id ${ids.messageId}.`,
  unusedUpload: (ids: TemplateUploadIds) =>
    `The upload of the file is not used, and stays in the upload store of SchemeServe: correlation id ${ids.correlationId}, message id ${ids.messageId}.`,
  noFile: (label: string) => `The read-back of ${label} has no file. SchemeServe gave no file link for it.`,
  templateDiffers: (names: readonly string[]) => `The read-back of the templates differs from the bundle: ${names.join(", ")}.`,
  setBlocked: (blocked: readonly SetBlock[]) =>
    `Assist did not save the question set. It names ids that have no target: ${blocked
      .map(({ label, idKind, sourceId, name, path, why }) =>
        why === "slot-mismatch"
          ? `${label}: the text at ${path} is not the ${idKind} ${String(sourceId)} that the bundle names`
          : idKind === "risk-group"
            ? `${label}: risk group ${name || String(sourceId)} at ${path}, which gets its id only on Publish, after the save`
            : `${label}: ${idKind} ${String(sourceId)}${name ? ` (${name})` : ""} at ${path}`,
      )
      .join("; ")}.`,
  setMissing: (what: string, missing: readonly string[]) => `The ${what} does not hold ${missing.slice(0, 10).join(", ")}${missing.length > 10 ? `, and ${missing.length - 10} more` : ""}.`,
  setSourceIds: (what: string, ids: readonly string[]) => `The ${what} still holds the source ${ids.join(", ")}.`,
  saveUnknown: "SchemeServe did not confirm the save of the question set. SchemeServe may have saved it. Run the import again: it saves the whole set again, which replaces it.",
  saveNotSent: "Assist did not send the save of the question set, because this session cannot write now. Nothing was saved.",
  saveRefused: (issues: readonly SaveIssue[]) => `SchemeServe refused the save of the question set. Nothing was saved. ${issues.map(({ name, message }) => (name ? `${name}: ${message}` : message)).join(" ")}`,
  noSavedSet: "The import map has no saved question set, so Assist did not publish.",
  mapNotSaved: (label: string, id: number) =>
    `Assist created ${label} (id ${id}), and browser storage refused the import map. Assist created no later rule. Download the import map now, so that a later run can continue and creates nothing again.`,
  publishNotSent: "Assist did not send the publish, because this session cannot write now. Nothing was published.",
  publishUnknown:
    "SchemeServe did not confirm the publish. SchemeServe may have published part of the set, because its publish is not one transaction. Check the published set and the risk groups of the new scheme before you run the import again.",
  noPublishedId: "SchemeServe published the set and gave no id for it. Check the published set of the new scheme.",
  riskGroupRecord: (name: string, count: number) =>
    count === 0 ? `SchemeServe has no risk group record named ${name} on the new scheme after the publish.` : `The new scheme has ${count} risk group records named ${name}, so Assist cannot tell which one is the risk group of the set.`,
  ruleBlocked: (label: string, blocked: readonly RemapBlock[]) =>
    `Assist did not create ${label}. It names ids that have no target: ${blocked
      .map(({ idKind, sourceId, name, path, why }) => (why === "slot-mismatch" ? `the text at ${path} is not the ${idKind} ${String(sourceId)} that the bundle names` : `${idKind} ${name || String(sourceId)} at ${path}`))
      .join("; ")}.`,
  anyInsurer: (label: string) =>
    `${label.charAt(0).toUpperCase()}${label.slice(1)}: SchemeServe refused a rule under any insurer (insurer 0). The Rules API of this environment does not have the Core fix R3 yet. The rule was not created.`,
  heldPriority: (label: string, id: number, back: number, planned: number) =>
    `${label} (id ${id}) is in the import map with priority ${back} on the target. The plan gives priority ${planned}. Assist kept the rule as it is: an earlier run may have created it with a priority that you set then.`,
  lostRule: (label: string, id: number) =>
    `The new scheme has a rule with the content of ${label} already (id ${id}), and the import map does not have it. An earlier run may have created it and lost the save of the map. Assist created no rule in this step. Check the rules of the new scheme.`,
  ruleDiffers: (labels: readonly string[]) => `The read-back of ${labels.slice(0, 10).join(", ")}${labels.length > 10 ? `, and ${labels.length - 10} more` : ""} differs from the bundle.`,
  tooLarge: (label: string, bytes: number) =>
    `SchemeServe refused ${label} as too large (status 413). The request was ${(bytes / (1024 * 1024)).toFixed(1)} MB. SchemeServe takes about 30 MB in one request. ${label.charAt(0).toUpperCase()}${label.slice(1)} was not created.`,
} as const;

export type ImportProgress = { n: number; title: string; done: number; total: number; detail?: string };

// An item that the import map names and the target does not have. The panel offers to create it again.
export type MissingItem = { key: string; label: string; targetId: number; n: number };

export type ImportRunInput = {
  // readOnly of the session. The import then does not start.
  readOnly: boolean;
  // The client for the creates. It never sends a write again.
  writes: ApiClient;
  // The client for the reads. It can wait and retry a read (retry.ts).
  reads: ApiClient;
  plan: ImportPlan;
  manifest: Manifest;
  records: readonly BundleRecord[];
  review: MappingReview;
  // The insurers and lookups that the mapping review read from the target. A target item of the same name in these
  // lists is one that the person saw, so it does not stop a create.
  target: { insurers: readonly TargetItem[]; lookups: readonly TargetItem[] };
  // The import map from an earlier run, or an empty map.
  map: ImportMap;
  // Called with the map after each change. The caller saves it to browser storage, and gives false when the storage
  // refused it (review O5 of Task 11). The rules step then stops before its next create.
  onMap: (map: ImportMap) => boolean | void;
  onProgress?: (progress: ImportProgress) => void;
  onMissing?: (item: MissingItem) => void;
  // True when the user can read every scheme setting: an AdmSuperUser. Core gives the settings that the access group
  // of the reader can see (SchemesApi/BLL/SchemeSettingsService.cs:27-37), and the create gives each setting the
  // access group AdmSuperUsers (Models/Schemes/SchemeSetting.cs:14). When false, the scheme step of a bundle with
  // settings stops before any write: Core inserts the scheme before its settings, not in one transaction, so a user
  // who cannot read the settings back cannot tell a scheme with its settings from one without (review R2).
  settingsReadable: boolean;
  // The map keys of the only items to create: a create of a missing item again. Their entries leave the map first.
  // Every other item is skipped with no read.
  only?: ReadonlySet<string>;
  // The wait from the last create before the next create. The default waits no time.
  writeGapMs?: number;
  // The time of the last create. The caller can share it between runs, so that a run right after another waits too.
  lastWrite?: { at?: number };
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  // Slice 10 Task 10: a lookup create body over this size goes as a file. The default is LOOKUP_POST_MAX_BYTES. Tests
  // set a small limit.
  lookupPostMaxBytes?: number;
  // Slice 12 Task 9: called with the zip of the rating files when the ratings step builds at least one file. The caller
  // keeps it in memory for the download.
  onRatingFiles?: (files: RatingFiles) => void;
  // Slice 19 Task 24: called after the posts of the ratings step, also when they stop, and before onRatingFiles.
  onRatingResults?: (results: RatingResults) => void;
  // Slice 12 Task 10: the MasterAccountId claim of the session. The post reads the live ratings only of a scheme of this
  // account. Undefined fails closed: the step posts no rating.
  accountId?: number;
};

export type ImportRuns = { ok: true; runs: StepFn[]; map: () => ImportMap } | { ok: false; reason: string };

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function and(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

// A text field: null, undefined, and "" are the same value for the compare.
function same(a: unknown, b: unknown): boolean {
  const empty = (value: unknown) => value === null || value === undefined || value === "";
  if (empty(a) && empty(b)) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function createFailure(result: Exclude<CreateResult, { ok: true }>): string {
  return result.kind === "invalid" ? failureText("invalid", 400, result.issues) : failureText(result.kind, result.status);
}

// The next action after a sign-in that expired during a write. A caller adds it only when a new run can continue: Assist
// found no new item on the target, or the import map has the one new item. A new run then does not stop on it.
function nextConfirm(kind: string): string {
  return kind === "unauthorized-after-send" ? " A new Confirm continues the run." : "";
}

// Core's 400 after the create of a lookup of more than 250,000 rows (DataLookupsApi/BLL/DataLookupService.cs:145-149).
const ROWS_MESSAGE = "More than 250000 rows";

// Core's 400s of a lookup create that come before the insert (DataLookupService.cs:99-107). Model validation gives a
// 400 with field names before the service runs. Any other 400 can come after the insert: the duplicate-key 400 of the
// table build comes after the DataLookups row exists (DAL/DataLookupData.cs:48-58, DAL/DataLookupDb.cs:409-428).
const BEFORE_INSERT_MESSAGES = ["Column names cannot contain", "DisplayName cannot be null"];

// The items of the map that depend on an item of each kind. Each holds the target id of the item, so a new copy would
// leave them pointing at the old one (re-review 2).
const DEPENDENT_KINDS: Partial<Record<IdKind, readonly IdKind[]>> = {
  scheme: ["endorsement", "template", "rule", "risk-group", "question-set", "page"],
  insurer: ["scheme", "endorsement", "template", "question-set", "rule"],
  lookup: ["question-set", "page", "rule"],
  endorsement: ["rule"],
  template: ["question-set", "page", "rule"],
};

// The kinds of missing item that a saved question set or a rule names by a slot (Task 11). For these, such an entry
// depends on the missing item only when its records name it, so that a saved set that does not use a lookup does not
// stop the create again of that lookup.
const SLOT_NAMED: ReadonlySet<IdKind> = new Set<IdKind>(["insurer", "lookup", "template"]);

// True when the created item of the map depends on the missing item. A number and the same digits as text name the
// same id here, as in the write check (review O6 of Task 11).
export function dependsOnItem(item: ImportMapEntry, missing: ImportMapEntry, records: readonly BundleRecord[]): boolean {
  if (!(DEPENDENT_KINDS[missing.idKind] ?? []).includes(item.idKind)) return false;
  if (!SLOT_NAMED.has(missing.idKind) || (item.idKind !== "question-set" && item.idKind !== "rule")) return true;
  const own =
    item.idKind === "question-set"
      ? records.filter(({ unit }) => unit.kind === "question-set" || unit.kind === "page")
      : records.filter(({ unit }) => unit.kind === "rule" && String(unit.sourceId) === String(item.sourceId));
  // An entry with no record of the bundle depends by its kind, which fails safe.
  if (own.length === 0) return true;
  return own.some(({ sourceIds }) => sourceIds.some((slot) => slot.idKind === missing.idKind && String(slot.sourceId) === String(missing.sourceId)));
}

// What one step did, for its message.
class Tally {
  readonly exists: string[] = [];
  readonly empties: string[] = [];
  readonly kept: string[] = [];
  // Items that did not move, each with its reason (Task 11: a rule under any insurer that the target refuses).
  readonly notMoved: string[] = [];
  // Fixed notes for the message, such as a page that the first save left out (Task 11).
  readonly notes: string[] = [];
  readonly rows: ReadBackRow[] = [];
  differs = false;

  compare(label: string, intended: Json, record: Json) {
    for (const [field, value] of Object.entries(intended)) {
      const back = record[field];
      const matches = Array.isArray(value) && Array.isArray(back) ? JSON.stringify([...value].sort()) === JSON.stringify([...back].sort()) : same(value, back);
      if (!matches) this.differs = true;
      this.rows.push({ field: `${label}: ${field}`, intended: value, readBack: back, matches });
    }
  }

  // One row whose compare the caller made.
  row(field: string, intended: unknown, readBack: unknown, matches: boolean) {
    if (!matches) this.differs = true;
    this.rows.push({ field, intended, readBack, matches });
  }

  summary(): string {
    const parts: string[] = [];
    if (this.exists.length > 0) parts.push(`Created: ${and(this.exists)}.`);
    if (this.empties.length > 0) parts.push(`Created empty, with its columns and no rows: ${this.empties.join("; ")}. A test against an empty lookup gives a different result, with no error.`);
    if (this.kept.length > 0) parts.push(`Already on the target from the import map: ${and(this.kept)}.`);
    if (this.notMoved.length > 0) parts.push(`Not moved: ${this.notMoved.join(" ")}`);
    parts.push(...this.notes);
    return parts.join(" ");
  }

  outcome(stop?: { state: StepOutcome["state"]; reason: string }): StepOutcome {
    const summary = this.summary();
    if (stop) return { state: stop.state, message: [stop.reason, summary].filter(Boolean).join(" "), readBack: this.rows, ...(this.differs ? { check: "differs" as const } : {}) };
    if (this.differs) return { state: "failed", message: ["The read-back differs from the bundle.", summary].filter(Boolean).join(" "), readBack: this.rows, check: "differs" };
    return { state: "done", ...(summary ? { message: summary } : {}), readBack: this.rows, check: "matches" };
  }
}

// The fields of the scheme body that Core sets, or that name a source id. The write check refuses a body with any of
// them. Scheme.cs:136-174 and SchemeBase.SchemeSetLiveById (:81), which names a user of the source account.
const SCHEME_SET_BY_CORE = [
  "schemeId",
  "accountId",
  "masterAccountId",
  "sharedToMasterAccountId",
  "currencyCode",
  "salesTypeComputed",
  "schemeSetLiveById",
  "createdById",
  "createdByIP",
  "createdDate",
  "modifiedLastById",
  "modifiedLastByIP",
  "modifiedLastDate",
  "deletedById",
  "deletedByIP",
  "deletedDate",
] as const;

// The fields of SchemeBase that are nullable decimals (SchemesApi/Models/Schemes/Scheme.cs:51-52, :59-60). Their
// default is null, so DefaultValueHandling.Ignore leaves out null only, and a 0 is in the read (review O4).
const NULLABLE_FIELDS: ReadonlySet<string> = new Set(["initialMonthlyPercentage", "monthlyMaxPremium"]);

// The read value of a field, or undefined when the read leaves it out. Newtonsoft's DefaultValueHandling.Ignore
// compares with the default of the type, not with the initializer of the property, so an absent lcid is 0, not the
// create default 2057 (Scheme.cs:56-57, review R1).
function readValue(name: string, read: Json): unknown {
  const value = read[name];
  return value === null ? undefined : value;
}

// One field of the scheme against its read. An absent read value equals false, 0, null, and "", but for a nullable
// decimal it equals null only. A date compares as a time when both sides parse, so that Core's form of the text does
// not count as a difference.
function sameField(name: string, sent: unknown, back: unknown): boolean {
  if (back === undefined) return NULLABLE_FIELDS.has(name) ? sent === null : sent === false || sent === 0 || sent === null || sent === "";
  if (typeof sent === "string" && typeof back === "string" && /^\d{4}-\d{2}-\d{2}T/.test(sent)) {
    const a = Date.parse(sent);
    const b = Date.parse(back);
    if (!Number.isNaN(a) && !Number.isNaN(b)) return a === b;
  }
  if (typeof sent === "number" && typeof back === "number") return sent === back;
  return same(sent, back);
}

type Named = { ok: true; ids: number[] } | { ok: false; reason: string };
type Stop = { state: StepOutcome["state"]; reason: string };

// The result of one guarded create:
// - created: the create gave the new id and Core's record.
// - found: the create failed, and the read by name after it found one new item. It joins the map. The step stops.
// - stop: the step stops with the state and the reason.
type Guarded = { kind: "created"; id: number; record: Json } | { kind: "found"; id: number; result: Exclude<CreateResult, { ok: true }>; reason: string } | { kind: "stop"; stop: Stop };

export function importRuns(input: ImportRunInput): ImportRuns {
  const { writes, reads, plan, manifest, records, review, onMap, onProgress, onMissing, only } = input;
  const gap = input.writeGapMs ?? 0;
  const now = input.now ?? (() => Date.now());
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  if (input.readOnly) return { ok: false, reason: STEP_TEXT.readOnly };
  if (input.map.bundleId !== manifest.bundleId || input.map.environment !== plan.environment) return { ok: false, reason: STEP_TEXT.otherMap };
  const byKey = new Map(review.mappings.map((mapping) => [mapping.key, mapping]));
  const leftOut = new Set(plan.leftOut.map(({ key }) => key));
  const index: SourceIdIndex = sourceIdIndex(manifest, records);
  const want = (key: string) => only === undefined || only.has(key);

  // Slice 10 Task 11: a template id that a pick matched to a template that is created again leaves the map with it, also
  // when the review of this session has no pick. Its target id is the old one.
  const stale = only ? staleTemplateKeys(input.map, only) : [];
  // A create again needs a map with no created item that depends on the missing item, or on a template id picked in its
  // place.
  for (const key of [...(only ?? []), ...stale]) {
    const entry = entryOf(input.map, key);
    if (!entry) continue;
    const dependents = input.map.entries.filter((item) => item.how === "created" && dependsOnItem(item, entry, records));
    if (dependents.length > 0) return { ok: false, reason: STEP_TEXT.recreateBlocked(`${entry.idKind} ${entry.name}`, dependents.map((item) => `${item.idKind} ${item.name}`)) };
  }

  // The items to create again leave the map first, so that their create goes through every check of a create.
  const again = only ? new Set([...only, ...stale]) : undefined;
  let prepared: ImportMap = again ? { ...input.map, entries: input.map.entries.filter(({ key }) => !again.has(key)) } : input.map;
  // Slice 2a Task 16: the map records the batch total of the bundle, so that the rules view can say when the import of
  // the scheme did not finish. The map saves it with its next change.
  prepared = withTotal(prepared, manifest.batches.length);
  // Slice 10 Task 4: the existing scheme that the person picked joins the map before step 1, as matched with target
  // "existing". A map that names another scheme for the bundle stops the run before any write.
  if (plan.later?.existing) {
    const withTarget = withExistingTarget(prepared, manifest, { schemeId: plan.later.schemeId, name: plan.later.schemeName });
    if (!withTarget) return { ok: false, reason: TARGET_TEXT.mapChanged };
    prepared = withTarget;
  }
  // The matched insurers and lookups join the map before step 1. Another target in the map for one of them stops.
  // A matched insurer that the person removed from the new scheme, or that is not on the scheme of a later batch, does
  // not join the map, so that no step can use it (review R3 of Task 12).
  const removedKeys = new Set(plan.removedInsurers.map(({ key }) => key));
  // Slice 10 Task 12: an insurer of held templates is never on the scheme, and only templates keep it in a later batch.
  const templateInsurers = templateInsurerKeys(manifest);
  // Slice 10 Task 6: in existing mode a matched risk group joins the map too. Its target id comes from the risk groups of
  // the target scheme that Assist read in this session (risk-group-map.ts).
  const matchedKind = (idKind: IdKind) => idKind === "insurer" || idKind === "lookup" || (idKind === "risk-group" && plan.later?.existing === true);
  for (const mapping of review.mappings) {
    // Slice 10 Task 11: a template of the target scheme that the person picked joins the map too.
    if (mapping.state !== "matched" || !mapping.target || !(matchedKind(mapping.idKind) || mapping.idKind === "template")) continue;
    if (mapping.idKind === "insurer" && mapping.sourceId === 0) continue;
    // Slice 10: in existing mode a matched insurer that is not on the scheme joins the map too. Only an endorsement or a
    // template can use it: the plan blocks each rule whose insurer is not on the scheme (existingNeedsOf). Task 12: an
    // insurer of a held template that is not on the scheme joins the map in every later batch.
    const offScheme = plan.later?.insurers && !plan.later.existing && !plan.later.insurers.includes(mapping.target.id) && !templateInsurers.has(mapping.key);
    if (mapping.idKind === "insurer" && (removedKeys.has(mapping.key) || offScheme)) continue;
    const found = entryOf(prepared, mapping.key);
    if (found && found.targetId !== mapping.target.id) return { ok: false, reason: STEP_TEXT.matchedChanged(`${mapping.idKind} ${mapping.name || String(mapping.sourceId)}`) };
    prepared = addEntry(prepared, { key: mapping.key, idKind: mapping.idKind, sourceId: mapping.sourceId, name: mapping.name, targetId: mapping.target.id, how: "matched" });
  }
  // Slice 10 Task 9: each held endorsement that maps to an endorsement of the existing scheme joins the map as matched,
  // with the target id from the target read. Another target in the map for one of them stops.
  for (const match of plan.endorsementMatches ?? []) {
    const found = entryOf(prepared, match.mappingKey);
    if (found && found.targetId !== match.target.id) return { ok: false, reason: STEP_TEXT.matchedChanged(`endorsement ${match.identifier}`) };
    prepared = addEntry(prepared, { key: match.mappingKey, idKind: "endorsement", sourceId: match.sourceId, name: match.identifier, targetId: match.target.id, how: "matched" });
  }
  // Slice 10 Task 11: a template id picked in place of a held template joins the map as matched to the target id of
  // that template, here when the map has it, else when the template step creates it (keep). Another target in the map
  // stops.
  const picks = pickEntries(prepared, review.mappings);
  if (picks.changed) return { ok: false, reason: STEP_TEXT.matchedChanged(`template ${picks.changed.name || String(picks.changed.sourceId)}`) };
  for (const entry of picks.entries) prepared = addEntry(prepared, entry);
  // Slice 10 Task 16: in existing mode the question-name choices of the plan join the map before step 1, for the target
  // scheme. A changed choice replaces the saved one, and a name set to "Not mapped" loses its saved choice.
  if (plan.later?.existing && plan.questions) prepared = withSavedQuestionNames(prepared, plan.later.schemeId, plan.questions.rows, plan.questions.cleared);
  // Slice 10 Task 18: the new names of the questions of added pages join the map too, for the target scheme.
  if (plan.later?.existing && plan.addedPages) prepared = withSavedPageRenames(prepared, plan.addedPages.schemeId, plan.addedPages.renames);
  // Review O1: a page that the map names as added and the saved set does not have is added again. Its old entries go.
  if (plan.later?.existing && plan.addedPages) prepared = withoutStalePages(prepared, plan.addedPages.stale);
  let preparedSaved = prepared === input.map;
  let map = prepared;

  // Gives false when the caller could not save the map.
  const keep = (entry: ImportMapEntry): boolean => {
    map = addEntry(map, entry);
    for (const picked of pickEntries(map, review.mappings).entries) map = addEntry(map, picked);
    return onMap(map) !== false;
  };
  const save = () => {
    if (!preparedSaved) {
      preparedSaved = true;
      onMap(map);
    }
  };
  const targetsOf = (idKind: IdKind) => new Set(map.entries.filter((entry) => entry.idKind === idKind).map(({ targetId }) => targetId));
  const progress = (step: ImportStep, done: number, total: number, detail?: string) => onProgress?.({ n: step.n, title: step.title, done, total, ...(detail ? { detail } : {}) });
  const refusedBody = (label: string, body: unknown, record?: BundleRecord, forbidden?: readonly string[]) => {
    const refusals = checkWriteBody(body, { index, map, ...(record ? { record } : {}), ...(forbidden ? { forbidden } : {}) });
    return refusals.length > 0 ? STEP_TEXT.refused(label, refusals) : undefined;
  };
  const missing = (step: ImportStep, key: string, label: string, id: number): Stop => {
    onMissing?.({ key, label, targetId: id, n: step.n });
    return { state: "failed", reason: STEP_TEXT.notOnTarget(label, id) };
  };

  // One wait for the whole run, and across runs when the caller shares lastWrite: each create waits writeGapMs from
  // the last create.
  const lastWrite = input.lastWrite ?? {};
  const write = async <T>(send: () => Promise<T>): Promise<T> => {
    if (lastWrite.at !== undefined) {
      const wait = lastWrite.at + gap - now();
      if (wait > 0) await sleep(wait);
    }
    try {
      return await send();
    } finally {
      lastWrite.at = now();
    }
  };

  // A create of an insurer or a lookup with the read by name before and after it.
  const guardedCreate = async (spec: {
    label: string;
    idKind: IdKind;
    readNamed: () => Promise<Named>;
    // The target ids of this name that the mapping review read.
    seen: ReadonlySet<number>;
    create: () => Promise<CreateResult>;
    // True to read by name after a 400 too. Core can refuse a lookup with 400 after the create.
    readAfterInvalid: boolean;
    // The size of the body, for the reason of a 413.
    bytes?: () => number;
    // After a failed create: the reason when the create callback knows that nothing was created, such as a failed
    // upload before the create (slice 10 Task 10). The step then stops as failed, with no read by name after it.
    notCreated?: () => string | undefined;
  }): Promise<Guarded> => {
    const before = await spec.readNamed();
    if (!before.ok) return { kind: "stop", stop: { state: "failed", reason: before.reason } };
    const known = targetsOf(spec.idKind);
    const unknown = before.ids.filter((id) => !spec.seen.has(id) && !known.has(id));
    if (unknown.length > 0) return { kind: "stop", stop: { state: "outcome unknown", reason: STEP_TEXT.unmapped(spec.label, unknown) } };
    const result = await write(spec.create);
    if (result.ok) return { kind: "created", id: result.data.id, record: result.data.record };
    const notCreated = spec.notCreated?.();
    if (notCreated !== undefined) return { kind: "stop", stop: { state: "failed", reason: notCreated } };
    // A 413 comes from the server before the API runs: DataLookupsApi sets no request size limit, so the default of
    // the server applies. Only FileUploadsApi raises it (FileUploadsApi/Startup.cs:33-41).
    if (result.kind === "http" && result.status === 413) return { kind: "stop", stop: { state: "failed", reason: STEP_TEXT.tooLarge(spec.label, spec.bytes?.() ?? 0) } };
    const reason = `SchemeServe did not confirm the create of ${spec.label}. ${createFailure(result)}`;
    const beforeInsert =
      result.kind === "invalid" && (!spec.readAfterInvalid || result.issues.some(({ name }) => name !== undefined) || result.issues.some(({ message }) => BEFORE_INSERT_MESSAGES.some((text) => message.includes(text))));
    if (notSent(result.kind) || beforeInsert) return { kind: "stop", stop: { state: "failed", reason: `${reason} It was not created.` } };
    const after = await spec.readNamed();
    if (!after.ok) return { kind: "stop", stop: { state: "outcome unknown", reason: `${reason} ${after.reason} It may exist on the target.` } };
    const added = after.ids.filter((id) => !before.ids.includes(id));
    if (added.length === 1) return { kind: "found", id: added[0], result, reason };
    if (added.length > 1) return { kind: "stop", stop: { state: "outcome unknown", reason: `${reason} The target now has ${added.length} new items of this name (id ${added.join(", ")}).` } };
    return { kind: "stop", stop: { state: result.kind === "invalid" ? "failed" : "outcome unknown", reason: `${reason} Assist found no new item of this name on the target.${nextConfirm(result.kind)}` } };
  };

  // The records of a step: the units of its batch and kind that the plan keeps.
  const stepRecords = (step: ImportStep, kind: UnitKind) => {
    const units = new Set(manifest.units.filter((unit) => unit.batch === step.batch && unit.kind === kind).map((unit) => JSON.stringify([planUnitKey(unit), unit.part ?? null])));
    return records.filter((record) => record.unit.kind === kind && units.has(JSON.stringify([planUnitKey(record.unit), record.unit.part ?? null])) && !leftOut.has(planUnitKey(record.unit)));
  };

  const insurersNamed = async (name: string): Promise<Named> => {
    // The whole list of the account. Core's insurer search puts the text in the SQL (InsurersApi/DAL/InsurersDb.cs:59-63),
    // so Assist does not send a name as a search.
    const found = await listAccountInsurers(reads);
    if (!found.ok) return { ok: false, reason: `Assist could not read the insurers of the target. ${failureText(found.kind, "status" in found ? found.status : undefined)}` };
    return { ok: true, ids: found.data.filter((item) => sameName(item.name, name)).map((item) => item.insurerId) };
  };

  const insurersStep = (step: ImportStep) => async (): Promise<StepOutcome> => {
    save();
    const tally = new Tally();
    // Slice 10 Task 12: the insurers of held templates too. The scheme step does not add them to the new scheme.
    const creates = [...plan.insurers, ...(plan.templateInsurers ?? [])].filter((insurer) => insurer.create && !leftOut.has(`insurer:${insurer.key}`) && want(insurer.key));
    progress(step, 0, creates.length);
    for (const [at, insurer] of creates.entries()) {
      const mapping = byKey.get(insurer.key);
      if (mapping?.create?.kind !== "insurer") return tally.outcome({ state: "failed", reason: `Insurer ${insurer.name} has no create in the mapping review.` });
      const fields = mapping.create.fields;
      const body: InsurerCreateBody = {
        name: fields.name,
        prefix: fields.prefix,
        policyRefPrefix: fields.policyRefPrefix,
        fullname: fields.fullname,
        regulator: fields.regulator,
        tradeDeclaration: fields.tradeDeclaration,
      };
      const label = `insurer ${fields.name}`;
      const known = entryOf(map, insurer.key);
      if (known) {
        const read = await getInsurer(reads, known.targetId);
        if (!read.ok) return tally.outcome(read.kind === "http" && read.status === 404 ? missing(step, insurer.key, label, known.targetId) : { state: "failed", reason: `Assist could not read ${label} (id ${known.targetId}). ${failureText(read.kind, read.status)}` });
        tally.compare(`Insurer ${fields.name}`, body, read.data);
        tally.kept.push(`${fields.name} (id ${known.targetId})`);
        progress(step, at + 1, creates.length);
        continue;
      }
      const refused = refusedBody(label, body);
      if (refused) return tally.outcome({ state: "failed", reason: refused });
      const done = await guardedCreate({
        label,
        idKind: "insurer",
        readNamed: () => insurersNamed(fields.name),
        seen: new Set(input.target.insurers.map(({ id }) => id)),
        create: () => createInsurer(writes, body),
        readAfterInvalid: false,
      });
      if (done.kind === "stop") return tally.outcome(done.stop);
      keep({ key: insurer.key, idKind: "insurer", sourceId: mapping.sourceId, name: fields.name, targetId: done.id, how: "created" });
      tally.exists.push(`${fields.name} (id ${done.id})`);
      if (done.kind === "found") {
        return tally.outcome({ state: "outcome unknown", reason: `${done.reason} An insurer of this name is now on the target, id ${done.id}. Assist added it to the import map and did not create it again. Check it on the target, then run the import again.` });
      }
      tally.compare(`Insurer ${fields.name}`, body, done.record);
      progress(step, at + 1, creates.length);
    }
    return tally.outcome();
  };

  const schemeKey = mappingKey("scheme", sourceSchemeId(manifest));

  // The schemes of the target with this exact name, apart from case.
  const schemesNamed = async (name: string): Promise<Named> => {
    // findSchemes reads a scheme by id for a text of digits only, so such a name cannot be checked by name.
    if (isDigitsName(name)) return { ok: false, reason: STEP_TEXT.digitsOnly(name) };
    // Core's search is Name LIKE %text%, and "[" starts a set of characters in LIKE.
    if (startsWithBracket(name)) return { ok: false, reason: STEP_TEXT.bracket(name) };
    const found = await findSchemes(reads, name.split("[")[0]);
    if (!found.ok) return { ok: false, reason: `Assist could not read the schemes of the target by name. ${failureText(found.kind, found.status)}` };
    if (found.data.full) return { ok: false, reason: STEP_TEXT.tooMany(name) };
    return { ok: true, ids: found.data.items.filter((item) => sameName(item.name, name)).map((item) => item.schemeId) };
  };

  // The body of POST /schemes/ (Task 10a): the name, the categories, the target insurers, each field of the plan, and
  // the settings. SchemeInput takes the fields of SchemeBase, Insurers, SchemeSettings, and PrimaryCategoryId
  // (SchemesApi/Models/Schemes/Scheme.cs:96-110). Core maps the input to the table row with every field of SchemeBase
  // (BaseApi/Services/TranslationService.cs:18, SchemesApi/Startup.cs:84) and inserts it whole
  // (SchemeServe.Core.Data/DataMapper/Db.cs:511-547), so isSharedScheme and schemeSetLiveDate are kept on create.
  // colourRef is always sent: without it the insert fails on a NULL ColourRef, and "" is accepted (the experiment's
  // probe on dev, ss-intent-assistant/docs/api-shape.md:415). SchemeBase.ColourRef has no default (Scheme.cs:31).
  // The secondary category goes only when the bundle has one: Core refuses an id below 1 (Scheme.cs:86-87). It keeps
  // the source id by the rule of SAME_ID_KINDS. A bundle with no settings sends no schemeSettings.
  const schemeBody = (insurers: number[], primaryCategoryId: number): SchemeCreateBody => {
    const rest: Json = {};
    if (plan.scheme.secondaryCategory) rest.secondaryCategoryId = plan.scheme.secondaryCategory.id;
    rest.colourRef = "";
    // Each field and setting passes isSchemeField or isSchemeSetting again here, as a second guard (review O5). The
    // first value of a name or a key wins.
    const named = new Set<string>();
    for (const { name, value } of plan.scheme.fields) {
      if (named.has(name) || !isSchemeField(name, value)) continue;
      named.add(name);
      rest[name] = value;
    }
    const settings: { key: string; value: string | null }[] = [];
    for (const setting of plan.scheme.settings) {
      if (isSchemeSetting(setting) && !settings.some(({ key }) => key === setting.key)) settings.push({ key: setting.key, value: setting.value });
    }
    if (settings.length > 0) rest.schemeSettings = settings;
    return { ...rest, name: plan.schemeName, primaryCategoryId, insurers };
  };

  // The read-back of the scheme: each field and setting that the body sent against Core's record. A field that the
  // read leaves out takes its default (readValue). A setting that the read leaves out is a difference, unless the user
  // cannot read the settings: the step then says that they were not read back. A difference fails the step and names
  // each field and key. The values show in the panel only, never in the message.
  const compareScheme = (tally: Tally, body: Json, read: Json): StepOutcome => {
    const differ: string[] = [];
    const add = (field: string, intended: unknown, back: unknown, matches: boolean) => {
      tally.row(field, intended, back, matches);
      if (!matches) differ.push(field);
    };
    for (const [name, value] of Object.entries(body)) {
      if (name === "schemeSettings") continue;
      if (name === "insurers") {
        const back = read.insurers;
        add("Scheme: insurers", value, back, Array.isArray(back) && JSON.stringify([...(value as number[])].sort()) === JSON.stringify([...back].sort()));
        continue;
      }
      const back = readValue(name, read);
      add(`Scheme: ${name}`, value, back, sameField(name, value, back));
    }
    const readSettings = Array.isArray(read.schemeSettings) ? read.schemeSettings.filter(isObject) : [];
    const sent = Array.isArray(body.schemeSettings) ? (body.schemeSettings as { key: string; value: string | null }[]) : [];
    for (const { key, value } of sent) {
      const found = readSettings.find((item) => item.key === key);
      add(`Scheme setting: ${key}`, value, found ? found.value : undefined, found !== undefined && same(value, found.value));
    }
    if (differ.length > 0) return tally.outcome({ state: "failed", reason: STEP_TEXT.schemeDiffers(differ) });
    return tally.outcome();
  };

  const schemeStep = (step: ImportStep) => async (): Promise<StepOutcome> => {
    save();
    const tally = new Tally();
    if (!want(schemeKey)) return { state: "done", message: STEP_TEXT.onlyOther };
    // Slice 10 Task 3: the result lists each setting that the person left out at load, with the reason code.
    tally.notes.push(...(plan.scheme.leftOutSettings ?? []).map(leftOutSettingNote));
    progress(step, 0, 1);
    const insurers: number[] = [];
    for (const insurer of plan.insurers) {
      const id = insurer.target?.id ?? entryOf(map, insurer.key)?.targetId;
      if (id === undefined) return tally.outcome({ state: "failed", reason: `Insurer ${insurer.name} has no target id in the import map.` });
      insurers.push(id);
    }
    if (!plan.primaryCategory) return tally.outcome({ state: "failed", reason: "The scheme has no primary category." });
    if (plan.scheme.settings.length > 0 && !input.settingsReadable) return tally.outcome({ state: "failed", reason: STEP_TEXT.settingsAccess });
    if (manifest.scheme.secondaryCategory && !plan.scheme.secondaryCategory) return tally.outcome({ state: "failed", reason: "The secondary category of the scheme has no target id." });
    const body = schemeBody(insurers, plan.primaryCategory.id);
    const label = `the scheme ${plan.schemeName}`;
    const known = entryOf(map, schemeKey);
    if (known) {
      const read = await getScheme(reads, known.targetId);
      if (!read.ok) return tally.outcome(read.kind === "http" && read.status === 404 ? missing(step, schemeKey, label, known.targetId) : { state: "failed", reason: `Assist could not read ${label} (id ${known.targetId}). ${failureText(read.kind, read.status)}` });
      const checked = compareScheme(tally, body, read.data);
      tally.kept.push(`${plan.schemeName} (id ${known.targetId})`);
      progress(step, 1, 1);
      return checked;
    }
    const refused = refusedBody(label, body, undefined, SCHEME_SET_BY_CORE);
    if (refused) return tally.outcome({ state: "failed", reason: refused });
    const before = await schemesNamed(plan.schemeName);
    if (!before.ok) return tally.outcome({ state: "failed", reason: before.reason });
    if (before.ids.length > 0) return tally.outcome({ state: "failed", reason: STEP_TEXT.sameName(plan.schemeName, before.ids) });
    const result = await write(() => createScheme(writes, body));
    if (!result.ok) {
      // The create is not one transaction (SchemesApi/BLL/SchemesService.cs:41-51). Read by name before anything else.
      const reason = `SchemeServe did not confirm the create of ${label}. ${createFailure(result)}`;
      if (notSent(result.kind)) return tally.outcome({ state: "failed", reason });
      const after = await schemesNamed(plan.schemeName);
      if (!after.ok) return tally.outcome({ state: "outcome unknown", reason: `${reason} ${after.reason} The scheme may exist on the target.` });
      if (after.ids.length === 1) {
        const [id] = after.ids;
        keep({ key: schemeKey, idKind: "scheme", sourceId: sourceSchemeId(manifest), name: plan.schemeName, targetId: id, how: "created" });
        tally.exists.push(`${plan.schemeName} (id ${id})`);
        return tally.outcome({
          state: "failed",
          reason: `${reason} A scheme of this name is now on the target, id ${id}. Assist added it to the import map and did not create it again. Check its insurers on the target, then run the import again.`,
        });
      }
      if (after.ids.length > 1) return tally.outcome({ state: "outcome unknown", reason: `${reason} The target now has ${after.ids.length} schemes of this name (id ${after.ids.join(", ")}).` });
      return tally.outcome({ state: "failed", reason: `${reason} Assist found no scheme of this name on the target.${nextConfirm(result.kind)}` });
    }
    keep({ key: schemeKey, idKind: "scheme", sourceId: sourceSchemeId(manifest), name: plan.schemeName, targetId: result.data.id, how: "created" });
    tally.exists.push(`${plan.schemeName} (id ${result.data.id})`);
    const read = await getScheme(reads, result.data.id);
    if (!read.ok) return tally.outcome({ state: "outcome unknown", reason: `Assist created ${label} and could not read it back. ${failureText(read.kind, read.status)}` });
    progress(step, 1, 1);
    return compareScheme(tally, body, read.data);
  };

  // The lookups of the target with this name, apart from case.
  const lookupsNamed = async (name: string): Promise<Named> => {
    const found = await findDataLookups(reads, name);
    if (!found.ok) return { ok: false, reason: `Assist could not read the lookups of the target by name. ${found.kind === "stopped" ? "" : failureText(found.kind, "status" in found ? found.status : undefined)}`.trim() };
    return { ok: true, ids: found.data.filter((item) => sameName(item.displayName, name)).map((item) => item.dataLookupId) };
  };

  // A lookup to write. A later part of a lookup in parts has no body: the step of part 0 sent the whole lookup.
  type LookupItem = { key: string; sourceId: SourceId | null; name: string; body?: DataLookupCreateBody; uses?: string[] };

  const writeLookup = async (step: ImportStep, item: LookupItem, tally: Tally, at: number, total: number): Promise<Stop | undefined> => {
    const label = `lookup ${item.name}`;
    const known = entryOf(map, item.key);
    const readBack = async (id: number) => {
      const read = await readDataLookupSummary(reads, id);
      if (!read.ok || !item.body) return read;
      const names = (columns: readonly unknown[]) => columns.map((column) => (isObject(column) ? column.name : column));
      tally.compare(
        `Lookup ${item.name}`,
        { displayName: item.body.displayName, rowCount: item.body.rows.length, columns: names(item.body.columns) },
        { displayName: read.data.displayName, rowCount: read.data.rowCount, columns: names(read.data.columns) },
      );
      return read;
    };
    // Slice 10 Task 10: a count that differs from the bundle adds a note that names both counts. The compare of readBack
    // marks the difference, so the step fails at its end, after every lookup of the step (review of Task 10).
    const counted = (rowCount: number): undefined => {
      if (item.body && rowCount !== item.body.rows.length) tally.notes.push(STEP_TEXT.rowCount(item.name, item.body.rows.length, rowCount));
      return undefined;
    };
    if (known) {
      const read = await readBack(known.targetId);
      if (!read.ok) return read.kind === "http" && read.status === 404 ? missing(step, item.key, label, known.targetId) : { state: "failed", reason: `Assist could not read ${label} (id ${known.targetId}). ${failureText(read.kind, "status" in read ? read.status : undefined)}` };
      tally.kept.push(`${item.name} (id ${known.targetId})`);
      return counted(read.data.rowCount);
    }
    const body = item.body;
    if (!body) return { state: "failed", reason: `The import map has no id for ${label}, which the step of its first part creates.` };
    const refused = refusedBody(label, body);
    if (refused) return { state: "failed", reason: refused };
    const bytes = lookupBodyBytes(body);
    // Slice 10 Task 10: a body over the limit goes as a file: the upload, then the create from the file. Both run in
    // the create callback, after the read by name of the guard, so that a stop of that read uploads nothing. The file
    // is the same body, so the write check above covers it. A failed upload and five not-finished answers leave no
    // lookup, so the guard stops with no read by name after them (notCreated).
    const viaFile = bytes.byteLength > (input.lookupPostMaxBytes ?? LOOKUP_POST_MAX_BYTES);
    let upload: UploadIds | undefined;
    let notCreated: string | undefined;
    const createFromFile = async (): Promise<CreateResult> => {
      const sent = await uploadFile(writes, { name: uploadFileName(`assist-lookup-${item.name}.json`), content: new Blob([bytes as BlobPart]), timeoutMs: LOOKUP_UPLOAD_TIMEOUT_MS });
      if (!sent.ok) {
        notCreated = `${STEP_TEXT.uploadFailed(label, failureText(sent.kind, "status" in sent ? sent.status : undefined))}${nextConfirm(sent.kind)}`;
        return sent;
      }
      upload = sent.data;
      const result = await createDataLookupFromFile(writes, sent.data, { wait: sleep });
      if (result.ok || result.kind !== "not-finished") return result;
      notCreated = STEP_TEXT.notFinished(label, result.tries);
      return { ok: false, kind: "invalid", status: 400, issues: [{ message: NOT_FINISHED_MESSAGE }] };
    };
    progress(step, at, total, viaFile ? STEP_TEXT.sendingFile(item.name, body.rows.length, bytes.byteLength) : STEP_TEXT.sending(item.name, body.rows.length));
    const done = await guardedCreate({
      label,
      idKind: "lookup",
      readNamed: () => lookupsNamed(item.name),
      seen: new Set(input.target.lookups.map(({ id }) => id)),
      create: viaFile ? createFromFile : () => createDataLookup(writes, body),
      readAfterInvalid: true,
      bytes: () => bytes.byteLength,
      notCreated: () => notCreated,
    });
    if (done.kind === "stop") {
      if (!upload) return done.stop;
      // A failed stop means that no lookup was created, so the upload is not used. After another stop the lookup may
      // exist, so the step gives the ids of the upload.
      return { ...done.stop, reason: `${done.stop.reason} ${done.stop.state === "failed" ? STEP_TEXT.unusedUpload(upload) : STEP_TEXT.uploadIds(label, upload)}` };
    }
    keep({ key: item.key, idKind: "lookup", sourceId: item.sourceId, name: item.name, targetId: done.id, how: "created" });
    const shown = item.uses ? `${item.name} (id ${done.id}), used by ${item.uses.length > 0 ? and(item.uses) : "no unit of the bundle"}` : `${item.name} (id ${done.id})`;
    (item.uses ? tally.empties : tally.exists).push(shown);
    if (upload) tally.notes.push(STEP_TEXT.fileRoute(item.name, bytes.byteLength, upload));
    progress(step, at, total, STEP_TEXT.counting(item.name));
    const read = await readBack(done.id);
    if (done.kind === "found") {
      const rowsOnly = done.result.kind === "invalid" && done.result.issues.some(({ message }) => message.includes(ROWS_MESSAGE));
      if (read.ok && rowsOnly && read.data.rowCount === body.rows.length) return undefined;
      return { state: "failed", reason: `${done.reason} A lookup of this name is now on the target, id ${done.id}. Assist added it to the import map and did not create it again. Check its rows on the target, then run the import again.` };
    }
    if (!read.ok) return { state: "outcome unknown", reason: `Assist created ${label} and could not read it back.` };
    return counted(read.data.rowCount);
  };

  const lookupItems = (step: ImportStep): LookupItem[] | { noJoin: string } => {
    if (step.kind === "empty-lookups") {
      return review.mappings
        .filter((mapping): mapping is ReviewedMapping & { create: { kind: "empty-lookup"; columns: unknown[] } } => mapping.state === "create" && mapping.create?.kind === "empty-lookup")
        .filter((mapping) => !leftOut.has(`empty-lookup:${mapping.key}`) && want(mapping.key))
        .map((mapping) => ({
          key: mapping.key,
          sourceId: mapping.sourceId,
          name: mapping.name,
          body: { displayName: mapping.name, organiseDirectory: null, columns: mapping.create.columns, rows: [] },
          uses: mapping.uses.map(({ label }) => label),
        }));
    }
    const items: LookupItem[] = [];
    for (const record of stepRecords(step, "lookup")) {
      const key = mappingKey("lookup", record.unit.sourceId);
      if (byKey.get(key)?.state === "matched" || byKey.get(key)?.create?.kind === "empty-lookup" || !want(key)) continue;
      const source = isObject(record.body) ? record.body : {};
      const name = typeof source.displayName === "string" ? source.displayName : String(record.unit.sourceId);
      let body: Json = source;
      if (record.unit.parts !== undefined) {
        // A later part: the step of part 0 sent the whole lookup.
        if (record.unit.part !== 0) {
          items.push({ key, sourceId: record.unit.sourceId, name });
          continue;
        }
        const joined = joinLookupParts(records.filter((other) => other.unit.kind === "lookup" && other.unit.sourceId === record.unit.sourceId));
        if (!joined.ok || !isObject(joined.body)) return { noJoin: name };
        body = joined.body;
      }
      items.push({
        key,
        sourceId: record.unit.sourceId,
        name,
        body: {
          displayName: name,
          organiseDirectory: typeof body.organiseDirectory === "string" ? body.organiseDirectory : null,
          columns: Array.isArray(body.columns) ? body.columns : [],
          rows: Array.isArray(body.rows) ? body.rows : [],
        },
      });
    }
    return items;
  };

  const lookupsStep = (step: ImportStep) => async (): Promise<StepOutcome> => {
    save();
    const tally = new Tally();
    const items = lookupItems(step);
    if (!Array.isArray(items)) return tally.outcome({ state: "failed", reason: STEP_TEXT.noJoin(items.noJoin) });
    if (items.length === 0 && only) return { state: "done", message: STEP_TEXT.onlyOther };
    progress(step, 0, items.length);
    for (const [at, item] of items.entries()) {
      const stop = await writeLookup(step, item, tally, at, items.length);
      if (stop) return tally.outcome(stop);
      progress(step, at + 1, items.length);
    }
    return tally.outcome();
  };

  const ENDORSEMENT_TEXT = ["title", "body", "type", "identifier"] as const;

  const endorsementsStep = (step: ImportStep) => async (): Promise<StepOutcome> => {
    save();
    const tally = new Tally();
    // Slice 10 Task 9: a held endorsement that maps to an endorsement of the existing scheme is used, not created.
    const used = new Set((plan.endorsementMatches ?? []).map(({ key }) => key));
    const list = stepRecords(step, "endorsement").filter((record) => want(mappingKey("endorsement", record.unit.sourceId)) && !used.has(planUnitKey(record.unit)));
    if (list.length === 0 && only) return { state: "done", message: STEP_TEXT.onlyOther };
    progress(step, 0, list.length);
    const scheme = entryOf(map, schemeKey);
    if (!scheme) return tally.outcome({ state: "failed", reason: "The import map has no scheme, so Assist created no endorsement." });
    const mapped = targetsOf("endorsement");
    // The endorsements of the new scheme, read once, when the step has an endorsement to create (review O1).
    let onScheme: Json[] | undefined;
    if (list.some((record) => !entryOf(map, mappingKey("endorsement", record.unit.sourceId)))) {
      const found = await getEndorsementRecords(reads, scheme.targetId);
      if (!found.ok) return tally.outcome({ state: "failed", reason: `Assist could not read the endorsements of the new scheme. ${found.kind === "dropped" ? "" : failureText(found.kind, found.status)}`.trim() });
      onScheme = found.data.items;
    }
    for (const [at, record] of list.entries()) {
      const source = isObject(record.body) ? record.body : {};
      const identifier = typeof source.identifier === "string" ? source.identifier : String(record.unit.sourceId);
      const label = `endorsement ${identifier}`;
      const key = mappingKey("endorsement", record.unit.sourceId);
      const sourceInsurer = source.insurerId;
      let insurerId = 0;
      if (sourceInsurer !== 0 && sourceInsurer !== undefined && sourceInsurer !== null) {
        const target = entryOf(map, mappingKey("insurer", sourceInsurer as SourceId))?.targetId;
        if (target === undefined) return tally.outcome({ state: "failed", reason: `The import map has no target for insurer ${String(sourceInsurer)} of ${label}.` });
        insurerId = target;
      }
      const body: Json = { schemeId: scheme.targetId, insurerId };
      for (const field of ENDORSEMENT_TEXT) if (Object.hasOwn(source, field)) body[field] = source[field];
      const known = entryOf(map, key);
      if (known) {
        const read = await getEndorsement(reads, known.targetId);
        if (!read.ok) return tally.outcome(read.kind === "http" && read.status === 404 ? missing(step, key, label, known.targetId) : { state: "failed", reason: `Assist could not read ${label} (id ${known.targetId}). ${failureText(read.kind, read.status)}` });
        tally.compare(`Endorsement ${identifier}`, body, read.data);
        tally.kept.push(`${identifier} (id ${known.targetId})`);
        progress(step, at + 1, list.length);
        continue;
      }
      const same = (onScheme ?? []).find((item) => item.identifier === identifier && item.insurerId === insurerId && !mapped.has(item.endorsementLibId as number));
      if (same) return tally.outcome({ state: "outcome unknown", reason: STEP_TEXT.lostSave(identifier, same.endorsementLibId as number) });
      const refused = refusedBody(label, body, record);
      if (refused) return tally.outcome({ state: "failed", reason: refused });
      const result = await write(() => createEndorsement(writes, body as EndorsementCreateBody));
      if (!result.ok) {
        const reason = `SchemeServe did not confirm the create of ${label}. ${createFailure(result)}`;
        if (result.kind === "invalid" || notSent(result.kind)) return tally.outcome({ state: "failed", reason });
        // Core does not keep identifiers unique, so read the endorsements of the new scheme for this identifier and
        // insurer that the map does not have.
        const found = await getEndorsementRecords(reads, scheme.targetId);
        if (!found.ok) return tally.outcome({ state: "outcome unknown", reason: `${reason} Assist could not read the endorsements of the new scheme. The endorsement may exist on the target.` });
        const added = found.data.items.filter((item) => item.identifier === identifier && item.insurerId === insurerId && !mapped.has(item.endorsementLibId as number));
        if (added.length === 1) {
          const id = added[0].endorsementLibId as number;
          keep({ key, idKind: "endorsement", sourceId: record.unit.sourceId, name: identifier, targetId: id, how: "created" });
          tally.exists.push(`${identifier} (id ${id})`);
          return tally.outcome({ state: "outcome unknown", reason: `${reason} An endorsement ${identifier} is now on the new scheme, id ${id}. Assist added it to the import map and did not create it again.${nextConfirm(result.kind)}` });
        }
        return tally.outcome({
          state: "outcome unknown",
          reason: `${reason} ${added.length === 0 ? `Assist found no endorsement ${identifier} on the new scheme that the map does not have.` : `The new scheme has ${added.length} such endorsements.`} Assist did not create ${identifier} or any later endorsement of this step.${added.length === 0 ? nextConfirm(result.kind) : ""}`,
        });
      }
      keep({ key, idKind: "endorsement", sourceId: record.unit.sourceId, name: identifier, targetId: result.data.id, how: "created" });
      mapped.add(result.data.id);
      tally.exists.push(`${identifier} (id ${result.data.id})`);
      tally.compare(`Endorsement ${identifier}`, body, result.data.record);
      progress(step, at + 1, list.length);
    }
    return tally.outcome();
  };

  // The fields of a template body that Core sets, or that hold a source id or the file. The write check refuses a body
  // with any of them (DocumentTemplatesApi/Models/DocumentTemplate.cs:64, :133-186).
  const TEMPLATE_SET_BY_CORE = ["documentTemplateId", "importTemplateId", "masterAccountId", "accountId", "fileLocationAccountId", "history", "fileExtension", "fileUrl", "file"];

  // The read-back of one template: each field of the create body against Core's record, the file extension, and the
  // file link. Gives the names of the fields that differ, with no value.
  const compareTemplate = (tally: Tally, name: string, body: Json, read: TemplateRecord, extension: string): string[] => {
    const differ: string[] = [];
    const add = (field: string, intended: unknown, back: unknown, matches: boolean) => {
      tally.row(`Template ${name}: ${field}`, intended, back, matches);
      if (!matches) differ.push(`template ${name}: ${field}`);
    };
    for (const [field, value] of Object.entries(body)) add(field, value, read.record[field], same(value, read.record[field]));
    add("file extension", extension, read.record.fileExtension, read.record.fileExtension === extension);
    add("file", "stored", read.fileStored ? "stored" : "none", read.fileStored);
    return differ;
  };

  const templatesStep = (step: ImportStep) => async (): Promise<StepOutcome> => {
    save();
    const tally = new Tally();
    const list = stepRecords(step, "template").filter((record) => want(mappingKey("template", record.unit.sourceId)));
    if (list.length === 0 && only) return { state: "done", message: STEP_TEXT.onlyOther };
    progress(step, 0, list.length);
    const scheme = entryOf(map, schemeKey);
    if (!scheme) return tally.outcome({ state: "failed", reason: "The import map has no scheme, so Assist created no template." });
    const mapped = targetsOf("template");
    const readOnScheme = async (): Promise<DocumentTemplateItem[] | Stop> => {
      const found = await getDocumentTemplates(reads, scheme.targetId);
      if (!found.ok) return { state: "failed", reason: `Assist could not read the templates of the new scheme. ${found.kind === "dropped" ? "" : failureText(found.kind, found.status)}`.trim() };
      return found.data.items;
    };
    // The templates of the new scheme, read once, when the step has a template to create.
    let onScheme: DocumentTemplateItem[] = [];
    if (list.some((record) => !entryOf(map, mappingKey("template", record.unit.sourceId)))) {
      const read = await readOnScheme();
      if (!Array.isArray(read)) return tally.outcome(read);
      onScheme = read;
    }
    const differ: string[] = [];
    // Slice 10 Task 13: the templates whose type the person set to that of the file, as the plan offered.
    const typeSet = new Set((plan.templateTypes ?? []).filter(({ set }) => set).map(({ key }) => key));
    // Slice 10 Task 14: the file to upload, with each source id token that has a target id in the import map changed.
    // The held bytes go when no token changes. The notes name each change and warning, after the attach.
    const riskGroupIds = bundleRiskGroupIds(manifest, records);
    const fileToUpload = (name: string, file: { extension: string; bytes: Uint8Array }) => {
      const mapped = mapTemplateFile(name, file.extension, file.bytes, riskGroupIds, mapResolver(map));
      return { ...file, bytes: mapped.bytes, notes: templateIdNotes(mapped.result, "result") };
    };

    // The upload of the file. The file goes as raw bytes, so the request is the size of the file.
    const upload = async (label: string, bytes: Uint8Array, extension: string, created: boolean): Promise<{ ok: true; ids: TemplateUploadIds } | { ok: false; stop: Stop }> => {
      const sent = await write(() => uploadFile(writes, { name: `documenttemplate.${extension}`, content: new Blob([bytes as BlobPart]) }));
      if (sent.ok) return { ok: true, ids: sent.data };
      // FileUploadsApi sets no request size limit (FileUploadsApi/Startup.cs:33-41) and checks no size
      // (BLL/FileUploadsService.cs:69-70, :198-210). So a 413 comes from a server in front of Core, before Core runs.
      if (sent.kind === "http" && sent.status === 413) return { ok: false, stop: { state: "failed", reason: STEP_TEXT.fileTooLarge(label, bytes.byteLength, created) } };
      const after = created ? "The template is on the target with no file. Run the import again to upload the file." : `The template was not created.${nextConfirm(sent.kind)}`;
      return { ok: false, stop: { state: "failed", reason: `SchemeServe did not confirm the upload of the file of ${label}. ${failureText(sent.kind, "status" in sent ? sent.status : undefined)} ${after}` } };
    };

    // The attach of the upload, then the read-back. A failure that may have been sent reads the template: when Core
    // gives a file link, the attach took effect.
    const attachAndRead = async (label: string, name: string, id: number, ids: TemplateUploadIds, body: Json, extension: string): Promise<Stop | undefined> => {
      const attached = await write(() => attachTemplateFile(writes, id, ids));
      let read: Awaited<ReturnType<typeof getTemplateRecord>> | undefined;
      if (!attached.ok) {
        const reason = `SchemeServe did not confirm the attach of the file of ${label} (id ${id}). ${createFailure(attached)}`;
        if (attached.kind === "invalid" || notSent(attached.kind)) return { state: "failed", reason: `${reason} The template has no file. Run the import again to upload the file. ${STEP_TEXT.unusedUpload(ids)}` };
        // The read after the failure is also the read-back, when it gives a file link (review N4).
        read = await getTemplateRecord(reads, id);
        if (!read.ok || !read.data.fileStored) {
          return { state: "outcome unknown", reason: `${reason} Assist found no file on the template. Run the import again: it reads the template, and uploads the file again only when the template has none. ${STEP_TEXT.unusedUpload(ids)}` };
        }
      }
      read ??= await getTemplateRecord(reads, id);
      if (!read.ok) return { state: "outcome unknown", reason: `Assist attached the file of ${label} and could not read the template back. ${failureText(read.kind, "status" in read ? read.status : undefined)}` };
      differ.push(...compareTemplate(tally, name, body, read.data, extension));
      if (!read.data.fileStored) return { state: "failed", reason: STEP_TEXT.noFile(label) };
      return undefined;
    };

    for (const [at, record] of list.entries()) {
      const held = isObject(record.body) ? record.body : {};
      const name = typeof held.name === "string" ? held.name : String(record.unit.sourceId);
      const label = `template ${name}`;
      // The change runs again on the body, so that only a change that code offers can go in the create.
      const typeChange = typeSet.has(planUnitKey(record.unit)) ? fileTypeChange(held) : undefined;
      const source = typeChange ? withFileType(held) : held;
      const key = mappingKey("template", record.unit.sourceId);
      const sourceInsurer = source.insurerId;
      let insurerId = 0;
      if (sourceInsurer !== 0 && sourceInsurer !== undefined && sourceInsurer !== null) {
        const target = entryOf(map, mappingKey("insurer", sourceInsurer as SourceId))?.targetId;
        if (target === undefined) return tally.outcome({ state: "failed", reason: `The import map has no target for insurer ${String(sourceInsurer)} of ${label}.` });
        insurerId = target;
      }
      const body: Json = {};
      for (const field of TEMPLATE_FIELDS) if (field !== "schemeId" && field !== "insurerId" && Object.hasOwn(source, field)) body[field] = source[field];
      body.schemeId = scheme.targetId;
      body.insurerId = insurerId;
      const known = entryOf(map, key);
      if (known) {
        const read = await getTemplateRecord(reads, known.targetId);
        if (!read.ok) return tally.outcome(read.kind === "http" && read.status === 404 ? missing(step, key, label, known.targetId) : { state: "failed", reason: `Assist could not read ${label} (id ${known.targetId}). ${failureText(read.kind, "status" in read ? read.status : undefined)}` });
        tally.kept.push(`${name} (id ${known.targetId})`);
        if (!read.data.fileStored) {
          // An earlier run created the template, and its file did not reach it. Upload and attach the file again.
          const file = templateFileOf(source, label);
          if (!file.ok) {
            // Review of Task 13: an earlier run set the type to that of the file, and the person removed the change.
            const offer = typeChange ? undefined : fileTypeChange(held);
            if (offer && read.data.record.type === offer.to) return tally.outcome({ state: "failed", reason: TEMPLATE_TYPE_TEXT.targetHas(name, known.targetId, offer) });
            return tally.outcome({ state: "failed", reason: file.reason });
          }
          const changed = fileToUpload(name, file);
          const sent = await upload(label, changed.bytes, file.extension, true);
          if (!sent.ok) return tally.outcome(sent.stop);
          const stop = await attachAndRead(label, name, known.targetId, sent.ids, body, file.extension);
          if (stop) return tally.outcome(stop);
          tally.notes.push(...changed.notes);
          if (typeChange) tally.notes.push(TEMPLATE_TYPE_TEXT.result(name, typeChange));
        } else {
          differ.push(...compareTemplate(tally, name, body, read.data, typeof source.file === "object" && source.file !== null ? String((source.file as Json).fileExtension) : ""));
        }
        progress(step, at + 1, list.length);
        continue;
      }
      // The checks before any write of this template: the type and the file, then the write check of the body.
      const file = templateFileOf(source, label);
      if (!file.ok) return tally.outcome({ state: "failed", reason: file.reason });
      const refused = refusedBody(label, body, record, TEMPLATE_SET_BY_CORE);
      if (refused) return tally.outcome({ state: "failed", reason: refused });
      const lost = onScheme.find((item) => item.name !== null && sameName(item.name, name) && item.insurerId === insurerId && !mapped.has(item.documentTemplateId));
      if (lost) return tally.outcome({ state: "outcome unknown", reason: STEP_TEXT.lostTemplate(name, lost.documentTemplateId) });
      const changed = fileToUpload(name, file);
      const sent = await upload(label, changed.bytes, file.extension, false);
      if (!sent.ok) return tally.outcome(sent.stop);
      const created = await write(() => createDocumentTemplate(writes, body as TemplateCreateBody));
      if (!created.ok) {
        const reason = `SchemeServe did not confirm the create of ${label}. ${createFailure(created)}`;
        const unused = STEP_TEXT.unusedUpload(sent.ids);
        if (created.kind === "invalid" || notSent(created.kind)) return tally.outcome({ state: "failed", reason: `${reason} It was not created. ${unused}` });
        // The create may have left the template. Read the templates of the new scheme for one of this name and insurer
        // that neither the map nor the read before the create has.
        const after = await readOnScheme();
        if (!Array.isArray(after)) return tally.outcome({ state: "outcome unknown", reason: `${reason} ${after.reason} The template may exist on the target. ${unused}` });
        const seen = new Set(onScheme.map(({ documentTemplateId }) => documentTemplateId));
        const added = after.filter((item) => item.name !== null && sameName(item.name, name) && item.insurerId === insurerId && !mapped.has(item.documentTemplateId) && !seen.has(item.documentTemplateId));
        if (added.length === 1) {
          const id = added[0].documentTemplateId;
          keep({ key, idKind: "template", sourceId: record.unit.sourceId, name, targetId: id, how: "created" });
          tally.exists.push(`${name} (id ${id})`);
          return tally.outcome({ state: "outcome unknown", reason: `${reason} A template ${name} is now on the new scheme, id ${id}. Assist added it to the import map and did not attach the file. Run the import again to attach the file. ${unused}` });
        }
        return tally.outcome({ state: "outcome unknown", reason: `${reason} ${added.length === 0 ? `Assist found no new template ${name} on the new scheme.` : `The new scheme has ${added.length} new templates of this name.`} Assist did not create ${name} or any later template of this step.${added.length === 0 ? nextConfirm(created.kind) : ""} ${unused}` });
      }
      keep({ key, idKind: "template", sourceId: record.unit.sourceId, name, targetId: created.data.id, how: "created" });
      mapped.add(created.data.id);
      tally.exists.push(`${name} (id ${created.data.id})`);
      if (typeChange) tally.notes.push(TEMPLATE_TYPE_TEXT.result(name, typeChange));
      const stop = await attachAndRead(label, name, created.data.id, sent.ids, body, file.extension);
      if (stop) return tally.outcome(stop);
      tally.notes.push(...changed.notes);
      progress(step, at + 1, list.length);
    }
    if (differ.length > 0) return tally.outcome({ state: "failed", reason: STEP_TEXT.templateDiffers(differ) });
    return tally.outcome();
  };

  // The question-set unit and the kept pages of the question-set step, in the order of the set.
  const setRecords = (step: ImportStep) => {
    const settings = stepRecords(step, "question-set")[0];
    return { settings, pages: stepRecords(step, "page") };
  };
  const savedKey = (settings: BundleRecord) => mappingKey("question-set", settings.unit.sourceId);
  // The key of the publish in the import map. It names no source item, so it has no source id.
  const publishKey = (settings: BundleRecord) => `publish:${savedKey(settings)}`;

  // The checks of a read of the set: each page, question, and risk group of the save body, and no source template or
  // lookup id. Gives the reason of a failure, or undefined.
  const checkRead = (tally: Tally, sent: SaveBody, read: unknown, what: string): string | undefined => {
    const label = what === "saved set" ? "Question set" : what === "first saved set" ? "First save" : what === "first published set" ? "First publish" : "Published set";
    const checked = checkSet(sent, read, label);
    for (const row of checked.rows) tally.row(row.field, row.intended, row.readBack, row.matches);
    const left = sourceIdsLeft(read, index, map);
    if (left.length > 0) tally.row(`${label}: source ids`, [], left, false);
    const reasons = [...(checked.missing.length > 0 ? [STEP_TEXT.setMissing(what, checked.missing)] : []), ...(left.length > 0 ? [STEP_TEXT.setSourceIds(what, left)] : [])];
    return reasons.length > 0 ? reasons.join(" ") : undefined;
  };

  // The save body of the set with the ids of the import map now.
  const saveBodyOf = (settings: BundleRecord, pages: readonly BundleRecord[]) => questionSetSaveBody(settings, pages, pickResolver(map, review.mappings));

  // The risk group records of the new scheme after a publish (GET /riskgroups/scheme/{id},
  // RiskGroupsApi/Controllers/RiskGroupsController.cs:43-46). Each risk group of the set joins the import map with the
  // id of the one record of its exact name, as Publish matches it (QuestionSetsApi/DAL/QuestionSetsData.cs:478). None
  // or two records of a name, or a map entry with another id, is a reason to fail.
  const groupsOfSet = (settings: BundleRecord): { sourceId: SourceId; name: string }[] =>
    settings.sourceIds.flatMap((slot) => (slot.idKind === "risk-group" && /^riskGroups\.[0-9]+\.id$/.test(slot.path) && slot.name !== undefined ? [{ sourceId: slot.sourceId, name: slot.name }] : []));
  const mapRiskGroups = async (tally: Tally, groups: readonly { sourceId: SourceId; name: string }[], schemeId: number): Promise<{ stop?: Stop; reasons: string[] }> => {
    const records = await listSchemeRiskGroups(reads, schemeId);
    if (!records.ok) return { stop: { state: "outcome unknown", reason: `Assist could not read the risk groups of the new scheme. ${failureText(records.kind, "status" in records ? records.status : undefined)}` }, reasons: [] };
    const reasons: string[] = [];
    for (const slot of groups) {
      const named = records.data.filter((record) => record.name === slot.name);
      const key = mappingKey("risk-group", slot.sourceId);
      const entry = entryOf(map, key);
      if (named.length !== 1) {
        tally.row(`Risk group ${slot.name}: record`, "one record", named.map(({ riskGroupId }) => riskGroupId), false);
        reasons.push(STEP_TEXT.riskGroupRecord(slot.name, named.length));
        continue;
      }
      const id = named[0].riskGroupId;
      if (entry && entry.targetId !== id) {
        tally.row(`Risk group ${slot.name}: record`, entry.targetId, id, false);
        reasons.push(`The import map names risk group ${slot.name} as id ${entry.targetId}, and the new scheme has it as id ${id}.`);
        continue;
      }
      tally.row(`Risk group ${slot.name}: record`, "one record", id, true);
      if (!entry) keep({ key, idKind: "risk-group", sourceId: slot.sourceId, name: slot.name, targetId: id, how: "created" });
    }
    return { reasons };
  };

  // One save of a set body, with the write check of each part first. Gives a stop, or the set that Core read again.
  const sendSave = async (tally: Tally, schemeId: number, built: Extract<ReturnType<typeof questionSetSaveBody>, { ok: true }>): Promise<{ stop: Stop } | { data: unknown }> => {
    for (const part of built.parts) {
      const refused = refusedBody("the question set", part.body, part.record);
      if (refused) return { stop: { state: "failed", reason: refused } };
    }
    const saved = await write(() => saveQuestionSet(writes, schemeId, built.body as unknown as QuestionSet));
    if (!saved.ok) {
      if (saved.kind === "invalid") return { stop: { state: "failed", reason: STEP_TEXT.saveRefused(saved.issues) } };
      if (notSent(saved.kind)) return { stop: { state: "failed", reason: STEP_TEXT.saveNotSent } };
      return { stop: { state: "outcome unknown", reason: STEP_TEXT.saveUnknown } };
    }
    tally.exists.push(`a saved question set of scheme ${schemeId}, with ${built.body.questionPages.length} ${built.body.questionPages.length === 1 ? "page" : "pages"}`);
    return { data: saved.data };
  };

  // The first pass of two (Nic, 2026-11-30): save the set less each item that names a risk group by id in text
  // (firstPassOf in import-set.ts), publish it, which creates the risk groups, and read their new ids into the map. Each
  // write joins the import map, so that a second run repeats none. Gives a stop, or undefined to go on.
  const firstPass = async (tally: Tally, settings: BundleRecord, pages: readonly BundleRecord[], schemeId: number): Promise<Stop | undefined> => {
    const saveKey = `save1:${savedKey(settings)}`;
    const publishKey1 = `publish1:${savedKey(settings)}`;
    if (!entryOf(map, publishKey1)) {
      if (!entryOf(map, saveKey)) {
        const first = firstSaveOf(settings, pages);
        if (!first.ok) return { state: "failed", reason: first.reason };
        if (first.leftOut.length > 0) tally.notes.push(FIRST_SAVE_TEXT.leftOut(first.leftOut));
        const built = questionSetSaveBody(first.settings, first.pages, pickResolver(map, review.mappings));
        if (!built.ok) return { state: "failed", reason: STEP_TEXT.setBlocked(built.blocked) };
        const sent = await sendSave(tally, schemeId, built);
        if ("stop" in sent) return sent.stop;
        // The map holds the first save only after its check passes, so that a later run never publishes a first save
        // that failed its check: it saves it again, which replaces it (re-review R1).
        const differ = checkRead(tally, built.body, sent.data, "first saved set");
        if (differ) return { state: "failed", reason: differ };
        keep({ key: saveKey, idKind: "question-set", sourceId: settings.unit.sourceId, name: "First save of the question set", targetId: schemeId, how: "created" });
      }
      const published = await write(() => publishQuestionSet(writes, schemeId));
      if (!published.ok) {
        if (notSent(published.kind)) return { state: "failed", reason: STEP_TEXT.publishNotSent };
        return { state: "outcome unknown", reason: STEP_TEXT.publishUnknown };
      }
      const id = isObject(published.data) ? published.data.questionSetId : undefined;
      if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) return { state: "outcome unknown", reason: STEP_TEXT.noPublishedId };
      keep({ key: publishKey1, idKind: "question-set", sourceId: null, name: "First publish of the question set", targetId: id, how: "created" });
      tally.exists.push(`the first published question set ${id}`);
    }
    const groups = await mapRiskGroups(tally, groupsOfSet(settings), schemeId);
    if (groups.stop) return groups.stop;
    if (groups.reasons.length > 0) return { state: "failed", reason: groups.reasons.join(" ") };
    return undefined;
  };

  // The question-set save (Task 11). Core's POST saves the whole set over the default set of the new scheme, and gives
  // the set that it reads again (QuestionSetsApi/DAL/QuestionSetsData.cs:123-131). The import map then holds the save,
  // so that a second run reads and checks the saved set, and does not save again. A set that names a risk group by id
  // in text saves in two passes, with a first Publish between them (firstPass). The second save is checked like a
  // single save, and the publish step publishes again.
  // Slice 10 Task 18: the pages that an import into an existing scheme adds, and their Publish (add-pages-step.ts).
  const addPagesRun = (step: ImportStep, tally: Tally): AddPagesRun => ({
    plan,
    records,
    leftOut,
    reads,
    map: () => map,
    keep,
    resolve: () => pickResolver(map, review.mappings),
    sendSave: (schemeId, built) => sendSave(tally, schemeId, built),
    publish: async (schemeId) => {
      const published = await write(() => publishQuestionSet(writes, schemeId));
      if (!published.ok) return { stop: notSent(published.kind) ? { state: "failed", reason: STEP_TEXT.publishNotSent } : { state: "outcome unknown", reason: STEP_TEXT.publishUnknown } };
      const id = isObject(published.data) ? published.data.questionSetId : undefined;
      return typeof id === "number" && Number.isSafeInteger(id) && id >= 1 ? { id } : { stop: { state: "outcome unknown", reason: STEP_TEXT.noPublishedId } };
    },
    row: (field, intended, readBack, matches) => tally.row(field, intended, readBack, matches),
    kept: (text) => tally.kept.push(text),
    exists: (text) => tally.exists.push(text),
    blockedText: (blocked) => STEP_TEXT.setBlocked(blocked),
    progress: (done, total) => progress(step, done, total),
  });

  const questionSetStep = (step: ImportStep) => async (): Promise<StepOutcome> => {
    save();
    const tally = new Tally();
    if (only) return { state: "done", message: STEP_TEXT.onlyOther };
    if (plan.later?.existing) return tally.outcome(await runAddPages(addPagesRun(step, tally)));
    const { settings, pages } = setRecords(step);
    if (!settings) return tally.outcome({ state: "failed", reason: "The step has no question-set settings, so Assist did not save the question set." });
    const scheme = entryOf(map, schemeKey);
    if (!scheme) return tally.outcome({ state: "failed", reason: "The import map has no scheme, so Assist did not save the question set." });
    progress(step, 0, 1);
    const known = entryOf(map, savedKey(settings));
    if (!known && [settings, ...pages].some(holdsRiskGroupText)) {
      const stop = await firstPass(tally, settings, pages, scheme.targetId);
      if (stop) return tally.outcome(stop);
    }
    const built = saveBodyOf(settings, pages);
    if (!built.ok) return tally.outcome({ state: "failed", reason: STEP_TEXT.setBlocked(built.blocked) });
    if (known) {
      const read = await getQuestionSet(reads, scheme.targetId, "saved");
      if (!read.ok) return tally.outcome({ state: "failed", reason: `Assist could not read the saved set of the new scheme. ${failureText(read.kind, "status" in read ? read.status : undefined)}` });
      tally.kept.push(`the saved question set of scheme ${scheme.targetId}`);
      const differ = checkRead(tally, built.body, read.data, "saved set");
      progress(step, 1, 1);
      return differ ? tally.outcome({ state: "failed", reason: differ }) : tally.outcome();
    }
    const sent = await sendSave(tally, scheme.targetId, built);
    if ("stop" in sent) return tally.outcome(sent.stop);
    keep({ key: savedKey(settings), idKind: "question-set", sourceId: settings.unit.sourceId, name: "Saved question set", targetId: scheme.targetId, how: "created" });
    const differ = checkRead(tally, built.body, sent.data, "saved set");
    progress(step, 1, 1);
    return differ ? tally.outcome({ state: "failed", reason: differ }) : tally.outcome();
  };

  // Publish, when the person ticked it (Nic, 2026-11-29), or when the bundle names a risk group by id, which makes
  // Publish required (Nic, 2026-11-30). After two passes this is the second publish. With no query, Core publishes the saved file
  // (QuestionSetsController.cs:192-221, QuestionSetsApi/DAL/QuestionSetsData.cs:68-71, :98-121). Publish creates a
  // risk group record for each new risk group name of the set, and deletes the others but Main (:467-531). It is not
  // one transaction, so a failure after the send is "outcome unknown". Then Assist reads the published set and the risk
  // group records (GET /riskgroups/scheme/{id}, RiskGroupsApi/Controllers/RiskGroupsController.cs:43-46), and puts the
  // new id of each risk group of the set in the import map by its exact name, as Publish matches it (:478). The rules
  // step then maps each risk-group id through the map.
  // The publish of a later batch (review R2 of Task 12): the question-set batch ran in an earlier session without
  // Publish, so the map has the saved set and no risk-group id. Publish with no query publishes the saved file, which
  // the earlier run saved and checked. Then Assist reads the risk group records and maps each held risk group of the
  // bundle by its exact name, as Task 11 does. No save body is in memory, so the published set is not compared here.
  const laterPublishStep = async (step: ImportStep, tally: Tally): Promise<StepOutcome> => {
    const scheme = entryOf(map, schemeKey);
    const setUnit = manifest.units.find(({ kind }) => kind === "question-set");
    const saved = setUnit ? entryOf(map, mappingKey("question-set", setUnit.sourceId)) : undefined;
    if (!scheme || !setUnit || !saved) return tally.outcome({ state: "failed", reason: STEP_TEXT.noSavedSet });
    progress(step, 0, 1);
    const key = `publish:${mappingKey("question-set", setUnit.sourceId)}`;
    const known = entryOf(map, key);
    if (known) tally.kept.push(`the published question set ${known.targetId}`);
    else {
      const published = await write(() => publishQuestionSet(writes, scheme.targetId));
      if (!published.ok) {
        if (notSent(published.kind)) return tally.outcome({ state: "failed", reason: STEP_TEXT.publishNotSent });
        return tally.outcome({ state: "outcome unknown", reason: STEP_TEXT.publishUnknown });
      }
      const id = isObject(published.data) ? published.data.questionSetId : undefined;
      if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) return tally.outcome({ state: "outcome unknown", reason: STEP_TEXT.noPublishedId });
      keep({ key, idKind: "question-set", sourceId: null, name: "Published question set", targetId: id, how: "created" });
      tally.exists.push(`the published question set ${id}`);
    }
    const held = manifest.references.flatMap((reference) => (reference.kind === "risk-group" && reference.held && reference.sourceId !== null ? [{ sourceId: reference.sourceId, name: reference.name }] : []));
    const groups = await mapRiskGroups(tally, held, scheme.targetId);
    if (groups.stop) return tally.outcome(groups.stop);
    progress(step, 1, 1);
    return groups.reasons.length > 0 ? tally.outcome({ state: "failed", reason: groups.reasons.join(" ") }) : tally.outcome();
  };

  const publishStep = (step: ImportStep) => async (): Promise<StepOutcome> => {
    save();
    const tally = new Tally();
    if (only) return { state: "done", message: STEP_TEXT.onlyOther };
    if (plan.later?.existing) return tally.outcome(await runAddPagesPublish(addPagesRun(step, tally)));
    if (plan.later && !plan.steps.some(({ kind }) => kind === "question-set")) return laterPublishStep(step, tally);
    const draft = plan.steps.find((item) => item.kind === "question-set" && item.included);
    const { settings, pages } = draft ? setRecords(draft) : { settings: undefined, pages: [] };
    const scheme = entryOf(map, schemeKey);
    if (!settings || !scheme || !entryOf(map, savedKey(settings))) return tally.outcome({ state: "failed", reason: STEP_TEXT.noSavedSet });
    progress(step, 0, 1);
    const built = saveBodyOf(settings, pages);
    if (!built.ok) return tally.outcome({ state: "failed", reason: STEP_TEXT.setBlocked(built.blocked) });
    const known = entryOf(map, publishKey(settings));
    if (known) tally.kept.push(`the published question set ${known.targetId}`);
    else {
      const published = await write(() => publishQuestionSet(writes, scheme.targetId));
      if (!published.ok) {
        if (notSent(published.kind)) return tally.outcome({ state: "failed", reason: STEP_TEXT.publishNotSent });
        return tally.outcome({ state: "outcome unknown", reason: STEP_TEXT.publishUnknown });
      }
      const id = isObject(published.data) ? published.data.questionSetId : undefined;
      if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) return tally.outcome({ state: "outcome unknown", reason: STEP_TEXT.noPublishedId });
      keep({ key: publishKey(settings), idKind: "question-set", sourceId: null, name: "Published question set", targetId: id, how: "created" });
      tally.exists.push(`the published question set ${id}`);
    }
    const read = await getQuestionSet(reads, scheme.targetId, "published");
    if (!read.ok) return tally.outcome({ state: "outcome unknown", reason: `Assist could not read the published set back. ${failureText(read.kind, "status" in read ? read.status : undefined)}` });
    const differ = checkRead(tally, built.body, read.data, "published set");
    if (differ) return tally.outcome({ state: "failed", reason: differ });

    const groups = await mapRiskGroups(tally, groupsOfSet(settings), scheme.targetId);
    if (groups.stop) return tally.outcome(groups.stop);
    progress(step, 1, 1);
    return groups.reasons.length > 0 ? tally.outcome({ state: "failed", reason: groups.reasons.join(" ") }) : tally.outcome();
  };

  // The rules of the new scheme, as GET /rules?Schemes={id} gives them, with their content (src/client/rules.ts).
  type TargetRule = { id: number; rule: Json };
  const rulesOnScheme = async (schemeId: number): Promise<TargetRule[] | Stop> => {
    const found = await getRules(reads, schemeId);
    if (!found.ok) return { state: "failed", reason: `Assist could not read the rules of the new scheme. ${failureText(found.kind, "status" in found ? found.status : undefined)}` };
    if (!Array.isArray(found.data)) return { state: "failed", reason: "Assist could not read the rules of the new scheme. The answer is not a list." };
    return found.data.flatMap((rule) => (isObject(rule) && typeof rule.ruleId === "number" && Number.isSafeInteger(rule.ruleId) ? [{ id: rule.ruleId, rule }] : []));
  };

  // The rules (Task 11). Each rule is created on the new scheme with every id of its slots remapped through the import
  // map (remap.ts): the insurer (0 stays 0), lookups in In_File and Not_In_File test values and in tokens, templates
  // in DOCUMENTTEMPLATE_ID_ tokens, risk groups, and the condition and action types by the same id. An endorsement is
  // named by its identifier and a document by its DocumentName, which stay as text. POST /rules/ takes one rule and
  // gives the rule that Core reads again (RulesApi/BLL/RulesService.cs:25-29), which is the read-back.
  //
  // The resume identity: a rule has no name. The import map holds each created rule by its source id, saved at once
  // after the create, before the next write. A second run reads each rule of the map and creates no rule again. Before
  // the first create, the step reads the rules of the new scheme once. A rule there with the content of a rule to
  // create, that the map does not have, stops the step: an earlier run may have created it and lost the save of the
  // map. After a create with no clear answer, the step reads the rules again: one new rule with the content joins the
  // map, and the step stops with "outcome unknown".
  //
  // A rule under any insurer that the target refuses (no R3) does not move. The step lists it with the reason and goes
  // on, because Core refused it before the create.
  const rulesStep = (step: ImportStep) => async (): Promise<StepOutcome> => {
    save();
    const tally = new Tally();
    const list = stepRecords(step, "rule").filter((record) => want(mappingKey("rule", record.unit.sourceId)));
    if (list.length === 0 && only) return { state: "done", message: STEP_TEXT.onlyOther };
    progress(step, 0, list.length);
    const scheme = entryOf(map, schemeKey);
    if (!scheme) return tally.outcome({ state: "failed", reason: "The import map has no scheme, so Assist created no rule." });
    const mapped = targetsOf("rule");
    let onScheme: TargetRule[] = [];
    if (list.some((record) => !entryOf(map, mappingKey("rule", record.unit.sourceId)))) {
      const read = await rulesOnScheme(scheme.targetId);
      if (!Array.isArray(read)) return tally.outcome(read);
      onScheme = read;
    }
    // Slice 10 Task 7: the rule match of the plan gives the priority of each kept rule. The person saw each rule of the
    // target scheme before Confirm, so such a rule is not a lost create of an earlier run.
    const planned = plan.ruleMatch?.priorities ?? {};
    const setByYou = new Set(plan.ruleMatch?.setByYou ?? []);
    const seenBefore = new Set(plan.ruleMatch?.targetRuleIds ?? []);
    const differ: string[] = [];
    for (const [at, record] of list.entries()) {
      const label = `rule ${String(record.unit.sourceId)}`;
      const shown = `Rule ${String(record.unit.sourceId)}`;
      const key = mappingKey("rule", record.unit.sourceId);
      const remapped = remapRecord(record, pickResolver(map, review.mappings));
      if (!remapped.ok) return tally.outcome({ state: "failed", reason: STEP_TEXT.ruleBlocked(label, remapped.blocked) });
      // The rule belongs to the new scheme. The export keeps schemeId with a slot, so remap gave the same id.
      // Slice 10 Task 5: in existing mode a mapped question name changes in the QuestionName parameters only.
      const renamed = rewriteQuestionNames(remapped.body, plan.questions?.map ?? {});
      const body: Json = { ...(isObject(renamed) ? renamed : {}), schemeId: scheme.targetId };
      const priority = planned[planUnitKey(record.unit)];
      if (priority !== undefined) body.priority = priority;
      const compare = (id: number, read: unknown) => {
        const matches = sameRule(body, read);
        tally.row(shown, ruleShape(body), ruleShape(read), matches);
        if (!matches) differ.push(`${shown} (id ${id})`);
      };
      const known = entryOf(map, key);
      if (known) {
        const read = await getRule(reads, known.targetId);
        if (!read.ok) return tally.outcome(read.kind === "http" && read.status === 404 ? missing(step, key, label, known.targetId) : { state: "failed", reason: `Assist could not read ${label} (id ${known.targetId}). ${failureText(read.kind, read.status)}` });
        // Review R1: the priority of the edits is gone in a new session. A rule of the import map may have the priority
        // that the person set in the earlier run. Only a difference in the priority is kept, with a note. This applies
        // only with a rule match (existing mode) and with no priority that the person set in this session. A new-scheme
        // run and a priority that Core did not keep still fail.
        const back = ruleShape(read.data).priority;
        const relaxed = plan.ruleMatch !== undefined && !setByYou.has(planUnitKey(record.unit));
        if (relaxed && !sameRule(body, read.data) && sameRule({ ...body, priority: back }, read.data)) {
          tally.row(shown, ruleShape(body), ruleShape(read.data), true);
          tally.notes.push(STEP_TEXT.heldPriority(shown, known.targetId, Number(back), Number(body.priority ?? 0)));
        } else compare(known.targetId, read.data);
        tally.kept.push(`${shown} (id ${known.targetId})`);
        progress(step, at + 1, list.length);
        continue;
      }
      const lost = onScheme.find((item) => !mapped.has(item.id) && !seenBefore.has(item.id) && sameRule(body, item.rule));
      if (lost) return tally.outcome({ state: "outcome unknown", reason: STEP_TEXT.lostRule(label, lost.id) });
      const refused = refusedBody(label, body, record);
      if (refused) return tally.outcome({ state: "failed", reason: refused });
      // Slice 10 review O-a: in existing mode the plan blocks a rule whose insurer is not on the scheme. The step checks
      // it again before the create, so that no such rule reaches Core.
      if (plan.later?.existing && body.insurerId !== 0 && !(plan.later.insurers ?? []).includes(body.insurerId as number)) {
        return tally.outcome({ state: "failed", reason: TARGET_TEXT.ruleInsurerOff(label, Number(body.insurerId), plan.later.schemeId) });
      }
      const result = await write(() => createRule(writes, body as RuleCreateBody));
      if (!result.ok) {
        if (result.kind === "invalid" && refusesAnyInsurer(body, result.issues)) {
          tally.notMoved.push(`${STEP_TEXT.anyInsurer(label)}`);
          progress(step, at + 1, list.length);
          continue;
        }
        const reason = `SchemeServe did not confirm the create of ${label}. ${createFailure(result)}`;
        if (result.kind === "invalid" || notSent(result.kind)) return tally.outcome({ state: "failed", reason: `${reason} It was not created. Assist created no later rule of this step.` });
        // The create may have left the rule. Read the rules of the new scheme for a new one with this content.
        const after = await rulesOnScheme(scheme.targetId);
        if (!Array.isArray(after)) return tally.outcome({ state: "outcome unknown", reason: `${reason} ${after.reason} The rule may exist on the target.` });
        const before = new Set(onScheme.map(({ id }) => id));
        const added = after.filter((item) => !before.has(item.id) && !mapped.has(item.id) && sameRule(body, item.rule));
        if (added.length === 1) {
          const id = added[0].id;
          keep({ key, idKind: "rule", sourceId: record.unit.sourceId, name: shown, targetId: id, how: "created" });
          tally.exists.push(`${shown} (id ${id})`);
          return tally.outcome({ state: "outcome unknown", reason: `${reason} A rule with this content is now on the new scheme, id ${id}. Assist added it to the import map and did not create it again.${nextConfirm(result.kind)}` });
        }
        return tally.outcome({
          state: "outcome unknown",
          reason: `${reason} ${added.length === 0 ? "Assist found no new rule with this content on the new scheme." : `The new scheme has ${added.length} new rules with this content.`} Assist created no later rule of this step.${added.length === 0 ? nextConfirm(result.kind) : ""}`,
        });
      }
      const stored = keep({ key, idKind: "rule", sourceId: record.unit.sourceId, name: shown, targetId: result.data.id, how: "created" });
      mapped.add(result.data.id);
      if (!stored) {
        tally.exists.push(`${shown} (id ${result.data.id})`);
        compare(result.data.id, result.data.record);
        return tally.outcome({ state: "failed", reason: STEP_TEXT.mapNotSaved(label, result.data.id) });
      }
      onScheme.push({ id: result.data.id, rule: result.data.record });
      tally.exists.push(`${shown} (id ${result.data.id})`);
      compare(result.data.id, result.data.record);
      progress(step, at + 1, list.length);
    }
    if (differ.length > 0) return tally.outcome({ state: "failed", reason: STEP_TEXT.ruleDiffers(differ) });
    return tally.outcome();
  };

  // Slice 10 Task 9: the update of each matched endorsement that the person chose (endorsement-update-step.ts).
  const endorsementUpdatesStep = (step: ImportStep) => async (): Promise<StepOutcome> => {
    save();
    if (only) return { state: "done", message: STEP_TEXT.onlyOther };
    const matches = (plan.endorsementMatches ?? []).filter(({ key, update }) => update && !leftOut.has(key) && (plan.unitSteps[key] ?? []).includes(step.n));
    return runEndorsementUpdates({
      matches,
      writes,
      reads,
      write,
      check: (label, values, sourceId) => refusedBody(label, values, records.find(({ unit }) => unit.kind === "endorsement" && unit.sourceId === sourceId)),
      progress: (done, total) => progress(step, done, total),
    });
  };

  // Slice 12 Task 9: the rating files (rating-files-step.ts). The step reads the insurers and the saved set of the target
  // scheme, then maps each kept rating of its batch with the import map. Slice 12 Task 10: first it posts each First
  // Premium rating that the rule allows (rating-post-step.ts). Only then does it give the files of the other ratings.
  const ratingsStep = (step: ImportStep) => async (): Promise<StepOutcome> => {
    save();
    if (only) return { state: "done", message: STEP_TEXT.onlyOther };
    const scheme = entryOf(map, schemeKey);
    if (!scheme) return { state: "failed", message: RATING_FILES_TEXT.noScheme };
    const list = stepRecords(step, "rating");
    progress(step, 0, list.length);
    const insurers = await readSchemeInsurers(reads, scheme.targetId);
    if (!insurers.ok) return { state: "failed", message: `${insurers.reason} ${RATING_FILES_TEXT.noFiles}` };
    const set = await getQuestionSet(reads, scheme.targetId, "saved");
    if (!set.ok) return { state: "failed", message: `${RATING_FILES_TEXT.setUnreadable} ${failureText(set.kind, "status" in set ? set.status : undefined)}` };
    // Slice 12 Task 24: a fixed premium with no risk group is in no total, and SchemeServe gives no error. So no rating goes to such a set.
    const premiums = manifest.origin?.kind === "built" ? fixedPremiums(records) : [];
    if (premiums.length > 0) {
      const [published, groups] = [await getQuestionSet(reads, scheme.targetId, "published"), await listSchemeRiskGroups(reads, scheme.targetId)];
      if (!published.ok) return { state: "failed", message: `${FIXED_PREMIUM_TEXT.unread} ${failureText(published.kind, "status" in published ? published.status : undefined)}` };
      if (!groups.ok) return { state: "failed", message: `${FIXED_PREMIUM_TEXT.unread} ${failureText(groups.kind, "status" in groups ? groups.status : undefined)}` };
      const lost = lostPremiums(premiums, published.data, groups.data);
      if (lost.length > 0) return { state: "failed", message: FIXED_PREMIUM_TEXT.lost(lost) };
    }
    const labels = new Map((plan.ratings ?? []).map(({ key, label }) => [key, label]));
    const inBatch = new Set(manifest.units.filter((unit) => unit.batch === step.batch && unit.kind === "rating").map((unit) => planUnitKey(unit)));
    const filesInput: RatingFilesInput = {
      ratings: list.map((record) => {
        const key = planUnitKey(record.unit);
        return { key, label: labels.get(key) ?? `Rating ${String(record.unit.sourceId)}`, record };
      }),
      leftOut: plan.leftOut.filter(({ key }) => inBatch.has(key)).map(({ label, reason }) => ({ label, reason })),
      entries: manifest.ratings ?? [],
      resolve: pickResolver(map, review.mappings),
      questionNames: plan.questions?.map ?? {},
      schemeId: scheme.targetId,
      environment: plan.environment,
      insurers: insurers.ids,
      set: set.data,
      // Task 10d: the person's choices of the strip, from the proposal.
      kept: (key) => (plan.ratings ?? []).some((rating) => rating.key === key && rating.kept === true),
      indexStrips: (key, table) =>
        (plan.ratings ?? []).some(
          (rating) =>
            rating.key === key &&
            rating.mapping.state !== "blocked" &&
            [...(rating.mapping.strip?.indexTables ?? []), ...(rating.mapping.strip?.unknownTables ?? [])].some((item) => item.table === table && item.stripped),
        ),
      // Task 10b: a rating that the proposal showed as not moved keeps that state.
      proposed: new Map((plan.ratings ?? []).map((rating) => [rating.key, ratingRoute(rating).route === "not moved" ? "not moved" : rating.mapping.state])),
      // The name on the target: from the mapping review for a matched insurer, else from the import map.
      insurerName: (id) => input.target.insurers.find((item) => item.id === id)?.name ?? map.entries.find((entry) => entry.idKind === "insurer" && entry.targetId === id)?.name,
    };
    const planned = ratingsAtRun(filesInput);
    if (!planned) return { state: "failed", message: RATING_FILES_TEXT.setUnreadable };
    const posts = await runRatingPosts({
      writes,
      reads,
      schemeId: scheme.targetId,
      accountId: input.accountId,
      planned,
      proposed: plan.ratings ?? [],
      postedId: (sourceId) => postedRatingOf(map, sourceId),
      postedFor: (ratingId) => postedSourceOf(map, ratingId),
      record: (sourceId, targetId, stale) => {
        map = stale === undefined ? addPostedRating(map, { sourceId, targetId }) : replacePostedRating(map, { sourceId, targetId }, stale);
        return onMap(map) !== false;
      },
      write,
      progress: (done, total) => progress(step, done, total),
    });
    const check = posts.rows.length === 0 ? {} : { readBack: posts.rows, check: posts.rows.every(({ matches }) => matches) ? ("matches" as const) : ("differs" as const) };
    input.onRatingResults?.(posts.results);
    // Task 10d: one line for each rating.
    if (posts.stopped) return { state: posts.state, message: posts.lines.join("\n"), ...check };
    const built = ratingFilesOf({ ...filesInput, posted: posts.posted });
    progress(step, list.length, list.length);
    // Assist did not read the live ratings of the scheme of an earlier run, and a post of that run can have no clear answer.
    const unread = plan.later && !plan.later.existing ? (plan.ratings ?? []).filter(({ recordType, target }) => isFirstPremium(recordType) && target.state === "unread") : [];
    const files = settleRatingFiles(built.files, { accepted: new Set(), unsure: new Set(unread.map(({ key }) => key)) });
    if (files) input.onRatingFiles?.(files);
    const state = posts.state === "done" ? built.outcome.state : posts.state;
    // Task 10d: a step with ratings that moves none, by a post or a file, fails.
    const moved = posts.posted.size > 0 || built.files !== undefined || list.length === 0;
    return { state: state === "done" && !moved ? "failed" : state, message: [...posts.lines, built.outcome.message].filter(Boolean).join("\n"), ...check };
  };

  const laterTask = async (): Promise<StepOutcome> => ({ state: "not run", message: STEP_TEXT.laterTask });

  // Task 12: record each loaded batch as done when the run completed it. A run that creates one item again records none.
  const finished = only ? () => {} : doneBatchWatch(plan, manifest, records, input.map, (batch) => {
    map = addDoneBatch(map, batch);
    onMap(map);
  });

  const steps: StepFn[] = plan.steps.map((step) => {
    const operation = IMPORT_OPERATION[step.kind];
    switch (step.kind) {
      case "insurers":
        return { operation, run: insurersStep(step) };
      case "scheme":
        return { operation, run: schemeStep(step) };
      case "empty-lookups":
      case "lookups":
        return { operation, run: lookupsStep(step) };
      case "endorsements":
        return { operation, run: endorsementsStep(step) };
      case "endorsement-updates":
        return { operation, run: endorsementUpdatesStep(step) };
      case "templates":
        return { operation, run: templatesStep(step) };
      case "question-set":
        return { operation, run: questionSetStep(step) };
      case "publish":
        return { operation, run: publishStep(step) };
      case "rules":
        return { operation, run: rulesStep(step) };
      case "ratings":
        return { operation, run: ratingsStep(step) };
      default:
        return { operation, run: laterTask };
    }
  });
  const runs: StepFn[] = steps.map((fn, at) => ({
    ...fn,
    run: async () => {
      const outcome = await fn.run();
      finished(plan.steps[at].n, outcome.state);
      return outcome;
    },
  }));
  return { ok: true, runs, map: () => map };
}

// The target insurers of a scheme, from GET /schemes/{id} (SchemesApi/Controllers/SchemesController.cs:52), the read
// that the scheme step uses for its read-back. A later batch keeps the insurers of the scheme on the target (review R3
// of Task 12). A 404 sets gone: the scheme of the import map is not on the target, for example after a person deleted it.
export async function readSchemeInsurers(reads: ApiClient, schemeId: number): Promise<{ ok: true; ids: number[] } | { ok: false; gone: boolean; reason: string }> {
  const read = await getScheme(reads, schemeId);
  if (!read.ok) {
    const gone = read.kind === "http" && read.status === 404;
    return { ok: false, gone, reason: `Assist could not read scheme ${schemeId} on the target. ${failureText(read.kind, read.status)}` };
  }
  const insurers = isObject(read.data) ? read.data.insurers : undefined;
  if (!Array.isArray(insurers) || !insurers.every((id) => typeof id === "number" && Number.isSafeInteger(id))) {
    return { ok: false, gone: false, reason: `Assist could not read the insurers of scheme ${schemeId} on the target.` };
  }
  return { ok: true, ids: insurers as number[] };
}

// The watch of the done batches of a run (Task 12). A loaded batch is done when every step that holds its units
// (plan.unitSteps, also a step of no batch), and each step that those steps depend on, finished with "done". A batch
// with a question-set step also needs the publish step, when it is included, because Publish gives the ids of the risk
// groups. A batch is never done when a step of it is left out, or when a unit of it is left out for any reason but a
// reference broken on the source: no later run can move such a unit either. The returned function takes the state of
// each step as it finishes.
function doneBatchWatch(plan: ImportPlan, manifest: Manifest, records: readonly BundleRecord[], start: ImportMap, keep: (batch: { file: string; sha256: string }) => void): (n: number, state: StepState) => void {
  const unitBatch = new Map(manifest.units.map((unit) => [JSON.stringify([planUnitKey(unit), unit.part ?? null]), unit.batch]));
  const loaded = new Set(records.map((record) => unitBatch.get(JSON.stringify([planUnitKey(record.unit), record.unit.part ?? null]))));
  // A unit left out because an existing scheme keeps its question set (slice 10 Task 4) cannot move in a later run
  // either, so it does not keep its batch from being done. A rule that the target scheme has already (by "match",
  // slice 10 Task 7) is on the target, so it does not keep its batch from being done either.
  const leftOut = new Set(plan.leftOut.filter(({ by }) => by !== "broken" && by !== "target" && by !== "match").map(({ key }) => key));
  const byN = new Map(plan.steps.map((step) => [step.n, step]));
  const publish = plan.steps.find(({ kind, included }) => kind === "publish" && included);
  const pending: { file: string; sha256: string; needs: Set<number> }[] = [];
  for (const batch of manifest.batches) {
    // A file that the map records with another hash is not recorded again (review O4).
    if (!loaded.has(batch.file) || (start.batches ?? []).some(({ file }) => file === batch.file)) continue;
    const units = manifest.units.filter((unit) => unit.batch === batch.file).map((unit) => planUnitKey(unit));
    if (units.some((key) => leftOut.has(key))) continue;
    // The steps that hold the units of the batch, with a step of no batch such as the empty-lookups step (review O1).
    const held = new Set([...units.flatMap((key) => plan.unitSteps[key] ?? []), ...plan.steps.filter((step) => step.batch === batch.file).map(({ n }) => n)]);
    const own = [...held].flatMap((n) => {
      const step = byN.get(n);
      return step ? [step] : [];
    });
    if (own.some(({ included }) => !included)) continue;
    // Slice 12 Task 9, review R1: no later run could build the rating files of a done batch again. A batch with ratings
    // is never done. Slice 12 Task 10: the map records each posted rating, so a run again does not post it twice.
    if (own.some(({ kind }) => kind === "ratings")) continue;
    if (publish && own.some(({ kind }) => kind === "question-set")) own.push(publish);
    const needs = new Set<number>();
    const add = (n: number) => {
      if (needs.has(n)) return;
      needs.add(n);
      for (const before of byN.get(n)?.dependsOn ?? []) add(before);
    };
    for (const step of own) add(step.n);
    pending.push({ file: batch.file, sha256: batch.sha256, needs });
  }
  const states = new Map<number, StepState>();
  return (n, state) => {
    states.set(n, state);
    const complete = pending.filter((batch) => [...batch.needs].every((need) => states.get(need) === "done"));
    for (const batch of complete) {
      pending.splice(pending.indexOf(batch), 1);
      keep({ file: batch.file, sha256: batch.sha256 });
    }
  };
}
