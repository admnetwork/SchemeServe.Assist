import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createApiClient, type ApiClient, type ApiFailureKind } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import {
  caseHistoryPath,
  caseRecordPath,
  getAnswers,
  getCaseHistory,
  getCaseRecord,
  getLatestCaseRecord,
  getReferrals,
  referralsPath,
} from "../../client/cases";
import type { IsCurrent } from "../../client/library";
import { getScheme } from "../../client/schemes";
import { StaleSessionError, type Session, type SessionIdentity } from "../../client/session";
import type { ParsedHistory } from "../../domain/case/history";
import { referralReasons, type ParsedReferrals, type ReferralReasons } from "../../domain/case/referrals";
import type { Source } from "../../domain/proposal";
import { isReferred, type CaseAnswer, type CaseRecord } from "../../domain/rule-test/case";
import { failureReason, plural } from "../text";

// The one open case of the workspace. The Load reads, with GET only:
// 1. the case records of the case id, to find the latest record (getLatestCaseRecord),
// 2. that record,
// 3. the history of the case, the referrals of the record, and the answers of the record, side by side.
// The rule test uses these answers. It does not read them again.
// The case and its parts stay in React state only. Nothing here writes to browser storage.
// A Source record holds counts and field names only, never a case value.

// invalidId is the one text for a case id that is not a whole number, in each case id box.
export const OPEN_CASE_TEXT = {
  invalidId: "Enter the case id as a whole number, such as 790312.",
  unexpected: "Assist stopped because of an unexpected error.",
} as const;

export const CASE_RECORD_SOURCE_ID = "case-record";
export const CASE_HISTORY_SOURCE_ID = "case-history";
export const CASE_REFERRALS_SOURCE_ID = "case-referrals";
export const CASE_ANSWERS_SOURCE_ID = "case-answers";

export type CaseReferrals = { parsed: ParsedReferrals; reasons: ReferralReasons };

// The answers of the latest record. When Assist could not read them, text says why. The text is also a not-read line.
export type CaseAnswersRead = { ok: true; answers: CaseAnswer[] } | { ok: false; text: string };

export type OpenCase = {
  // A new id for each open. A view that belongs to one open compares it.
  openId: string;
  // The case id that the person gave. record is the latest case record of that case.
  caseId: number;
  // The number of case records of the case in the list.
  records: number;
  record: CaseRecord;
  // The field names of the record. Names only, never values.
  fields: string[];
  // Null when Assist could not read it. notRead then says why.
  history: ParsedHistory | null;
  referrals: CaseReferrals | null;
  answers: CaseAnswersRead;
  sources: Source[];
  notRead: string[];
};

export type OpenCaseState =
  | { kind: "none" }
  | { kind: "reading"; caseId: number }
  | { kind: "failed"; caseId: number; text: string }
  | { kind: "open"; openCase: OpenCase };

// What to do with a case on a scheme other than openSchemeId.
// - "open": open the case. The result names the other scheme, so that the caller can open it too.
// - "refuse": do not open the case. The rule test uses it, because it tests a case only on the rules of its own scheme.
export type OpenOptions = { openSchemeId: number | undefined; otherScheme: "open" | "refuse" };

// The scheme of the case when it is not openSchemeId. name is null when Assist could not read it.
export type OtherScheme = { schemeId: number; name: string | null };

export type OpenCaseResult =
  | { kind: "open"; openCase: OpenCase; otherScheme: OtherScheme | null }
  | { kind: "failed"; caseId: number; text: string }
  | { kind: "other-scheme"; caseId: number; caseRecordId: number; schemeId: number; schemeName: string | null }
  | { kind: "dropped" };

type Outcome = OpenCaseResult | { kind: "session-ended" };

function ended(kind: ApiFailureKind | "dropped"): boolean {
  return kind === "session-ended" || kind === "signed-out";
}

function schemeNameOf(record: Record<string, unknown>): string | null {
  return typeof record.name === "string" && record.name.trim() !== "" ? record.name : null;
}

// The reason of a failed read of a route of the case record. Core gives 403 for other reasons too, so the text says "may".
// - The record: Core gives 403 when the record belongs to a site other than the site of the signed-in user
//   (BaseApi/Controllers/CrudController.cs:48-58, SchemeServe.Libs/SchemeServe.Core.Auth/Authorisation/CrudOperationAuthHandler.cs:43-47).
// - The referrals: the route checks that the user may read the record before it reads the referrals
//   (SchemeServe.CasesApi/Controllers/CaseRecordsController.cs:134-141).
export function recordFailure(base: string, kind: ApiFailureKind, status: number | undefined): string {
  if (kind === "http" && status === 403) return `${base} SchemeServe returned status 403: the record may belong to another site.`;
  return failureReason(base, kind, status);
}

