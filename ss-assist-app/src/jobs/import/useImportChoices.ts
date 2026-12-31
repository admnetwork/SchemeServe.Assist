import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { importComplete, questionNamesFit } from "../../domain/bundle/import-choices";
import type { ImportMap } from "../../domain/bundle/import-map";
import { buildImportPlan, importProposal, NO_EDITS, type ImportEdits, type ImportPlan } from "../../domain/bundle/import-plan";
import { manualLookupsOf, type ManualLookup } from "../../domain/bundle/large-lookups";
import { createdScheme, laterScheme } from "../../domain/bundle/later-batch";
import { bundleRecords, type MappingChoice, type MappingReview } from "../../domain/bundle/mapping";
import { settingsChoiceNeeded } from "../../domain/bundle/settings-access";
import type { EnvironmentName } from "../../domain/environments";
import { validateProposal } from "../../domain/validate-proposal";
import type { ImportWork } from "../leave";
import { countEdits, withUnitsBack } from "./edits";
import type { MissingItem } from "./import-steps";
import type { ImportState } from "./useImport";
import { useImportReview, type ImportTarget } from "./useImportReview";
import { useLookupFiles, type LookupFilesState } from "./useLookupFiles";
import { latestRows, type ImportRunner, type ImportRunState, type ResultFile } from "./useImportRun";
import type { MappingRead } from "./useMapping";
import { buildOffReason, isPlanOfRun, runEnd } from "./words";

// The choices of an import and the proposal that they give (slice 19 Task 7): the target, the batches, the settings, the
// edits, the plan, and Confirm. useImportJob gives the input. The state of this hook lives as long as the panel that calls
// it. The mapping choices and the edits also stay in browser storage (useMapping).
// The proposal builds again on each choice and each edit. Only confirm() and recreate start a write, and the page calls
// them only for the person's own Confirm.

export type ImportChoicesInput = {
  environment: EnvironmentName;
  // readOnly of the session. The proposal is then blocked.
  readOnly: boolean;
  state: ImportState;
  mapping: MappingRead;
  // The review of the mappings with the person's choices, for a new scheme. In existing mode the hook reviews the mappings
  // again with the choices and the risk groups of the target scheme (slice 10 Task 6).
  review: MappingReview | undefined;
  choices: ReadonlyMap<string, MappingChoice>;
  // Slice 2a Task 13: the edits that browser storage kept for this bundle, and the keep of each new edit.
  keptEdits?: ImportEdits;
  onEdits?: (edits: ImportEdits) => void;
  // The units of the kept edits that the person left out in an earlier session (useMapping.ts).
  earlierLeftOut?: readonly string[];
  // The account of the session, for the destination of each step.
  accountId?: number | string;
  // Called once each time the person builds the proposal, after the reads that the plan needs end.
  onBuilt?: (plan: ImportPlan) => void;
  // True when the user is an AdmSuperUser, who can read back the scheme settings (Task 10a). Without it, a bundle with
  // settings blocks Confirm unless the person leaves out the scheme step.
  settingsReadable?: boolean;
  // The run of the proposal (Task 10). Without it, Confirm stays off.
  runner?: Pick<ImportRunner, "state" | "map" | "saved" | "missing" | "mapFile" | "later" | "show" | "readLater" | "start" | "recreate" | "download" | "downloadResult" | "forget"> &
    Partial<Pick<ImportRunner, "resultFile" | "lookupRows" | "missingBundleId" | "ratingFiles" | "ratingFilesBundle" | "isResultDownloaded" | "areRatingFilesDownloaded" | "areRatingFilesOfLastRun" | "downloadRatingFiles">>;
  // The choice and the read of an existing target scheme (slice 10 Task 4). Without it, the import creates a new scheme.
  target?: ImportTarget;
  // Slice 2a Task 18: close the import. The caller drops the bundle, the review, and the kept choices, and writes nothing.
  onClose?: () => void;
  // True while a run or another write is going. Close is then off.
  closeOff?: boolean;
};

