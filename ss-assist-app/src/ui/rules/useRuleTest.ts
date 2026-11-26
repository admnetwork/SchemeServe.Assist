import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiClient, type ApiFailureKind } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { caseRecordPath, getAnswers, getCaseEndorsements, getCaseRecord, getMatrix, parseCaseRecordId } from "../../client/cases";
import type { IsCurrent } from "../../client/library";
import { getScheme } from "../../client/schemes";
import { StaleSessionError, type Session, type SessionIdentity } from "../../client/session";
import type { Source } from "../../domain/proposal";
import { caseRiskGroupIds, matrixInsurerIds, recordText, type CaseRead } from "../../domain/rule-test/case";
import type { AgentAnswers } from "../../domain/formula/evaluate";
import { runRuleTest, type RuleTestResult } from "../../domain/rule-test/run";
import { failureReason, plural } from "../text";
import type { OpenSchemeRef } from "../useLoop";
import type { RulesData } from "./useRules";

// The Load of the rule test: the case record, its answers, its matrix, and its endorsements.
// Assist first reads the record and checks that the case is on the scheme of the rules. Only then does it read the rest.
// The case and its parts stay in React state only. Nothing here writes to browser storage.
// The Source record holds counts and field names only, never an answer value.

export const CASE_SOURCE_ID = "case";

export const RULE_TEST_TEXT = {
  invalidId: "Enter the case record id as a whole number, such as 790312.",
  unexpected: "Assist stopped because of an unexpected error.",
} as const;

// The inputs of the test that the person chooses. React state only: an Agent answer is never stored.
export type TestChoices = {
  status: string | null;
  insurerId: number | null;
  // Include every switched-off rule at the status.
  includeSwitchedOff: boolean;
  // One switched-off rule that the person chooses, or null.
  includeRuleId: number | null;
  // The answers of the person to Agent questions, by field name, in the order of the answers.
  // One answer applies to the whole test.
  agentAnswers: AgentAnswers;
  // The Agent fields in the order that the runs first asked them. The number of a question is its place here.
  questionOrder: readonly string[];
  // The old answers of the questions that the person reopened with Change answer. The input starts with this value.
  reopened: AgentAnswers;
};

export const NO_CHOICES: Omit<TestChoices, "status" | "insurerId"> = {
  includeSwitchedOff: false,
  includeRuleId: null,
  agentAnswers: new Map(),
  questionOrder: [],
  reopened: new Map(),
};

export type CaseView =
  | { kind: "none" }
  | { kind: "invalid" }
  | { kind: "reading"; caseRecordId: number }
  | { kind: "failed"; caseRecordId: number; text: string }
  // The case is on another scheme. The test is refused. schemeName is null when Assist could not read the name.
  | { kind: "other-scheme"; caseRecordId: number; schemeId: number; schemeName: string | null }
  | {
      kind: "loaded";
      read: CaseRead;
      source: Source;
      notRead: string[];
      // The named insurers of the matrix, or null when Assist did not read the matrix.
      matrixInsurers: number[] | null;
      choices: TestChoices;
      // The result of the last run with the current choices, or null. A change of a choice clears it.
      result: RuleTestResult | null;
    };

type Outcome = Exclude<CaseView, { kind: "none" } | { kind: "invalid" } | { kind: "reading" }> | { kind: "session-ended" } | { kind: "dropped" };

function ended(kind: ApiFailureKind | "dropped"): boolean {
  return kind === "session-ended" || kind === "signed-out";
}

// The insurer of the test: the one named insurer of the matrix, else none until the person chooses.
export function defaultInsurer(matrixInsurers: readonly number[] | null): number | null {
  return matrixInsurers !== null && matrixInsurers.length === 1 ? matrixInsurers[0] : null;
}

function schemeNameOf(record: Record<string, unknown>): string | null {
  return typeof record.name === "string" && record.name.trim() !== "" ? record.name : null;
}

