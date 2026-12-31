import { useCallback, useMemo, useRef, useState } from "react";
import { createApiClient } from "../../client/api";
import { isAdmSuperUser } from "../../client/claims";
import type { FetchLike } from "../../client/auth";
import { pacedReads, ReadStoppedError } from "../../client/retry";
import { StaleSessionError, type Session } from "../../client/session";
import type { ImportPlan } from "../../domain/bundle/import-plan";
import { emptyImportMap, importMapFile, loadImportMap, mergeImportMaps, parseImportMap, saveImportMap, type ImportMap, type MapStorage } from "../../domain/bundle/import-map";
import { manualLookupsOf, type ManualLookup } from "../../domain/bundle/large-lookups";
import type { LoadedFile } from "../../domain/bundle/read";
import type { MappingReview, TargetItem } from "../../domain/bundle/mapping";
import type { TargetRatingsRead } from "../../domain/bundle/target-scheme";
import type { BundleRecord, Manifest } from "../../domain/bundle/types";
import type { Proposal, StepState } from "../../domain/proposal";
import { useJobs } from "../usage/useJobs";
import type { ConfirmRun, StepFn, useConfirm } from "../useConfirm";
import { downloadFile } from "../download";
import { WRITE_PAUSE_MS } from "../write-pause";
import { importResultMarkdown } from "./import-result";
import { importRuns, readSchemeInsurers, type ImportProgress, type MissingItem } from "./import-steps";
import { runSteps, type RatingSplit, type RunStep, type StepCount } from "./run-progress";
import { mergeRatingFiles, settleRatingFiles, type RatingFiles, type RatingResults } from "./rating-files-step";
import { readSchemeRatings } from "./target-read";
import { browserLocks, withRunLock, type LockManagerLike } from "../run-lock";

// The run of an import proposal, slice 7 Task 10. Only the person's Confirm calls start. It loads the import map of
// the bundle and the environment from browser storage, builds the step functions (import-steps.ts), and runs them with
// the one step runner of the workspace, so that one run goes at a time. Each change of the map is saved to browser
// storage at once. The map holds ids and names only. The person can download it, and the result as markdown.
// A second Confirm after a run is a new run of the same proposal. It continues from the map and creates nothing again.
// recreate creates one missing item again, behind its own Confirm in the panel (Nic, 2026-11-30).
// Task 12: loadMapFile reads the downloaded import map of an earlier session, and adds it to the stored map of the
// bundle and the environment. A later batch then continues from it.

export type ImportRunState =
  | { status: "idle" }
  // steps: the state and the count of each step, from the results so far.
  | { status: "running"; progress?: ImportProgress; steps?: RunStep[] }
  // plan: the plan of the run. The proposal can have another plan now.
  // steps: the steps of the run at its end, with where the ratings went.
  // manualLookups: the lookups whose rows the person uploads (slice 19 Task 28).
  // isOneItem: the run created one missing item again, so it did not write the rest of the plan.
  | { status: "finished"; run: ConfirmRun; plan?: ImportPlan; steps?: RunStep[]; isOneItem?: boolean; manualLookups?: readonly ManualLookup[] }
  | { status: "refused"; reason: string };

export type ImportStart = {
  plan: ImportPlan;
  proposal: Proposal;
  manifest: Manifest;
  records: readonly BundleRecord[];
  review: MappingReview;
  target: { insurers: readonly TargetItem[]; lookups: readonly TargetItem[]; lookupRows?: ReadonlyMap<number, number> };
};

export type ResultFile = { name: string; text: string };

// bundle: the bundle that the files are of.
type HeldRatingFiles = { files: RatingFiles; source: string; bundle: { id: string; schemeName: string }; isDownloaded: boolean; isOfLastRun: boolean };

type Options = {
  session: Session;
  fetch: FetchLike;
  confirmer: ReturnType<typeof useConfirm>;
  storage: MapStorage | null;
  // Tests give no wait.
  pauseMs?: number;
  // Tests give a lock manager. The page uses navigator.locks where the browser has it.
  locks?: LockManagerLike;
};

