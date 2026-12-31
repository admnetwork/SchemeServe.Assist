import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiFailureKind } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { listDataLookups, readDataLookup } from "../../client/data-lookups";
import { listSchemeInsurerRecords, readInsurerRecord, type InsurerRecord } from "../../client/insurers";
import { documentTemplatesPath, endorsementLibraryPath, getDocumentTemplates, getEndorsementRecords, readTemplate } from "../../client/library";
import { ratingsPath } from "../../client/ratings";
import { pacedReads, READ_RETRIES, ReadStoppedError, type RetryReason } from "../../client/retry";
import { getRule, getRules, rulesPath } from "../../client/rules";
import { getQuestionSet, getScheme, type QuestionSetVersion } from "../../client/schemes";
import { StaleSessionError, type Session } from "../../client/session";
import { loggedFetch } from "../../client/session-log";
import { batchOverLimit, DEFAULT_BATCH_LIMITS, type BatchLimits } from "../../domain/bundle/batch";
import { riskGroupChoices } from "../../domain/bundle/cut";
import { ruleListEntries } from "../../domain/bundle/rules";
import {
  buildSchemeBundle,
  lookupIdsToRead,
  type ExcludedItem,
  type ExclusionChoice,
  type LookupRead,
  type UnreadLookup,
  type RuleRead,
  type SchemeBundleInput,
  type SchemeBundleResult,
  type TemplateName,
  type TemplateRead,
  type UnreadTemplate,
} from "../../domain/bundle/scheme";
import { exportLookups, lookupRefsOf, originText, ratingCsvItems } from "../../domain/bundle/rating-lookups";
import { offeredLookups } from "../../domain/change/lookups";
import { schemeRecord } from "../../domain/bundle/scheme-record";
import { templateInsurerIds } from "../../domain/bundle/templates";
import { DEFAULT_HISTORIC_CUT, historicLeftOut, type HistoricCut, type HistoricItem } from "../../domain/bundle/historic";
import { BundleChangedError, bundleDownloads, bundleFile, recommendShape, type BatchCount, type BundleShape } from "../../domain/bundle/shape";
import { bundleSummary } from "../../domain/bundle/summary";
import { MANIFEST_FILE, type BundleInsurer, type BundleKind, type BundleProblem, type CutItem, type ManifestBatch, type ManifestUnit, type SourceId } from "../../domain/bundle/types";
import type { Source, SourceRecord } from "../../domain/proposal";
import { isCorePage } from "../../domain/question-set/core-page";
import { parseQuestionSet } from "../../domain/question-set/parse";
import { failureReason } from "../text";
import type { JobContext } from "../../domain/usage/job-context";
import { useJobs } from "../usage/useJobs";
import { downloadFile } from "../download";
import { readRatingLookups, type RatingsRead } from "./export-ratings";

// Export a scheme, whole or cut, in the shape that the person picks.
// Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Tasks 2, 3, 4, 5, and 13.
// Load: read the scheme, the chosen version of the question set, the insurers of the scheme, the names of the lookups
// of the account, and the names of the templates of the scheme. For the chosen kinds, also read the rules list, each
// rule by id (so that a deleted condition or action stays out, R9), the endorsement library, and each lookup that the
// whole set or a rule names, with Skip and Size. With Templates, read each template of the list by id, and its file from
// the signed link of the record (client/library.ts, readTemplate). Each call is a GET with the session of the browser,
// so export works on every environment, also live. The file read goes to Azure storage with no token and no cookie.
// Act: code builds the bundle for the cut, and gives the plan with the recommended shape. A change of the cut builds
// the bundle again from the same reads. A change of the kinds needs a new read. Apply: no write. The browser downloads
// the files of the chosen shape. The separate-files shape makes and gives one batch file at a time (bundleDownloads).
// The reads and the bundle never go to the Worker or to browser storage. They stay in memory in this hook.
// SchemeServe returns 429 on a burst of reads. So every read of one export goes through one queue (retry.ts): one
// read at a time, a pause after each answer, and a wait and a new send after a 429.

