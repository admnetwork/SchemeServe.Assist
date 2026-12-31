import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { Fact } from "../../domain/ingest/facts";
import type { Jobs } from "../usage/job";
import type { FetchLike } from "../../client/auth";
import { listKey, wantsList, type Decision } from "../../domain/ingest/resolve";
import { plainText } from "../plain-text";
import type { ListState } from "./decision-view";
import type { JobContext } from "../../domain/usage/job-context";
import { needsCleanCopy } from "./clean-rule";
import { runLists, type ListAnswer } from "./list-run";
import type { DataChoice } from "../data-choice";
import { clefBody, runClef } from "./mapping-run";
import { type ReviewSource, type IngestState, fold } from "./submission-state";

// The model calls after the review opened: Clef for a new decision, and the full list of a long list. Each reply joins the
// run of the review. The caller owns the refs, so that a reset of the submission clears them at once.

type LateCalls = {
  reviewSource: ReviewSource | null;
  decisions: readonly Decision[];
  facts: ReadonlyMap<string, Fact>;
  labels: ReadonlyMap<string, ReadonlyMap<string, string>>;
  // The data choice of the last render, and of this moment.
  data: DataChoice | undefined;
  dataNowRef: MutableRefObject<(() => DataChoice | undefined) | undefined>;
  token: MutableRefObject<number>;
  abort: MutableRefObject<AbortController | null>;
  job: MutableRefObject<JobContext | null>;
  jobs: Jobs;
  modelSend: (own: JobContext | null, isClean: boolean, byChat?: boolean) => FetchLike;
  isCurrent: (own: number) => boolean;
  endedRef: MutableRefObject<() => void>;
  askedLate: MutableRefObject<Set<string>>;
  askedLists: MutableRefObject<Set<string>>;
  setState: Dispatch<SetStateAction<IngestState>>;
  setLists: Dispatch<SetStateAction<ReadonlyMap<string, ListState>>>;
};

export function useLateCalls({ reviewSource, decisions, facts, labels, data, dataNowRef, token, abort, job, jobs, modelSend, isCurrent, endedRef, askedLate, askedLists, setState, setLists }: LateCalls) {
  // A misfit or a gate that appears after the review opened, for example after an answer brings a question into play,
  // gets one Clef call. A key that has a proposal, a failed call, or an earlier call gets none.
  // With a clean copy, the call has the facts of the copy. A fact with another value than in the copy gets none (slice 13 Task 44).
  useEffect(() => {
    const run = reviewSource?.run;
    const controller = abort.current;
    if (reviewSource === null || run === undefined || controller === null) return;
    const { clean } = reviewSource;
    if (clean === undefined && dataNowRef.current !== undefined && needsCleanCopy(data)) return;
    const own = token.current;
    const sentFacts = clean === undefined ? facts : new Map((run.units?.facts ?? []).map((fact) => [fact.id, fact]));
    const asks = decisions.flatMap((decision) => {
      const { key } = decision;
      if (clean !== undefined && decision.factIds.some((id) => clean.changed.has(id))) return [];
      if (decision.closed !== null || decision.refused !== undefined || reviewSource.clef.has(key) || run.clefFailed.has(key) || askedLate.current.has(key)) return [];
      const body = clefBody(decision, sentFacts);
      return body === null ? [] : [{ decision, body }];
    });
    if (asks.length === 0) return;
    for (const ask of asks) askedLate.current.add(ask.decision.key);
    void runClef({ send: modelSend(job.current, clean !== undefined), signal: controller.signal, current: () => isCurrent(own), asks }).then((result) => {
      if (!isCurrent(own)) return;
      setState((current) => {
        if (current.kind !== "ready" || current.review === null || current.review.run === undefined) return current;
        const { review } = current;
        const earlier = review.run!;
        return {
          ...current,
          review: {
            ...review,
            clef: new Map([...review.clef, ...result.clef]),
            run: { ...earlier, clefFailed: new Set([...earlier.clefFailed, ...result.failed]), calls: [...earlier.calls, ...result.calls] },
          },
        };
      });
    });
  }, [decisions, reviewSource, facts, data, modelSend, isCurrent]);

  // A value that matches no option of a long list goes to the model with the full list, only with "Use real data" (slice 13 Task
  // 49). With "Hide personal data", with no choice, and in a page with no chat, no row goes out. The review does not wait for it.
  useEffect(() => {
    const run = reviewSource?.run;
    const controller = abort.current;
    if (run === undefined || controller === null || reviewSource?.clean !== undefined || data !== "real") return;
    const isReal = () => dataNowRef.current?.() === "real";
    if (!isReal()) return;
    const asks = decisions.flatMap((decision) => {
      if (decision.refused !== undefined || !wantsList(decision) || decision.control.kind !== "options" || askedLists.current.has(listKey(decision))) return [];
      return [{ key: listKey(decision), question: plainText(decision.text) || null, value: decision.value, options: decision.control.options, labels: decision.formName === null ? undefined : labels.get(fold(decision.formName)) }];
    });
    if (asks.length === 0) return;
    const own = token.current;
    const keys = asks.map(({ key }) => key);
    for (const key of keys) askedLists.current.add(key);
    setLists((current) => new Map([...current, ...keys.map((key) => [key, { kind: "asking" }] as const)]));
    const send = jobs.send(job.current);
    let isBlocked = false;
    const sendReal: FetchLike = async (...request) => {
      isBlocked ||= !isReal();
      if (!isReal()) throw new Error("The rows of a lookup need the choice of real data.");
      return send(...request);
    };
    void runLists({ send: sendReal, signal: controller.signal, current: () => isCurrent(own), asks, onSessionEnded: () => endedRef.current() }).then(({ answers, calls }) => {
      if (!isCurrent(own)) return;
      // A choice that changed during the calls stopped some of them. A value with no whole answer then gets a new try, at once or
      // when the choice comes back.
      const isOpen = (answer: ListAnswer | undefined) => answer === undefined || answer.kind === "failed" || (answer.kind !== "suggested" && answer.missed > 0);
      const open = isBlocked ? keys.filter((key) => isOpen(answers.get(key))) : [];
      for (const key of open) askedLists.current.delete(key);
      setLists((current) => {
        const next = new Map(current);
        for (const key of keys) {
          const answer = answers.get(key);
          if (answer === undefined || open.includes(key)) next.delete(key);
          else next.set(key, answer);
        }
        return next;
      });
      if (calls.length === 0) return;
      setState((current) => {
        if (current.kind !== "ready" || current.review?.run === undefined) return current;
        const earlier = current.review.run.calls;
        const before = earlier.filter((call) => call.kind === "list").length;
        const added = calls.map((call) => (call.kind === "list" ? { ...call, number: before + call.number } : call));
        return { ...current, review: { ...current.review, run: { ...current.review.run, calls: [...earlier, ...added] } } };
      });
    });
  }, [decisions, reviewSource, data, labels, jobs, isCurrent]);
}
