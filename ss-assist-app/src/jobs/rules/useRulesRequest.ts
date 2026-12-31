import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { getRules } from "../../client/rules";
import { StaleSessionError, type Session } from "../../client/session";
import type { RulesActionRequest } from "../../domain/chat/tool";
import type { RulesViewState } from "../../domain/rules/filter";
import { parseRules } from "../../domain/rules/parse";
import type { RulesRequestContext } from "../../domain/rules/request-context";
import { applyFilter, checkViewRequest, parseViewRequest, type TestRequest, type ViewRequest } from "../../domain/rules/view-request";
import type { JobOutcome } from "../../domain/usage/event";
import type { JobContext } from "../../domain/usage/job-context";
import { failureReason } from "../text";
import { useJobs } from "../usage/useJobs";
import { ACT_ROUTE } from "../../domain/act-stream";
import {
  filterReply,
  insurerChangeComparison,
  insurerComparison,
  notUnderstoodReply,
  openRuleReply,
  REQUEST_TEXT,
  schemeComparison,
  searchReply,
  testReplyStart,
  warningsReply,
  type RulesComparison,
} from "./request-text";
import { rulesRequestContext, viewRequestContext } from "./rules-request";
import type { RulesAction } from "./rules-action";
import { shownRuleCount } from "./rules-list";
import type { RulesData } from "./useRules";

// A request in words on the rules view. Spec: docs/specs/done/slice-3-rules-view.md, "Requests in words".
// Act sends the request and the curated context to the Worker, which returns one ViewRequest. The browser parses it
// again, checks it against the context, and runs it with code. The model never gives a rule, a count, or a value.
// The reply in the conversation comes from a fixed template for each kind (request-text.ts).
// Nothing here writes to browser storage. The other scheme's rules of a comparison stay in React state only.

type RulesRequestReply = { request: ViewRequest | null };

type Outcome = { kind: "reply"; reply: RulesRequestReply } | { kind: "failed"; reason: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The reply body of the rules-request task, read strictly. The request must parse again in the browser.
// The UI shows no text of the reply issues.
function readReply(body: unknown): RulesRequestReply | undefined {
  if (!isObject(body)) return undefined;
  const { request, model, durationMs, issues } = body;
  if (typeof model !== "string" || typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0) return undefined;
  if (!Array.isArray(issues)) return undefined;
  if (request === null) return { request: null };
  const parsed = parseViewRequest(request);
  return parsed.ok ? { request: parsed.request } : undefined;
}

// The error code of a Worker error body { error, message }. The message is never shown.
async function errorCode(response: Response): Promise<string | undefined> {
  try {
    const body: unknown = await response.json();
    return isObject(body) && typeof body.error === "string" ? body.error : undefined;
  } catch {
    return undefined;
  }
}

// The reason in plain words for a status that is not 200. The same codes as the scheme-edit task.
async function failure(response: Response): Promise<string> {
  const code = await errorCode(response);
  if (response.status === 502) return code === "bad-reply" ? REQUEST_TEXT.badReply : REQUEST_TEXT.modelDown;
  if (response.status === 429) return REQUEST_TEXT.busy;
  if (response.status === 413) return code === "too_large_for_model" ? REQUEST_TEXT.tooLargeForModel : REQUEST_TEXT.tooLarge;
  return REQUEST_TEXT.failed;
}

// One call to the act route. It carries the request and the curated context, and no token.
async function runAct(send: FetchLike, request: string, context: RulesRequestContext): Promise<Outcome> {
  let response: Response;
  try {
    response = await send(ACT_ROUTE, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ task: "rules-request", request, context }),
    });
  } catch {
    return { kind: "failed", reason: REQUEST_TEXT.unreachable };
  }
  if (response.status !== 200) return { kind: "failed", reason: await failure(response) };
  let body: unknown;
  try {
    body = JSON.parse(await response.text());
  } catch {
    return { kind: "failed", reason: REQUEST_TEXT.unreadableReply };
  }
  const reply = readReply(body);
  return reply ? { kind: "reply", reply } : { kind: "failed", reason: REQUEST_TEXT.unreadableReply };
}

// What apply did. view is there for a search and a filter. dropped: the rules view went away. ended: the session is over.
export type Applied =
  | { kind: "applied"; reply: string; view?: { state: RulesViewState; count: number }; comparison?: RulesComparison }
  | { kind: "failed"; reply: string }
  | { kind: "dropped" }
  | { kind: "ended" };