export const EXPORT_TEXT = {
  schemeUnreadable: "Assist could not read the scheme from SchemeServe.",
  setUnreadable: "Assist could not read the question set from SchemeServe.",
  insurersUnreadable: "Assist could not read the insurers of the scheme from SchemeServe.",
  insurersIncomplete: "Assist could not read the insurers of the scheme from SchemeServe. SchemeServe sent the list of insurers in parts that do not agree.",
  setShape: "SchemeServe sent the question set in a form that Assist does not expect. Assist made no file.",
  noRiskGroups:
    "SchemeServe sent no risk groups. SchemeServe sends them only to a master user of the account that owns the scheme. Assist made no file.",
  problems: "Assist found a problem in the bundle and made no file.",
  unknownRiskGroup: "The question set has no risk group with a chosen name. Read the question set again. Assist made no file.",
  unexpected: "Assist stopped because of an unexpected error. Assist made no file.",
  sessionEnded: "The session ended before the export was complete. Assist made no file.",
  lookupsUnreadable: "Assist could not read the list of lookups from SchemeServe.",
  lookupsIncomplete: "Assist could not read the list of lookups from SchemeServe. SchemeServe sent the list in parts that do not agree.",
  rulesUnreadable: "Assist could not read the rules of the scheme from SchemeServe.",
  rulesShape: "SchemeServe sent the rules list in a form that Assist does not expect. Assist made no file.",
  endorsementsUnreadable: "Assist could not read the endorsement library of the scheme from SchemeServe.",
  endorsementsIncomplete:
    "Assist could not read every endorsement of the scheme. SchemeServe reported more endorsements than Assist could read. Assist made no file.",
  lookupUnreadable: "Assist could not read the rows of a lookup from SchemeServe.",
  lookupIncomplete: "Assist could not read every row of a lookup. The pages do not agree with the row count. Assist made no file.",
  templatesUnreadable: "Assist could not read the document templates of the scheme from SchemeServe.",
  templatesIncomplete:
    "Assist could not read every document template of the scheme. SchemeServe reported more templates than Assist could read. Assist made no file.",
  templateUnreadable: "Assist could not read a document template from SchemeServe.",
  templateInsurerUnreadable: "Assist could not read the insurer of a document template from SchemeServe.",
  badLimits: "The batch limits are not whole numbers from 1. Assist made no file.",
  changed: "A batch file no longer has the hash that the manifest lists. Read the scheme again. Assist gave no further file.",
  // Slice 12 Task 2.
  ratingsUnreadable: "Assist could not read the ratings list of the scheme from SchemeServe. Assist made no file.",
  // Slice 12 Task 3: the default kinds read the ratings list, so a failed list read says how to export without it.
  ratingsClear: "To export the scheme without the ratings, clear Ratings and read again.",
  // With the Ratings kind and no Lookups kind. The bundle lists each rating that Assist could not read in `unmoved`.
  ratingsUnmoved: "Assist could not read every rating of the scheme. The bundle lists each such rating under Not moved, with the reason.",
  // Slice 10 Task 17.
  ratingsUnread:
    "Assist could not read every rating of the scheme. The bundle can miss a lookup that only a rating names. Give a rating file, or pick the lookup from the lookups of the account.",
  noLookups:
    "No lookup is in the cut, because nothing that Assist read names a lookup. Tick Question set or Rules, give a rating file, or pick lookups of the account.",
  ratingFiles: "Assist keeps no copy of the files and sends them to no service.",
  // SchemeServe lists the ratings of the schemes of the signed-in master account only (RatingsApi/DAL/RatingsDb.cs:92).
  noRatings:
    "Assist found no ratings for this scheme, so the bundle holds no rating lookups. If the scheme has ratings, check that the scheme belongs to the account that you signed in with. SchemeServe lists only the ratings of the schemes of that account.",
  // Slice 12 Task 3: the same note with the Ratings kind. It replaces noRatings, so that the panel shows one note.
  noRatingRecords:
    "Assist found no ratings for this scheme, so the bundle holds no ratings. If the scheme has ratings, check that the scheme belongs to the account that you signed in with. SchemeServe lists only the ratings of the schemes of that account.",
} as const;

// The failure text for an exception that Assist did not expect. For an Error, the text adds its name, such as
// "TypeError". It never adds the message, because a message can hold record text. A name that is not a plain
// identifier does not go in the text.
export function unexpectedReason(error: unknown): string {
  if (!(error instanceof Error) || !/^[A-Za-z_$][\w$]{0,63}$/.test(error.name)) return EXPORT_TEXT.unexpected;
  return `Assist stopped because of an unexpected error (${error.name}). Assist made no file.`;
}

// Log an unexpected exception to the console of the browser, with its stack. Give the failed state for the panel. The
// Debug note holds the name and the message, for Nic. The note stays in memory and shows only when Debug is on.
function unexpectedFailure(error: unknown): { reason: string; debug?: string } {
  console.error("Assist export:", error);
  return { reason: unexpectedReason(error), ...(error instanceof Error ? { debug: `${error.name}: ${error.message}` } : {}) };
}

// The kinds that the person can choose.
export const EXPORT_KINDS: readonly BundleKind[] = ["question-set", "rules", "endorsements", "lookups", "templates", "ratings"];

// The progress text of a wait after a 429, with the number of the retry from 1.
export function slowDownText(ms: number, retry: number, reason: RetryReason): string {
  const seconds = Math.ceil(ms / 1000);
  const cause = reason === "rate-limit" ? "SchemeServe asked Assist to send fewer reads." : "Assist could not get an answer from SchemeServe.";
  return `${cause} Assist waits ${seconds} ${seconds === 1 ? "second" : "seconds"}, then reads again. This is retry ${retry} of ${READ_RETRIES}.`;
}

// The cut that the person chose after the read: risk groups by name, insurers by id, excluded items, and the batch
// limits.
// The historic groups left out, and the items put back (historic.ts). Slice 7 Task 5a.
export type ExportCut = { riskGroups: string[]; insurers: number[]; excluded: ExcludedItem[]; historic: HistoricCut; limits: BatchLimits };

// The pause after a change of the cut before the plan builds again.
export const CHOOSE_PAUSE_MS = 400;

export const NO_CUT: ExportCut = { riskGroups: [], insurers: [], excluded: [], historic: DEFAULT_HISTORIC_CUT, limits: DEFAULT_BATCH_LIMITS };

function copyHistoric(cut: HistoricCut): HistoricCut {
  return { leftOut: [...cut.leftOut], kept: cut.kept.map((item) => ({ ...item })) };
}

// A part of a split lookup, with its number from 1.
export type PlanPart = { sourceId: SourceId; part: number; of: number };

// One batch of the plan, as the manifest lists it. It has each part of a split lookup and a mark when it is over a limit.
export type PlanBatch = Pick<ManifestBatch, "file" | "kinds" | "unitCount" | "bytes" | "dependsOn"> & { parts: PlanPart[]; overLimit: boolean };

// The plan of the export: the cut, the counts, the total size, and the recommended shape.
export type ExportPlan = {
  version: QuestionSetVersion;
  // The kinds that the read covered.
  kinds: BundleKind[];
  // The risk groups that the person can choose. Main is not one of them, because Main always goes.
  choices: CutItem[];
  // The names of the chosen risk groups. None means the whole set.
  chosen: string[];
  // The insurers of the scheme, and the ids of the chosen ones. None chosen means every insurer.
  insurerChoices: CutItem[];
  chosenInsurers: number[];
  // The lookups and endorsements that the person can exclude, with the choice.
  exclusions: ExclusionChoice[];
  // Each item with a historic signal, and the historic choice of the cut.
  historic: HistoricItem[];
  historicCut: HistoricCut;
  // The count of references of the held units, and how many of them the bundle holds.
  references: { total: number; held: number };
  units: number;
  batches: number;
  // Each batch in the order of import, and the limits that split them.
  batchList: PlanBatch[];
  limits: BatchLimits;
  // The bytes of the manifest and every batch file.
  bytes: number;
  unmoved: number;
  recommended: BundleShape;
  sources: Source[];
  // Slice 10 Task 17, with the Lookups kind: the lookups of the account that the person can pick, the ids picked for
  // this read, and the notes about the lookups of the cut. Empty without the Lookups kind.
  accountLookups: SourceRecord[];
  picked: number[];
  lookupNotes: string[];
  // Slice 12 Task 3, with the Ratings kind: the count of ratings in the cut, and the notes about the ratings list.
  // ratings is undefined and ratingNotes is empty without the kind.
  ratings?: number;
  ratingNotes: string[];
};

