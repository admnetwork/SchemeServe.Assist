import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiClient, type ApiFailureKind } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { caseRecordPath, getCaseEndorsements, getMatrix, parseCaseId } from "../../client/cases";
import type { IsCurrent } from "../../client/library";
import { StaleSessionError, type Session, type SessionIdentity } from "../../client/session";
import type { Source } from "../../domain/proposal";
import { caseRiskGroupIds, matrixInsurerIds, recordText, type CaseRead } from "../../domain/rule-test/case";
import type { AgentAnswers } from "../../domain/formula/evaluate";
import { runRuleTest, type RuleTestResult } from "../../domain/rule-test/run";
import { OPEN_CASE_TEXT, recordFailure, type OpenCase, type OpenCaseResult, type OpenOptions } from "../case/useOpenCase";
import { plural } from "../text";
import type { OpenSchemeRef } from "../useLoop";
import type { RulesData } from "./useRules";

// The Load of the rule test. The test reads the one open case of the workspace (useOpenCase).
// The case id box opens a case through useOpenCase, which reads the latest record of the case, its history, and its
// referrals and answers. A case on a scheme other than the scheme of the rules is refused and not opened.
// Then the test reads the matrix and the endorsements of the latest record. It uses the answers of the open case.
// The case and its parts stay in React state only. Nothing here writes to browser storage.
// The Source record holds counts and field names only, never an answer value.

export const CASE_SOURCE_ID = "case";