// The run of the proposal: its state, the import map, and the actions of the person.
// One rating file of the zip, for the viewer.
export type ViewedRatingFile = Readonly<{ name: string; bytes: Uint8Array }>;

export type ImportRunView = {
  state: ImportRunState;
  // True when the proposal is still the one of the last run.
  isPlanOfRun?: boolean;
  // True when a Confirm has nothing left to write (isRunComplete).
  isComplete?: boolean;
  // The scheme of the earlier run that Assist reads now. Confirm is off until the read ends.
  readingScheme?: number;
  map: ImportMap | undefined;
  saved: boolean;
  onConfirm: () => void;
  onDownload: () => void;
  // The items that the import map names and the target does not have. Each one can be created again behind its own
  // Confirm (Nic, 2026-11-30).
  missing: readonly MissingItem[];
  onRecreate: (key: string) => void;
  // The result as a markdown file.
  onDownloadResult?: () => void;
  // The same file for the viewer.
  resultFile?: () => ResultFile | undefined;
  // Start a new import map: the stored map becomes empty (re-review 2).
  onForget?: () => void;
  // Slice 12 Task 9: the rating files of the last run, and their download.
  ratingFiles?: { files: number; parts?: readonly ViewedRatingFile[]; bundle?: { id: string; schemeName: string }; isOfLastRun?: boolean; isDownloaded?: boolean };
  onDownloadRatingFiles?: () => void;
  // Slice 19 Task 28: the lookups of the loaded bundle whose rows the person uploads, and the download of their files. The list
  // comes from the import map, so it is here again in a later session, before any run.
  lookupFiles?: { lookups: readonly ManualLookup[]; state: LookupFilesState; onDownload: () => void };
};

// The units that the person left out in an earlier session, and the action that puts them all back.
export type EarlierUnits = { count: number; disabled: boolean; onPutBack: () => void };

const NONE_EARLIER: readonly string[] = [];
const NO_MISSING: readonly MissingItem[] = [];

// True when a run wrote all of its plan, so another Confirm has nothing left to write. A step that is left out does not count.
// A run that created one missing item again did not write the rest of the plan.
function isRunComplete({ state, missing }: Pick<ImportRunner, "state" | "missing">): boolean {
  return state.status === "finished" && !state.isOneItem && missing.length === 0 && runEnd(state) === "finished";
}