// Slice 10 Task 17: what the person gives to a read beside the kinds. ratingFiles holds the text of each rating CSV
// file that the person gave. picked holds the lookup ids that the person picked from the account list. Each is used
// only with the Lookups kind.
export type ExportExtras = { ratingFiles?: readonly string[]; picked?: readonly number[] };

// The files that the last download gave.
// summaryText is the text of summary.md, when the download had it.
export type ExportDone = { shape: BundleShape; files: string[]; summary: boolean; summaryText?: string };

// The count of one kind of read: the rules, then the lookups.
export type ReadCount = { done: number; total: number };

// The progress of a read: the count text, its counts, and the text of a wait before a retry.
type ReadProgress = { progress: string; count?: ReadCount; wait?: string };

export type ExportState =
  | { status: "idle" }
  // progress is fixed text with counts only, such as the count of rules read. count gives the same counts for the
  // progress bar. wait is the text of a wait before a retry, until the next count.
  | { status: "reading"; progress?: string; count?: ReadCount; wait?: string }
  // The reason is fixed text, with the status of a failed read or the name of an unexpected error. debug holds
  // problem kinds only, never values, except after an unexpected error: then it holds the name and the message of
  // the error, which can hold record text. The panel shows debug only when Debug is on.
  | { status: "failed"; reason: string; debug?: string }
  // building is true while a change of the cut builds the bundle again. making is the batch in progress while Assist makes
  // the files of a download.
  | { status: "ready"; plan: ExportPlan; building: boolean; making?: BatchCount; done?: ExportDone };

// The state and the actions of the export of one scheme. useExportChoices takes them.
export type SchemeExport = {
  state: ExportState;
  onRead: (version: QuestionSetVersion, kinds: readonly BundleKind[], extras: ExportExtras) => void;
  onChoose: (cut: ExportCut) => void;
  onDownload: (shape: BundleShape, summary: boolean) => void;
  // The bytes of one file of the plan, for the viewer. Undefined when there is no such file, or when it changed.
  onViewFile?: (name: string) => Promise<Uint8Array | undefined>;
};

type ExportOptions = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // Gives a file to the person. Tests give a double.
  download?: (name: string, content: Uint8Array | Blob, type: string) => void;
};

// The id of the lookup whose read failed. An id is not case or client data.
function lookupIdText(lookupId: number): string {
  return `The read stopped at lookup ${lookupId}.`;
}

// The id of the template whose read failed.
function templateIdText(templateId: number): string {
  return `The read stopped at template ${templateId}.`;
}

function insurerIdText(insurerId: number): string {
  return `The read stopped at insurer ${insurerId}.`;
}

function ended(kind: ApiFailureKind | "incomplete" | "stopped"): boolean {
  return kind === "session-ended" || kind === "signed-out";
}

function toBundleInsurer({ insurerId, name, prefix, policyRefPrefix, fullname, regulator, tradeDeclaration }: InsurerRecord): BundleInsurer {
  return { sourceId: insurerId, name, prefix, policyRefPrefix, fullname, regulator, tradeDeclaration };
}

// The name of the zip: the environment, the scheme id, and the version. No scheme name, so the name needs no escape.
export function zipName(environment: string, schemeId: number, version: QuestionSetVersion): string {
  return `assist-bundle-${environment}-scheme-${schemeId}-${version}.zip`;
}

function problemKinds(problems: readonly BundleProblem[]): string {
  return [...new Set(problems.map((problem) => problem.kind))].join(", ");
}

// The reads of the last export, held in memory only. A change of the cut builds the bundle again from them.
type BuiltBundle = Extract<SchemeBundleResult, { ok: true }>;

type ExportRead = {
  id: number;
  version: QuestionSetVersion;
  environment: string;
  input: Omit<SchemeBundleInput, "bundleId" | "riskGroups" | "insurers" | "excluded" | "historic">;
  sources: Source[];
  built: BuiltBundle;
  cut: ExportCut;
  lookups: Pick<ExportPlan, "accountLookups" | "picked" | "lookupNotes" | "ratingNotes">;
};

type Built = { kind: "built"; built: BuiltBundle } | { kind: "failed"; reason: string; debug?: string };

type Outcome =
  | { kind: "done"; read: ExportRead }
  | { kind: "failed"; reason: string; debug?: string }
  | { kind: "session-ended" }
  | { kind: "dropped" };

async function build(input: ExportRead["input"], cut: ExportCut): Promise<Built> {
  const built = await buildSchemeBundle({
    ...input,
    bundleId: crypto.randomUUID(),
    riskGroups: cut.riskGroups,
    insurers: cut.insurers,
    excluded: cut.excluded,
    historic: cut.historic,
    limits: cut.limits,
  });
  if (built.ok) return { kind: "built", built };
  if (built.reason === "bad-limits") return { kind: "failed", reason: EXPORT_TEXT.badLimits };
  if (built.reason === "set-unreadable") return { kind: "failed", reason: EXPORT_TEXT.setShape };
  if (built.reason === "no-risk-groups") return { kind: "failed", reason: EXPORT_TEXT.noRiskGroups };
  if (built.reason === "unknown-risk-group") return { kind: "failed", reason: EXPORT_TEXT.unknownRiskGroup };
  return { kind: "failed", reason: EXPORT_TEXT.problems, debug: problemKinds(built.problems) };
}

