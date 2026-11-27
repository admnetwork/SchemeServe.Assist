import { useCallback, useMemo, useRef, useState } from "react";
import { createApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import type { StatusCheckInput } from "../../domain/checks/case/types";
import { buildStatusProposal } from "../../domain/case/status-proposal";
import type { TargetStatus } from "../../domain/case/statuses";
import type { Method } from "../../domain/proposal";
import { isReferred, recordText } from "../../domain/rule-test/case";
import type { ConfirmRun, StepFn } from "../useConfirm";
import type { Loop } from "../useLoop";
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
  replaced: "A later pick replaced this proposal. Pick the status again in the case view.",
  readAgain: "Assist read the case again after this proposal. Pick the status again in the case view.",
} as const;

// A pick from a request in words (Task 16). openCase is the case that the request opened or found open, because the
// render state may not hold it yet. The method is the model that read the request. The reply is the line
// of the proposal in the conversation. It gets the facts of the pick, never model text.
export type RequestPick = {
  openCase: OpenCase;
  method: Method;
  reply: (facts: { caseId: number; referred: boolean; ready: boolean }) => string;
};

// What a pick knows about the case. Ids and the record's status only, in memory.
type StatusPick = {
  openId: string;
  caseId: number;
  caseRecordId: number;
  before: string;
  target: TargetStatus;
  referred: boolean;
  // The time of the read of the record, from its Source. Null when it is not known.
  readAt: string | null;
  // Null when Assist did not read the history before the change.
  recordIdsBefore: number[] | null;
};

type StatusChangeOptions = {
  session: Session;
  fetch: FetchLike;
  loop: Pick<Loop, "add" | "say">;
  openCase: OpenCase | undefined;
  // True while the open with this id is the open case.
  isOpen: (openId: string) => boolean;
  // Reads the open case again after a run.
  readCaseAgain: (caseId: number) => void;
};

export function useStatusChange({ session, fetch, loop, openCase: openCaseNow, isOpen, readCaseAgain }: StatusChangeOptions) {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  const picks = useRef(new Map<string, StatusPick>());
  const lastPick = useRef<string | null>(null);
  const nextPick = useRef(1);
  // What each run read, by proposal id, for the result view. In memory only.
  const [details, setDetails] = useState<ReadonlyMap<string, StatusRunDetail>>(() => new Map());
  // The same details for afterRun, which runs before the next render.
  const detailsNow = useRef(new Map<string, StatusRunDetail>());
  const { environment, readOnly } = session.identity;

  // Build the proposal for one target and add it to the session. It sends no call. It gives the proposal id, or
  // undefined when it builds no proposal.
  const pick = useCallback(
    (target: TargetStatus, via?: RequestPick): string | undefined => {
      const openCase = via?.openCase ?? openCaseNow;
      if (!openCase || readOnly || environment === "live") return undefined;
      const { record } = openCase;
      const read = recordText(record, "Status");
      const status = read ?? "";
      const referred = isReferred(record);
      const built = buildStatusProposal(
        { caseId: openCase.caseId, caseRecordId: record.caseRecordId, status, referred },
        target,
        session.identity,
      );
      // Without the status text, the read-back has nothing to compare with. So the proposal blocks Confirm.
      const noStatus = { id: "case-status:no-status", title: STATUS_CHANGE_TEXT.noStatus, reason: STATUS_CHANGE_TEXT.noStatusReason, blocking: true };
      const issues = read === null ? [...built.action.issues, noStatus] : built.action.issues;
      const proposal = {
        ...built,
        id: `${built.id}:pick-${session.identity.revision}-${nextPick.current++}`,
        action: via ? { ...built.action, method: via.method, issues } : { ...built.action, issues },
      };
      const items = openCase.history?.page?.items;
      picks.current.set(proposal.id, {
        openId: openCase.openId,
        caseId: openCase.caseId,
        caseRecordId: record.caseRecordId,
        before: status,
        target,
        referred,
        readAt: openCase.sources.find((source) => source.id === CASE_RECORD_SOURCE_ID)?.readAt ?? null,
        recordIdsBefore: items ? items.map((row) => row.caseRecordId) : null,
      });
      lastPick.current = proposal.id;
      const caseId = openCase.caseId;
      const reply = via ? { text: (ready: boolean) => via.reply({ caseId, referred, ready }), method: via.method } : undefined;
      loop.add({ proposal, sources: openCase.sources }, reply);
      return proposal.id;
    },
    [openCaseNow, readOnly, environment, session.identity, loop],
  );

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

  // The one step function of the proposal. The runner calls it after Confirm only.
  const stepRuns = useCallback(
    (id: string): StepFn[] | undefined => {
      const item = picks.current.get(id);
      if (!item) return undefined;
      const run = () =>
        statusStep({
          api,
          caseId: item.caseId,
          change: { target: item.target, before: item.before, caseRecordId: item.caseRecordId, recordIdsBefore: item.recordIdsBefore ?? [] },
          referredBefore: item.referred,
          readAtBefore: item.readAt,
          historyBefore: item.recordIdsBefore !== null,
          onDetail: (detail) => {
            detailsNow.current.set(id, detail);
            setDetails((current) => new Map(current).set(id, detail));
          },
        });
      return [{ operation: "case.set-status", run }];
    },
    [api],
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
      readCaseAgain(item.caseId);
    },
    [loop, readCaseAgain],
  );

  return { pick, isStatusProposal, checkInput, blockReason, openProposal, stepRuns, afterRun, details };
}
