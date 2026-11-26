import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiClient, type ApiFailureKind } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { caseRecordPath, getAnswers, getCaseEndorsements, getCaseRecord, getLatestCaseRecord, getMatrix, parseCaseId } from "../../client/cases";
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

// The Load of the rule test. The person gives the case id that the SchemeServe case screen shows.
// Assist reads the list of the case records of that case and takes the latest record. Then it reads that record and
// checks that the case is on the scheme of the rules. Only then does it read the answers, the matrix, and the endorsements.
// The case and its parts stay in React state only. Nothing here writes to browser storage.
// The Source record holds counts and field names only, never an answer value.

export const CASE_SOURCE_ID = "case";

export const RULE_TEST_TEXT = {
  invalidId: "Enter the case id as a whole number, such as 790312.",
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
  | { kind: "reading"; caseId: number }
  | { kind: "failed"; caseId: number; text: string }
  // The case is on another scheme. The test is refused. schemeName is null when Assist could not read the name.
  | { kind: "other-scheme"; caseId: number; caseRecordId: number; schemeId: number; schemeName: string | null }
  | {
      kind: "loaded";
      // The case id that the person gave. read.record is the latest case record of that case.
      caseId: number;
      // The number of case records of the case in the list.
      records: number;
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

// The reason of a failed read of a route of the case record. Core gives 403 when the record belongs to a site other
// than the site of the signed-in user (BaseApi/Controllers/CrudController.cs:48-58,
// SchemeServe.Libs/SchemeServe.Core.Auth/Authorisation/CrudOperationAuthHandler.cs:43-47). Core gives 403 for other
// reasons too, so the text says "may".
function recordFailure(base: string, kind: ApiFailureKind, status: number | undefined): string {
  if (kind === "http" && status === 403) return `${base} SchemeServe returned status 403: the record may belong to another site.`;
  return failureReason(base, kind, status);
}

// The reason of a failed read of the list. Core gives 403 for the whole list when the user may not read one item
// (BaseApi/Controllers/CrudController.cs:116-127).
function listFailure(base: string, kind: ApiFailureKind, status: number | undefined): string {
  if (kind === "http" && status === 403) return `${base} SchemeServe returned status 403: a record of the case may belong to another site.`;
  return failureReason(base, kind, status);
}

// The line that says which case record Assist used.
export function recordLine(caseId: number, caseRecordId: number, records: number): string {
  const which = records === 1 ? "the only record" : `the latest of ${records} records`;
  return `Case ${caseId}, record ${caseRecordId} (${which})`;
}

// Load. Each SchemeServe call is a GET. A read that is no longer current sends no further call.
export async function loadCase(
  api: ApiClient,
  identity: SessionIdentity,
  caseId: number,
  scheme: OpenSchemeRef,
  isCurrent: IsCurrent,
): Promise<Outcome> {
  const latest = await getLatestCaseRecord(api, caseId, isCurrent);
  if (!latest.ok && ended(latest.kind)) return { kind: "session-ended" };
  if (!isCurrent() || (!latest.ok && latest.kind === "dropped")) return { kind: "dropped" };
  if (!latest.ok) {
    return {
      kind: "failed",
      caseId,
      text: listFailure(`Assist could not read the case records of case ${caseId}.`, latest.kind as ApiFailureKind, latest.status),
    };
  }
  const { caseRecordId, count, unread } = latest.data;
  if (caseRecordId === null) {
    const text =
      unread > 0
        ? `Assist could not read the ${plural(unread, "case record", "case records")} that SchemeServe listed for case ${caseId}.`
        : `Case ${caseId} has no case record that your site can read.`;
    return { kind: "failed", caseId, text };
  }

  const recordRead = await getCaseRecord(api, caseRecordId);
  if (!recordRead.ok && ended(recordRead.kind)) return { kind: "session-ended" };
  if (!isCurrent()) return { kind: "dropped" };
  if (!recordRead.ok) {
    return {
      kind: "failed",
      caseId,
      text: recordFailure(`Assist could not read record ${caseRecordId} of case ${caseId}.`, recordRead.kind, recordRead.status),
    };
  }
  const { record, fields } = recordRead.data;
  // The list chose the record by its caseId. The record itself must name the same case.
  if (record.values.CaseId !== caseId) {
    return { kind: "failed", caseId, text: `Record ${caseRecordId} is not a record of case ${caseId}. Assist stopped the read.` };
  }

  // A case on another scheme: read only the name of that scheme, so that the refusal can name it.
  if (record.schemeId !== scheme.schemeId) {
    const other = await getScheme(api, record.schemeId);
    if (!other.ok && ended(other.kind)) return { kind: "session-ended" };
    if (!isCurrent()) return { kind: "dropped" };
    return { kind: "other-scheme", caseId, caseRecordId, schemeId: record.schemeId, schemeName: other.ok ? schemeNameOf(other.data) : null };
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
      caseId,
      text: recordFailure(`Assist could not read the answers of record ${caseRecordId} of case ${caseId}.`, answersRead.kind, answersRead.status),
    };
  }

  const notRead: string[] = [];
  if (unread > 0) {
    notRead.push(
      `Case records of case ${caseId}: Assist could not read ${unread} of the items that SchemeServe listed. Record ${caseRecordId} may not be the latest record.`,
    );
  }
  const { answers, unread: unnamed } = answersRead.data;
  if (unnamed > 0) notRead.push(`${plural(unnamed, "answer", "answers")} of case ${caseId} not read: no question name.`);
  const matrix = matrixRead.ok ? matrixRead.data : null;
  if (!matrixRead.ok) {
    notRead.push(
      `${recordFailure(`Matrix of case ${caseId} not read.`, matrixRead.kind, matrixRead.status)} Cover, result, and rate are not known. Choose the insurer of the test.`,
    );
  }
  let endorsements: CaseRead["endorsements"] = null;
  if (!endorsementsRead.ok) {
    notRead.push(
      `${recordFailure(`Endorsements of case ${caseId} not read.`, endorsementsRead.kind as ApiFailureKind, endorsementsRead.status)} A check for an endorsement on the case is not evaluated.`,
    );
  } else if (endorsementsRead.data.items.length !== endorsementsRead.data.reported) {
    const { items, reported } = endorsementsRead.data;
    // The total of this route is a page count (see getCaseEndorsements), so reported is the count of rows that
    // SchemeServe sent. A difference is the items that Assist could not read, or an id that came twice.
    notRead.push(
      `Endorsements of case ${caseId}: Assist could not read ${reported - items.length} of the ${plural(reported, "endorsement", "endorsements")} that SchemeServe sent. A check for an endorsement on the case is not evaluated.`,
    );
  } else {
    endorsements = endorsementsRead.data.items;
  }

  const read: CaseRead = { record, answers, matrix, endorsements };
  const size: Record<string, number> = { answers: answers.length, "risk groups": caseRiskGroupIds(read).length };
  if (endorsements !== null) size.endorsements = endorsements.length;
  const source: Source = {
    id: CASE_SOURCE_ID,
    name: `Case ${caseId}, record ${caseRecordId}`,
    environment: identity.environment,
    path: caseRecordPath(caseRecordId),
    readAt: new Date().toISOString(),
    size,
    fields,
  };
  const matrixInsurers = matrix ? matrixInsurerIds(matrix) : null;
  return {
    kind: "loaded",
    caseId,
    records: count,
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

  // preset holds the choices of a request in words. They replace the default choices of the loaded case.
  const readCase = useCallback(
    async (text: string, preset?: Partial<TestChoices>) => {
      if (!scheme) return;
      const openId = scheme.openId;
      const request = ++latest.current;
      const caseId = parseCaseId(text);
      if (caseId === null) {
        setState({ openId, view: { kind: "invalid" } });
        return;
      }
      setState({ openId, view: { kind: "reading", caseId } });
      const current = () =>
        mounted.current && request === latest.current && openIdRef.current === openId && session.current() === session.identity;

      let outcome: Outcome;
      try {
        outcome = await loadCase(api, session.identity, caseId, scheme, current);
      } catch (error) {
        // A stale answer belongs to a session that is already gone. Drop it.
        outcome = error instanceof StaleSessionError ? { kind: "dropped" } : { kind: "failed", caseId, text: RULE_TEST_TEXT.unexpected };
      }
      if (!mounted.current) return;
      if (outcome.kind === "session-ended") return endedRef.current();
      if (outcome.kind === "dropped" || !current()) return;
      const view: CaseView = outcome.kind === "loaded" && preset ? { ...outcome, choices: { ...outcome.choices, ...preset } } : outcome;
      setState({ openId, view });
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
