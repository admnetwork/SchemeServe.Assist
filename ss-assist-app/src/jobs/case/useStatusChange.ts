import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiClient } from "../../client/api";
import type { Session } from "../../client/session";
import type { StatusCheckInput } from "../../domain/checks/case/types";
import { hasLaterQuote, statusAccess, type AccessRecord } from "../../domain/case/status-access";
import { buildStatusProposal } from "../../domain/case/status-proposal";
import type { TargetStatus } from "../../domain/case/statuses";
import type { Method, Proposal, Source } from "../../domain/proposal";
import { validateProposal } from "../../domain/validate-proposal";
import { isReferred, recordText } from "../../domain/rule-test/case";
import type { JobContext } from "../../domain/usage/job-context";
import { changeMade, type Jobs } from "../usage/job";
import type { ConfirmRun, StepFn } from "../useConfirm";
import type { FromChat, Say } from "../loop";
import { statusStep, STATUS_TEXT, type StatusRunDetail } from "./status-step";
import { CASE_RECORD_SOURCE_ID, type OpenCase } from "./useOpenCase";

// The status change of the open case. Spec: docs/specs/done/slice-4-case-status.md, phase 2. Plan Task 10.
// A pick builds a proposal with one step from the record that the case open read. before never comes from model text.
// The proposal joins the session list, so the conversation links to it, as in C04.
// A later pick replaces the proposal: only the last pick of the open case can be confirmed. Each pick gets a new id,
// with the target in it, so the Confirm state of one pick never applies to another pick.
// After a run, Assist reads the case again. The record of the pick is then no longer the open record, so no proposal
// from before the run can be confirmed.

export const STATUS_CHANGE_TEXT = {
  noStatus: "Assist cannot read the status of the record, so it cannot judge the change.",
  noStatusReason: "The record that the case open read holds no status text.",
  // The conversation line after a pick that replaces a proposal.
  replaces: (number: number) => `The new status replaces proposal ${number}, which you did not confirm. Nothing changed in SchemeServe.`,
  replaced: "A later pick replaced this proposal. Pick the status again in the case view.",
  readAgain: "Assist read the case again after this proposal. Pick the status again in the case view.",
} as const;

// What the open case says about a status change, for statusAccess.
export function accessRecordOf({ record, history }: OpenCase): AccessRecord {
  return { status: recordText(record, "Status"), referred: isReferred(record), laterQuote: hasLaterQuote(record.caseRecordId, history?.page?.items ?? []) };
}

// Why the signed-in user cannot set the status, or undefined when the user can try it. With no case, only the group decides.
export function statusRefusal({ identity }: Session, target: TargetStatus, openCase?: OpenCase): string | undefined {
  const access = statusAccess(identity.accessGroup, openCase ? accessRecordOf(openCase) : null, target);
  return access.ok ? undefined : access.reason;
}

// A pick from a request in words (Task 16). openCase is the case that the request opened or found open, because the
// render state may not hold it yet. The method is the model that read the request. The reply is the line
// of the proposal in the conversation. It gets the facts of the pick, never model text.
export type RequestPick = {
  openCase: OpenCase;
  method: Method;
  // The usage job of the request. It stays open with the proposal.
  job: JobContext;
  reply: (facts: { caseId: number; referred: boolean; ready: boolean }) => string;
};

// A pick by a tool of the chat (slice 13 Task 17). The person named the status, and the proposal shows the words.
export type ChatPick = { openCase: OpenCase; fromChat: FromChat };

// The same pick again, after the record changed before the write. It has no job, because the job of the first pick ends.
export type AgainPick = { openCase: OpenCase; fromChat?: FromChat; method?: Method };

// What a pick knows about the case. Ids and the record's status only, in memory.
type StatusPick = {
  fromChat?: FromChat;
  method?: Method;
  // The usage job of the request in words. A pick by hand has none (slice 14 Task 13).
  job: JobContext | undefined;
  openId: string;
  caseId: number;
  caseRecordId: number;
  before: string;
  target: TargetStatus;
  referred: boolean;
  laterQuote: boolean;
  // The time of the read of the record, from its Source. Null when it is not known.
  readAt: string | null;
  // Null when Assist did not read the history before the change.
  recordIdsBefore: number[] | null;
};

