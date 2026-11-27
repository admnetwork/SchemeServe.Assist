import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiFailureKind } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { getDataLookup } from "../../client/data-lookups";
import { initialise, validateAll } from "../../client/quote";
import { getQuestionSetById } from "../../client/schemes";
import { StaleSessionError, type Session } from "../../client/session";
import { lookupOptions } from "../../domain/ingest/set-behaviour";
import { manualRows, type ManualRow } from "../../domain/ingest/manual-rows";
import { submissionSource, type Submission } from "../../domain/ingest/submission";
import type { Source } from "../../domain/proposal";
import { parseQuestionSet } from "../../domain/question-set/parse";
import { summarizeQuestionSet } from "../../domain/question-set/summary";
import type { QuestionSet } from "../../domain/question-set/types";
import type { DryRun } from "../../domain/quote/dry-run";
import { localDate, quoteAnswers, ratingFigureNames, type DraftAnswer, type Initialise, type QuoteDraft } from "../../domain/quote/quote-answers";
import { failureReason } from "../text";
import type { LookupState } from "./DecisionRow";

// The manual form of slice 5 Task 3. Phase 1 takes new business only.
// Load: the submission in the browser, :initialise for new business, and the question set that :initialise names.
// Act: code works out the required rows from the defaults and the person's answers. The browser runs the check.
// Apply: nothing in this phase.
// The submission, the defaults, and the answers stay in React state only. A Source holds names, ids, and counts only.
// Nothing here writes to browser storage or to a log.

const QUOTE_TYPE = "FirstPremium" as const;

export const INGEST_TEXT = {
  initialiseFailed: "Assist could not read the scheme defaults for new business.",
  setFailed: "Assist could not read the question set that the scheme defaults name.",
  setUnreadable: "SchemeServe sent the question set in a form that Assist does not expect.",
  setOtherScheme: "The question set that the scheme defaults name belongs to another scheme.",
  checkFailed: "Assist did not run the check.",
  readOnly: "This session is read only.",
  unexpected: "Assist stopped because of an unexpected error.",
} as const;

type Loaded = { initialise: Initialise; set: QuestionSet; ratingFigures: Set<string> };

export type IngestState =
  | { kind: "empty" }
  | { kind: "loading"; submission: Submission }
  | { kind: "failed"; submission: Submission; text: string }
  | { kind: "ready"; submission: Submission; loaded: Loaded };

export type CheckState =
  | { kind: "none" }
  | { kind: "checking" }
  // answerCount is the count of answers sent. at is the time of the reply.
  | { kind: "done"; result: DryRun; at: string; answerCount: number }
  | { kind: "failed"; text: string };

type Options = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // The open scheme. A change of scheme clears the form.
  schemeId: number | undefined;
};

function ended(kind: ApiFailureKind): boolean {
  return kind === "session-ended" || kind === "signed-out";
}

function reasonOf(base: string, kind: ApiFailureKind, status: number | undefined): string {
  if (kind === "read-only") return `${base} ${INGEST_TEXT.readOnly}`;
  return failureReason(base, kind, status);
}

const EMPTY_DRAFT: QuoteDraft = new Map();