export const RULE_TEST_TEXT = {
  invalidId: OPEN_CASE_TEXT.invalidId,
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
      // The open of the case in useOpenCase that the test read.
      openId: string;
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

// The line that says which case record Assist used.
export function recordLine(caseId: number, caseRecordId: number, records: number): string {
  const which = records === 1 ? "the only record" : `the latest of ${records} records`;
  return `Case ${caseId}, record ${caseRecordId} (${which})`;
}

// Load the parts of the open case that the test needs. Each SchemeServe call is a GET. The caller checks that the
// case is on the scheme of the rules. A read that is no longer current sends no further call.
export async function loadCase(api: ApiClient, identity: SessionIdentity, openCase: OpenCase, isCurrent: IsCurrent): Promise<Outcome> {
  const { caseId, record, fields, records: count } = openCase;
  const { caseRecordId } = record;
  // The open read the answers once. A failed read is not tried again: the test cannot run without the answers.
  if (!openCase.answers.ok) return { kind: "failed", caseId, text: openCase.answers.text };
  const { answers } = openCase.answers;
  const [matrixRead, endorsementsRead] = await Promise.all([getMatrix(api, caseRecordId), getCaseEndorsements(api, caseRecordId, isCurrent)]);
  if ([matrixRead, endorsementsRead].some((result) => !result.ok && ended(result.kind))) return { kind: "session-ended" };
  if (!isCurrent() || (!endorsementsRead.ok && endorsementsRead.kind === "dropped")) return { kind: "dropped" };

  // The not-read lines of the open come first, such as the list items and the answers that Assist could not read.
  const notRead: string[] = [...openCase.notRead];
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
    openId: openCase.openId,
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
  // The open case of the workspace, and the open of useOpenCase.
  openCase: OpenCase | undefined;
  open: (caseId: number, options: OpenOptions, client?: ApiClient) => Promise<OpenCaseResult>;
  // True while the rules view shows. Only then does the test read the parts of a case that another control opened.
  active: boolean;
};

export function useRuleTest({ session, fetch, onSessionEnded, scheme, openCase, open, active }: RuleTestOptions) {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  // The case of one open of the scheme. React state only.
  // caseOpenId is the open of the workspace case when the test set an invalid, failed, or other-scheme view.
  // A later open of a case replaces such a view. The same open does not.
  const [state, setState] = useState<{ openId: string; view: CaseView; caseOpenId?: string } | undefined>(undefined);
  const stateNow = useRef(state);
  stateNow.current = state;
  const openCaseIdRef = useRef(openCase?.openId);
  openCaseIdRef.current = openCase?.openId;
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

  // Read the parts of an open case for the test, and set the view of the scheme open. preset holds the choices of a
  // request in words. They replace the default choices of the loaded case. It gives true when a read failed.
  const readParts = useCallback(
    async (target: OpenCase, schemeOpenId: string, request: number, preset?: Partial<TestChoices>, client: ApiClient = api): Promise<boolean> => {
      const current = () =>
        mounted.current && request === latest.current && openIdRef.current === schemeOpenId && session.current() === session.identity;
      let outcome: Outcome;
      try {
        outcome = await loadCase(client, session.identity, target, current);
      } catch (error) {
        // A stale answer belongs to a session that is already gone. Drop it.
        outcome = error instanceof StaleSessionError ? { kind: "dropped" } : { kind: "failed", caseId: target.caseId, text: RULE_TEST_TEXT.unexpected };
      }
      if (!mounted.current) return false;
      if (outcome.kind === "session-ended") {
        endedRef.current();
        return false;
      }
      if (outcome.kind === "dropped" || !current()) return false;
      const next: CaseView = outcome.kind === "loaded" && preset ? { ...outcome, choices: { ...outcome.choices, ...preset } } : outcome;
      // The view belongs to this open of the case, so the effect below does not read the same case again.
      setState({ openId: schemeOpenId, view: next, caseOpenId: target.openId });
      return outcome.kind === "failed";
    },
    [api, session],
  );

  // The case id box: open the case through useOpenCase. A case on another scheme is refused and not opened. client is the
  // client of the usage job of a request in words (slice 14 Task 13). It gives true when a read failed.
  const readCase = useCallback(
    async (text: string, preset?: Partial<TestChoices>, client?: ApiClient): Promise<boolean> => {
      if (!scheme) return false;
      const schemeOpenId = scheme.openId;
      const request = ++latest.current;
      const before = openCaseIdRef.current;
      const caseId = parseCaseId(text);
      if (caseId === null) {
        setState({ openId: schemeOpenId, view: { kind: "invalid" }, caseOpenId: before });
        return false;
      }
      const viewBefore = stateNow.current;
      setState({ openId: schemeOpenId, view: { kind: "reading", caseId } });
      const current = () => mounted.current && request === latest.current && openIdRef.current === schemeOpenId;

      let result: OpenCaseResult;
      try {
        result = await open(caseId, { openSchemeId: scheme.schemeId, otherScheme: "refuse" }, client);
      } catch {
        result = { kind: "failed", caseId, text: RULE_TEST_TEXT.unexpected };
      }
      if (result.kind === "dropped" || !current()) return false;
      if (result.kind === "declined") {
        setState(viewBefore);
        return false;
      }
      // A failed open closes the workspace case, or keeps the case that was open. The case that is open then does not replace
      // the reason. A refusal keeps the case too.
      if (result.kind === "failed") {
        setState({ openId: schemeOpenId, view: result, caseOpenId: before });
        return true;
      }
      if (result.kind === "other-scheme") {
        setState({ openId: schemeOpenId, view: result, caseOpenId: before });
        return false;
      }
      return readParts(result.openCase, schemeOpenId, request, preset, client);
    },
    [scheme, open, readParts],
  );

  // A case that another control opened, such as the "Case id" box of the find panel. While the rules view shows,
  // the test reads it when the test has no case, when its case belongs to an earlier open, or when an invalid, failed,
  // or other-scheme view came before this open. A case on another scheme stays out of the test.
  const viewKind = view.kind;
  const viewOpenId = view.kind === "loaded" ? view.openId : undefined;
  const viewCaseOpenId = state && scheme && state.openId === scheme.openId ? state.caseOpenId : undefined;
  useEffect(() => {
    if (!active || !scheme || !openCase || openCase.record.schemeId !== scheme.schemeId) return;
    const replace =
      viewKind === "none" ||
      (viewKind === "loaded" && viewOpenId !== openCase.openId) ||
      ((viewKind === "invalid" || viewKind === "failed" || viewKind === "other-scheme") && viewCaseOpenId !== openCase.openId);
    if (!replace) return;
    const request = ++latest.current;
    setState({ openId: scheme.openId, view: { kind: "reading", caseId: openCase.caseId } });
    void readParts(openCase, scheme.openId, request);
  }, [active, scheme, openCase, viewKind, viewOpenId, viewCaseOpenId, readParts]);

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
        hasKeyColumn: data.hasKeyColumn,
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