// The parts of split lookups in each batch file.
function partsByFile(units: readonly ManifestUnit[]): Map<string, PlanPart[]> {
  const parts = new Map<string, PlanPart[]>();
  for (const { batch, sourceId, part, parts: of } of units) {
    if (part !== undefined && of !== undefined) parts.set(batch, [...(parts.get(batch) ?? []), { sourceId, part: part + 1, of }]);
  }
  return parts;
}

// The counts of the question set for Context. As the open scheme does, it leaves out the pages that SchemeServe generates.
function setSize(raw: unknown): Record<string, number> {
  const parsed = parseQuestionSet(raw);
  if (!parsed.ok) return {};
  const pages = parsed.set.questionPages.filter((page) => !isCorePage(page));
  return {
    pages: pages.length,
    questions: pages.reduce((sum, page) => sum + page.questions.length, 0),
    triggers: parsed.set.pageTriggers.length + pages.reduce((sum, page) => sum + page.questionTriggers.length, 0),
  };
}

function planOf(read: ExportRead): ExportPlan {
  const { manifest, files, choices, historic } = read.built;
  const parts = partsByFile(manifest.units);
  // The size from the manifest, so that no batch file is made again here.
  const bytes = (files.get(MANIFEST_FILE)?.byteLength ?? 0) + manifest.batches.reduce((sum, batch) => sum + batch.bytes, 0);
  return {
    version: read.version,
    kinds: [...read.input.kinds],
    choices: read.input.kinds.includes("question-set") ? riskGroupChoices(read.input.set) : [],
    chosen: [...read.cut.riskGroups],
    insurerChoices: read.input.scheme.insurers.map(({ sourceId, name }) => ({ sourceId, name })),
    chosenInsurers: [...read.cut.insurers],
    exclusions: choices,
    historic,
    historicCut: copyHistoric(read.cut.historic),
    references: { total: manifest.references.length, held: manifest.references.filter((reference) => reference.held).length },
    units: manifest.units.length,
    batches: manifest.batches.length,
    batchList: manifest.batches.map(({ file, kinds, unitCount, bytes: size, dependsOn }) => ({
      file,
      kinds: [...kinds],
      unitCount,
      bytes: size,
      dependsOn: [...dependsOn],
      parts: parts.get(file) ?? [],
      overLimit: batchOverLimit({ bytes: size, kinds, unitCount }, read.cut.limits),
    })),
    limits: { ...read.cut.limits },
    bytes,
    unmoved: manifest.unmoved.length,
    recommended: recommendShape(bytes),
    sources: read.sources,
    // The same arrays for each plan of one read. The panel resets its pick list only when the picks are a new array,
    // so a change of the cut or a download keeps the ticks that the person made after the read.
    accountLookups: read.lookups.accountLookups,
    picked: read.lookups.picked,
    lookupNotes: read.lookups.lookupNotes,
    ...(read.input.kinds.includes("ratings") ? { ratings: manifest.ratings?.length ?? 0 } : {}),
    ratingNotes: read.lookups.ratingNotes,
  };
}

