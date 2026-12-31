import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { getDataLookup } from "../../client/data-lookups";
import { initialise, validateAll } from "../../client/quote";
import { getQuestionSetById } from "../../client/schemes";
import { StaleSessionError, type Session } from "../../client/session";
import { lookupOptions } from "../../domain/ingest/set-behaviour";
import type { RowPart } from "../../domain/ingest/manual-rows";
import { conventionSourceFor, type ConventionRead } from "./convention-sources";
import type { DecisionRegistry } from "../../domain/ingest/review";
import { canTakeEdits, editedSubmission, submissionSources, type Submission } from "../../domain/ingest/submission";
import type { Source } from "../../domain/proposal";
import { parseQuestionSet } from "../../domain/question-set/parse";
import { choiceOptionsOf, localDate, quoteAnswers, ratingFigureNames, type DraftAnswer, type QuoteAnswer, type QuoteDraft } from "../../domain/quote/quote-answers";
import { namesNotIn, requestFitsStart } from "../../domain/quote/quote-request";
import { caseDraft } from "../../domain/quote/adjustment-delta";
import type { QuoteType } from "../../domain/ingest/set-behaviour";
import type { ListState } from "./decision-view";
import type { LookupState } from "./decision-words";
import { SAMPLE_CLEF, SAMPLE_MAPPING, sampleSubmission } from "../../domain/ingest/sample-review";
import { namedLookupIds } from "../../domain/ingest/mapping-context";
import { withoutNeverShown } from "../../domain/ingest/never-show";
import { setBehaviour } from "../../domain/ingest/set-behaviour";
import type { JobContext } from "../../domain/usage/job-context";
import { useJobs } from "../usage/useJobs";
import { convertFile, type ConvertResult } from "./convert-file";
import type { ConvertKind } from "../../domain/ingest/submission";
import { openPageImages } from "./page-render";
import { readUnreadPages, wantsVision, type PageRead } from "./page-vision-run";
import { CLEAN_TEXT, needsCleanCopy } from "./clean-rule";
import type { DataChoice } from "../data-choice";
import { EDITS_ARE_REQUEST, EDITS_WAIT, REFUSAL } from "./drop-words";
import { isSubmissionRemoveOff } from "../off";
import type { CleanCopy } from "../../domain/privacy/replace";
import { restorer } from "../../domain/privacy/restore";
import { MAPPING_TEXT, retryUnit, runMapping, withUnit } from "./mapping-run";
import {
  bundleFilesText,
  CHECK_DELAY_MS,
  draftValue,
  EMPTY_DRAFT,
  ended,
  INGEST_TEXT,
  initialiseFailedText,
  noPageRead,
  readSources,
  reasonOf,
  restoredReview,
  rightKey,
  TYPED_CHECK_DELAY_MS,
  withAnswer,
  type AdjustTarget,
  type Checked,
  type CheckState,
  type IngestState,
  type Loaded,
  type ReviewSource,
  type StartMode,
  type CasePurpose,
} from "./submission-state";
import { withTableRows } from "../../domain/quote/dry-run";
import { withoutPersonAnswers, withPersonAnswers } from "../../domain/ingest/all-questions";
import { useDecisionActions } from "./useDecisionActions";
import { useLateCalls } from "./useLateCalls";
import { useLookupWrite } from "./useLookupWrite";
import { useSubmissionReview } from "./useSubmissionReview";

// The manual form of slice 5 Tasks 3 and 4. Phase 1 takes new business only.
// Load: the submission in the browser, :initialise for new business, and the question set that :initialise names.
// Act: code works out the decision rows from the defaults, the person's answers, and the questions that the check
// names. The browser runs the check after the load, and by itself after each change once no decision is open.
// Apply: nothing in this phase.
// The facts review of slice 5 Task 10 runs on a mapping: code checks it, the mapped facts go into the body, and each
// blocking issue that the person can settle is a decision. Task 11: a dropped submission goes to the model by default
// (mapping-run.ts). The review opens only when every unit is done or failed. The person can pick the manual form
// before the drop, or after the extract step fails. The sample mapping stays, with no model call, off live.
// Task 18c (Nic's decisions of 2026-11-28): when the model maps a PDF with pages not read, the vision calls start at the
// drop, beside the load. The mapping starts only after each vision call is done or failed, on the text with the pages
// that the vision model read. pageReads holds the progress of each page for the note of the pages not read. By hand, no
// page goes to the vision model.
// The submission, the defaults, and the answers stay in React state only. A Source holds names, ids, and counts only.
// Nothing here writes to browser storage or to a log.
// Slice 13 Task 47: "Get quote" starts the manual form with no submission. The submission is then null. The form has no
// text, no file, and no source row of a submission.

type Options = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // The open scheme. A change of scheme clears the form.
  schemeId: number | undefined;
  // The count of the Publish runs of that scheme in this page. A new one makes the reads and the check of an open
  // submission or form old. Absent counts as 0.
  publishes?: number;
  // The data choice of the chat (slice 13 Task 44): of the last render, and of this moment. Absent in a page with no chat, and
  // no clean copy is then necessary.
  data?: DataChoice;
  dataNow?: () => DataChoice | undefined;
};