// The result of the last load of an import map file, for the panel.
export type MapFileNote = { ok: boolean; text: string };

// The largest import map file that Assist reads (review O5). A map holds ids and names only: 5 MB holds far more items
// than a scheme of 2,745 units gives.
export const MAP_FILE_MAX_BYTES = 5 * 1024 * 1024;

// The read of the scheme that an earlier run created: its insurers (review R3) and, for a bundle with ratings, its live
// ratings. A failed read of the ratings does not fail the read of the insurers.
export type LaterRead = { status: "reading"; schemeId: number } | { status: "ready"; schemeId: number; insurers: number[]; ratings?: TargetRatingsRead } | { status: "failed"; schemeId: number; reason: string; gone?: boolean };

export const MAP_FILE_TEXT = {
  tooLarge: "This file is larger than 5 MB, so it is not an import map of Assist. Assist did not read it.",
  notMap: "This file is not an import map that Assist can read. Load the import-map JSON file that Assist downloaded.",
  other: (bundleId: string, environment: string) =>
    `This import map is of another bundle or another environment. Load the import map of bundle ${bundleId} on ${environment}.`,
  conflict:
    "For one or more items, this import map names a target that differs from the import map in this browser, or a batch file with another hash, or another batch total. Assist kept the map in this browser. Check both maps.",
  busy: "A run is going. Load the import map after it finishes.",
  loaded: (items: number, batches: number) =>
    `Assist loaded the import map: ${items === 1 ? "1 item" : `${items} items`}, ${batches === 1 ? "1 batch" : `${batches} batches`} done. It is in this browser now.`,
  notSaved: "Assist loaded the import map, and browser storage refused it. It stays in this page only.",
} as const;

export const RUN_TEXT = {
  otherEnvironment: (planned: string, signedIn: string) =>
    `This proposal is for ${planned}, and you are signed in to ${signedIn}. Assist did not start the import, and it wrote nothing. Sign in to ${planned}, or build the proposal again.`,
  busy: "Another run is going, or Assist refused the proposal. Assist wrote nothing.",
  laterFailed: "Assist stopped because of an unexpected error, so it did not read the scheme.",
  otherTab: "Another tab of this browser runs this import on this environment. Assist did not start. Wait for it to finish, or close it.",
} as const;

// The rows of a lookup on the target, from the run and from the mapping. Rows only join such a lookup, so the larger count is
// the later one.
export const latestRows = (...reads: readonly (ReadonlyMap<number, number> | undefined)[]) => (id: number): number | undefined => {
  const counts = reads.flatMap((read) => read?.get(id) ?? []);
  return counts.length === 0 ? undefined : Math.max(...counts);
};

// The marks of one run. `watch` gives the same step functions, and it notes the start and the result of each one.
function runMarks({ steps: plan, ratings, unitSteps }: ImportPlan, onChange: (steps: RunStep[]) => void) {
  let started = 0;
  const ended = new Map<number, StepState>();
  const counts = new Map<number, StepCount>();
  // The posts and the files of each ratings step. A step that stopped in its posts gives no files, and it did not come to each
  // rating. A step that did not stop gives its last count after the posts.
  const posts = new Map<number, { accepted: ReadonlySet<string>; files: ReadonlySet<string>; isPastPosts: boolean }>();
  const splits = () =>
    new Map(
      [...posts].map(([n, { accepted, files, isPastPosts }]): [number, RatingSplit] => {
        const own = (ratings ?? []).filter(({ key }) => unitSteps[key]?.includes(n));
        const open = own.filter(({ key }) => !accepted.has(key));
        const inFiles = open.filter(({ key }) => files.has(key));
        return [n, { posted: own.length - open.length, total: own.length, files: inFiles.length, notMoved: isPastPosts ? open.filter(({ key }) => !files.has(key)).map(({ label }) => label) : [] }];
      }),
    );
  const steps = () => runSteps(plan, { started, ended, counts, ratings: splits() });
  return {
    steps,
    count: ({ n, done, total }: ImportProgress) => {
      counts.set(n, { done, total });
      const post = posts.get(n);
      if (post) posts.set(n, { ...post, isPastPosts: true });
    },
    posted: ({ accepted }: RatingResults) => void posts.set(started, { accepted, files: new Set(), isPastPosts: false }),
    files: ({ parts }: RatingFiles) => {
      const post = posts.get(started);
      if (post) posts.set(started, { ...post, files: new Set(parts.map(({ key }) => key)) });
    },
    watch: (runs: readonly StepFn[]): StepFn[] =>
      runs.map((fn, at) => ({
        ...fn,
        run: async () => {
          const { n } = plan[at];
          started = n;
          onChange(steps());
          try {
            const outcome = await fn.run();
            ended.set(n, outcome.state);
            return outcome;
          } catch (error) {
            ended.set(n, "outcome unknown");
            throw error;
          } finally {
            onChange(steps());
          }
        },
      })),
  };
}