// The reason of a failed read of a list of the records of a case. Core gives 403 for the whole list when the user may
// not read one item (BaseApi/Controllers/CrudController.cs:116-127, CA/Controllers/CasesController.cs:116-122).
export function listFailure(base: string, kind: ApiFailureKind, status: number | undefined): string {
  if (kind === "http" && status === 403) return `${base} SchemeServe returned status 403: a record of the case may belong to another site.`;
  return failureReason(base, kind, status);
}

// The words for the items of the referrals list that Assist cannot show: the items that did not parse, and the rows
// with deletedById 0 and a deletedDate. Assist cannot say if such a row is live (referrals.ts).
export function referralsNotShown(parsed: ParsedReferrals): string | null {
  const count = parsed.problems.length + parsed.deletedDateOnly;
  return count > 0 ? `Assist cannot show ${plural(count, "item", "items")} of the referrals list.` : null;
}

// "a", "a and b", "a, b, and c".
function joinWords(words: string[]): string {
  if (words.length <= 2) return words.join(" and ");
  return `${words.slice(0, -1).join(", ")}, and ${words[words.length - 1]}`;
}

// The conversation line after an open. Counts only, never a case value.
export function openCaseReply(openCase: OpenCase): string {
  const words = ["its latest record"];
  if (openCase.history?.page) words.push(`${plural(openCase.history.page.items.length, "record", "records")} of history`);
  if (openCase.answers.ok) words.push(plural(openCase.answers.answers.length, "answer", "answers"));
  if (openCase.referrals) words.push(plural(openCase.referrals.parsed.live.length, "live referral", "live referrals"));
  return `Case ${openCase.caseId} is open. Assist read ${joinWords(words)}.`;
}

// The not-read lines of the history page.
function historyNotRead(caseId: number, history: ParsedHistory): string[] {
  const lines: string[] = [];
  const page = history.page;
  if (!page) return lines;
  const problems = history.problems.length;
  if (problems > 0) lines.push(`History of case ${caseId}: Assist cannot show ${plural(problems, "record", "records")}.`);
  const sent = page.items.length + problems;
  if (page.totalItemCount > sent) {
    lines.push(`History of case ${caseId}: the first page holds ${sent} of ${page.totalItemCount} records. Assist did not read the rest.`);
  }
  return lines;
}