export function useIngest({ session, fetch, onSessionEnded, schemeId, publishes = 0, data, dataNow }: Options) {
  // The client of a usage job (slice 14 Task 11). Each operation gets it at its start, with the job of its own
  // submission, so a late call never sends the id of a later submission.
  const clientOf = useCallback((jobId: string) => createApiClient(session, { fetch, jobId }), [session, fetch]);
  const environment = session.identity.environment;
  const [state, setState] = useState<IngestState>({ kind: "empty" });
  // The draft as the person and code set it. draft below is this draft without the answers that the person left out.
  const [draftState, setDraft] = useState<QuoteDraft>(EMPTY_DRAFT);
  // The latest reply, the failure of the latest check, the key of the latest check sent, and whether it is in flight.
  const [checked, setChecked] = useState<Checked | null>(null);
  const [failure, setFailure] = useState<{ key: string; text: string } | null>(null);
  const [sent, setSent] = useState<{ key: string; count: number } | null>(null);
  const [checking, setChecking] = useState(false);
  const draftNow = useRef(draftState);
  draftNow.current = draftState;
  // True from a start by the chat to the first check of the person. The check stores a copy on the platform (slice 13 Task 17).
  const [held, setHeld] = useState(false);
  // Every question name that a check named since the load.
  const [named, setNamed] = useState<ReadonlySet<string>>(() => new Set());
  const [lookups, setLookups] = useState<ReadonlyMap<number, LookupState>>(() => new Map());
  const [sources, setSources] = useState<Source[]>([]);
  // The scheme conventions of the open scheme and the time of the read (Task 9u). Scheme configuration only.
  const [conventionRead, setConventionRead] = useState<{ read: ConventionRead; readAt: string } | null>(null);
  const [notRead, setNotRead] = useState<string[]>([]);
  // The progress of each page of a PDF that goes to the vision model (Task 18c).
  const [pageReads, setPageReads] = useState<PageRead[]>([]);
  // The person goes on without the pages that the vision model did not read yet.
  const pageSkip = useRef<AbortController | null>(null);
  const skipPages = useCallback(() => pageSkip.current?.abort(), []);
  // The facts selected in the review. Their quotes are marked in the submission in Context.
  const [selected, setSelected] = useState<string[]>([]);
  // The facts that the person marked as not needed (Task 9n, sub-task 4), each with the key of the issues that the mark
  // resolved (review R4). It holds fact ids and issue kinds only, in React state.
  const [notNeeded, setNotNeeded] = useState<ReadonlyMap<string, string>>(new Map());
  // The keys of the issues of a quote request that the person left out (slice 5 Task 22). React state only.
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(() => new Set());
  // The read of :initialise of Run again (slice 5 Task 24): open, failed with its text, or none.
  const [defaultsRead, setDefaultsRead] = useState<{ kind: "reading" } | { kind: "failed"; text: string } | null>(null);
  // The names of the answers that Assist removed, because the set of the last read again does not have their questions.
  const [removedAnswers, setRemovedAnswers] = useState<readonly string[]>([]);
  // The decisions seen since the review opened, with their numbers. An effect saves it after a commit, so a render
  // that React discards uses up no number.
  const [registry, setRegistry] = useState<DecisionRegistry>(() => new Map());
  // The keys of the answers of "answers" decisions that the person declined with "Not this" (Task 9aa). Memory only.
  const [declined, setDeclined] = useState<ReadonlySet<string>>(() => new Set());
  // The ids of the units whose retry call is in flight.
  const [retrying, setRetrying] = useState<ReadonlySet<string>>(() => new Set());
  // The same ids, read at once, so that a second click before the next render sends no second call.
  const retryingRef = useRef(new Set<string>());
  // Each start or clear gives a new token. A reply for an older token is dropped.
  const token = useRef(0);
  // Each check gives a new number. Only the reply of the latest check shows.
  const checkNumber = useRef(0);
  const requested = useRef(new Map<number, Promise<string[] | undefined>>());
  const mounted = useRef(false);
  // The controller of the model calls of the current submission. Remove, a change of scheme, and a new drop abort it.
  const abort = useRef<AbortController | null>(null);
  // The usage job of the current submission (slice 14 Task 10). Each act call of the submission sends it, also a retry
  // and a late Clef call. Its input is that of the original at the drop, so the text of the vision pages does not change
  // it.
  const job = useRef<JobContext | null>(null);
  // The jobs of the ingestions, and whether the last step of the current one failed (slice 14 Task 12). A job ends at the
  // read-back of the write, when the person removes the submission, or when a new one replaces it.
  const jobs = useJobs("ingestion", session, fetch);
  const stepFailed = useRef(false);
  const writeFailed = useRef(false);
  // What the model gave from the full list of each long list, by listKey (slice 13 Task 49). Memory only.
  const [lists, setLists] = useState<ReadonlyMap<string, ListState>>(() => new Map());
  // The same keys, read at once, so that a value gets one call only.
  const askedLists = useRef(new Set<string>());
  // The decision keys that got a Clef call after the review opened.
  const askedLate = useRef(new Set<string>());
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;
  const publishesNow = useRef(publishes);
  publishesNow.current = publishes;
  // The manual form on a failed model step keeps the purpose of that submission.
  const lastAdjust = useRef<AdjustTarget | null>(null);
  // How the last submission started, for its edited text.
  const lastStart = useRef<{ mode: "model" | "manual"; byChat: boolean }>({ mode: "model", byChat: false });
  const dataNowRef = useRef(dataNow);
  dataNowRef.current = dataNow;
  const mustClean = useCallback((byChat = false) => dataNowRef.current !== undefined && needsCleanCopy(dataNowRef.current(), byChat), []);
  // The send of the model calls of a submission. With "Hide personal data", a run of the original text sends nothing more, also
  // when another tab changed the choice and this page did not render yet.
  const modelSend = useCallback(
    (own: JobContext | null, isClean: boolean, byChat = false): FetchLike => {
      const send = jobs.send(own);
      return async (...request) => {
        if (!isClean && mustClean(byChat)) throw new Error("The data choice needs a clean copy.");
        return send(...request);
      };
    },
    [jobs, mustClean],
  );
  // Whether the load goes on with a model, whether the panel has a found list, and whether a write started.
  const isModelRun = useRef(false);
  const cleanWork = useRef(false);
  const onCleanWork = useCallback((has: boolean) => {
    cleanWork.current = has;
  }, []);
  const isWritten = useRef(false);
  // The quote run that reads the submission now.
  const writing = useRef<object | null>(null);
  // The answers that the person says are right, though they hold a made-up value: the name and the value. Memory only.
  const [rightAnswers, setRightAnswers] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      token.current += 1;
      abort.current?.abort();
    };
  }, []);

  // Clears the submission. keepJob is true when the same submission starts again.
  const reset = useCallback((keepJob: boolean) => {
    if (!keepJob) jobs.end(job.current, stepFailed.current || writeFailed.current ? "failed" : "not-confirmed");
    writeFailed.current = false;
    token.current += 1;
    abort.current?.abort();
    abort.current = null;
    job.current = null;
    askedLate.current = new Set();
    askedLists.current = new Set();
    setLists(new Map());
    isModelRun.current = false;
    isWritten.current = false;
    writing.current = null;
    setRightAnswers(new Set());
    checkNumber.current += 1;
    requested.current = new Map();
    setState({ kind: "empty" });
    setDraft(EMPTY_DRAFT);
    setChecked(null);
    setFailure(null);
    setSent(null);
    setChecking(false);
    setHeld(false);
    setNamed(new Set());
    setLookups(new Map());
    clearAdded();
    setSources([]);
    setConventionRead(null);
    setNotRead([]);
    setPageReads([]);
    setSelected([]);
    setNotNeeded(new Map());
    setLeftOut(new Set());
    setDefaultsRead(null);
    setRemovedAnswers([]);
    setDeclined(new Set());
    setRegistry(new Map());
    setRetrying(new Set());
    retryingRef.current = new Set();
  }, [jobs]);
  // The id of the submission in the page now, also before the next render. The manual form of the same submission keeps it.
  // A form with no submission gives none.
  const withSubmission = useRef(false);
  const submissionId = useCallback(() => (withSubmission.current ? job.current?.jobId : undefined), []);

  // A change of the open scheme clears the form.
  const lastScheme = useRef(schemeId);
  useEffect(() => {
    if (lastScheme.current === schemeId) return;
    lastScheme.current = schemeId;
    reset(false);
  }, [schemeId, reset]);

  const isCurrent = useCallback((own: number) => mounted.current && own === token.current && session.current() === session.identity, [session]);

  const { loaded, reviewSource, outdated, issuesOfRequest, draft, defaults, conventions, body, questions, answerLists, key, rows, decisions, labels, facts, reviewRows, review, marks, messageAt, openCount, waitingCount, back, madeUp, quote, tableCauses } = useSubmissionReview({ state, publishes, draftState, checked, named, lists, conventionRead, registry, setRegistry, notNeeded, declined, leftOut, selected, rightAnswers });
  // True when the last answer came from a text or number box that the person types in. Then the check waits longer.
  // A date uses the short wait.
  const typed = useRef(false);
  const partsRef = useRef<RowPart[]>([]);
  partsRef.current = [...rows.flatMap((row) => row.parts), ...reviewRows.flatMap((item) => item.view.parts)];
  const decisionsRef = useRef(decisions);
  decisionsRef.current = decisions;
  const runCheck = useCallback(
    async (target: Loaded, answers: readonly QuoteAnswer[], answersKey: string) => {
      const own = token.current;
      const number = ++checkNumber.current;
      setSent({ key: answersKey, count: answers.length });
      setChecking(true);
      const { requestId, schemeId: id, questionSetId } = target.initialise;
      // Only the reply of the latest check changes the state. A newer check owns the checking flag.
      const latest = () => isCurrent(own) && number === checkNumber.current;
      try {
        const result = await validateAll(clientOf(target.jobId), { requestId, schemeId: id, questionSetId, quoteType: target.quoteType }, answers);
        if (!latest()) return;
        setChecking(false);
        if (!result.ok) {
          if (ended(result.kind)) return endedRef.current();
          setFailure({ key: answersKey, text: reasonOf(INGEST_TEXT.checkFailed, result.kind, result.status) });
          return;
        }
        setFailure(null);
        const reply = withTableRows(result.data, target.set, target.quoteType, answers);
        setChecked({ result: reply, at: new Date().toISOString(), answerCount: answers.length, key: answersKey, answers });
        if (reply.status === "Invalid" && reply.questions.length > 0) {
          const names = reply.questions.map((question) => question.name);
          setNamed((current) => new Set([...current, ...names]));
        }
      } catch (error) {
        if (error instanceof StaleSessionError || !latest()) return;
        setChecking(false);
        setFailure({ key: answersKey, text: `${INGEST_TEXT.checkFailed} ${INGEST_TEXT.unexpected}` });
      }
    },
    [clientOf, isCurrent],
  );

  // The check by itself: once after the load, then after each change once no decision is open. A change waits
  // CHECK_DELAY_MS, and a later change starts the wait again. A check is sent once for the same answers.
  const sentKey = sent?.key ?? null;
  const due = loaded !== undefined && !held && !outdated && defaultsRead === null && sentKey !== key && (sent === null || waitingCount === 0);
  useEffect(() => {
    if (!due || !loaded) return;
    if (sentKey === null) {
      void runCheck(loaded, body, key);
      return;
    }
    const timer = setTimeout(() => void runCheck(loaded, body, key), typed.current ? TYPED_CHECK_DELAY_MS : CHECK_DELAY_MS);
    return () => clearTimeout(timer);
  }, [due, loaded, sentKey, body, key, runCheck]);

  // Read one data lookup once, with GET. A second request for the same id gets the same read. The options go to the
  // lookup state of the rows, and the read becomes a source. Undefined when the lookup was not read.
  const readLookup = useCallback(
    (api: ApiClient, id: number, own: number): Promise<string[] | undefined> => {
      const earlier = requested.current.get(id);
      if (earlier !== undefined) return earlier;
      setLookups((current) => new Map(current).set(id, { kind: "reading" }));
      const done = (lookup: LookupState) => {
        if (isCurrent(own)) setLookups((current) => new Map(current).set(id, lookup));
        return lookup.kind === "read" ? lookup.options : undefined;
      };
      const read = getDataLookup(api, id)
        .then((result) => {
          if (!isCurrent(own)) return undefined;
          if (!result.ok) {
            if (result.kind === "bad-id") return done({ kind: "failed", text: `Data lookup ${id} not read.` });
            if (result.kind === "incomplete") return done({ kind: "failed", text: `Data lookup ${id} not read. SchemeServe sent fewer or more rows than its count.` });
            if (ended(result.kind)) {
              endedRef.current();
              return undefined;
            }
            return done({ kind: "failed", text: reasonOf(`Data lookup ${id} not read.`, result.kind, result.status) });
          }
          setSources((current) => [
            ...current,
            {
              id: `ingest-lookup-${id}`,
              // Debug shows the id in the path. A lookup with no name shows its id.
              name: result.data.displayName.trim() || `Data lookup ${id}`,
              environment,
              path: `/datalookups/${id}`,
              readAt: new Date().toISOString(),
              size: { rows: result.data.rows.length },
            },
          ]);
          return done({ kind: "read", options: lookupOptions(result.data.rows) });
        })
        .catch((error: unknown) => {
          if (error instanceof StaleSessionError) return undefined;
          return done({ kind: "failed", text: `Data lookup ${id} not read. ${INGEST_TEXT.unexpected}` });
        });
      requested.current.set(id, read);
      return read;
    },
    [environment, isCurrent],
  );

  // The model job (mapping-run.ts): read each data lookup that the curated context names, then extract, the units, and
  // Clef. The review opens only when the job ends. A failed extract step opens no review.
  const mapWithModel = useCallback(
    async (own: number, submission: Submission, target: Loaded, signal: AbortSignal, byChat: boolean, clean?: CleanCopy) => {
      const back = clean === undefined ? undefined : restorer(submission.text, clean);
      const set = target.set;
      const pages = withoutNeverShown(setBehaviour(set, target.quoteType)).behaviour.pages;
      const read = new Map<string, string[]>();
      const api = clientOf(target.jobId);
      await Promise.all(
        namedLookupIds(pages).map(async (id) => {
          const number = Number(id);
          if (!Number.isSafeInteger(number) || number <= 0) return;
          const options = await readLookup(api, number, own);
          if (options !== undefined) read.set(id, options);
        }),
      );
      if (!isCurrent(own)) return;
      const known = target.adjust ? caseDraft(target.adjust.answers, target.ratingFigures) : EMPTY_DRAFT;
      const defaults = Object.fromEntries(
        quoteAnswers(target.initialise.answers, known, { today: localDate(new Date()), ratingFigures: target.ratingFigures, choiceOptions: choiceOptionsOf(set, read) }).map((item) => [
          item.questionName,
          item.value,
        ]),
      );
      const outcome = await runMapping({
        send: modelSend(job.current, clean !== undefined, byChat),
        // With a clean copy, the model gets the copy only. No step after this one has another text.
        submission: clean?.text ?? submission.text,
        noClefFor: back && ((mapping) => back.restore(mapping).changed),
        formFieldValues: submission.formFieldValues,
        set,
        quoteType: target.quoteType,
        defaults,
        lookups: read,
        current: () => isCurrent(own),
        signal,
        onSessionEnded: () => endedRef.current(),
        onProgress: (progress) => {
          if (isCurrent(own)) setState({ kind: "mapping", submission, progress });
        },
      });
      if (outcome === null || !isCurrent(own)) return;
      if (!outcome.ok) {
        // A bundle too large for the model lists its files (Task 18f).
        const text = outcome.text === MAPPING_TEXT.tooLarge && submission.kind === "bundle" ? `${outcome.text} ${bundleFilesText(submission)}` : outcome.text;
        setState({ kind: "failed", submission, text, byHand: true, clean });
        setNotRead([text]);
        return;
      }
      const { result } = outcome;
      // The effect of the check by itself sends the first check.
      const review: ReviewSource = { mapping: result.mapping, clef: result.clef, lookups: read, run: result };
      setState({ kind: "ready", submission, loaded: target, review: back === undefined ? review : restoredReview(review, result, back) });
    },
    [modelSend, clientOf, readLookup, isCurrent],
  );

  // Converts a PDF or a DOCX to text through the Worker (slice 5 Task 18). The drop then starts on the text.
  // dropJob is the job of the drop. A conversion starts before its submission does, so the drop gives the job.
  // A 401 ends the session, as each other call does.
  const convert = useCallback(
    async (file: File, kind: ConvertKind, dropJob?: JobContext): Promise<ConvertResult> => {
      const result = await convertFile(jobs.send(dropJob), file, kind);
      if (!result.ok && result.reason === "session-ended") endedRef.current();
      return result;
    },
    [jobs],
  );

  // Load: :initialise for new business, then the question set that it names. Then the model job, when the mode asks
  // for it. Then the first check with the defaults.
  // With adjust, the load is for an adjustment of that case (slice 5 Task 16): :initialise with quoteType=Adjustment,
  // or with quoteType=Renewal for a renewal (slice 5 Task 17),
  // and the answers of the case's latest record, which the open of the case read. The check lays them over the defaults.
  // ownJob is the job of the drop. A start with none, such as the sample, opens one.
  // With no submission, the start is always that of the manual form.
  // clean is the clean copy that the person signed off (slice 13 Task 44). When the data choice asks for one, a model start with
  // none opens the step that makes it. It reads nothing and sends nothing.
  const start = useCallback(
    async (submission: Submission | null, mode: StartMode = "model", adjust: AdjustTarget | null = null, ownJob?: JobContext, byChat = false, clean?: CleanCopy) => {
      if (schemeId === undefined) return;
      reset(ownJob !== undefined && ownJob.jobId === job.current?.jobId);
      setHeld(byChat);
      job.current = ownJob ?? jobs.open(submission === null ? {} : { browserInputKind: submission.kind, browserInputChars: submission.characters });
      withSubmission.current = submission !== null;
      jobs.update(job.current);
      const { jobId } = job.current;
      const api = clientOf(jobId);
      lastAdjust.current = adjust;
      lastStart.current = { mode: mode === "manual" ? "manual" : "model", byChat };
      if (mode === "model" && submission !== null && submission.request === undefined && clean === undefined && mustClean(byChat)) {
        setSources(submissionSources(submission, environment, new Date().toISOString()));
        const hasNoText = noPageRead(submission);
        setState(hasNoText ? { kind: "failed", submission, text: CLEAN_TEXT.noText, byHand: true } : { kind: "cleaning", submission, adjust, byChat, startNumber: token.current });
        if (hasNoText) setNotRead([CLEAN_TEXT.noText]);
        return;
      }
      isModelRun.current = mode === "model";
      const own = token.current;
      const publishesBefore = publishesNow.current;
      const controller = new AbortController();
      abort.current = controller;
      const skip = new AbortController();
      pageSkip.current = skip;
      const readAt = new Date().toISOString();
      setSources(submission === null ? [] : submissionSources(submission, environment, readAt));
      setState({ kind: "loading", submission });
      // The vision calls start now, beside the load, with no click (Nic's decision 4).
      const vision =
        mode === "model" && clean === undefined && submission !== null && wantsVision(submission)
          ? readUnreadPages({
              send: modelSend(job.current, false, byChat),
              submission,
              open: (file) => openPageImages(file),
              signal: controller.signal,
              skip: skip.signal,
              current: () => isCurrent(own),
              onProgress: (reads) => {
                if (isCurrent(own)) setPageReads(reads);
              },
              onSessionEnded: () => endedRef.current(),
              // An error of the job is not shown and not logged. The load then stops with a fixed text (review O2).
            }).catch(() => "error" as const)
          : null;
      const fail = (text: string) => {
        // A failed load stops the vision calls. Nothing maps the text.
        controller.abort();
        setState({ kind: "failed", submission, text, clean });
        setNotRead([text]);
      };
      try {
        // A quote request starts only for its own kind and case. The drop checks this. Assist never switches the case.
        const request = submission?.request;
        if (request !== undefined && !requestFitsStart(request, adjust === null ? { purpose: "new-business" } : { purpose: adjust.purpose, caseId: adjust.caseId })) {
          return fail(INGEST_TEXT.requestOtherCase);
        }
        const quoteType: QuoteType = adjust === null ? "FirstPremium" : adjust.purpose === "renewal" ? "Renewal" : "Adjustment";
        const defaults = await initialise(api, schemeId, quoteType);
        if (!isCurrent(own)) return;
        if (!defaults.ok) {
          if (ended(defaults.kind)) return endedRef.current();
          return fail(reasonOf(initialiseFailedText(adjust), defaults.kind, defaults.status));
        }
        const read = await getQuestionSetById(api, defaults.data.questionSetId);
        if (!isCurrent(own)) return;
        if (!read.ok) {
          if (ended(read.kind)) return endedRef.current();
          return fail(reasonOf(INGEST_TEXT.setFailed, read.kind, read.status));
        }
        const parsed = parseQuestionSet(read.data);
        if (!parsed.ok) return fail(INGEST_TEXT.setUnreadable);
        if (parsed.set.schemeId !== schemeId) return fail(INGEST_TEXT.setOtherScheme);
        setSources((current) => [
          ...current,
          ...readSources(parsed.set, defaults.data, adjust, environment, new Date().toISOString()),
        ]);
        // The scheme conventions (Task 9u). A failed read gives none, and the review works without them.
        const conventionRows = await conventionSourceFor(api)
          .rows(environment, schemeId)
          .catch(() => null);
        if (!isCurrent(own)) return;
        if (conventionRows !== null) setConventionRead({ read: conventionRows, readAt: new Date().toISOString() });
        const target: Loaded = { initialise: defaults.data, set: parsed.set, ratingFigures: ratingFigureNames(parsed.set), quoteType, adjust, jobId, publishes: publishesBefore };
        if (mode === "model" && submission !== null) {
          let mapped = submission;
          if (vision !== null) {
            const result = await vision;
            if (!isCurrent(own)) return;
            if (result === "error") return fail(INGEST_TEXT.unexpected);
            if (result === null) return;
            mapped = result.submission;
            setPageReads(result.reads);
            setSources((current) => [...submissionSources(mapped, environment, readAt), ...current.slice(submissionSources(submission, environment, readAt).length)]);
            if ((mapped.visionPages ?? []).length === 0 && noPageRead(mapped)) {
              setState({ kind: "failed", submission: mapped, text: INGEST_TEXT.noPageRead, byHand: true });
              setNotRead([INGEST_TEXT.noPageRead]);
              return;
            }
            setState({ kind: "loading", submission: mapped });
          }
          return await mapWithModel(own, mapped, target, controller.signal, byChat, clean);
        }
        if (mode === "request") {
          // The answers of the body go into the draft as they are. A name that the set does not have goes out too, and its
          // issue blocks Confirm until the person leaves it out (Task 22).
          const seeded = new Map<string, DraftAnswer>();
          for (const item of submission?.request?.answers ?? []) withAnswer(seeded, item.questionName, { value: item.value, source: "request" });
          setDraft(seeded);
        }
        // The effect of the check by itself sends the first check.
        setState({ kind: "ready", submission, loaded: target, review: typeof mode === "string" || submission === null ? null : mode });
      } catch (error) {
        if (error instanceof StaleSessionError || !isCurrent(own)) return;
        fail(INGEST_TEXT.unexpected);
      }
    },
    [clientOf, jobs, schemeId, environment, reset, isCurrent, mapWithModel, modelSend, mustClean],
  );

  useLateCalls({ reviewSource, decisions, facts, labels, data, dataNowRef, token, abort, job, jobs, modelSend, isCurrent, endedRef, askedLate, askedLists, setState, setLists });

  // A FileLookup row reads its lookup once, with GET, when the row first shows.
  useEffect(() => {
    if (!loaded) return;
    const own = token.current;
    const api = clientOf(loaded.jobId);
    const controls = [...rows.map((row) => row.control), ...decisions.map((decision) => decision.control)];
    for (const control of controls) {
      if (control.kind !== "lookup" || control.lookupId === null) continue;
      void readLookup(api, control.lookupId, own);
    }
  }, [loaded, rows, decisions, clientOf, readLookup]);

  // An answer of the person. An empty answer removes it, so the default counts again. For a tick box, an empty answer
  // says that the box is not ticked. It stays in the draft, so a tick of the default, the case, or a fact does not count.
  const answer = useCallback((name: string, value: string) => {
    const key = name.toLowerCase();
    const part = partsRef.current.find((item) => item.name.toLowerCase() === key);
    // A name that matches no part, such as an email confirmation copy, leaves the wait as it is.
    if (part !== undefined) {
      const { control } = part;
      typed.current = control.kind === "text" || control.kind === "number" || (control.kind === "lookup" && control.lookupId === null);
    }
    setDraft((current) => {
      const next = new Map(current);
      if (value === "" && part?.control.kind !== "tick") next.delete(name);
      else next.set(name, { value, source: "person" } satisfies DraftAnswer);
      return next;
    });
  }, []);

  // The answers of the person in the list "All questions" (all-questions.ts). An empty value is an answer there.
  const readQuestionLookup = useCallback((id: number) => void (loaded && readLookup(clientOf(loaded.jobId), id, token.current)), [loaded, clientOf, readLookup]);
  const changeAnswers = useCallback((answers: Readonly<Record<string, string>>) => {
    typed.current = false;
    setDraft((current) => withPersonAnswers(current, answers));
  }, []);
  const requestAnswers = state.kind === "ready" ? state.submission?.request?.answers : undefined;
  const takeBackAnswers = useCallback(
    (names: readonly string[]) => {
      typed.current = false;
      setDraft((current) => withoutPersonAnswers(current, names, requestAnswers));
    },
    [requestAnswers],
  );
  const { lookupWrite, addingValue, clearAdded } = useLookupWrite({ loaded, session, environment, clientOf, token, isCurrent, requested, answer, setLookups, setState, setRegistry, setSources, setSent });

  const { acceptClefOf, acceptAllClef, acceptAllDerived, acceptAllConventions, acceptPickOf, acceptAllPicksOf, declinePick, undoPickOf } = useDecisionActions({ decisionsRef, typed, setDraft, setDeclined });

  // "Try this unit again": one map-submission call for one failed unit, with the body of its first call. A success
  // joins the units again, so the mapping, the coverage, and the decisions follow. The draft and the decision numbers
  // stay. The late Clef effect asks Clef for each new misfit or gate. The controller of the submission covers the
  // call, so Remove aborts it.
  const retry = useCallback(
    async (unitId: string) => {
      const run = reviewSource?.run;
      const controller = abort.current;
      if (run === undefined || controller === null || retryingRef.current.has(unitId)) return;
      const isClean = reviewSource?.clean !== undefined;
      if (!isClean && mustClean()) return;
      const own = token.current;
      const inFlight = retryingRef.current;
      inFlight.add(unitId);
      setRetrying((current) => new Set(current).add(unitId));
      const outcome = await retryUnit({ send: modelSend(job.current, isClean), signal: controller.signal, run, unitId });
      inFlight.delete(unitId);
      // A stale reply clears the flag too, so the button never stays disabled.
      setRetrying((current) => {
        if (!current.has(unitId)) return current;
        const next = new Set(current);
        next.delete(unitId);
        return next;
      });
      if (!isCurrent(own) || outcome === null) return;
      if (outcome.call.kind === "unit" && outcome.call.failure?.kind === "session-ended") {
        endedRef.current();
        return;
      }
      // A new mapping of a unit drops each mark of the person, so that each open fact is resolved again (review R4).
      if (outcome.call.kind === "unit" && outcome.call.failure === null) {
        setNotNeeded(new Map());
        setDeclined(new Set());
      }
      setState((current) => {
        if (current.kind !== "ready" || current.review === null || current.review.run === undefined) return current;
        const next = withUnit(current.review.run, outcome.result, outcome.call);
        const { clean } = current.review;
        return { ...current, review: clean === undefined ? { ...current.review, mapping: next.mapping, run: next } : restoredReview(current.review, next, clean.back) };
      });
    },
    [reviewSource, modelSend, mustClean, isCurrent],
  );

  const startSample = useCallback(() => void start(sampleSubmission(), { mapping: SAMPLE_MAPPING, clef: SAMPLE_CLEF }), [start]);

  // "Get quote" after a Publish (slice 13 Task 47): the manual form for new business, with no submission.
  const startForm = useCallback((byChat = false) => void start(null, "manual", null, undefined, byChat), [start]);

  // The manual form on the submission of a failed model step, with no model call. The submission keeps its job.
  const startByHand = useCallback(() => {
    if (state.kind === "failed") void start(state.submission, "manual", lastAdjust.current, job.current ?? undefined);
  }, [state, start]);

  // The edited text of the file viewer (slice 19 Task 26). It takes the place of the submission, with the checks, the start, and
  // the rule of the clean copy of a new one. It gives the reason of a refusal. Undefined when the page does not offer it.
  const edited = "submission" in state && state.submission !== null && canTakeEdits(state.submission) ? state.submission : undefined;
  const takeEdits =
    edited === undefined
      ? undefined
      : (text: string): string | undefined => {
          if (isSubmissionRemoveOff({ quoteRuns: writing.current !== null, addingValue })) return EDITS_WAIT;
          const result = editedSubmission(edited, text);
          if (!result.ok) return result.reason === "kind" ? EDITS_ARE_REQUEST : REFUSAL[result.reason];
          const { mode, byChat } = lastStart.current;
          void start(result.submission, mode, lastAdjust.current, undefined, byChat);
          return undefined;
        };

  // The mapping of a submission that has none: the person answers by hand, or the mapping failed (slice 13 Task 17). A start
  // removes the answers, so it is off after one. Undefined when the page does not offer it.
  const unmapped = (state.kind === "ready" && state.review === null) || state.kind === "failed" ? (state.submission ?? undefined) : undefined;
  const needsClean = dataNow !== undefined && needsCleanCopy(data);
  // A copy that the person signed off already. The page has it after a mapping that failed.
  const signedCopy = state.kind === "failed" ? state.clean : undefined;
  const hasNoText = needsClean && unmapped !== undefined && noPageRead(unmapped);
  const mapOffer: { off?: string } | undefined =
    unmapped === undefined || unmapped.request !== undefined || (hasNoText && state.kind === "failed")
      ? undefined
      : draftState.size > 0
        ? { off: INGEST_TEXT.mapAnswered }
        : hasNoText
          ? { off: CLEAN_TEXT.noText }
          : {};
  const mapOpen = (byChat = false) => {
    if (unmapped === undefined || mapOffer === undefined || mapOffer.off !== undefined) return;
    void start(unmapped, "model", lastAdjust.current, job.current ?? undefined, byChat, mustClean(byChat) ? signedCopy : undefined);
  };
  // The mapping of the clean copy that the person signed off now.
  const mapClean = (clean: CleanCopy) => {
    if (state.kind === "cleaning") void start(state.submission, "model", state.adjust, job.current ?? undefined, state.byChat, clean);
  };

  // A change of the data choice (slice 13 Task 44). It stops a mapping that runs, and a clean copy with no found list. A clean copy
  // with one, and a review, stay: the page asks before a change removes them (cleanToLose, dropClean). A choice of another tab
  // cannot ask, so it removes neither. A review of the original text stays too, and it sends nothing more.
  const stopForChoice = useCallback(
    (submission: Submission) => {
      const own = job.current;
      reset(true);
      job.current = own;
      setSources(submissionSources(submission, environment, new Date().toISOString()));
      setState({ kind: "failed", submission, text: CLEAN_TEXT.stopped, byHand: true });
      setNotRead([CLEAN_TEXT.stopped]);
    },
    [reset, environment],
  );
  const lastNeeds = useRef(needsClean);
  useEffect(() => {
    if (lastNeeds.current === needsClean) return;
    lastNeeds.current = needsClean;
    const isRunning = state.kind === "mapping" || (state.kind === "loading" && isModelRun.current);
    if ((isRunning || (state.kind === "cleaning" && !needsClean && !cleanWork.current)) && state.submission !== null) stopForChoice(state.submission);
  }, [needsClean, state, stopForChoice]);
  // True when a change to real data would remove a clean copy with its decisions. After the start of a write, nothing goes.
  const cleanToLose = useCallback((): boolean => {
    if (isWritten.current) return false;
    if (state.kind === "cleaning") return cleanWork.current;
    if (state.kind === "ready") return state.review?.clean !== undefined;
    return (state.kind === "failed" && state.clean !== undefined) || ((state.kind === "loading" || state.kind === "mapping") && isModelRun.current && needsClean);
  }, [state, needsClean]);
  const dropClean = useCallback(() => {
    if (cleanToLose() && state.kind !== "empty" && state.submission !== null) stopForChoice(state.submission);
  }, [cleanToLose, state, stopForChoice]);
  const sayRight = useCallback((name: string, value: string) => setRightAnswers((current) => new Set(current).add(rightKey(name, value))), []);
  // The answers that code could not put back, for the person and for the evaluation.
  const lost = back === undefined ? [] : decisions.filter((decision) => decision.kind === "conversion" && decision.notRestored);
  const cleanReview = back === undefined ? null : { count: lost.length, open: lost.filter((decision) => decision.closed === null).length, madeUp };
  // Why a review sends nothing more to a model, or why a review of a clean copy stays with real data.
  const isModelReview = reviewSource?.run !== undefined;
  const choiceNote = !isModelReview ? undefined : needsClean && back === undefined ? CLEAN_TEXT.blocked : dataNow !== undefined && data === "real" && back !== undefined ? CLEAN_TEXT.kept : undefined;

  // Run again on a new business quote request (slice 5 Task 24). It reads :initialise again, so the check gets a new
  // requestId. The submission, the draft, and the left-out items stay, so the picks of useQuoteWrite stay too. While the
  // read is open, or after it failed, no check runs and the check is not Valid, so no proposal shows. After the read, the
  // check by itself runs with the new requestId. A failed read shows Try again. A new question set stops the submission,
  // because the rows came from the old set. It writes nothing.
  // After a Publish of the scheme (refresh, slice 13 Task 47), it also reads the question set again and goes on with it.
  // Each answer stays while the set has its question. The page names the others. An answer of a quote request stays,
  // because the issues of the request name it.
  const readDefaultsAgain = useCallback(
    async (submission: Submission | null, target: Loaded, own: number, refresh: boolean) => {
      if (schemeId === undefined) return;
      // A reply of an open check is not used.
      checkNumber.current += 1;
      setHeld(false);
      setChecked(null);
      setFailure(null);
      setChecking(true);
      setDefaultsRead({ kind: "reading" });
      const publishesBefore = publishesNow.current;
      const failed = (text: string) => {
        setChecking(false);
        setDefaultsRead({ kind: "failed", text });
      };
      try {
        const defaults = await initialise(clientOf(target.jobId), schemeId, target.quoteType);
        if (!isCurrent(own)) return;
        if (!defaults.ok) {
          if (ended(defaults.kind)) return endedRef.current();
          return failed(reasonOf(initialiseFailedText(target.adjust), defaults.kind, defaults.status));
        }
        let next: Loaded = { ...target, initialise: defaults.data };
        if (refresh) {
          const read = await getQuestionSetById(clientOf(target.jobId), defaults.data.questionSetId);
          if (!isCurrent(own)) return;
          if (!read.ok) {
            if (ended(read.kind)) return endedRef.current();
            return failed(reasonOf(INGEST_TEXT.setFailed, read.kind, read.status));
          }
          const parsed = parseQuestionSet(read.data);
          if (!parsed.ok) return failed(INGEST_TEXT.setUnreadable);
          if (parsed.set.schemeId !== schemeId) return failed(INGEST_TEXT.setOtherScheme);
          const { set } = parsed;
          next = { ...next, set, ratingFigures: ratingFigureNames(set), publishes: publishesBefore };
          const fresh = new Map(readSources(set, defaults.data, target.adjust, environment, new Date().toISOString()).map((source) => [source.id, source]));
          setSources((current) => current.map((source) => fresh.get(source.id) ?? source));
          const removed = namesNotIn(set, [...draftNow.current].flatMap(([name, item]) => (item.source === "request" ? [] : [name])));
          setDraft((current) => new Map([...current].filter(([name]) => !removed.includes(name))));
          // A later Publish can bring a question back. Then the line does not name it.
          setRemovedAnswers((current) => [...new Set(namesNotIn(set, [...current, ...removed]))]);
        }
        setChecking(false);
        setDefaultsRead(null);
        if (!refresh && defaults.data.questionSetId !== target.initialise.questionSetId) {
          setState({ kind: "failed", submission, text: INGEST_TEXT.setChanged });
          return;
        }
        setState((current) => (current.kind === "ready" && current.submission === submission ? { ...current, loaded: next } : current));
        // With no check sent, the check by itself runs at once with the new requestId.
        setSent(null);
      } catch (error) {
        if (error instanceof StaleSessionError || !isCurrent(own)) return;
        failed(INGEST_TEXT.unexpected);
      }
    },
    [schemeId, clientOf, environment, isCurrent],
  );

  // "Remove the submission". A quote run and the write of a list value read the submission, so it does nothing while one runs.
  const clear = useCallback(() => {
    if (!isSubmissionRemoveOff({ quoteRuns: writing.current !== null, addingValue })) reset(false);
  }, [reset, addingValue]);

  // The write of the current submission starts. The caller gives the result to the function that this returns: true when
  // SchemeServe made the record, and undefined when the run did not start. Run again is a way to go on after a failure, so the job then stays open.
  const beginWrite = useCallback((): ((made: boolean | undefined) => void) => {
    const own = job.current;
    const run = {};
    const wasWritten = isWritten.current;
    isWritten.current = true;
    writing.current = run;
    const canGoOn = state.kind === "ready" && state.submission?.kind === "quote-request" && state.loaded.adjust === null;
    return (made) => {
      const isLast = writing.current === run;
      if (isLast) writing.current = null;
      if (made === undefined) {
        if (isLast) isWritten.current = wasWritten;
        return;
      }
      if (made) jobs.end(own, "confirmed");
      else if (!canGoOn) jobs.end(own, "failed");
      else if (job.current === own) writeFailed.current = true;
    };
  }, [state, jobs]);

  // True when the read starts. The caller frees the result only then.
  const runAgain = useCallback((): boolean => {
    if (state.kind !== "ready" || state.submission?.kind !== "quote-request" || state.loaded.adjust !== null || defaultsRead !== null) return false;
    writeFailed.current = false;
    void readDefaultsAgain(state.submission, state.loaded, token.current, outdated);
    return true;
  }, [state, defaultsRead, readDefaultsAgain, outdated]);

  // Try again after a failed read of Run again, or of the read after a Publish.
  const retryDefaults = useCallback(() => {
    if (state.kind !== "ready" || defaultsRead?.kind !== "failed") return;
    void readDefaultsAgain(state.submission, state.loaded, token.current, outdated);
  }, [state, defaultsRead, readDefaultsAgain, outdated]);

  // "Read and check again" after a Publish of the scheme.
  const readAgain = useCallback(() => {
    if (state.kind !== "ready" || !outdated || defaultsRead !== null) return;
    void readDefaultsAgain(state.submission, state.loaded, token.current, true);
  }, [state, defaultsRead, readDefaultsAgain, outdated]);

  // "Check now", "Check now anyway", and "Check again".
  const checkNow = useCallback(() => {
    if (!loaded || outdated || defaultsRead !== null) return;
    setHeld(false);
    void runCheck(loaded, body, key);
  }, [loaded, outdated, body, key, runCheck, defaultsRead]);

  const check: CheckState = useMemo(() => {
    if (checking) return { kind: "checking", answerCount: sent?.count ?? 0 };
    if (checked !== null && checked.key === key) {
      const { result, at, answerCount } = checked;
      return result.status === "Valid" ? { kind: "valid", at, answerCount } : { kind: "invalid", at, answerCount, questions: result.questions, ...(result.notChecked === undefined ? {} : { notChecked: result.notChecked }) };
    }
    const text = failure !== null && failure.key === key ? failure.text : null;
    // A check was sent for the current answers, and the platform did not answer it.
    if (checked !== null && sentKey === key) return { kind: "stale", at: checked.at, text };
    return { kind: "not-checked", anyway: waitingCount > 0, open: waitingCount, text, before: checked?.at ?? null, held };
  }, [checking, checked, key, failure, sent, sentKey, waitingCount, held]);

  stepFailed.current = state.kind === "failed" || defaultsRead?.kind === "failed" || ("text" in check && check.text !== null);

  // The person's resolution of open facts (Task 9n, sub-task 4): mark facts as not needed, one or all in one action, or
  // take one mark back. A mark writes nothing and changes no answer.
  // A mark holds the key of the current issues of the fact, from the review.
  const markNotNeeded = useCallback(
    (ids: readonly string[]) =>
      setNotNeeded((current) => {
        const next = new Map(current);
        const open = review === null ? [] : [...review.withIssue, ...review.notMapped, ...review.unplaced];
        for (const item of open) if (ids.includes(item.id)) next.set(item.id, item.issueKey);
        return next;
      }),
    [review],
  );
  const undoNotNeeded = useCallback(
    (id: string) =>
      setNotNeeded((current) => {
        const next = new Map(current);
        next.delete(id);
        return next;
      }),
    [],
  );

  // Leave out an issue of a quote request, or take it back (slice 5 Task 22). It writes nothing.
  const leaveOut = useCallback((key: string) => setLeftOut((current) => new Set([...current, key])), []);
  const undoLeaveOut = useCallback(
    (key: string) =>
      setLeftOut((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      }),
    [],
  );

  // The current value of each answer name of the rows, from the body.
  const values = useMemo(() => {
    const byName = new Map(body.map((item) => [item.questionName.toLowerCase(), item.value]));
    const record: Record<string, string> = {};
    for (const row of rows) for (const part of row.parts) record[part.name] = byName.get(part.name.toLowerCase()) ?? "";
    // A decision shows the answer of the person or Clef only, never a default or a fact.
    for (const decision of decisions) {
      for (const part of decision.parts) {
        const item = draftValue(draft, part.name);
        record[part.name] = item !== undefined && (item.source === "person" || item.source === "clef" || item.source === "derived" || item.source === "convention") ? item.value : "";
      }
    }
    return record;
  }, [body, rows, decisions, draft]);

  // The source row of the conventions: "Conventions: <source>", the count of rows, and a note of the rows not used.
  const allSources = useMemo(() => {
    if (conventionRead === null) return sources;
    const { read, readAt } = conventionRead;
    const unused = (conventions?.unused ?? 0) + read.bad;
    const row: Source = {
      id: "ingest-conventions",
      name: `Conventions: ${read.name}`,
      environment,
      path: read.path,
      readAt,
      size: { rows: read.rows.length + read.bad },
      ...(unused === 0 ? {} : { note: `${unused} convention ${unused === 1 ? "row" : "rows"} not used` }),
    };
    return [...sources, row];
  }, [sources, conventionRead, conventions, environment]);

  // The kind of the proposal, also before the reads end. start sets it before each change of the state.
  const purpose: CasePurpose | "new-business" = (loaded === undefined ? lastAdjust.current : loaded.adjust)?.purpose ?? "new-business";

  return {
    state,
    purpose,
    submissionId,
    answerLists,
    rows,
    values,
    lookups,
    check,
    messageAt,
    sources: allSources,
    notRead,
    pageReads,
    skipPages,
    start,
    clear,
    runAgain,
    retryDefaults,
    defaultsRead,
    outdated,
    readAgain,
    removedAnswers,
    answer,
    questions,
    tableCauses,
    labels,
    readQuestionLookup,
    changeAnswers,
    takeBackAnswers,
    lookupWrite,
    addingValue,
    checkNow,
    review,
    // The defaults of the body, for the score of a made-up document (slice 13 Task 39).
    defaults,
    reviewRows,
    notNeeded,
    markNotNeeded,
    undoNotNeeded,
    requestIssues: issuesOfRequest,
    leftOut,
    leaveOut,
    undoLeaveOut,
    selected,
    select: setSelected,
    marks,
    acceptClef: acceptClefOf,
    acceptAllClef,
    // The count of the values that wait for a call with the full list.
    listsAsked: [...lists.values()].filter(({ kind }) => kind === "asking").length,
    retrying,
    retryUnit: retry,
    acceptAllDerived,
    acceptAllConventions,
    acceptPick: acceptPickOf,
    acceptAllPicks: acceptAllPicksOf,
    declinePick,
    undoPick: undoPickOf,
    startSample,
    startForm,
    startByHand,
    takeEdits,
    // True when the submission has used edits of the file viewer.
    isEdited: "submission" in state && state.submission?.isEdited === true,
    mapOffer,
    mapOpen,
    needsClean,
    hasSignedCopy: signedCopy !== undefined,
    mapClean,
    onCleanWork,
    cleanToLose,
    dropClean,
    cleanReview,
    choiceNote,
    sayRight,
    convert,
    jobs,
    beginWrite,
    // The answers and the marks of the person. A quote request gives its own answers, so they do not count.
    ownAnswers: [...draftState.values()].filter(({ source }) => source !== "request").length + notNeeded.size + leftOut.size + declined.size,
    quote,
    schemeId,
  };
}

export type Ingest = ReturnType<typeof useIngest>;