export function useImportRun({ session, fetch, confirmer, storage, pauseMs = WRITE_PAUSE_MS, locks = browserLocks() }: Options) {
  // The queue paces the reads of the session. A run sends its reads and its writes with the client of its own usage job
  // (slice 14 Task 13). A read before a run has no job.
  const queue = useMemo(() => pacedReads(createApiClient(session, { fetch })), [session, fetch]);
  const jobs = useJobs("import", session, fetch);
  const [state, setState] = useState<ImportRunState>({ status: "idle" });
  const [map, setMap] = useState<ImportMap | undefined>(undefined);
  const [missing, setMissing] = useState<MissingItem[]>([]);
  // The bundle of the missing items. The page can show another bundle now.
  const [missingBundleId, setMissingBundleId] = useState<string | undefined>(undefined);
  // False after browser storage refused a save of the map. The panel then asks for the download.
  const [saved, setSaved] = useState(true);
  const [mapFile, setMapFile] = useState<MapFileNote | undefined>(undefined);
  const [later, setLater] = useState<LaterRead | undefined>(undefined);
  // Only the answer to the last read shows.
  const lastLater = useRef(0);
  // Slice 12 Task 9: the zip of the rating files. It stays in memory only, never in storage. Slice 19 Task 24: a run adds
  // its files to the files of the same import that the person did not download. source is the bundle and the environment.
  // isOfLastRun is false when the last run gave no file.
  const [held, setHeld] = useState<HeldRatingFiles | undefined>(undefined);
  const ratingFiles = held?.files;
  // Slice 19 Task 28: the rows on the target of the lookups that were too large to send, by target id, as the runs read them.
  const [lookupRows, setLookupRows] = useState<ReadonlyMap<number, number>>(new Map());
  const lookupRowsRef = useRef(lookupRows);
  // The run whose result the person downloaded.
  const [savedRun, setSavedRun] = useState<ConfirmRun | undefined>(undefined);
  const runs = useRef(0);
  const savedRef = useRef(true);
  // A ref, so that a second click before the next render finds the first run (review O6).
  const running = useRef(false);
  // The same flag as state, so the page renders again when a run starts or ends. It is true also while the run waits
  // for the lock of the browser, before its Confirm starts (Task 16, review O1).
  const [runningNow, setRunningNow] = useState(false);
  const mapRef = useRef<ImportMap | undefined>(undefined);
  mapRef.current = map;
  // The last start, so that recreate can run the same proposal for one item.
  const last = useRef<ImportStart | undefined>(undefined);
  const lastPlan = useRef<ImportPlan | undefined>(undefined);
  // The time of the last create of this session, so that a run right after another still waits (re-review 5).
  const lastWrite = useRef<{ at?: number }>({});

  // The map of an earlier run for this bundle and environment, so that the panel can say that Confirm continues it.
  const show = useCallback(
    (bundleId: string, environment: ImportPlan["environment"]) => {
      const stored = loadImportMap(storage, bundleId, environment);
      setMap((current) => (current && current.bundleId === bundleId && current.environment === environment ? current : stored));
    },
    [storage],
  );

  // The import map of the bundle on the environment, as run() reads it: the stored map, else the map of this page. The
  // map of this page wins when browser storage refused a save of it (review O3).
  const mapFor = useCallback(
    (bundleId: string, environment: ImportPlan["environment"]): ImportMap | undefined => {
      const held = mapRef.current;
      const own = held && held.bundleId === bundleId && held.environment === environment ? held : undefined;
      const stored = loadImportMap(storage, bundleId, environment);
      return savedRef.current ? (stored ?? own) : (own ?? stored);
    },
    [storage],
  );

  // Read the scheme that an earlier run created, for the proposal of an import that goes on in it (review R3). A read only.
  const readLater = useCallback(
    async (schemeId: number, withRatings = false): Promise<void> => {
      const request = ++lastLater.current;
      const isCurrent = () => request === lastLater.current;
      setLater({ status: "reading", schemeId });
      try {
        const reads = queue.reads({ isCurrent });
        const read = await readSchemeInsurers(reads, schemeId);
        const ratings = read.ok && withRatings ? await readSchemeRatings(reads, schemeId, session.identity.accountId) : undefined;
        if (!isCurrent()) return;
        setLater(read.ok ? { status: "ready", schemeId, insurers: read.ids, ...(ratings ? { ratings } : {}) } : { status: "failed", schemeId, reason: read.reason, gone: read.gone });
      } catch (error) {
        if (!isCurrent() || error instanceof ReadStoppedError || error instanceof StaleSessionError) return;
        console.error("Assist scheme read:", error);
        setLater({ status: "failed", schemeId, reason: RUN_TEXT.laterFailed });
      }
    },
    [queue, session],
  );

  // Load the downloaded import map of an earlier session (Task 12). The map must be of this bundle and environment. Its
  // entries and done batches join the map in this browser. Another target for one key refuses the whole file.
  const loadMapFile = useCallback(
    async (file: LoadedFile & { size?: number }, bundleId: string, environment: ImportPlan["environment"]): Promise<ImportMap | undefined> => {
      if (running.current) {
        setMapFile({ ok: false, text: MAP_FILE_TEXT.busy });
        return undefined;
      }
      if (file.size !== undefined && file.size > MAP_FILE_MAX_BYTES) {
        setMapFile({ ok: false, text: MAP_FILE_TEXT.tooLarge });
        return undefined;
      }
      let text: string;
      try {
        const bytes = await file.arrayBuffer();
        if (bytes.byteLength > MAP_FILE_MAX_BYTES) {
          setMapFile({ ok: false, text: MAP_FILE_TEXT.tooLarge });
          return undefined;
        }
        text = new TextDecoder().decode(bytes);
      } catch {
        setMapFile({ ok: false, text: MAP_FILE_TEXT.notMap });
        return undefined;
      }
      const loaded = parseImportMap(text);
      if (!loaded) {
        setMapFile({ ok: false, text: MAP_FILE_TEXT.notMap });
        return undefined;
      }
      if (loaded.bundleId !== bundleId || loaded.environment !== environment) {
        setMapFile({ ok: false, text: MAP_FILE_TEXT.other(bundleId, environment) });
        return undefined;
      }
      const current = mapFor(bundleId, environment);
      const merged = current ? mergeImportMaps(current, loaded) : loaded;
      if (!merged) {
        setMapFile({ ok: false, text: MAP_FILE_TEXT.conflict });
        return undefined;
      }
      mapRef.current = merged;
      setMap(merged);
      const ok = saveImportMap(storage, merged);
      savedRef.current = ok;
      setSaved(ok);
      setMapFile({ ok: true, text: ok ? MAP_FILE_TEXT.loaded(merged.entries.length, merged.batches?.length ?? 0) : MAP_FILE_TEXT.notSaved });
      return merged;
    },
    [storage, mapFor],
  );

  const run = useCallback(
    async (start: ImportStart, only?: ReadonlySet<string>): Promise<ConfirmRun | undefined> => {
      if (running.current) return undefined;
      // The base of each write comes from the session. So the plan and the proposal must be for the same environment.
      const signedIn = session.identity.environment;
      const planned = [start.plan.environment, start.proposal.environment].find((environment) => environment !== signedIn);
      if (planned !== undefined) {
        setState({ status: "refused", reason: RUN_TEXT.otherEnvironment(planned, signedIn) });
        return undefined;
      }
      running.current = true;
      setRunningNow(true);
      const job = jobs.open();
      // False only after a run in which no step failed.
      let failed = true;
      const writes = jobs.clientOf(job, () => jobs.made(job));
      try {
        const { plan, proposal, manifest, records, review, target } = start;
        // One run of one import at a time across the tabs of the browser (re-review 4).
        const locked = await withRunLock(`assist.import-run.${plan.environment}.${manifest.bundleId}`, { locks, storage }, async (touch) => {
          // The map is read inside the lock, so that a run of another tab that ended before is in it. The map in memory
          // wins only when browser storage refused a save of it.
          const held = mapRef.current;
          const own = held && held.bundleId === manifest.bundleId && held.environment === plan.environment ? held : undefined;
          const stored = loadImportMap(storage, manifest.bundleId, plan.environment);
          const current = (savedRef.current ? (stored ?? own) : (own ?? stored)) ?? emptyImportMap(manifest.bundleId, plan.environment);
          const found: MissingItem[] = [];
          const marks = runMarks(plan, (steps) => setState({ status: "running", steps }));
          // A run that creates one item again builds no rating file, so it changes nothing here.
          const source = `${plan.environment}.${manifest.bundleId}`;
          if (!only) setHeld((now) => (now && now.source === source && !now.isDownloaded ? { ...now, isOfLastRun: false } : undefined));
          const built = importRuns({
            // The run has its own check of the session. It does not depend on the import entry.
            readOnly: session.identity.readOnly,
            writes,
            // The reads go on when the person leaves the view. Each write still needs the session: after a sign-out the
            // client sends no write (api.ts).
            reads: queue.reads({ isCurrent: () => true, api: writes }),
            plan,
            manifest,
            records,
            review,
            target,
            map: current,
            onMap: (next) => {
              touch();
              mapRef.current = next;
              setMap(next);
              const ok = saveImportMap(storage, next);
              savedRef.current = ok;
              setSaved(ok);
              // False stops the rules step before its next create (review O5 of Task 11).
              return ok;
            },
            onProgress: (progress) => {
              touch();
              marks.count(progress);
              setState({ status: "running", progress, steps: marks.steps() });
            },
            onMissing: (item) => found.push(item),
            onLookupRows: (id, rows) => {
              lookupRowsRef.current = new Map(lookupRowsRef.current).set(id, rows);
              setLookupRows(lookupRowsRef.current);
            },
            onRatingFiles: (next) => {
              marks.files(next);
              setHeld((now) => ({ files: mergeRatingFiles(now?.files, next), source, bundle: { id: plan.bundleId, schemeName: plan.schemeName }, isDownloaded: false, isOfLastRun: true }));
            },
            onRatingResults: (results) => {
              marks.posted(results);
              setHeld((now) => {
                const files = settleRatingFiles(now?.files, results);
                return now && files && { ...now, files };
              });
            },
            // Core shows the scheme settings to AdmSuperUsers only (Task 10a). The claim decides a message, never access.
            settingsReadable: isAdmSuperUser(session.identity.accessGroup),
            // Slice 12 Task 10: the post reads the live ratings only of a scheme of this account.
            accountId: session.identity.accountId,
            ...(only ? { only } : {}),
            writeGapMs: pauseMs,
            lastWrite: lastWrite.current,
          });
          if (!built.ok) {
            setState({ status: "refused", reason: built.reason });
            return undefined;
          }
          last.current = start;
          lastPlan.current = plan;
          runs.current += 1;
          setState({ status: "running", steps: marks.steps() });
          // Each run is a new proposal of the runner, because the runner never runs one proposal twice.
          const result = await confirmer.confirm({ ...proposal, id: `${proposal.id}:run-${runs.current}` }, marks.watch(built.runs), (step) => step.included);
          if (!result) {
            setState({ status: "refused", reason: RUN_TEXT.busy });
            return undefined;
          }
          failed = result.result.steps.some(({ state }) => state === "failed" || state === "outcome unknown");
          setMap(built.map());
          // A run for one item looks for that item only, so the other missing items stay.
          setMissing((now) => (only ? [...now.filter(({ key }) => !only.has(key)), ...found] : found));
          setMissingBundleId(plan.bundleId);
          const manualLookups = manualLookupsOf(review.mappings, built.map(), latestRows(lookupRowsRef.current, target.lookupRows));
          setState({ status: "finished", run: result, plan, steps: marks.steps(), ...(only ? { isOneItem: true } : {}), ...(manualLookups.length > 0 ? { manualLookups } : {}) });
          return result;
        });
        if (!locked.ok) {
          setState({ status: "refused", reason: RUN_TEXT.otherTab });
          return undefined;
        }
        return locked.value;
      } finally {
        running.current = false;
        setRunningNow(false);
        // A run that Assist or the runner refused made no call, so it sends no summary. A run with a write is confirmed.
        jobs.endIfCalled(job, failed ? "failed" : "not-confirmed");
      }
    },
    [storage, jobs, queue, confirmer, pauseMs, locks, session],
  );

  const start = useCallback((input: ImportStart) => run(input), [run]);

  // Create one missing item again. The panel calls it only after the person's own Confirm for that item.
  const recreate = useCallback(
    (key: string) => {
      const input = last.current;
      if (!input) return Promise.resolve(undefined);
      return run(input, new Set([key]));
    },
    [run],
  );

  const download = useCallback(() => {
    if (!map) return;
    const file = importMapFile(map);
    downloadFile(file.name, file.bytes, "application/json");
  }, [map]);

  // The result as a markdown file. The download and the viewer have the same name and the same text.
  const resultFile = useCallback((): ResultFile | undefined => {
    const plan = lastPlan.current;
    if (state.status !== "finished" || !plan) return undefined;
    return { name: `import-result-${plan.bundleId.replace(/[^A-Za-z0-9_-]/g, "_")}-${plan.environment}.md`, text: importResultMarkdown(plan, state.run, map?.bundleId === plan.bundleId ? map : undefined, state.steps, state.manualLookups) };
  }, [state, map]);

  const downloadResult = useCallback(() => {
    const file = resultFile();
    if (state.status !== "finished" || !file) return;
    downloadFile(file.name, new TextEncoder().encode(file.text), "text/markdown");
    setSavedRun(state.run);
  }, [state, resultFile]);

  const downloadRatingFiles = useCallback(() => {
    if (state.status === "running" || !ratingFiles) return;
    downloadFile(ratingFiles.name, ratingFiles.bytes);
    setHeld((now) => now && { ...now, isDownloaded: true });
  }, [state, ratingFiles]);

  // Start a new import map for the bundle and the environment: the stored map becomes empty. The panel asks for a
  // download first, and calls it only after the person's own Confirm (re-review 2).
  const forget = useCallback(() => {
    const held = mapRef.current;
    if (!held || running.current) return;
    const next = emptyImportMap(held.bundleId, held.environment);
    mapRef.current = next;
    setMap(next);
    setMissing([]);
    setHeld(undefined);
    const ok = saveImportMap(storage, next);
    savedRef.current = ok;
    setSaved(ok);
    setState({ status: "idle" });
  }, [storage]);

  const clear = useCallback(() => {
    setState({ status: "idle" });
    setMap(undefined);
    setMissing([]);
    setSaved(true);
    setMapFile(undefined);
    lastLater.current += 1;
    setLater(undefined);
    setHeld(undefined);
    savedRef.current = true;
    last.current = undefined;
  }, []);

  return { running: runningNow, state, map, lookupRows, saved, missing, missingBundleId, mapFile, later, show, mapFor, readLater, loadMapFile, start, recreate, download, resultFile, downloadResult, forget, clear, ratingFiles, ratingFilesBundle: held?.bundle, isResultDownloaded: state.status === "finished" && state.run === savedRun, areRatingFilesDownloaded: held?.isDownloaded === true, areRatingFilesOfLastRun: held?.isOfLastRun === true, downloadRatingFiles };
}

export type ImportRunner = ReturnType<typeof useImportRun>;