// Distributes Omit over each member of the action union.
type ActionInput = RulesAction extends infer A ? (A extends RulesAction ? Omit<A, "seq"> : never) : never;

type RulesRequestOptions = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  loop: { say: (speaker: "you" | "assist", text: string) => void; setDraft: (draft: string) => void };
  // The rules of the rules view that shows now, or undefined when the rules view does not show.
  data: RulesData | undefined;
  // Fills the test inputs, reads the case with the client of the usage job, then runs the test. LoopWorkspace owns the
  // rule test. It gives true when a read failed.
  onTest: (request: TestRequest, client: ApiClient) => Promise<boolean>;
};

export function useRulesRequest({ session, fetch, onSessionEnded, loop, data, onTest }: RulesRequestOptions) {
  const [busy, setBusy] = useState(false);
  // The view action that waits for RulesColumn. React state only.
  const [action, setAction] = useState<RulesAction | undefined>(undefined);
  const running = useRef(false);
  const mounted = useRef(false);
  const nextSeq = useRef(1);
  // One usage job for each request in words (slice 14 Task 13). A request writes nothing, so its job ends after its last
  // read.
  const jobs = useJobs("rules", session, fetch);
  // The open id of the rules view that shows now. A reply checks it, because it arrives after a later render.
  const shownOpenId = useRef<string | undefined>(data?.scheme.openId);
  shownOpenId.current = data?.scheme.openId;
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;
  const testRef = useRef(onTest);
  testRef.current = onTest;
  const { say, setDraft } = loop;

  // Ends the wait for a view action that RulesColumn did not apply. The rules view can go away first.
  const leaveView = useRef<() => void>(() => undefined);
  const isShown = data !== undefined;
  useEffect(() => {
    if (!isShown) leaveView.current();
  }, [isShown]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      leaveView.current();
    };
  }, []);

  const dispatch = useCallback((input: ActionInput) => {
    setAction({ ...input, seq: nextSeq.current++ } as RulesAction);
  }, []);

  // The Test on a case tab, from the "Test the rules on this case" control of the case view (artboard C03).
  const showTest = useCallback(() => dispatch({ kind: "test" }), [dispatch]);

  // RulesColumn applied the action.
  const actionDone = useCallback((seq: number) => {
    setAction((current) => (current?.seq === seq ? undefined : current));
  }, []);

  // Read the rules of the other scheme with GET, then compare. A failed read gives a fixed text and shows nothing.
  const compareSchemes = useCallback(
    async (api: ApiClient, used: RulesData, otherSchemeId: number, current: () => boolean): Promise<RulesComparison | string | "dropped" | "ended"> => {
      const read = await getRules(api, otherSchemeId);
      if (!read.ok && (read.kind === "session-ended" || read.kind === "signed-out")) return "ended";
      if (!current()) return "dropped";
      const base = `Assist could not read the rules of scheme ${otherSchemeId}, so it shows no comparison.`;
      if (!read.ok) return failureReason(base, read.kind, read.status);
      if (!Array.isArray(read.data)) return `${base} SchemeServe sent the rules in a form that Assist does not expect.`;
      const parsed = parseRules(read.data);
      return schemeComparison(used.scheme.name, used.rules, otherSchemeId, parsed.rules, parsed.problems.length, used.questionTexts);
    },
    [],
  );

  // Apply a checked request with code, and give what the view shows then. A request in words says the reply. A tool of the
  // chat gives the outcome to the model. current is true while the rules view of used shows.
  const apply = useCallback(
    async (used: RulesData, request: RulesActionRequest, current: () => boolean, client: () => ApiClient, keepFocus = false): Promise<Applied> => {
      const show = (change: (state: RulesViewState) => RulesViewState, reply: (count: number) => string) =>
        new Promise<Applied>((resolve) => {
          leaveView.current();
          leaveView.current = () => resolve({ kind: "dropped" });
          const done = (state: RulesViewState) => {
            const count = shownRuleCount(used, state);
            resolve({ kind: "applied", reply: reply(count), view: { state, count } });
          };
          dispatch({ kind: "view", apply: change, done });
        });
      const compared = (comparison: RulesComparison): Applied => {
        dispatch({ kind: "comparison", comparison });
        return { kind: "applied", reply: comparison.reply, comparison };
      };
      switch (request.kind) {
        case "search":
          return show((state) => ({ ...state, text: request.text }), (count) => searchReply(request.text, count));
        case "filter":
          return show((state) => applyFilter(state, request), (count) => filterReply(request, count, used.insurerNames));
        case "open-rule":
          dispatch({ kind: "open-rule", ruleId: request.ruleId, keepFocus });
          return { kind: "applied", reply: openRuleReply(request.ruleId) };
        case "compare-insurers":
          return compared(insurerComparison(used.rules, request.left, request.right, used.insurerNames, used.questionTexts));
        case "insurer-change":
          // The request has the fields of an InsurerChange. insurerChange reads only mode, from, and to.
          return compared(insurerChangeComparison(used.rules, request, used.insurerNames, used.questionTexts));
        case "compare-schemes": {
          const result = await compareSchemes(client(), used, request.otherSchemeId, current);
          if (result === "ended" || result === "dropped") return { kind: result };
          if (!mounted.current || !current()) return { kind: "dropped" };
          return typeof result === "string" ? { kind: "failed", reply: result } : compared(result);
        }
        case "open-warnings":
          dispatch(request.checkId === undefined ? { kind: "warnings" } : { kind: "warnings", checkId: request.checkId });
          return { kind: "applied", reply: warningsReply(request.checkId) };
      }
    },
    [dispatch, compareSchemes],
  );

  // Run a checked request in words, and say its reply. A kind with a read ends the job.
  const run = useCallback(
    async (used: RulesData, request: ViewRequest, current: () => boolean, sameSession: () => boolean, job: JobContext) => {
      if (request.kind === "not-understood") return say("assist", notUnderstoodReply(request.reason, "model"));
      if (request.kind === "test") {
        dispatch({ kind: "test" });
        say("assist", testReplyStart(request));
        // The composer does not wait for the case.
        void testRef.current(request, jobs.clientOf(job)).then(
          (failed) => jobs.end(job, failed ? "failed" : "not-confirmed"),
          () => jobs.end(job, "failed"),
        );
        return;
      }
      const applied = await apply(used, request, current, () => jobs.clientOf(job));
      if (request.kind === "compare-schemes") jobs.end(job, applied.kind === "failed" ? "failed" : "not-confirmed");
      if (applied.kind === "ended") return endedRef.current();
      if (!mounted.current) return;
      // The view or the open changed during a read. A change of session says nothing.
      if (applied.kind === "dropped") return request.kind === "compare-schemes" && sameSession() ? say("assist", REQUEST_TEXT.otherOpen) : undefined;
      say("assist", applied.reply);
    },
    [dispatch, jobs, say, apply],
  );

  const send = useCallback(
    async (text: string) => {
      if (running.current || !data || !text.trim()) return;
      running.current = true;
      setBusy(true);
      setDraft("");
      say("you", text);
      const used = data;
      const openId = used.scheme.openId;
      const identity = session.identity;
      const sameSession = () => mounted.current && session.current() === identity;
      // The rules view of this request still shows, for the same open of the scheme.
      const current = () => sameSession() && shownOpenId.current === openId;
      const job = jobs.open();
      const done = (outcome: JobOutcome = "not-confirmed") => {
        jobs.end(job, outcome);
        running.current = false;
        if (mounted.current) setBusy(false);
      };

      // The curated context: the scheme id, the insurers, the record types and statuses in use, and the form names.
      const context = rulesRequestContext(used);
      let outcome: Outcome;
      try {
        outcome = await runAct(jobs.send(job), text, context);
      } catch {
        outcome = { kind: "failed", reason: REQUEST_TEXT.unexpected };
      }
      if (!sameSession()) return done();
      if (!current()) {
        say("assist", REQUEST_TEXT.otherOpen);
        return done();
      }
      if (outcome.kind === "failed") {
        say("assist", outcome.reason);
        return done("failed");
      }
      const { request } = outcome.reply;
      if (request === null) {
        say("assist", REQUEST_TEXT.noRequest);
        return done();
      }
      const checked = checkViewRequest(request, viewRequestContext(used, context, text));
      if (!checked.ok) {
        say("assist", notUnderstoodReply(checked.request.reason, "check"));
        return done();
      }
      try {
        // The composer stays busy while a comparison reads the rules of the other scheme.
        await run(used, checked.request, current, sameSession, job);
      } catch (error) {
        if (!(error instanceof StaleSessionError) && current()) say("assist", REQUEST_TEXT.unexpected);
        return done("failed");
      }
      // A test request ends its job after the read of the case.
      if (checked.request.kind !== "test") return done();
      running.current = false;
      if (mounted.current) setBusy(false);
    },
    [data, session, jobs, say, setDraft, run],
  );

  return { busy, progress: jobs.progress, send, apply, action, actionDone, showTest };
}