export function useExport({ session, fetch, onSessionEnded, download = downloadFile }: ExportOptions) {
  const sessionApi = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  // One read queue for the session API. Its pause and its wait after a 429 stay for the next export.
  const queue = useMemo(() => pacedReads(sessionApi), [sessionApi]);
  // Each read of a scheme is one usage job (slice 14 Task 13). It stays open for the choices, until the file is made, a
  // new read replaces it, or the page closes. Other panels that use the queue have no job.
  const jobs = useJobs("export", session, fetch);
  const openJob = useRef<JobContext | undefined>(undefined);
  const [state, setState] = useState<ExportState>({ status: "idle" });
  // The scheme of the last export. A new scheme shows the panel idle again.
  const [schemeId, setSchemeId] = useState<number | undefined>(undefined);
  const lastRead = useRef<ExportRead | undefined>(undefined);
  // The limits that the person chose last. A new read keeps them.
  const lastLimits = useRef<BatchLimits>(DEFAULT_BATCH_LIMITS);
  // The reads whose files a download makes now. The person can read another plan during a long zip, and that plan is free.
  const downloading = useRef(new Set<ExportRead>());
  const latest = useRef(0);
  const mounted = useRef(false);
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      latest.current += 1;
      lastRead.current = undefined;
    };
  }, []);

  const run = useCallback(
    async (
      id: number,
      version: QuestionSetVersion,
      kinds: readonly BundleKind[],
      extras: ExportExtras,
      isCurrent: () => boolean,
      showProgress: (progress: ReadProgress) => void,
      job: JobContext,
    ): Promise<Outcome> => {
      // The last count. A wait shows beside it.
      let last: ReadProgress = { progress: "" };
      const progress = (text: string, count?: ReadCount) => {
        last = count === undefined ? { progress: text } : { progress: text, count };
        showProgress(last);
      };
      // Every read of the export goes through this one queue. The export sends no write.
      const api = queue.reads({
        api: jobs.clientOf(job),
        isCurrent,
        onWait: (ms, retry, reason) => showProgress({ ...last, wait: slowDownText(ms, retry, reason) }),
      });
      const identity = session.identity;
      const environment = identity.environment;
      const readAt = new Date().toISOString();
      const scheme = await getScheme(api, id);
      if (!scheme.ok) {
        if (ended(scheme.kind)) return { kind: "session-ended" };
        return { kind: "failed", reason: failureReason(EXPORT_TEXT.schemeUnreadable, scheme.kind, scheme.status) };
      }
      if (!isCurrent()) return { kind: "dropped" };
      const set = await getQuestionSet(api, id, version);
      if (!set.ok) {
        if (ended(set.kind)) return { kind: "session-ended" };
        return { kind: "failed", reason: failureReason(EXPORT_TEXT.setUnreadable, set.kind, set.status) };
      }
      if (!isCurrent()) return { kind: "dropped" };
      const insurers = await listSchemeInsurerRecords(api, id, isCurrent);
      if (!insurers.ok) {
        if (insurers.kind === "stopped") return { kind: "dropped" };
        if (insurers.kind === "incomplete") return { kind: "failed", reason: EXPORT_TEXT.insurersIncomplete };
        if (ended(insurers.kind)) return { kind: "session-ended" };
        return { kind: "failed", reason: failureReason(EXPORT_TEXT.insurersUnreadable, insurers.kind, insurers.status) };
      }
      if (!isCurrent()) return { kind: "dropped" };

      // The names of the lookups of the account, for the references.
      const lookupList = await listDataLookups(api, isCurrent);
      if (!lookupList.ok) {
        if (lookupList.kind === "stopped") return { kind: "dropped" };
        if (lookupList.kind === "incomplete") return { kind: "failed", reason: EXPORT_TEXT.lookupsIncomplete };
        if (ended(lookupList.kind)) return { kind: "session-ended" };
        return { kind: "failed", reason: failureReason(EXPORT_TEXT.lookupsUnreadable, lookupList.kind, lookupList.status) };
      }
      if (!isCurrent()) return { kind: "dropped" };

      // The names of the templates of the scheme, for the references. Core gives 403 for the whole list when the user
      // may not read one template (DocumentTemplateController.cs:58-65). Without the Templates kind, a failed read does
      // not stop the export: each template reference then has no name, and a document name in a rule is listed with
      // the reason that Assist did not check it. A list whose items differ from the reported count counts as not read.
      // With the Templates kind, the list names the templates to read, so a failed read stops the export.
      const templateList = await getDocumentTemplates(api, id, isCurrent);
      if (!templateList.ok && templateList.kind === "dropped") return { kind: "dropped" };
      if (!templateList.ok && ended(templateList.kind)) return { kind: "session-ended" };
      if (kinds.includes("templates")) {
        if (!templateList.ok) return { kind: "failed", reason: failureReason(EXPORT_TEXT.templatesUnreadable, templateList.kind, templateList.status) };
        if (templateList.data.items.length !== templateList.data.reported) return { kind: "failed", reason: EXPORT_TEXT.templatesIncomplete };
      }
      const templates: TemplateName[] | undefined =
        templateList.ok && templateList.data.items.length === templateList.data.reported ? templateList.data.items : undefined;
      if (!isCurrent()) return { kind: "dropped" };

      const sources: Source[] = [
        { id: "export-scheme", name: "Scheme", environment, path: `/schemes/${id}`, readAt, size: {} },
        { id: "export-question-set", name: `Question set, ${version}`, environment, path: `/questionsets/scheme/${id}/${version}`, readAt, size: {} },
        { id: "export-insurers", name: "Insurers of the scheme", environment, path: `/insurers?schemes=${id}`, readAt, size: { insurers: insurers.data.length } },
        { id: "export-lookup-names", name: "Lookups of the account", environment, path: "/datalookups", readAt, size: { lookups: lookupList.data.length } },
      ];
      if (templates !== undefined) {
        sources.push({ id: "export-templates", name: "Document templates", environment, path: documentTemplatesPath(id), readAt, size: { templates: templates.length } });
      }

      // Each rule by id, one at a time.
      const rules: RuleRead[] = [];
      if (kinds.includes("rules")) {
        const list = await getRules(api, id);
        if (!list.ok) {
          if (ended(list.kind)) return { kind: "session-ended" };
          return { kind: "failed", reason: failureReason(EXPORT_TEXT.rulesUnreadable, list.kind, list.status) };
        }
        const entries = ruleListEntries(list.data);
        if (entries === undefined) return { kind: "failed", reason: EXPORT_TEXT.rulesShape };
        for (const [index, entry] of entries.entries()) {
          if (!isCurrent()) return { kind: "dropped" };
          progress(`Assist read ${index} of ${entries.length} rules.`, { done: index, total: entries.length });
          const result = await getRule(api, entry.ruleId);
          if (result.ok) rules.push({ ...entry, raw: result.data });
          else if (result.kind === "http" && result.status === 404) rules.push({ ...entry, raw: undefined });
          else if (ended(result.kind)) return { kind: "session-ended" };
          else return { kind: "failed", reason: failureReason(EXPORT_TEXT.rulesUnreadable, result.kind, result.status) };
        }
        if (!isCurrent()) return { kind: "dropped" };
        sources.push({ id: "export-rules", name: "Rules, each read by id", environment, path: rulesPath(id), readAt, size: { rules: entries.length } });
      }

      // The endorsement library: the endorsements of the cut, and the endorsements that a rule names.
      let endorsements: unknown[] = [];
      if (kinds.includes("rules") || kinds.includes("endorsements")) {
        const library = await getEndorsementRecords(api, id, isCurrent);
        if (!library.ok) {
          if (library.kind === "dropped") return { kind: "dropped" };
          if (ended(library.kind)) return { kind: "session-ended" };
          return { kind: "failed", reason: failureReason(EXPORT_TEXT.endorsementsUnreadable, library.kind, library.status) };
        }
        if (library.data.items.length !== library.data.reported) return { kind: "failed", reason: EXPORT_TEXT.endorsementsIncomplete };
        endorsements = library.data.items;
        sources.push({ id: "export-endorsements", name: "Endorsement library", environment, path: endorsementLibraryPath(id), readAt, size: { endorsements: endorsements.length } });
      }
      if (!isCurrent()) return { kind: "dropped" };

      // Each lookup that the whole set, a rule, a rating, or a rating file names, and each lookup that the person picked,
      // with every row. A lookup that SchemeServe did not find is null. Slice 10 Task 17 adds the ratings, the files,
      // and the picks (rating-lookups.ts, export-ratings.ts).
      const lookups = new Map<number, LookupRead | null | UnreadLookup>();
      let lookupSources: SchemeBundleInput["lookupSources"];
      const lookupPlan: ExportRead["lookups"] = { accountLookups: [], picked: [], lookupNotes: [], ratingNotes: [] };
      // Slice 12 Task 2: the ratings, read once for the Lookups kind and the Ratings kind. With the Ratings kind, a
      // failed list read stops the export, because the bundle cannot account for a rating that it did not list.
      let ratingsRead: Extract<RatingsRead, { kind: "read" }> | undefined;
      if (kinds.includes("lookups") || kinds.includes("ratings")) {
        const ratings = await readRatingLookups(api, id, isCurrent, (done, total) => progress(`Assist read ${done} of ${total} ratings.`, { done, total }));
        if (ratings.kind !== "read") return ratings;
        if (kinds.includes("ratings") && ratings.listFailure !== undefined) {
          const { kind, status } = ratings.listFailure;
          const reason = kind === "incomplete" ? EXPORT_TEXT.ratingsUnreadable : failureReason(EXPORT_TEXT.ratingsUnreadable, kind, status);
          return { kind: "failed", reason: `${reason} ${EXPORT_TEXT.ratingsClear}` };
        }
        const noRatings = kinds.includes("ratings") ? EXPORT_TEXT.noRatingRecords : EXPORT_TEXT.noRatings;
        sources.push({ id: "export-ratings", name: "Ratings of the scheme, each read by id", environment, path: ratingsPath(id), readAt, size: { ratings: ratings.ratings }, ...(ratings.unread ? { note: kinds.includes("lookups") ? EXPORT_TEXT.ratingsUnread : EXPORT_TEXT.ratingsUnmoved } : ratings.ratings === 0 ? { note: noRatings } : {}) });
        // Spec, "Part A, Export", step 9: with the Ratings kind, an empty ratings list gives the note about the account.
        if (kinds.includes("ratings") && !ratings.unread && ratings.ratings === 0) lookupPlan.ratingNotes = [EXPORT_TEXT.noRatingRecords];
        ratingsRead = ratings;
      }
      if (!isCurrent()) return { kind: "dropped" };
      if (kinds.includes("lookups") && ratingsRead !== undefined) {
        const ratings = ratingsRead;
        const files = extras.ratingFiles ?? [];
        if (files.length > 0) sources.push({ id: "export-rating-files", name: "Rating files that you gave", environment, path: "loaded file", readAt, size: { files: files.length }, note: EXPORT_TEXT.ratingFiles });
        const joined = exportLookups({
          setIds: kinds.includes("question-set") ? lookupIdsToRead(set.data, []) : [],
          ruleIds: lookupIdsToRead(undefined, rules),
          ratingRefs: ratings.refs,
          fileRefs: lookupRefsOf(files.flatMap(ratingCsvItems)),
          picked: extras.picked ?? [],
          account: lookupList.data,
          ratings: ratings.unread ? "unread" : "read",
        });
        const ids = joined.ids;
        lookupSources = joined.sources;
        lookupPlan.accountLookups = offeredLookups(lookupList.data).map(({ dataLookupId, displayName }) => ({ id: dataLookupId, name: displayName }));
        lookupPlan.picked = [...(extras.picked ?? [])];
        lookupPlan.lookupNotes = [
          // With the Ratings kind, ratingNotes gives the note about an empty ratings list.
          ...(ratings.unread ? [EXPORT_TEXT.ratingsUnread] : ratings.ratings === 0 && !kinds.includes("ratings") ? [EXPORT_TEXT.noRatings] : []),
          ...(ids.length === 0 ? [EXPORT_TEXT.noLookups] : []),
        ];
        for (const [index, lookupId] of ids.entries()) {
          if (!isCurrent()) return { kind: "dropped" };
          progress(`Assist read ${index} of ${ids.length} lookups.`, { done: index, total: ids.length });
          const result = await readDataLookup(api, lookupId, isCurrent);
          if (result.ok) lookups.set(lookupId, result.data);
          else if (result.kind === "stopped") return { kind: "dropped" };
          else if (result.kind === "bad-id" || (result.kind === "http" && result.status === 404)) lookups.set(lookupId, null);
          // The bundle lists the lookup in `unmoved` with the reason. The export goes on.
          else if (result.kind === "unstable-order") lookups.set(lookupId, "unstable-order");
          // A lookup of another account that is not shared to this account. The bundle lists it in `unmoved`. The export goes on.
          else if (result.kind === "http" && result.status === 403) lookups.set(lookupId, "forbidden");
          else if (result.kind === "incomplete") return { kind: "failed", reason: `${EXPORT_TEXT.lookupIncomplete} ${lookupIdText(lookupId)}` };
          else if (ended(result.kind)) return { kind: "session-ended" };
          else return { kind: "failed", reason: failureReason(`${EXPORT_TEXT.lookupUnreadable} ${lookupIdText(lookupId)}`, result.kind, result.status) };
        }
        const rows = [...lookups.values()].reduce((sum, read) => sum + (typeof read === "object" && read !== null ? read.rows.length : 0), 0);
        // Each lookup by id and name, so that the card lists them and opens the rows of each (slice 7 Task 19).
        const names = new Map(lookupList.data.map(({ dataLookupId, displayName }) => [dataLookupId, displayName]));
        // Each name has the origins of the lookup after it, such as "Synth Rates (set, rating)".
        const records = ids.map((lookupId) => {
          const origins = `(${originText(joined.origins.get(lookupId) ?? [])})`;
          const name = names.get(lookupId) ?? "";
          return { id: lookupId, name: name === "" ? origins : `${name} ${origins}` };
        });
        sources.push({ id: "export-lookups", name: "Lookups that the set, the rules, and the ratings name", environment, path: "/datalookups/{id}", readAt, size: { lookups: ids.length, rows }, records });
      }
      if (!isCurrent()) return { kind: "dropped" };

      // Each template of the scheme, with its file. A template that SchemeServe did not find or refused, or whose file
      // Assist could not read, goes on with the reason. The bundle lists it in `unmoved`. The export goes on.
      const templateReads = new Map<number, TemplateRead | UnreadTemplate>();
      if (kinds.includes("templates") && templates !== undefined) {
        for (const [index, { documentTemplateId }] of templates.entries()) {
          if (!isCurrent()) return { kind: "dropped" };
          progress(`Assist read ${index} of ${templates.length} templates.`, { done: index, total: templates.length });
          const result = await readTemplate(api, loggedFetch(session, fetch), documentTemplateId, environment, isCurrent);
          if (result.ok) templateReads.set(documentTemplateId, result.data);
          else if (result.kind === "stopped") return { kind: "dropped" };
          else if (result.kind === "bad-path") templateReads.set(documentTemplateId, "unreadable");
          else if (ended(result.kind)) return { kind: "session-ended" };
          else return { kind: "failed", reason: failureReason(`${EXPORT_TEXT.templateUnreadable} ${templateIdText(documentTemplateId)}`, result.kind, result.status) };
        }
        const bytes = [...templateReads.values()].reduce((sum, read) => sum + (typeof read === "object" ? read.file.bytes.byteLength : 0), 0);
        const records = templates.map(({ documentTemplateId, name }) => ({ id: documentTemplateId, name: name ?? "" }));
        sources.push({ id: "export-template-files", name: "Document templates and their files", environment, path: "/documenttemplates/{id}", readAt, size: { templates: templates.length, bytes }, records });
      }
      if (!isCurrent()) return { kind: "dropped" };

      // Slice 10 Task 12: the record of each insurer of a template that is not on the scheme, so that import can create
      // it. Only the templates that Assist read with their file: no cut can hold another one. The cut can change after
      // the read with no new read (a historic template put back), so the read is not limited to the first cut.
      // An insurer that SchemeServe did not find or refused, or that is not in the form that Assist expects, goes with no
      // record. Its templates still go, and the mapping review offers only a pick for it.
      const templateInsurers: BundleInsurer[] = [];
      if (kinds.includes("templates") && templates !== undefined) {
        const readable = templates.filter(({ documentTemplateId }) => typeof templateReads.get(documentTemplateId) === "object");
        const ids = templateInsurerIds(readable, insurers.data.map(({ insurerId }) => insurerId));
        for (const insurerId of ids) {
          if (!isCurrent()) return { kind: "dropped" };
          const result = await readInsurerRecord(api, insurerId);
          if (result.ok) templateInsurers.push(toBundleInsurer(result.data));
          else if (result.kind === "bad-path" || result.kind === "bad-json" || (result.kind === "http" && (result.status === 403 || result.status === 404))) continue;
          else if (ended(result.kind)) return { kind: "session-ended" };
          else return { kind: "failed", reason: failureReason(`${EXPORT_TEXT.templateInsurerUnreadable} ${insurerIdText(insurerId)}`, result.kind, result.status) };
        }
        if (ids.length > 0) {
          const records = templateInsurers.map(({ sourceId, name }) => ({ id: Number(sourceId), name }));
          sources.push({ id: "export-template-insurers", name: "Insurers of templates, not on the scheme", environment, path: "/insurers/{id}", readAt, size: { insurers: templateInsurers.length }, records });
        }
      }
      if (!isCurrent()) return { kind: "dropped" };

      const record = scheme.data;
      const schemeName = typeof record.name === "string" ? record.name : "";
      const input: ExportRead["input"] = {
        source: { environment, schemeId: id, schemeName, questionSetVersion: version, readAt },
        // The categories, the insurers, and the fields and settings of the scheme (Task 10a), less each id of a user
        // or an account. schemeRecord gives the category name as empty: Core has no route that gives it.
        scheme: schemeRecord(record, insurers.data.map(toBundleInsurer)),
        kinds: [...kinds],
        set: set.data,
        rules,
        endorsements,
        lookups,
        lookupNames: new Map(lookupList.data.map(({ dataLookupId, displayName }) => [dataLookupId, displayName])),
        templates,
        templateReads,
        templateInsurers,
        ...(lookupSources === undefined ? {} : { lookupSources }),
        ...(kinds.includes("ratings") && ratingsRead !== undefined ? { ratings: ratingsRead.reads } : {}),
      };
      const cut: ExportCut = { ...NO_CUT, limits: lastLimits.current };
      const built = await build(input, cut);
      if (built.kind === "failed") return built;
      if (!isCurrent()) return { kind: "dropped" };
      sources[1] = { ...sources[1], size: setSize(set.data) };
      return { kind: "done", read: { id, version, environment, input, sources, built: built.built, cut, lookups: lookupPlan } };
    },
    [queue, jobs, session, fetch],
  );

  // Read the chosen version and kinds, and build the plan with no cut.
  const read = useCallback(
    async (id: number, version: QuestionSetVersion, kinds: readonly BundleKind[] = ["question-set"], extras: ExportExtras = {}) => {
      const request = ++latest.current;
      const identity = session.identity;
      const current = () => mounted.current && request === latest.current && session.current() === identity;
      jobs.end(openJob.current, "not-confirmed");
      const job = jobs.open();
      openJob.current = job;
      setSchemeId(id);
      lastRead.current = undefined;
      setState({ status: "reading" });
      const progress = (shown: ReadProgress) => {
        if (current()) setState({ status: "reading", ...(shown.progress === "" ? {} : { progress: shown.progress }), ...(shown.count ? { count: shown.count } : {}), ...(shown.wait ? { wait: shown.wait } : {}) });
      };
      let outcome: Outcome;
      try {
        outcome = await run(id, version, kinds, extras, current, progress, job);
      } catch (error) {
        // The read queue stops with ReadStoppedError when the run is no longer current.
        outcome = error instanceof StaleSessionError || error instanceof ReadStoppedError ? { kind: "dropped" } : { kind: "failed", ...unexpectedFailure(error) };
      }
      if (outcome.kind !== "done") jobs.end(job, outcome.kind === "failed" ? "failed" : "not-confirmed");
      if (!mounted.current) return;
      if (outcome.kind === "session-ended") {
        // A final state, so the panel does not stay on "reading" if it shows again.
        setState({ status: "failed", reason: EXPORT_TEXT.sessionEnded });
        endedRef.current();
        return;
      }
      if (outcome.kind === "dropped" || !current()) return;
      if (outcome.kind === "failed") {
        setState({ status: "failed", reason: outcome.reason, debug: outcome.debug });
        return;
      }
      lastRead.current = outcome.read;
      setState({ status: "ready", plan: planOf(outcome.read), building: false });
    },
    [session, jobs, run],
  );

  // Build the bundle again for the chosen cut, from the same reads. No new read.
  const choose = useCallback(
    async (id: number, cut: ExportCut) => {
      const last = lastRead.current;
      if (!last || last.id !== id || downloading.current.has(last)) return;
      const job = openJob.current;
      const request = ++latest.current;
      const identity = session.identity;
      const current = () => mounted.current && request === latest.current && session.current() === identity && lastRead.current === last;
      // The plan keeps its counts until the new build is complete. The choice shows at once.
      setState((previous) =>
        previous.status === "ready"
          ? {
              status: "ready",
              plan: {
                ...previous.plan,
                chosen: [...cut.riskGroups],
                chosenInsurers: [...cut.insurers],
                exclusions: previous.plan.exclusions.map((item) => ({
                  ...item,
                  excluded: cut.excluded.some((other) => other.kind === item.kind && other.sourceId === item.sourceId),
                })),
                historic: previous.plan.historic.map((item) => ({ ...item, leftOut: historicLeftOut(cut.historic)(item.kind, item.sourceId, item.signal) })),
                historicCut: copyHistoric(cut.historic),
              },
              building: true,
            }
          : previous,
      );
      // Wait for the person to stop. A build of a large cut takes seconds, and a new choice in the pause replaces
      // this one, so a run of clicks builds once.
      await new Promise((resolve) => setTimeout(resolve, CHOOSE_PAUSE_MS));
      if (!current()) return;
      let built: Built;
      try {
        built = await build(last.input, cut);
      } catch (error) {
        built = { kind: "failed", ...unexpectedFailure(error) };
      }
      if (!current()) return;
      if (built.kind === "failed") {
        jobs.end(job, "failed");
        lastRead.current = undefined;
        setState({ status: "failed", reason: built.reason, debug: built.debug });
        return;
      }
      last.built = built.built;
      last.cut = { riskGroups: [...cut.riskGroups], insurers: [...cut.insurers], excluded: [...cut.excluded], historic: copyHistoric(cut.historic), limits: { ...cut.limits } };
      lastLimits.current = last.cut.limits;
      setState({ status: "ready", plan: planOf(last), building: false });
    },
    [session, jobs],
  );

  // Give the files of the plan in the chosen shape. It reads nothing and builds nothing new, apart from the zip and
  // summary.md. In each shape, a batch file is made, checked against its hash, put in the zip or given, and then dropped,
  // before the next one. The state counts the batches, because a large bundle takes some seconds.
  const downloadPlan = useCallback(
    async (id: number, shape: BundleShape, summary: boolean) => {
      const last = lastRead.current;
      if (!last || last.id !== id || state.status !== "ready" || state.building || downloading.current.has(last)) return;
      const { manifest, files } = last.built;
      const given: string[] = [];
      const job = openJob.current;
      const isShown = () => mounted.current && lastRead.current === last;
      let text: { summaryText?: string };
      downloading.current.add(last);
      try {
        text = summary ? { summaryText: bundleSummary(manifest) } : {};
        const downloads = bundleDownloads(files, manifest, {
          shape,
          zipName: zipName(last.environment, id, last.version),
          ...(text.summaryText === undefined ? {} : { summary: text.summaryText }),
          onBatch: (making) => {
            if (isShown()) setState((previous) => (previous.status === "ready" ? { status: "ready", plan: previous.plan, building: false, making } : previous));
          },
          isCurrent: () => mounted.current,
        });
        for await (const item of downloads) {
          download(item.name, item.content, item.type);
          given.push(item.name);
        }
        jobs.end(job, mounted.current ? "confirmed" : "not-confirmed");
      } catch (error) {
        jobs.end(job, "failed");
        if (!isShown()) return;
        setState(error instanceof BundleChangedError ? { status: "failed", reason: EXPORT_TEXT.changed } : { status: "failed", ...unexpectedFailure(error) });
        lastRead.current = undefined;
        return;
      } finally {
        downloading.current.delete(last);
      }
      if (!isShown()) return;
      setState({ status: "ready", plan: planOf(last), building: false, done: { shape, files: given, summary, ...text } });
    },
    [state, jobs, download],
  );

  // One file of the plan, for the viewer. It is no download, so the bundle still waits for one.
  const viewFile = useCallback(async (id: number, name: string): Promise<Uint8Array | undefined> => {
    const last = lastRead.current;
    if (!last || last.id !== id) return undefined;
    try {
      return await bundleFile(last.built.files, last.built.manifest, name);
    } catch (error) {
      if (!mounted.current || lastRead.current !== last) return undefined;
      setState(error instanceof BundleChangedError ? { status: "failed", reason: EXPORT_TEXT.changed } : { status: "failed", ...unexpectedFailure(error) });
      lastRead.current = undefined;
      return undefined;
    }
  }, []);

  // A new scheme shows the panel idle. The state of another scheme does not show.
  const stateFor = useCallback((id: number): ExportState => (id === schemeId ? state : { status: "idle" }), [schemeId, state]);

  const ofScheme = (id: number): SchemeExport => ({
    state: stateFor(id),
    onRead: (version, kinds, extras) => void read(id, version, kinds, extras),
    onChoose: (cut) => void choose(id, cut),
    onDownload: (shape, summary) => void downloadPlan(id, shape, summary),
    onViewFile: (name) => viewFile(id, name),
  });

  // The read queue of the session. Other read panels of the open scheme use it too, so one queue paces every read.
  return { stateFor, ofScheme, read, choose, download: downloadPlan, queue };
}

export type Exporter = ReturnType<typeof useExport>;