// Load. Each SchemeServe call is a GET. A read that is no longer current sends no further call.
export async function loadCase(
  api: ApiClient,
  identity: SessionIdentity,
  caseRecordId: number,
  scheme: OpenSchemeRef,
  isCurrent: IsCurrent,
): Promise<Outcome> {
  const recordRead = await getCaseRecord(api, caseRecordId);
  if (!recordRead.ok && ended(recordRead.kind)) return { kind: "session-ended" };
  if (!isCurrent()) return { kind: "dropped" };
  if (!recordRead.ok) {
    return { kind: "failed", caseRecordId, text: failureReason(`Assist could not read case ${caseRecordId}.`, recordRead.kind, recordRead.status) };
  }
  const { record, fields } = recordRead.data;

  // A case on another scheme: read only the name of that scheme, so that the refusal can name it.
  if (record.schemeId !== scheme.schemeId) {
    const other = await getScheme(api, record.schemeId);
    if (!other.ok && ended(other.kind)) return { kind: "session-ended" };
    if (!isCurrent()) return { kind: "dropped" };
    return { kind: "other-scheme", caseRecordId, schemeId: record.schemeId, schemeName: other.ok ? schemeNameOf(other.data) : null };
  }

  const [answersRead, matrixRead, endorsementsRead] = await Promise.all([
    getAnswers(api, caseRecordId),
    getMatrix(api, caseRecordId),
    getCaseEndorsements(api, caseRecordId, isCurrent),
  ]);
  if ([answersRead, matrixRead, endorsementsRead].some((result) => !result.ok && ended(result.kind))) return { kind: "session-ended" };
  if (!isCurrent() || (!endorsementsRead.ok && endorsementsRead.kind === "dropped")) return { kind: "dropped" };
  if (!answersRead.ok) {
    return {
      kind: "failed",
      caseRecordId,
      text: failureReason(`Assist could not read the answers of case ${caseRecordId}.`, answersRead.kind, answersRead.status),
    };
  }

  const notRead: string[] = [];
  const { answers, unread } = answersRead.data;
  if (unread > 0) notRead.push(`${plural(unread, "answer", "answers")} of case ${caseRecordId} not read: no question name.`);
  const matrix = matrixRead.ok ? matrixRead.data : null;
  if (!matrixRead.ok) {
    notRead.push(
      `${failureReason(`Matrix of case ${caseRecordId} not read.`, matrixRead.kind, matrixRead.status)} Cover, result, and rate are not known. Choose the insurer of the test.`,
    );
  }
  let endorsements: CaseRead["endorsements"] = null;
  if (!endorsementsRead.ok) {
    notRead.push(
      `${failureReason(`Endorsements of case ${caseRecordId} not read.`, endorsementsRead.kind as ApiFailureKind, endorsementsRead.status)} A check for an endorsement on the case is not evaluated.`,
    );
  } else if (endorsementsRead.data.items.length !== endorsementsRead.data.reported) {
    const { items, reported } = endorsementsRead.data;
    // The total of this route is a page count (see getCaseEndorsements), so reported is the count of rows that
    // SchemeServe sent. A difference is the items that Assist could not read, or an id that came twice.
    notRead.push(
      `Endorsements of case ${caseRecordId}: Assist could not read ${reported - items.length} of the ${plural(reported, "endorsement", "endorsements")} that SchemeServe sent. A check for an endorsement on the case is not evaluated.`,
    );
  } else {
    endorsements = endorsementsRead.data.items;
  }

  const read: CaseRead = { record, answers, matrix, endorsements };
  const size: Record<string, number> = { answers: answers.length, "risk groups": caseRiskGroupIds(read).length };
  if (endorsements !== null) size.endorsements = endorsements.length;
  const source: Source = {
    id: CASE_SOURCE_ID,
    name: `Case ${caseRecordId}`,
    environment: identity.environment,
    path: caseRecordPath(caseRecordId),
    readAt: new Date().toISOString(),
    size,
    fields,
  };
  const matrixInsurers = matrix ? matrixInsurerIds(matrix) : null;
  return {
    kind: "loaded",
    read,
    source,
    notRead,
    matrixInsurers,
    choices: { ...NO_CHOICES, status: recordText(record, "Status"), insurerId: defaultInsurer(matrixInsurers) },
    result: null,
  };
}