// Load. Each SchemeServe call is a GET. A read that is no longer current sends no further call.
export async function loadOpenCase(
  api: ApiClient,
  identity: SessionIdentity,
  caseId: number,
  options: OpenOptions,
  openId: string,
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

  // A case on another scheme: read the name of that scheme, so that the subject chip or the refusal can name it.
  let otherScheme: OtherScheme | null = null;
  if (record.schemeId !== options.openSchemeId) {
    const other = await getScheme(api, record.schemeId);
    if (!other.ok && ended(other.kind)) return { kind: "session-ended" };
    if (!isCurrent()) return { kind: "dropped" };
    otherScheme = { schemeId: record.schemeId, name: other.ok ? schemeNameOf(other.data) : null };
    if (options.otherScheme === "refuse") {
      return { kind: "other-scheme", caseId, caseRecordId, schemeId: record.schemeId, schemeName: otherScheme.name };
    }
  }

  const [historyRead, referralsRead, answersRead] = await Promise.all([
    getCaseHistory(api, caseId),
    getReferrals(api, caseRecordId),
    getAnswers(api, caseRecordId),
  ]);
  if ([historyRead, referralsRead, answersRead].some((result) => !result.ok && ended(result.kind))) return { kind: "session-ended" };
  if (!isCurrent()) return { kind: "dropped" };

  const readAt = new Date().toISOString();
  const notRead: string[] = [];
  if (unread > 0) {
    notRead.push(
      `Case records of case ${caseId}: Assist could not read ${unread} of the items that SchemeServe listed. Record ${caseRecordId} may not be the latest record.`,
    );
  }
  const sources: Source[] = [
    {
      id: CASE_RECORD_SOURCE_ID,
      name: `Latest record, case ${caseId}`,
      environment: identity.environment,
      path: caseRecordPath(caseRecordId),
      readAt,
      size: { fields: fields.length },
      fields,
    },
  ];

  let history: ParsedHistory | null = null;
  if (historyRead.ok) {
    history = historyRead.data;
    sources.push({
      id: CASE_HISTORY_SOURCE_ID,
      name: `History, case ${caseId}`,
      environment: identity.environment,
      path: caseHistoryPath(caseId),
      readAt,
      size: { records: history.page?.items.length ?? 0 },
    });
    notRead.push(...historyNotRead(caseId, history));
  } else {
    notRead.push(listFailure(`Assist could not read the history of case ${caseId}.`, historyRead.kind, historyRead.status));
  }

  // The Source holds the count only. The names and the values of the answers stay in openCase.answers.
  let answers: CaseAnswersRead;
  if (answersRead.ok) {
    const { answers: list, unread: unnamed } = answersRead.data;
    answers = { ok: true, answers: list };
    sources.push({
      id: CASE_ANSWERS_SOURCE_ID,
      name: `Answers, record ${caseRecordId}`,
      environment: identity.environment,
      path: `${caseRecordPath(caseRecordId)}/answers`,
      readAt,
      size: { answers: list.length },
    });
    if (unnamed > 0) notRead.push(`${plural(unnamed, "answer", "answers")} of case ${caseId} not read: no question name.`);
  } else {
    const text = recordFailure(`Assist could not read the answers of record ${caseRecordId} of case ${caseId}.`, answersRead.kind, answersRead.status);
    answers = { ok: false, text };
    notRead.push(text);
  }

  let referrals: CaseReferrals | null = null;
  if (referralsRead.ok) {
    const parsed = referralsRead.data;
    referrals = { parsed, reasons: referralReasons(parsed, isReferred(record)) };
    sources.push({
      id: CASE_REFERRALS_SOURCE_ID,
      name: `Referrals, record ${caseRecordId}`,
      environment: identity.environment,
      path: referralsPath(caseRecordId),
      readAt,
      size: { "live referrals": parsed.live.length },
    });
  } else {
    notRead.push(recordFailure(`Assist could not read the referrals of record ${caseRecordId}.`, referralsRead.kind, referralsRead.status));
  }

  const openCase: OpenCase = { openId, caseId, records: count, record, fields, history, referrals, answers, sources, notRead };
  return { kind: "open", openCase, otherScheme };
}

type OpenCaseOptions = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
};

export function useOpenCase({ session, fetch, onSessionEnded }: OpenCaseOptions) {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  // React state only.
  const [state, setState] = useState<OpenCaseState>({ kind: "none" });
  // The state now, for a check after an await. Each change goes through change.
  const stateRef = useRef<OpenCaseState>(state);
  const change = useCallback((next: OpenCaseState) => {
    stateRef.current = next;
    setState(next);
  }, []);
  const latest = useRef(0);
  const nextOpen = useRef(1);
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

  // A new open replaces the open case at once. Only the last open gives a state.
  const open = useCallback(
    async (caseId: number, options: OpenOptions): Promise<OpenCaseResult> => {
      const request = ++latest.current;
      // A refusal keeps the case that was open before.
      const before = stateRef.current;
      change({ kind: "reading", caseId });
      const openId = `case-${session.identity.revision}-${nextOpen.current++}`;
      const current = () => mounted.current && request === latest.current && session.current() === session.identity;

      let outcome: Outcome;
      try {
        outcome = await loadOpenCase(api, session.identity, caseId, options, openId, current);
      } catch (error) {
        // A stale answer belongs to a session that is already gone. Drop it.
        outcome = error instanceof StaleSessionError ? { kind: "dropped" } : { kind: "failed", caseId, text: OPEN_CASE_TEXT.unexpected };
      }
      if (!mounted.current) return { kind: "dropped" };
      if (outcome.kind === "session-ended") {
        endedRef.current();
        return { kind: "dropped" };
      }
      if (outcome.kind === "dropped" || !current()) return { kind: "dropped" };
      if (outcome.kind === "open") change({ kind: "open", openCase: outcome.openCase });
      else if (outcome.kind === "failed") change({ kind: "failed", caseId, text: outcome.text });
      // A refused case is not open. The case that was open before stays open.
      else change(before.kind === "open" ? before : { kind: "none" });
      return outcome;
    },
    [api, session, change],
  );

  const close = useCallback(() => {
    latest.current += 1;
    change({ kind: "none" });
  }, [change]);

  // True while the open with this id is the open case. A caller checks it after an await.
  const isOpen = useCallback((openId: string) => {
    const now = stateRef.current;
    return now.kind === "open" && now.openCase.openId === openId;
  }, []);

  const openCase = state.kind === "open" ? state.openCase : undefined;
  return { state, openCase, open, close, isOpen };
}