type StatusChangeOptions = {
  session: Session;
  // The usage jobs of the case requests.
  jobs: Jobs;
  loop: {
    // Adds the proposal to the session and shows it. It gives the number of the proposal, or undefined when it adds nothing.
    add: (entry: { proposal: Proposal; sources: Source[]; fromChat?: FromChat }, reply?: { text: (ready: boolean) => string; method?: Method }) => number | undefined;
    say: Say;
  };
  openCase: OpenCase | undefined;
  // True while the open with this id is the open case.
  isOpen: (openId: string) => boolean;
  // True while Assist reads a case. The case that was open can come back after it.
  isReading: boolean;
  // Reads the open case again after a run, with the client of its job.
  // It gives the case, or undefined when it does not open.
  readCaseAgain: (caseId: number, client: ApiClient | undefined) => Promise<OpenCase | undefined>;
  // Pick the same status on the case as it is now.
  pickAgain: (target: TargetStatus, again: AgainPick) => void;
};

export function useStatusChange({ session, jobs, loop, openCase: openCaseNow, isOpen, isReading, readCaseAgain, pickAgain }: StatusChangeOptions) {
  const picks = useRef(new Map<string, StatusPick>());
  const lastPick = useRef<string | null>(null);
  const nextPick = useRef(1);
  // The proposals that the person confirmed. The run of each one ends its job.
  const writing = useRef(new Set<string>());
  // What each run read, by proposal id, for the result view. In memory only.
  const [details, setDetails] = useState<ReadonlyMap<string, StatusRunDetail>>(() => new Map());
  // The same details for afterRun, which runs before the next render.
  const detailsNow = useRef(new Map<string, StatusRunDetail>());
  // The proposals whose record changed before the write.
  const changed = useRef(new Set<string>());
  const pickNow = useRef(pickAgain);
  pickNow.current = pickAgain;
  const { environment, readOnly } = session.identity;

  // Build the proposal for one target and add it to the session. It sends no call. It gives the proposal id, or
  // undefined when it builds no proposal.
  const pick = useCallback(
    (target: TargetStatus, via?: RequestPick, chat?: AgainPick & { job?: JobContext; shown?: (number: number, ready: boolean, warnings: number) => void }): string | undefined => {
      const openCase = via?.openCase ?? chat?.openCase ?? openCaseNow;
      if (!openCase || readOnly) return undefined;
      const { record } = openCase;
      const { status: read, referred, laterQuote } = accessRecordOf(openCase);
      const status = read ?? "";
      const built = buildStatusProposal(
        { caseId: openCase.caseId, caseRecordId: record.caseRecordId, status, referred, laterQuote },
        target,
        session.identity,
      );
      // Without the status text, the read-back has nothing to compare with. So the proposal blocks Confirm.
      const noStatus = { id: "case-status:no-status", title: STATUS_CHANGE_TEXT.noStatus, reason: STATUS_CHANGE_TEXT.noStatusReason, blocking: true };
      const method = via?.method ?? chat?.method;
      const issues = read === null ? [...built.action.issues, noStatus] : built.action.issues;
      const proposal = {
        ...built,
        id: `${built.id}:pick-${session.identity.revision}-${nextPick.current++}`,
        action: { ...built.action, ...(method ? { method } : {}), issues },
      };
      const items = openCase.history?.page?.items;
      // This pick replaces the last pick. A write that goes keeps its job.
      const last = lastPick.current;
      if (last !== null && !writing.current.has(last)) jobs.end(picks.current.get(last)?.job, "not-confirmed");
      picks.current.set(proposal.id, {
        ...(chat?.fromChat ? { fromChat: chat.fromChat } : {}),
        ...(method ? { method } : {}),
        job: via?.job ?? chat?.job,
        openId: openCase.openId,
        caseId: openCase.caseId,
        caseRecordId: record.caseRecordId,
        before: status,
        target,
        referred,
        laterQuote,
        readAt: openCase.sources.find((source) => source.id === CASE_RECORD_SOURCE_ID)?.readAt ?? null,
        recordIdsBefore: items ? items.map((row) => row.caseRecordId) : null,
      });
      lastPick.current = proposal.id;
      const caseId = openCase.caseId;
      const reply = via ? { text: (ready: boolean) => via.reply({ caseId, referred, ready }), method: via.method } : undefined;
      const number = loop.add({ proposal, sources: openCase.sources, ...(chat?.fromChat ? { fromChat: chat.fromChat } : {}) }, reply);
      const warnings = proposal.action.checks?.filter(({ state }) => state === "failed").length ?? 0;
      if (number !== undefined) chat?.shown?.(number, validateProposal(proposal, session.identity).length === 0, warnings);
      return proposal.id;
    },
    [openCaseNow, readOnly, session.identity, jobs, loop],
  );

  // The person cannot confirm the last pick when its case is no longer open, so its job ends.
  useEffect(() => {
    const id = lastPick.current;
    const item = id === null || writing.current.has(id) ? undefined : picks.current.get(id);
    if (item && !isReading && !isOpen(item.openId)) jobs.end(item.job, "not-confirmed");
  });

  const isStatusProposal = useCallback((id: string) => picks.current.has(id), []);

  // The input of the status warnings of a proposal, from the record that the pick read. Task 11 adds the counts of the
  // consequences block to it.
  const checkInput = useCallback(
    (id: string): StatusCheckInput | undefined => {
      const item = picks.current.get(id);
      if (!item) return undefined;
      return { caseRecordId: item.caseRecordId, status: item.before, referred: item.referred, target: item.target, environment };
    },
    [environment],
  );

  // Why the proposal cannot be confirmed now, or undefined when it can.
  const blockReason = useCallback(
    (id: string): string | undefined => {
      const item = picks.current.get(id);
      if (!item) return undefined;
      if (lastPick.current !== id) return STATUS_CHANGE_TEXT.replaced;
      if (!isOpen(item.openId)) return STATUS_CHANGE_TEXT.readAgain;
      return undefined;
    },
    [isOpen],
  );

  // The last status proposal while it can still be confirmed, or undefined. A typed yes then gets the reply that only
  // Confirm writes.
  const openProposal = useCallback((): string | undefined => {
    const id = lastPick.current;
    return id !== null && blockReason(id) === undefined ? id : undefined;
  }, [blockReason]);

  // The status of a proposal of this hook.
  const targetOf = useCallback((id: string): TargetStatus | undefined => picks.current.get(id)?.target, []);

  // The one step function of the proposal. The runner calls it after Confirm only.
  const stepRuns = useCallback(
    (id: string): StepFn[] | undefined => {
      const item = picks.current.get(id);
      if (!item) return undefined;
      const api = jobs.clientOf(item.job);
      // The mark comes before the step, because the run can wait for the release of the edit lock of the run before it.
      writing.current.add(id);
      const run = () =>
        statusStep({
          api,
          caseId: item.caseId,
          change: { target: item.target, before: item.before, caseRecordId: item.caseRecordId, recordIdsBefore: item.recordIdsBefore ?? [] },
          accessGroup: session.identity.accessGroup,
          laterQuote: item.laterQuote,
          referredBefore: item.referred,
          readAtBefore: item.readAt,
          historyBefore: item.recordIdsBefore !== null,
          onChanged: () => void changed.current.add(id),
          onDetail: (detail) => {
            detailsNow.current.set(id, detail);
            setDetails((current) => new Map(current).set(id, detail));
          },
        });
      return [{ operation: "case.set-status", run }];
    },
    [jobs, session],
  );

  // After the run: one conversation line, then a new read of the case, so the case view shows its status now.
  const afterRun = useCallback(
    (id: string, run: ConfirmRun) => {
      const item = picks.current.get(id);
      if (!item) return;
      const step = run.result.steps[0];
      const result = detailsNow.current.get(id)?.result;
      if (result?.kind === "done") loop.say("assist", STATUS_TEXT.replyDone(result.landed), id);
      else if (result?.kind === "held") loop.say("assist", STATUS_TEXT.replyHeld(result.landed, item.target), id);
      else if (step?.message) loop.say("assist", step.message.split("\n")[0], id);
      // The job ends after the read of the case.
      const { job } = item;
      if (changeMade(run.result.steps)) jobs.made(job);
      void readCaseAgain(item.caseId, job && jobs.clientOf(job))
        .then((openCase) => {
          // A later pick of the person stays, and a case that has the status needs no proposal.
          if (!changed.current.has(id) || lastPick.current !== id || !openCase || accessRecordOf(openCase).status === item.target) return;
          pickNow.current(item.target, { openCase, ...(item.fromChat ? { fromChat: item.fromChat } : {}), ...(item.method ? { method: item.method } : {}) });
        })
        .finally(() => {
          writing.current.delete(id);
          jobs.end(job, "failed");
        });
    },
    [jobs, loop, readCaseAgain],
  );

  return { pick, isStatusProposal, checkInput, blockReason, openProposal, targetOf, stepRuns, afterRun, details };
}
