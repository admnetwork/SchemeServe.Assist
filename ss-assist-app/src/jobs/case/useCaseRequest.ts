import { useCallback, useEffect, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import { StaleSessionError, type Session } from "../../client/session";
import { ACT_ROUTE } from "../../domain/act-stream";
import {
  checkCaseRequest,
  parseCaseRequest,
  type CaseRequest,
  type CaseRequestContext,
  type ListSchemeCasesRequest,
  type ProposeStatusRequest,
} from "../../domain/case/case-request";
import type { CaseRequestModelContext } from "../../domain/case/case-request-context";
import type { Method } from "../../domain/proposal";
import type { JobOutcome } from "../../domain/usage/event";
import type { JobContext } from "../../domain/usage/job-context";
import type { Say } from "../loop";
import type { Jobs } from "../usage/job";
import { CASE_REQUEST_TEXT, isTypedConfirm, listReply, modelReasonReply, refusedReply } from "./case-request-text";

// A request in words on cases. Spec: docs/specs/done/slice-4-case-status.md, "Requests in words". Plan Task 16.
// Act sends the request text and the curated context to the Worker. GLM 5.3 gives one CaseRequest in the same call,
// with the status of a status request (the E6 checkpoint, 2026-11-26). The browser parses it again, checks it against
// its own context, and runs it with code: it sets the find controls, runs a client search, opens a case, or builds the
// status proposal through the same pick as the picker. The reply comes from a fixed template for each kind.
// Nothing here confirms. A typed yes gets the reply that only Confirm writes, and no model call.
// The body holds only the task, the request text, and today, the open scheme id, and the open case id. It never holds
// an answer, a record list, a client name, or a search result. Nothing here writes to browser storage.

type CaseRequestReply = { request: CaseRequest | null; method: Extract<Method, { kind: "model" }> };

type Outcome = { kind: "reply"; reply: CaseRequestReply } | { kind: "failed"; reason: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Today's date in the browser's time zone, as YYYY-MM-DD. The relative dates of a list request come from it.
export function localToday(now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// The reply body of the case-request task, read strictly. The request must parse again in the browser.
// The UI shows no text of the reply issues.
function readReply(body: unknown): CaseRequestReply | undefined {
  if (!isObject(body)) return undefined;
  const { request, model, durationMs, issues } = body;
  if (typeof model !== "string" || model.trim() === "" || typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0) return undefined;
  if (!Array.isArray(issues)) return undefined;
  const method = { kind: "model" as const, model, task: "case-request", durationMs };
  if (request === null) return { request: null, method };
  const parsed = parseCaseRequest(request);
  return parsed.ok ? { request: parsed.request, method } : undefined;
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

// The reason in plain words for a status that is not 200. A 413 has three codes: too_large is the body size,
// too_large_for_model is the estimate of the prompt, and too-large is the model window.
async function failure(response: Response): Promise<string> {
  const code = await errorCode(response);
  if (response.status === 502) return code === "bad-reply" ? CASE_REQUEST_TEXT.badReply : CASE_REQUEST_TEXT.modelDown;
  if (response.status === 429) return CASE_REQUEST_TEXT.busy;
  if (response.status === 413) {
    return code === "too_large_for_model" || code === "too-large" ? CASE_REQUEST_TEXT.tooLargeForModel : CASE_REQUEST_TEXT.tooLarge;
  }
  return CASE_REQUEST_TEXT.failed;
}

// The body of the act call. Only these keys go out.
export function caseRequestBody(request: string, context: CaseRequestModelContext) {
  return { task: "case-request", request, context: { today: context.today, schemeId: context.schemeId, caseId: context.caseId } };
}

// One call to the act route. It carries the request and the curated context, and no token.
async function runAct(send: FetchLike, request: string, context: CaseRequestModelContext): Promise<Outcome> {
  let response: Response;
  try {
    response = await send(ACT_ROUTE, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(caseRequestBody(request, context)),
    });
  } catch {
    return { kind: "failed", reason: CASE_REQUEST_TEXT.unreachable };
  }
  if (response.status !== 200) return { kind: "failed", reason: await failure(response) };
  let body: unknown;
  try {
    body = JSON.parse(await response.text());
  } catch {
    return { kind: "failed", reason: CASE_REQUEST_TEXT.unreadableReply };
  }
  const reply = readReply(body);
  return reply ? { kind: "reply", reply } : { kind: "failed", reason: CASE_REQUEST_TEXT.unreadableReply };
}

// What the workspace does for each kind. Each handler sets the view and says its own reply with the method. Each handler
// also ends the usage job of the request, or keeps it open with a proposal (slice 14 Task 13).
export type CaseRequestHandlers = {
  list: (request: ListSchemeCasesRequest, reply: string, method: Method, job: JobContext) => void;
  search: (text: string, reply: string, method: Method, job: JobContext) => void;
  open: (caseId: number, method: Method, job: JobContext) => Promise<void>;
  propose: (request: ProposeStatusRequest, method: Method, job: JobContext) => Promise<void>;
};

type CaseRequestOptions = {
  session: Session;
  // The usage jobs of the case requests.
  jobs: Jobs;
  loop: { say: Say; setDraft: (draft: string) => void };
  // The context of the check, from the browser's own state at the time of the send.
  context: () => CaseRequestContext;
  // The id of the last status proposal of this session that can still be confirmed, or undefined.
  openProposal: () => string | undefined;
  // The view kind, the open scheme id, and the open case id, as one key. A reply that arrives after the key changed
  // is not run, because the person moved on while the model read the request.
  viewKey: () => string;
  handlers: CaseRequestHandlers;
};

export function useCaseRequest({ session, jobs, loop, context, openProposal, viewKey, handlers }: CaseRequestOptions) {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const mounted = useRef(false);
  const contextRef = useRef(context);
  contextRef.current = context;
  const proposalRef = useRef(openProposal);
  proposalRef.current = openProposal;
  const viewKeyRef = useRef(viewKey);
  viewKeyRef.current = viewKey;
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const { say, setDraft } = loop;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Run a checked request with code.
  const run = useCallback(async (request: CaseRequest, method: Method, job: JobContext) => {
    const run = handlersRef.current;
    switch (request.kind) {
      case "list-scheme-cases":
        return run.list(request, listReply(request), method, job);
      case "search-clients":
        return run.search(request.text, CASE_REQUEST_TEXT.search, method, job);
      case "open-case":
        return run.open(request.caseId, method, job);
      case "propose-status":
        return run.propose(request, method, job);
      case "none": {
        jobs.end(job, "not-confirmed");
        const reply = modelReasonReply(request.reason);
        return say("assist", reply.text, undefined, method, reply.quote ?? undefined);
      }
    }
  }, [jobs, say]);

  const send = useCallback(
    async (text: string) => {
      if (running.current || !text.trim()) return;
      running.current = true;
      setBusy(true);
      setDraft("");
      say("you", text);
      const finish = () => {
        running.current = false;
        if (mounted.current) setBusy(false);
      };

      // A typed yes never confirms. With a status proposal open, it gets the reply of C08 and calls no model.
      const proposalId = proposalRef.current();
      if (proposalId !== undefined && isTypedConfirm(text)) {
        say("assist", CASE_REQUEST_TEXT.typedYes, proposalId);
        return finish();
      }

      const job = jobs.open();
      // The request ends here, with no work for a handler.
      const done = (outcome: JobOutcome = "not-confirmed") => {
        jobs.end(job, outcome);
        finish();
      };

      const identity = session.identity;
      const sameSession = () => mounted.current && session.current() === identity;
      const checkContext = contextRef.current();
      const keyAtSend = viewKeyRef.current();
      const modelContext: CaseRequestModelContext = { today: localToday(), schemeId: checkContext.schemeId, caseId: checkContext.caseId };
      let outcome: Outcome;
      try {
        outcome = await runAct(jobs.send(job), text, modelContext);
      } catch {
        outcome = { kind: "failed", reason: CASE_REQUEST_TEXT.unexpected };
      }
      if (!sameSession()) return done();
      if (outcome.kind === "failed") {
        say("assist", outcome.reason);
        return done("failed");
      }
      if (viewKeyRef.current() !== keyAtSend) {
        say("assist", CASE_REQUEST_TEXT.viewChanged);
        return done();
      }
      const { request, method } = outcome.reply;
      if (request === null) {
        say("assist", CASE_REQUEST_TEXT.noRequest, undefined, method);
        return done();
      }
      // The check uses the context that the model saw. A status request with no case id is for the case that was open
      // at the send, so the proposal never goes to a case that the person opened during the call.
      const checked = checkCaseRequest(request, checkContext);
      if (!checked.ok) {
        say("assist", refusedReply(checked.request.reason), undefined, method);
        return done();
      }
      const ready =
        checked.request.kind === "propose-status" && checked.request.caseId === undefined && checkContext.caseId !== null
          ? { ...checked.request, caseId: checkContext.caseId }
          : checked.request;
      try {
        // The composer stays busy while an open reads the case.
        await run(ready, method, job);
      } catch (error) {
        jobs.end(job, "failed");
        if (!(error instanceof StaleSessionError) && sameSession()) say("assist", CASE_REQUEST_TEXT.unexpected);
      }
      finish();
    },
    [session, jobs, say, setDraft, run],
  );

  return { busy, send };
}