type RuleTestOptions = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // The scheme of the rules view. A case belongs to one open of the scheme. A new open clears it.
  scheme: OpenSchemeRef | undefined;
};

export function useRuleTest({ session, fetch, onSessionEnded, scheme }: RuleTestOptions) {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  // The case of one open of the scheme. React state only.
  const [state, setState] = useState<{ openId: string; view: CaseView } | undefined>(undefined);
  const latest = useRef(0);
  const mounted = useRef(false);
  const openIdRef = useRef(scheme?.openId);
  openIdRef.current = scheme?.openId;
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      latest.current += 1;
    };
  }, []);

  const view: CaseView = state && scheme && state.openId === scheme.openId ? state.view : { kind: "none" };

  const readCase = useCallback(
    async (text: string) => {
      if (!scheme) return;
      const openId = scheme.openId;
      const request = ++latest.current;
      const caseRecordId = parseCaseRecordId(text);
      if (caseRecordId === null) {
        setState({ openId, view: { kind: "invalid" } });
        return;
      }
      setState({ openId, view: { kind: "reading", caseRecordId } });
      const current = () =>
        mounted.current && request === latest.current && openIdRef.current === openId && session.current() === session.identity;

      let outcome: Outcome;
      try {
        outcome = await loadCase(api, session.identity, caseRecordId, scheme, current);
      } catch (error) {
        // A stale answer belongs to a session that is already gone. Drop it.
        outcome = error instanceof StaleSessionError ? { kind: "dropped" } : { kind: "failed", caseRecordId, text: RULE_TEST_TEXT.unexpected };
      }
      if (!mounted.current) return;
      if (outcome.kind === "session-ended") return endedRef.current();
      if (outcome.kind === "dropped" || !current()) return;
      setState({ openId, view: outcome });
    },
    [api, session, scheme],
  );

  // A change of the status or the insurer to test. It changes only the loaded case of the current open.
  const choose = useCallback((choices: Partial<TestChoices>) => {
    setState((old) => {
      if (!old || old.view.kind !== "loaded") return old;
      return { ...old, view: { ...old.view, choices: { ...old.view.choices, ...choices }, result: null } };
    });
  }, []);

  // Act: run the test on the loaded case with the current choices and the change, if any. Code only, in the browser.
  // It sends no call. Each run starts from the case read again, so a run keeps no working state of an earlier run.
  // It returns the result, or null when no case is loaded or no status is chosen.
  const run = useCallback(
    (data: RulesData, change?: Partial<TestChoices>): RuleTestResult | null => {
      if (!state || !scheme || state.openId !== scheme.openId || state.view.kind !== "loaded") return null;
      const { read, choices: before } = state.view;
      const choices = change ? { ...before, ...change } : before;
      if (choices.status === null) return null;
      const result = runRuleTest(data.rules, read, {
        status: choices.status,
        insurerId: choices.insurerId,
        insurerName: choices.insurerId === null ? null : (data.insurerNames.get(choices.insurerId) ?? null),
        now: new Date(),
        columns: data.columns,
        agentAnswers: choices.agentAnswers,
        includeSwitchedOff: choices.includeSwitchedOff,
        includeRuleIds: choices.includeRuleId === null ? [] : [choices.includeRuleId],
      });
      const asked = result.questions.filter((field) => !choices.questionOrder.includes(field));
      const after = asked.length > 0 ? { ...choices, questionOrder: [...choices.questionOrder, ...asked] } : choices;
      const openId = state.openId;
      // The result belongs to this case and these choices only.
      const same = (view: CaseView) => view.kind === "loaded" && view.read === read && view.choices === before;
      setState((old) => (old && old.openId === openId && same(old.view) ? { ...old, view: { ...old.view, choices: after, result } as CaseView } : old));
      return result;
    },
    [state, scheme],
  );

  return { view, readCase, choose, run };
}