export function useIngest({ session, fetch, onSessionEnded, schemeId }: Options) {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  const environment = session.identity.environment;
  const [state, setState] = useState<IngestState>({ kind: "empty" });
  const [draft, setDraft] = useState<QuoteDraft>(EMPTY_DRAFT);
  const [check, setCheck] = useState<CheckState>({ kind: "none" });
  const [lookups, setLookups] = useState<ReadonlyMap<number, LookupState>>(() => new Map());
  const [sources, setSources] = useState<Source[]>([]);
  const [notRead, setNotRead] = useState<string[]>([]);
  // Each start or clear gives a new token. A reply for an older token is dropped.
  const token = useRef(0);
  // Each check gives a new number. Only the reply of the latest check shows.
  const checkNumber = useRef(0);
  const requested = useRef(new Set<number>());
  const mounted = useRef(false);
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      token.current += 1;
    };
  }, []);

  const clear = useCallback(() => {
    token.current += 1;
    checkNumber.current += 1;
    requested.current = new Set();
    setState({ kind: "empty" });
    setDraft(EMPTY_DRAFT);
    setCheck({ kind: "none" });
    setLookups(new Map());
    setSources([]);
    setNotRead([]);
  }, []);

  // A change of the open scheme clears the form.
  const lastScheme = useRef(schemeId);
  useEffect(() => {
    if (lastScheme.current === schemeId) return;
    lastScheme.current = schemeId;
    clear();
  }, [schemeId, clear]);

  const isCurrent = useCallback((own: number) => mounted.current && own === token.current && session.current() === session.identity, [session]);

  // The body of the check: the defaults with the person's answers over them.
  const loaded = state.kind === "ready" ? state.loaded : undefined;
  const today = localDate(new Date());
  const body = useMemo(
    () => (loaded ? quoteAnswers(loaded.initialise.answers, draft, { today, ratingFigures: loaded.ratingFigures }) : []),
    [loaded, draft, today],
  );
  const rows: ManualRow[] = useMemo(() => (loaded ? manualRows(loaded.set, body, draft, QUOTE_TYPE) : []), [loaded, body, draft]);

  const runCheck = useCallback(
    async (target: Loaded, answers: typeof body) => {
      const own = token.current;
      const number = ++checkNumber.current;
      setCheck({ kind: "checking" });
      const { requestId, schemeId: id, questionSetId } = target.initialise;
      try {
        const result = await validateAll(api, { requestId, schemeId: id, questionSetId, quoteType: QUOTE_TYPE }, answers);
        if (!isCurrent(own) || number !== checkNumber.current) return;
        if (!result.ok) {
          if (ended(result.kind)) return endedRef.current();
          setCheck({ kind: "failed", text: reasonOf(INGEST_TEXT.checkFailed, result.kind, result.status) });
          return;
        }
        setCheck({ kind: "done", result: result.data, at: new Date().toISOString(), answerCount: answers.length });
      } catch (error) {
        if (error instanceof StaleSessionError || !isCurrent(own) || number !== checkNumber.current) return;
        setCheck({ kind: "failed", text: `${INGEST_TEXT.checkFailed} ${INGEST_TEXT.unexpected}` });
      }
    },
    [api, isCurrent],
  );

  // Load: :initialise for new business, then the question set that it names. Then the first check with the defaults.
  const start = useCallback(
    async (submission: Submission) => {
      if (schemeId === undefined) return;
      clear();
      const own = token.current;
      const readAt = new Date().toISOString();
      setSources([submissionSource(submission, environment, readAt)]);
      setState({ kind: "loading", submission });
      const fail = (text: string) => {
        setState({ kind: "failed", submission, text });
        setNotRead([text]);
      };
      try {
        const defaults = await initialise(api, schemeId, QUOTE_TYPE);
        if (!isCurrent(own)) return;
        if (!defaults.ok) {
          if (ended(defaults.kind)) return endedRef.current();
          return fail(reasonOf(INGEST_TEXT.initialiseFailed, defaults.kind, defaults.status));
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
        const summary = summarizeQuestionSet(parsed.set);
        const setRead = new Date().toISOString();
        setSources((current) => [
          ...current,
          {
            id: "ingest-question-set",
            name: `Question set ${defaults.data.questionSetId}`,
            environment,
            path: `/questionsets/${defaults.data.questionSetId}`,
            readAt: setRead,
            size: { pages: summary.pages, questions: summary.questions },
          },
          {
            id: "ingest-defaults",
            name: "Scheme defaults, new business",
            environment,
            path: `/quote/schemes/${schemeId}:initialise`,
            readAt: setRead,
            size: { answers: defaults.data.answers.length },
          },
        ]);
        const target: Loaded = { initialise: defaults.data, set: parsed.set, ratingFigures: ratingFigureNames(parsed.set) };
        setState({ kind: "ready", submission, loaded: target });
        const first = quoteAnswers(target.initialise.answers, EMPTY_DRAFT, { today: localDate(new Date()), ratingFigures: target.ratingFigures });
        await runCheck(target, first);
      } catch (error) {
        if (error instanceof StaleSessionError || !isCurrent(own)) return;
        fail(INGEST_TEXT.unexpected);
      }
    },
    [api, schemeId, environment, clear, isCurrent, runCheck],
  );

  // A FileLookup row reads its lookup once, with GET, when the row first shows.
  useEffect(() => {
    const own = token.current;
    for (const row of rows) {
      if (row.control.kind !== "lookup" || row.control.lookupId === null) continue;
      const id = row.control.lookupId;
      if (requested.current.has(id)) continue;
      requested.current.add(id);
      setLookups((current) => new Map(current).set(id, { kind: "reading" }));
      const done = (lookup: LookupState) => {
        if (isCurrent(own)) setLookups((current) => new Map(current).set(id, lookup));
      };
      void getDataLookup(api, id)
        .then((result) => {
          if (!isCurrent(own)) return;
          if (!result.ok) {
            if (result.kind === "bad-id") return done({ kind: "failed", text: `Data lookup ${id} not read.` });
            if (result.kind === "incomplete") return done({ kind: "failed", text: `Data lookup ${id} not read. SchemeServe sent fewer or more rows than its count.` });
            if (ended(result.kind)) return endedRef.current();
            return done({ kind: "failed", text: reasonOf(`Data lookup ${id} not read.`, result.kind, result.status) });
          }
          done({ kind: "read", options: lookupOptions(result.data.rows) });
          setSources((current) => [
            ...current,
            {
              id: `ingest-lookup-${id}`,
              name: `Data lookup ${id}`,
              environment,
              path: `/datalookups/${id}`,
              readAt: new Date().toISOString(),
              size: { rows: result.data.rows.length },
            },
          ]);
        })
        .catch((error: unknown) => {
          if (error instanceof StaleSessionError) return;
          done({ kind: "failed", text: `Data lookup ${id} not read. ${INGEST_TEXT.unexpected}` });
        });
    }
  }, [rows, api, environment, isCurrent]);

  // An answer of the person. An empty answer removes it, so the default counts again.
  const answer = useCallback((name: string, value: string) => {
    setDraft((current) => {
      const next = new Map(current);
      if (value === "") next.delete(name);
      else next.set(name, { value, source: "person" } satisfies DraftAnswer);
      return next;
    });
  }, []);

  const checkNow = useCallback(() => {
    if (!loaded) return;
    void runCheck(loaded, body);
  }, [loaded, body, runCheck]);

  // The current value of each answer name of the rows, from the body.
  const values = useMemo(() => {
    const byName = new Map(body.map((item) => [item.questionName.toLowerCase(), item.value]));
    const record: Record<string, string> = {};
    for (const row of rows) for (const part of row.parts) record[part.name] = byName.get(part.name.toLowerCase()) ?? "";
    return record;
  }, [body, rows]);

  return { state, rows, values, lookups, check, sources, notRead, start, clear, answer, checkNow };
}

export type Ingest = ReturnType<typeof useIngest>;