export function useImportChoices({
  environment,
  readOnly,
  state,
  mapping,
  review: given,
  choices,
  keptEdits,
  onEdits,
  earlierLeftOut = NONE_EARLIER,
  accountId = "",
  onBuilt,
  settingsReadable = false,
  runner,
  target,
  onClose,
  closeOff = false,
}: ImportChoicesInput) {
  // The import proposal: shown after "Build the proposal", with the edits of the person. A new map drops both, and takes
  // the kept edits of the bundle (slice 2a Task 13). Each edit goes to onEdits, so that browser storage keeps it.
  const [built, setBuilt] = useState(false);
  // True from the press of "Build the proposal" until onBuilt gets the plan.
  const [replyDue, setReplyDue] = useState(false);
  const [edits, setEditsState] = useState<ImportEdits>(keptEdits ?? NO_EDITS);
  const kept = useRef(keptEdits);
  kept.current = keptEdits;
  const editsOut = useRef(onEdits);
  editsOut.current = onEdits;
  const setEdits = useCallback((next: ImportEdits) => {
    setEditsState(next);
    editsOut.current?.(next);
  }, []);
  // The import map when the person built the proposal (Task 12). The plan keeps it, so that the saves of a run do not
  // change the steps that the run shows.
  const [planMap, setPlanMap] = useState<ImportMap | undefined>(undefined);
  // Review R1: the person's choice to import only the loaded batches. A new load drops it.
  const [onlyLoaded, setOnlyLoaded] = useState(false);
  const mapped = mapping.status === "ready" ? mapping.mappings : undefined;
  // A layout effect, because the resets must come before a press on the new page. A passive effect can run after a fast
  // press of "Build the proposal", and it then drops the proposal.
  useLayoutEffect(() => {
    setBuilt(false);
    setEditsState(kept.current ?? NO_EDITS);
    setPlanMap(undefined);
  }, [mapped]);
  useLayoutEffect(() => setOnlyLoaded(false), [state]);
  // Slice 10 Task 3: the person's choice to create the scheme without its settings. A new load drops it.
  const [withoutSettings, setWithoutSettings] = useState(false);
  useLayoutEffect(() => setWithoutSettings(false), [state]);
  // Review O2: a load of an import map file drops the built proposal, so that the person builds it again with the map.
  const mapFile = runner?.mapFile;
  useLayoutEffect(() => {
    setBuilt(false);
    setPlanMap(undefined);
  }, [mapFile]);

  const checked = state.status === "checked" ? state : undefined;
  const notLoaded = checked?.notLoaded ?? [];
  const manifest = checked && checked.check.problems.length === 0 ? checked.check.manifest : undefined;
  const files = checked?.files;
  const records = useMemo(() => (files && manifest ? bundleRecords(files, manifest) : []), [files, manifest]);
  const targetInsurers = mapping.status === "ready" ? mapping.target.insurers : undefined;

  const running = runner?.state.status === "running";
  const reviewed = useImportReview({ environment, state, manifest, records, mapping, given, choices, target, map: runner?.map, planMap, running });
  const { targetMode, fixedId, existingMode, targetScheme, review, ownMap } = reviewed;
  const targetRead = target?.read;
  const buildOff = buildOffReason({ notLoaded, onlyLoaded, existingMode, targetReady: targetScheme !== undefined, targetReading: targetRead?.status === "reading" });
  // Slice 10 Task 7: the target rules that Assist read by id for the rule match.
  const ruleReads = targetScheme && target?.ruleReads?.schemeId === targetScheme.schemeId ? target.ruleReads : undefined;
  const readRules = target?.readRules;
  // Review R3: a later batch keeps the insurers of the scheme of the map, which the runner reads from the target. In
  // existing mode the target read gives them.
  const laterRead = runner?.later;
  // The scheme that an earlier run created, also when no batch is done. For a bundle with ratings, Assist reads its live
  // ratings too, because the person can have uploaded a rating file after that run.
  const createdId = manifest && planMap ? createdScheme(manifest, planMap)?.targetId : undefined;
  const createdRead = laterRead?.schemeId === createdId ? laterRead : undefined;
  const schemeInsurers = createdRead?.status === "ready" ? createdRead.insurers : undefined;
  const schemeRatings = useMemo(
    () => (createdRead?.status === "ready" ? createdRead.ratings : createdRead?.status === "failed" ? { ok: false as const, reason: createdRead.reason } : undefined),
    [createdRead],
  );
  const hasRatings = records.some(({ unit }) => unit.kind === "rating");
  const readLater = runner?.readLater;
  // Slice 10 Task 3: the role claim decides this message only. A later batch runs no scheme step, so it needs no choice.
  const settingsCount = manifest ? settingsChoiceNeeded({ manifest, settingsReadable, existing: existingMode, later: laterScheme(manifest, runner?.map) !== undefined }) : 0;
  // The choice counts only while the message shows. An import map that makes the load a later batch drops it (review).
  const settingsChosen = withoutSettings && settingsCount > 0;
  // In existing mode the plan waits for the read of the target scheme.
  const planFor = (next: ImportEdits, map: ImportMap | undefined): ImportPlan | undefined =>
    manifest && review && targetInsurers && (!existingMode || targetScheme)
      ? buildImportPlan({
          manifest,
          records,
          review,
          environment,
          targetInsurers,
          edits: { ...(targetScheme ? questionNamesFit(next, targetScheme.schemeId) : next), onlyLoaded, withoutSettings: settingsChosen },
          earlierLeftOut,
          settingsReadable,
          ...(map ? { map } : {}),
          ...(schemeInsurers ? { schemeInsurers } : {}),
          ...(schemeRatings ? { schemeRatings } : {}),
          ...(targetScheme ? { targetScheme } : {}),
          ...(ruleReads ? { ruleReads: ruleReads.read } : {}),
        })
      : undefined;
  const plan = useMemo(
    () => (built ? planFor(edits, planMap) : undefined),
    [built, edits, earlierLeftOut, manifest, records, review, environment, targetInsurers, settingsReadable, planMap, onlyLoaded, settingsChosen, schemeInsurers, schemeRatings, existingMode, targetScheme, ruleReads],
  );
  // The units that are still left out from an earlier session. With a proposal, only the units that it leaves out because
  // of that choice. A unit that it does not list, such as one of a batch that is not loaded, stays left out. A page that
  // the import never adds to an existing scheme does not count, because the button cannot bring it back.
  const earlierKeys = earlierLeftOut.filter((key) => edits.leftOutUnits.includes(key) && (!plan || plan.leftOut.some((unit) => unit.key === key && unit.by === "you")));
  const earlier: EarlierUnits | undefined =
    earlierKeys.length > 0 ? { count: earlierKeys.length, disabled: runner?.state.status === "running", onPutBack: () => setEdits(withUnitsBack(edits, earlierKeys)) } : undefined;
  // Slice 10 Task 7: read by id each target rule that the rule match names, before the proposal is ready (R9).
  const unverified = plan?.ruleMatch?.unverified;
  const unverifiedKey = unverified?.join(",") ?? "";
  const targetSchemeId = targetScheme?.schemeId;
  // Slice 2a Task 13, review N1: kept question names of another target scheme go, also from browser storage.
  useEffect(() => {
    if (targetSchemeId === undefined) return;
    const fitted = questionNamesFit(edits, targetSchemeId);
    if (fitted !== edits) setEdits(fitted);
  }, [targetSchemeId, edits, setEdits]);
  useEffect(() => {
    if (unverified && unverified.length > 0 && readRules && targetSchemeId !== undefined) void readRules(targetSchemeId, unverified);
    // unverifiedKey stands for the list, so that a new plan with the same ids does not read again.
  }, [unverifiedKey, readRules, targetSchemeId]);
  // A read that is still going is not a block, so the message waits for its end. A failed read ends the wait.
  const readingScheme = built && createdRead?.status === "reading" ? createdRead.schemeId : undefined;
  const isReading = readingScheme !== undefined || (readRules !== undefined && (unverified ?? []).some((id) => !ruleReads?.failed.some((item) => item.id === id)));
  useEffect(() => {
    if (!replyDue) return;
    // The person dropped the proposal, or confirmed it already.
    if (!built || running) return setReplyDue(false);
    if (!plan || isReading) return;
    setReplyDue(false);
    onBuilt?.(plan);
  }, [replyDue, built, running, plan, isReading, onBuilt]);
  const proposal = useMemo(() => (plan && manifest ? importProposal(plan, { manifest, accountId, sources: [], notRead: [] }) : undefined), [plan, manifest, accountId]);
  const issues = useMemo(() => (proposal ? validateProposal(proposal, { readOnly }) : []), [proposal, readOnly]);
  // The import map of an earlier run of this bundle on this environment, so that the proposal can say so.
  const show = runner?.show;
  const bundleId = manifest?.bundleId;
  useEffect(() => {
    if (show && bundleId) show(bundleId, environment);
  }, [show, bundleId, environment]);

  const ready = plan !== undefined && plan.ready && issues.length === 0;
  // What the person can change. A run changes the import map, and the review of an existing scheme follows the map. So the plan
  // is still the one of the run when nothing here changed.
  const inputs = [edits, choices, manifest, environment, planMap, onlyLoaded, settingsChosen, targetScheme];
  const confirmed = useRef<{ plan: ImportPlan; inputs: readonly unknown[] } | undefined>(undefined);
  const isRunEnded = runner?.state.status === "finished";
  const ran = runner?.state.status === "finished" ? runner.state.plan : undefined;
  const isSamePlan = useMemo(() => {
    if (!plan || !isRunEnded) return false;
    const last = confirmed.current;
    return (last !== undefined && last.plan === ran && last.inputs.every((input, index) => input === inputs[index])) || isPlanOfRun(plan, ran);
  }, [plan, isRunEnded, ran, ...inputs]);
  const isComplete = isSamePlan && runner !== undefined && isRunComplete(runner);
  // Before the end of the read, the plan has no live rating, so a Confirm would post nothing.
  const confirmOff = !ready || !runner || running || isComplete || readingScheme !== undefined;
  const confirm = () => {
    if (confirmOff || !plan || !proposal || !manifest || !review || mapping.status !== "ready") return;
    confirmed.current = { plan, inputs };
    void runner.start({ plan, proposal, manifest, records, review, target: { insurers: mapping.target.insurers, lookups: mapping.target.lookups, ...(mapping.target.lookupRows ? { lookupRows: mapping.target.lookupRows } : {}) } });
  };
  const runRows = runner?.lookupRows;
  const targetRows = mapping.status === "ready" ? mapping.target.lookupRows : undefined;
  const manualLookups = useMemo(() => (review ? manualLookupsOf(review.mappings, ownMap, latestRows(runRows, targetRows)) : []), [review, ownMap, runRows, targetRows]);
  const lookupFiles = useLookupFiles({ lookups: manualLookups, records, environment, bundleId: manifest?.bundleId });
  const run: ImportRunView | undefined =
    runner && manifest && review && proposal && mapping.status === "ready"
      ? {
          state: runner.state,
          isPlanOfRun: isSamePlan,
          isComplete,
          ...(readingScheme === undefined ? {} : { readingScheme }),
          map: runner.map,
          saved: runner.saved,
          missing: runner.missingBundleId === undefined || runner.missingBundleId === manifest.bundleId ? runner.missing : NO_MISSING,
          onConfirm: confirm,
          onDownload: runner.download,
          onRecreate: (key) => void runner.recreate(key),
          onDownloadResult: runner.downloadResult,
          ...(runner.resultFile ? { resultFile: runner.resultFile } : {}),
          ...(runner.ratingFiles && runner.downloadRatingFiles ? { ratingFiles: { files: runner.ratingFiles.files, parts: (runner.ratingFiles.parts ?? []).map(({ entry, bytes }) => ({ name: entry.fileName, bytes })), ...(runner.ratingFilesBundle ? { bundle: runner.ratingFilesBundle } : {}), isOfLastRun: runner.areRatingFilesOfLastRun, isDownloaded: runner.areRatingFilesDownloaded }, onDownloadRatingFiles: runner.downloadRatingFiles } : {}),
          ...(manualLookups.length > 0 ? { lookupFiles: { lookups: manualLookups, state: lookupFiles.state, onDownload: lookupFiles.download } } : {}),
          onForget: () => startNewMap(),
        }
      : undefined;
  const build = () => {
    if (buildOff !== undefined || !manifest || !review || mapping.status !== "ready") return;
    const map = runner?.map;
    setBuilt(true);
    setPlanMap(map);
    // Each build reads the scheme of the map again, so that the proposal shows a rating file that the person uploaded.
    const created = createdScheme(manifest, map);
    if (created && (hasRatings || laterScheme(manifest, map))) void readLater?.(created.targetId, hasRatings);
    setReplyDue(true);
  };

  // The scheme that the import map names is not on the target. The page offers a new import map with the message, so the
  // section of the map does not offer it again.
  const laterFailed = built && createdRead?.status === "failed" ? createdRead : undefined;
  const targetGone = fixedId !== undefined && targetRead?.status === "failed" && targetRead.schemeId === fixedId && targetRead.gone === true;
  const schemeGone: { id: number; existing: boolean } | undefined =
    laterFailed?.gone || targetGone ? (fixedId !== undefined ? { id: fixedId, existing: true } : { id: laterRead?.schemeId ?? 0, existing: false }) : undefined;
  // Forget the import map in this browser and drop the proposal. The page asks the person first.
  const startNewMap = () => {
    if (!runner || running) return;
    runner.forget();
    setBuilt(false);
    setPlanMap(undefined);
  };

  // Close: the person's choices and edits of this import. With none, Close needs no question.
  // A run that finished or stopped has a summary and a result download, which Close drops too (review O1).
  const runShown = runner !== undefined && runner.state.status !== "idle";
  // Browser storage does not have the choices of notKept.
  const notKept = [
    ...(targetMode === "existing" && fixedId === undefined ? ["your choice of the target scheme"] : []),
    ...(onlyLoaded ? ["your choice to import only the loaded batches"] : []),
    ...(withoutSettings ? ["your choice to create the scheme without its settings"] : []),
  ];
  const endedRun = runner?.state.status === "finished" ? runner.state.run : undefined;
  const waitingFiles = runner?.ratingFiles && !running && !runner.areRatingFilesDownloaded ? runner.ratingFiles.files : 0;
  // The rating files that a load can drop. After one Yes, the load names them again only when they show, or when a run gave
  // other files.
  const [agreedFiles, setAgreedFiles] = useState<unknown>(undefined);
  const notAskedFiles = runner?.ratingFiles === agreedFiles ? 0 : waitingFiles;
  const work: ImportWork = {
    choices: choices.size + countEdits(edits) + notKept.length,
    notKept,
    ...(runShown ? { run: endedRun && importComplete(endedRun, runner.map) ? "complete" : "open" } : {}),
    // The files do not show during a run.
    ...(waitingFiles > 0 ? { ratingFiles: waitingFiles } : {}),
    ...(notAskedFiles > 0 ? { notAskedFiles } : {}),
    ...(runner?.state.status === "refused" ? { isRefused: true } : {}),
    ...(run && runShown && !running ? { shown: { result: endedRun !== undefined && !runner.isResultDownloaded, ratingFiles: waitingFiles } } : {}),
  };
  const runGoing = closeOff || running;

  return {
    // The loaded bundle. The manifest is undefined while a problem blocks the bundle.
    checked,
    manifest,
    records,
    targetSet: targetScheme?.sets?.published,
    notLoaded,
    onlyLoaded,
    chooseOnlyLoaded: setOnlyLoaded,
    settings: { count: settingsCount, chosen: withoutSettings, onChoose: setWithoutSettings },
    // The target and the mapping review for it.
    ...reviewed,
    targetInsurers,
    ruleReads,
    readRulesAgain: readRules && targetSchemeId !== undefined ? (ids: readonly number[]) => void readRules(targetSchemeId, ids, true) : undefined,
    // The proposal. buildOff is the reason that the person cannot build it now.
    buildOff,
    build,
    edits,
    setEdits,
    earlier,
    plan,
    issues,
    ready,
    confirmOff,
    confirm,
    run,
    // The import map of the loaded bundle on this environment only (review R1). The map of an earlier bundle stays in the
    // runner until the next run or close, and its Start a new import map must not show under another bundle.
    shownMap: ownMap && ownMap.entries.length > 0 ? ownMap : undefined,
    schemeGone,
    // A failed read of the scheme of an earlier run, when the scheme is not gone.
    laterFailed: laterFailed && !laterFailed.gone ? { reason: laterFailed.reason, readAgain: readLater ? () => void readLater(laterFailed.schemeId, hasRatings) : undefined } : undefined,
    startNewMap,
    // Close. The page asks first when the person has work in the import (src/jobs/leave.ts).
    canClose: onClose !== undefined && (state.status === "checked" || state.status === "refused"),
    work,
    // The person agreed to a load that can drop the rating files.
    agreeToLoad: () => setAgreedFiles(runner?.ratingFiles),
    runGoing,
    close: () => {
      if (!runGoing) onClose?.();
    },
  };
}

export type ImportChoices = ReturnType<typeof useImportChoices>;
