import { useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiClient, type ApiFailureKind } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { getQuestionSet } from "../../client/schemes";
import { StaleSessionError, type Session } from "../../client/session";
import { answerNames, type AnswerNames } from "../../domain/case/answers";
import type { Source } from "../../domain/proposal";
import { parseQuestionSet } from "../../domain/question-set/parse";
import { summarizeQuestionSet } from "../../domain/question-set/summary";
import type { QuestionSet } from "../../domain/question-set/types";
import { fieldNames } from "../useLoop";
import type { OpenedSet, OpenStatus } from "../useOpenScheme";
import { plainText } from "../plain-text";
import { failureReason } from "../text";
import type { OpenCase } from "./useOpenCase";

// The question text for the answers of the open case, from the Published question set of the case's scheme.
// When the open scheme is the case's scheme with its Published set, the answers use that set and Assist reads nothing.
// Else Assist reads the Published set once for each open of a case, with GET, when the case view first shows. A failed read gives a not-read line
// and is not tried again. The set stays in React state. Nothing here writes to browser storage.

export const CASE_QUESTION_SET_SOURCE_ID = "case-question-set";

export type CaseQuestions =
  | { kind: "reading" }
  // source is null when the answers use the set of the open scheme.
  | { kind: "read"; names: AnswerNames; source: Source | null }
  | { kind: "not-read"; text: string };

// Where the question set of the case's scheme comes from.
// - "wait": the scheme of the case is not open yet, or it is opening. Its open can give the Published set.
// - "set": the open scheme is the case's scheme with the Published set. set is null when the set did not parse.
// - "not-read": the open of the case's scheme failed to read the Published set. Assist does not read it again.
//   reason says why, such as "SchemeServe returned status 403.".
// - "read": Assist must read the Published set.
export type CaseSchemeSet =
  | { kind: "wait" }
  | { kind: "set"; set: QuestionSet | null }
  | { kind: "not-read"; reason: string }
  | { kind: "read" };

export function caseSchemeSet(
  caseSchemeId: number | undefined,
  subject: { schemeId: number } | undefined,
  status: OpenStatus,
  openedSet: OpenedSet | undefined,
): CaseSchemeSet {
  if (caseSchemeId === undefined) return { kind: "read" };
  // A case on another scheme opens its scheme after the case opens (LoopWorkspace, openCaseById).
  if (subject?.schemeId !== caseSchemeId || status === "opening") return { kind: "wait" };
  if (openedSet?.schemeId === caseSchemeId && openedSet.version === "published") {
    if (status === "opened") return { kind: "set", set: openedSet.set };
    if (status === "failed" && openedSet.failure !== undefined) return { kind: "not-read", reason: openedSet.failure };
  }
  return { kind: "read" };
}

const TEXT = {
  notSet: "SchemeServe sent the question set in a form that Assist does not expect.",
  fallback: "The answers show form names, not question text.",
} as const;

function notRead(schemeId: number, reason: string): CaseQuestions {
  return { kind: "not-read", text: `Published question set of scheme ${schemeId} not read.${reason ? ` ${reason}` : ""} ${TEXT.fallback}` };
}

function ended(kind: ApiFailureKind): boolean {
  return kind === "session-ended" || kind === "signed-out";
}

type Options = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  openCase: OpenCase | undefined;
  schemeSet: CaseSchemeSet;
  // The client of the usage job that opened the case, when there is one. The view can ask for the questions after that job
  // ended. The read then has the id of an ended job, as each late call of a job has.
  clientOf?: (openId: string) => ApiClient | undefined;
  // True while the case view shows. Only then does Assist get the questions.
  active: boolean;
};

export function useCaseQuestions({ session, fetch, onSessionEnded, openCase, schemeSet, clientOf, active }: Options): CaseQuestions {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  // The questions of one open of a case. React state only.
  const [state, setState] = useState<{ openId: string; questions: CaseQuestions } | undefined>(undefined);
  const openIdRef = useRef(openCase?.openId);
  openIdRef.current = openCase?.openId;
  const latest = useRef(0);
  const mounted = useRef(false);
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      latest.current += 1;
    };
  }, []);

  const openId = openCase?.openId;
  const schemeId = openCase?.record.schemeId;
  const stateOpenId = state?.openId;
  const setKind = schemeSet.kind;
  const givenSet = schemeSet.kind === "set" ? schemeSet.set : undefined;
  const givenReason = schemeSet.kind === "not-read" ? schemeSet.reason : undefined;
  useEffect(() => {
    // Each open of a case gets its questions once.
    if (!active || openId === undefined || schemeId === undefined || stateOpenId === openId || setKind === "wait") return;
    if (setKind === "set") {
      const questions: CaseQuestions = givenSet
        ? { kind: "read", names: answerNames(givenSet, plainText), source: null }
        : notRead(schemeId, TEXT.notSet);
      setState({ openId, questions });
      return;
    }
    if (setKind === "not-read") {
      setState({ openId, questions: notRead(schemeId, givenReason ?? "") });
      return;
    }
    const request = ++latest.current;
    setState({ openId, questions: { kind: "reading" } });
    const current = () => mounted.current && request === latest.current && openIdRef.current === openId && session.current() === session.identity;
    const read = async (): Promise<CaseQuestions | "session-ended" | "dropped"> => {
      try {
        const result = await getQuestionSet(clientOf?.(openId) ?? api, schemeId, "published");
        if (!result.ok) {
          if (ended(result.kind)) return "session-ended";
          return notRead(schemeId, failureReason("", result.kind, result.status).trim());
        }
        const parsed = parseQuestionSet(result.data);
        if (!parsed.ok) return notRead(schemeId, TEXT.notSet);
        const summary = summarizeQuestionSet(parsed.set);
        const data = result.data as Record<string, unknown>;
        const source: Source = {
          id: CASE_QUESTION_SET_SOURCE_ID,
          name: "Question set, published",
          environment: session.identity.environment,
          path: `/questionsets/scheme/${schemeId}/published`,
          readAt: new Date().toISOString(),
          size: { pages: summary.pages, questions: summary.questions, columns: summary.columns },
          fields: fieldNames(data),
        };
        return { kind: "read", names: answerNames(parsed.set, plainText), source };
      } catch (error) {
        // A stale answer belongs to a session that is already gone. Drop it.
        return error instanceof StaleSessionError ? "dropped" : notRead(schemeId, "");
      }
    };
    void read().then((outcome) => {
      if (!mounted.current) return;
      if (outcome === "session-ended") return endedRef.current();
      if (outcome === "dropped" || !current()) return;
      setState({ openId, questions: outcome });
    });
  }, [api, clientOf, session, active, openId, schemeId, stateOpenId, setKind, givenSet, givenReason]);

  return state && state.openId === openId ? state.questions : { kind: "reading" };
}
