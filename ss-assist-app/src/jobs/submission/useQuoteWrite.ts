import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getAgent, listAgents, type AgentRow } from "../../client/agents";
import { createApiClient, type ApiFailureKind, type ApiResult } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { getClientRow } from "../../client/clients";
import { getScheme } from "../../client/schemes";
import { StaleSessionError, type Session } from "../../client/session";
import type { ClientRow } from "../../domain/case/clients";
import type { Proposal, StepState } from "../../domain/proposal";
import { localDate, type QuoteAnswer } from "../../domain/quote/quote-answers";
import { proposedClient, type ProposedClientResult } from "../../domain/quote/proposed-client";
import {
  adjustmentRequestOf,
  buildAdjustmentProposal,
  buildQuoteProposal,
  buildRenewalProposal,
  draftAnswersSent,
  quoteRequestOf,
  renewalRequestOf,
  type AdjustmentInput,
  type NewBusinessInput,
  type RenewalInput,
} from "../../domain/quote/quote-proposal";
import { useClientSearch, type ClientSearchResult } from "../case/useClientSearch";
import { failureReason } from "../text";
import type { ConfirmProgress, StepFn, useConfirm } from "../useConfirm";
import { attachStep, submissionFile } from "./attach-step";
import { QUOTE_STEP_TEXT, quoteStep, type QuoteRunDetail, type QuoteWriteRequest } from "./quote-step";
import type { Ingest } from "./useIngest";
import { validateProposal } from "../../domain/validate-proposal";
import { quoteConfirmOffReason } from "../off";
import { answerNotes } from "./answer-notes";
import { amountText, periodOf, QUOTE_PROPOSAL_VIEW_TEXT, type ProposalFacts } from "./quote-words";

// The new business proposal of a submission (slice 5 Task 14, artboards S06, S08, S09). Spec A2 and A3.
// With the check Valid, code builds the proposal from the body of that check, the draft, and the picks. A change of an
// answer gives a new body, so the check is no longer Valid for it, and no proposal shows until the check is Valid again.
// Only the Confirm button runs the step. After Confirm the proposal is fixed: the result shows, and a second quote needs
// a new submission. The client and agent picks, the names, and the answers stay in React state only.
// Step 2 attaches the submission to the new case record (slice 5 Task 15). It is included, and visible to agents and
// clients, by default. The person can leave it out, and that does not change step 1. It takes the record id from the
// result of step 1, and runs when step 1 is "done" or "held", because a held quote has a record (Nic, 2026-11-27).
// Slice 5 Task 16: for an adjustment, step 1 makes the adjustment of the open case with only the answers that change,
// and the effective date. The date control starts at the date of a fact, when there is one. The person can change it
// until Confirm. There is no client or agent pick: Core keeps those of the case (CaseRecordCreationService.cs:394-396).
// Step 2 attaches the submission to the new record of the adjustment, as design/README.md says for artboard S10.
// Slice 5 Task 17: for a renewal, step 1 makes the renewal of the open case with only the answers that change, and no
// date. Core starts the renewal on the renewal date of the case (CaseRecordCreationService.cs:421). There is no pick.
// Step 2 attaches the submission to the new record of the renewal.
// Slice 5 Task 20: with no client picked, the client row shows the client that the platform creates from the answers
// (proposed-client.ts). When the proposal shows, Assist searches the clients once for each proposed name, and shows the
// matches with a Pick button. It never picks a client. A name of TEMP, or of spaces only, blocks Confirm with no pick.
// After the quote, the step reads the new client and names each field that the platform made differently.
// Slice 5 Task 23: a new business quote request can name ClientId and AgentId. Assist reads each one once, when the body
// is read, and picks it. The proposal waits for the reads. The person can leave out a read that does not end. A 404 or
// another failure gives a note, and no pick, so no id goes in the body. Core gives 404 also for an id that the user may
// not see (CrudController.cs:54-59). The person can change or clear each pick. A pick or a clear removes the note of the
// row. The reset for a new submission runs before the reads.
// Slice 5 Task 24: the result of a new business quote request shows Run again. It keeps the submission object, so the reset and the
// reads above do not run again, and the picks stay. It frees the proposal, and useIngest reads :initialise again and
// runs the check. The new proposal needs a new Confirm. One line keeps the previous run, in React state only. A new
// submission clears it.
// Slice 13 Task 47: a form with no submission has step 1 only. There is no file, so there is no attach step.

export const QUOTE_WRITE_TEXT = {
  agentsFailed: "Assist could not read the agents.",
  unexpected: "Assist stopped because of an unexpected error.",
  more: "More agents match. Type more of the name.",
  reply: (state: string, line: string) => `${state}. ${line}`,
  // The fixed line that the reply adds when step 2, the attach, is not done.
  attachFailed: "The attach failed, so no file is on the case.",
  attachUnknown: "The attach has an unknown outcome. Check the documents of the case.",
  attachNotRun: "The attach did not run, so no file is on the case.",
  // The reads of the ClientId and the AgentId of a quote request (slice 5 Task 23).
  prefillReading: (what: PrefillWhat, id: number) => `Assist reads ${what} ${id} of the quote request.`,
  prefillNotFound: (what: PrefillWhat, id: number, environment: string) =>
    `${what === "client" ? "Client" : "Agent"} ${id} does not exist on ${environment}, or you cannot see it. Assist left it out.`,
  prefillFailed: (what: PrefillWhat, id: number) => `Assist could not read ${what} ${id}, so Assist left it out.`,
  leaveOut: "Leave out",
  prefillLeaveOut: (what: PrefillWhat, id: number) => `Leave out ${what} ${id}`,
  // The line of the previous run of a quote request (slice 5 Task 24).
  previousRun: (caseRecordId: number, premium: number, currency: string) => `Previous run: record ${caseRecordId}, total premium ${amountText(premium)} ${currency}`,
  previousHeld: (caseRecordId: number, held: string) => `Previous run: record ${caseRecordId}. ${held}`,
  previousFailed: "Previous run: failed, with no record.",
  previousUnknown: "Previous run: outcome unknown. SchemeServe may have made the quote.",
} as const;

// The line of the previous run. A referred or declined record shows no premium, as the result does.
export function previousRunText(state: StepState, detail: QuoteRunDetail | undefined): string {
  const result = detail?.result;
  if (result === undefined || (result.kind !== "done" && result.kind !== "held")) {
    return state === "failed" || state === "not run" ? QUOTE_WRITE_TEXT.previousFailed : QUOTE_WRITE_TEXT.previousUnknown;
  }
  const { caseRecordId, referred, recordStatus, totalPremium, currency } = result.record;
  if (referred) return QUOTE_WRITE_TEXT.previousHeld(caseRecordId, QUOTE_STEP_TEXT.referred);
  if (recordStatus === "Declined") return QUOTE_WRITE_TEXT.previousHeld(caseRecordId, QUOTE_STEP_TEXT.declined);
  return QUOTE_WRITE_TEXT.previousRun(caseRecordId, totalPremium, currency);
}

export type PrefillWhat = "client" | "agent";

function noteView(what: PrefillWhat, prefill: Prefill, leaveOut: () => void): PickNoteView | null {
  if (prefill.note === null) return null;
  if (!prefill.reading) return { text: prefill.note };
  return { text: prefill.note, leaveOut: { label: QUOTE_WRITE_TEXT.prefillLeaveOut(what, prefill.id), run: leaveOut } };
}

// The read of the ClientId or the AgentId of a quote request. note is the text that the pick row shows, or null.
export type Prefill = { reading: boolean; id: number; note: string | null };

const NO_PREFILL: Prefill = { reading: false, id: 0, note: null };

// The note that the pick row shows. With a read open, leaveOut stops the use of that read.
export type PickNoteView = { text: string; leaveOut?: { label: string; run: () => void } };

// The note of a failed read. A 404 says that the id does not exist on the environment.
function prefillFailure(what: PrefillWhat, id: number, environment: string, result: { kind: ApiFailureKind | "unexpected"; status?: number }): string {
  if (result.kind === "http" && result.status === 404) return QUOTE_WRITE_TEXT.prefillNotFound(what, id, environment);
  const base = QUOTE_WRITE_TEXT.prefillFailed(what, id);
  if (result.kind === "unexpected") return `${base} ${QUOTE_WRITE_TEXT.unexpected}`;
  return failureReason(base, result.kind, result.status);
}

export type AgentSearch =
  | { kind: "none" }
  | { kind: "reading" }
  | { kind: "failed"; text: string }
  | { kind: "listed"; agents: AgentRow[]; more: boolean };

// The input of the proposal: new business, or an adjustment or a renewal of the open case.
export type WriteInput =
  | { kind: "quote"; input: NewBusinessInput }
  | { kind: "adjustment"; input: AdjustmentInput }
  | { kind: "renewal"; input: RenewalInput };

// What the proposal makes: a new business quote, an adjustment, or a renewal.
export type WritePurpose = "new-business" | "adjustment" | "renewal";

function purposeOf(kind: WriteInput["kind"]): WritePurpose {
  return kind === "quote" ? "new-business" : kind;
}

function build(input: WriteInput, session: Session["identity"]) {
  switch (input.kind) {
    case "adjustment":
      return buildAdjustmentProposal(input.input, session);
    case "renewal":
      return buildRenewalProposal(input.input, session);
    case "quote":
      return buildQuoteProposal(input.input, session);
  }
}

// The person and the time of Confirm. by is absent when the page did not read the name of the user.
export type SignOff = { by?: string; at: string };

// The proposal that the person confirmed, with the input that its steps send and the choice of step 2.
type Confirmed = { proposal: Proposal; input: WriteInput; attachIncluded: boolean; facts: ProposalFacts; signOff: SignOff };

type Options = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  // Adds a line of Assist to the conversation.
  loop: { say: (speaker: "assist", text: string) => void };
  confirmer: ReturnType<typeof useConfirm>;
  ingest: Pick<Ingest, "quote" | "check"> & Partial<Pick<Ingest, "runAgain" | "beginWrite" | "outdated" | "questions" | "review" | "reviewRows">>;
  // The name of the signed-in user, for the line of the result (Q4 of slice 19). It stays in memory.
  userName?: string | undefined;
};

// The line for each state of step 2 that is not done. Held does not occur for the attach.
export const ATTACH_LINE: Readonly<Partial<Record<StepState, string>>> = {
  failed: QUOTE_WRITE_TEXT.attachFailed,
  "outcome unknown": QUOTE_WRITE_TEXT.attachUnknown,
  "not run": QUOTE_WRITE_TEXT.attachNotRun,
};

const OPERATION_OF = { quote: "quote.create", adjustment: "quote.adjust", renewal: "quote.renew" } as const;

const STATE_WORD = { done: "Done", held: "Held", failed: "Failed", "not run": "Not run", "outcome unknown": "Outcome unknown" } as const;

export function useQuoteWrite({ session, fetch, onSessionEnded, loop, confirmer, ingest, userName }: Options) {
  // The usage job of the submission (slice 14 Task 11). The steps of a run keep the client of the moment of Confirm.
  const jobId = ingest.quote?.jobId;
  const api = useMemo(() => createApiClient(session, { fetch, jobId }), [session, fetch, jobId]);
  const { environment, readOnly } = session.identity;
  const writable = !readOnly;
  const clientSearch = useClientSearch({ session, fetch, onSessionEnded, jobId });
  // The automatic search with the proposed name (slice 5 Task 20). It has its own state, so that it never replaces the
  // results of the person's own search in Find.
  const autoClientSearch = useClientSearch({ session, fetch, onSessionEnded, jobId });
  const [client, setClient] = useState<ClientRow | null>(null);
  const [agent, setAgent] = useState<AgentRow | null>(null);
  const [agentSearch, setAgentSearch] = useState<AgentSearch>({ kind: "none" });
  const [viaAgent, setViaAgent] = useState<boolean | null>(null);
  const [confirmed, setConfirmed] = useState<Confirmed | null>(null);
  const [attachIncluded, setAttachIncluded] = useState(true);
  const [visible, setVisible] = useState(true);
  // The effective date of an adjustment, after the person changed it. Null: the date of the fact, or none.
  const [dateSet, setDateSet] = useState<string | null>(null);
  const [details, setDetails] = useState<ReadonlyMap<string, QuoteRunDetail>>(() => new Map());
  const [clientPrefill, setClientPrefill] = useState<Prefill>(NO_PREFILL);
  const [agentPrefill, setAgentPrefill] = useState<Prefill>(NO_PREFILL);
  // The line of the previous run of a quote request, or null.
  const [previousRun, setPreviousRun] = useState<string | null>(null);
  const agentRequest = useRef(0);
  // The count of each prefill read. A pick, a clear, or a new submission makes an open read stale.
  const clientPrefillRequest = useRef(0);
  const agentPrefillRequest = useRef(0);
  // The submission whose ids Assist read. Assist reads them once for each submission.
  const prefilled = useRef<unknown>(undefined);
  // The proposed name of the last automatic client search. Assist searches once for each name.
  const autoSearched = useRef<string | null>(null);
  const mounted = useRef(false);
  // The run of Confirm that this hook started. A second call in the same tick sees it before the next render. A new Confirm is
  // possible after a refusal of the step runner, after Run again, and for a new submission.
  const confirming = useRef<object | null>(null);
  const endedRef = useRef(onSessionEnded);
  endedRef.current = onSessionEnded;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      agentRequest.current += 1;
    };
  }, []);

  const { quote, check } = ingest;
  const submission = quote?.submission ?? null;
  const schemeId = quote?.schemeId;

  // A new submission, a new form with no submission, or none, starts again: no pick and no confirmed proposal. The job
  // identifies a form with no submission.
  const subject = submission ?? (quote === null ? null : (quote.jobId ?? "form"));
  const lastSubject = useRef(subject);
  useEffect(() => {
    if (lastSubject.current === subject) return;
    lastSubject.current = subject;
    agentRequest.current += 1;
    clientPrefillRequest.current += 1;
    agentPrefillRequest.current += 1;
    setClient(null);
    setAgent(null);
    setClientPrefill(NO_PREFILL);
    setAgentPrefill(NO_PREFILL);
    setAgentSearch({ kind: "none" });
    confirming.current = null;
    setConfirmed(null);
    // The attach of a quote request is off by default. The person can turn it on (quote request plan, question 1).
    setAttachIncluded(submission?.kind !== "quote-request");
    setVisible(true);
    setDateSet(null);
    setPreviousRun(null);
    autoSearched.current = null;
  }, [subject, submission]);

  // The reads of the ClientId and the AgentId of a new business quote request. This effect comes after the reset above,
  // so the reset of the same submission does not clear the picks. Each read runs once for each submission.
  const request = quote !== null && quote.adjustment === undefined && writable ? submission?.request : undefined;
  useEffect(() => {
    if (submission === null || prefilled.current === submission) return;
    prefilled.current = submission;
    if (request === undefined) return;
    const read = <T,>(
      what: PrefillWhat,
      id: number,
      counter: { current: number },
      setPrefill: (value: Prefill) => void,
      run: () => Promise<ApiResult<T>>,
      pick: (data: T) => void,
    ) => {
      const count = ++counter.current;
      setPrefill({ reading: true, id, note: QUOTE_WRITE_TEXT.prefillReading(what, id) });
      const isCurrent = () => mounted.current && count === counter.current && session.current() === session.identity;
      void (async () => {
        let result: ApiResult<T> | { ok: false; kind: "unexpected" };
        try {
          result = await run();
        } catch (error) {
          if (error instanceof StaleSessionError) return;
          result = { ok: false, kind: "unexpected" };
        }
        if (!result.ok && (result.kind === "session-ended" || result.kind === "signed-out")) {
          if (mounted.current) endedRef.current();
          return;
        }
        if (!isCurrent()) return;
        if (result.ok) {
          pick(result.data);
          setPrefill(NO_PREFILL);
          return;
        }
        setPrefill({ reading: false, id, note: prefillFailure(what, id, environment, result) });
      })();
    };
    const { clientId, agentId } = request;
    if (clientId !== undefined) {
      read("client", clientId, clientPrefillRequest, setClientPrefill, () => getClientRow(api, clientId), setClient);
    }
    if (agentId !== undefined) read("agent", agentId, agentPrefillRequest, setAgentPrefill, () => getAgent(api, agentId), setAgent);
  }, [submission, request, api, session, environment]);

  // A pick or a clear by the person makes an open read of the quote request stale. Its result is not used. The note of
  // the row goes.
  const pickClient = useCallback((value: ClientRow | null) => {
    clientPrefillRequest.current += 1;
    setClientPrefill(NO_PREFILL);
    setClient(value);
  }, []);
  const pickAgent = useCallback((value: AgentRow | null) => {
    agentPrefillRequest.current += 1;
    setAgentPrefill(NO_PREFILL);
    setAgent(value);
  }, []);
  // Leave out: the open read becomes stale, no pick is set, and the proposal shows.
  const leaveOutClient = useCallback(() => {
    clientPrefillRequest.current += 1;
    setClientPrefill(NO_PREFILL);
  }, []);
  const leaveOutAgent = useCallback(() => {
    agentPrefillRequest.current += 1;
    setAgentPrefill(NO_PREFILL);
  }, []);
  const prefillReading = clientPrefill.reading || agentPrefill.reading;

  // The file of step 2: the original file of a converted drop, or else the submission's own name and its text. It stays
  // in memory.
  const file = useMemo(() => (submission === null ? null : submissionFile(submission, submission.original)), [submission]);

  // The scheme's ViaAgent flag (SchemesApi/Models/Schemes/Scheme.cs:93), read once for each scheme with GET. The agent
  // row says when the scheme sells through agents. A failed read says nothing.
  useEffect(() => {
    if (schemeId === undefined || !writable) return;
    let current = true;
    setViaAgent(null);
    getScheme(api, schemeId)
      .then((read) => {
        if (current && mounted.current && read.ok) setViaAgent(read.data.viaAgent === true);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [api, schemeId, writable]);

  const searchAgents = useCallback(
    async (text: string) => {
      const request = ++agentRequest.current;
      setAgentSearch({ kind: "reading" });
      const isCurrent = () => mounted.current && request === agentRequest.current && session.current() === session.identity;
      let result: Awaited<ReturnType<typeof listAgents>> | { ok: false; kind: "unexpected" };
      try {
        result = await listAgents(api, text);
      } catch (error) {
        if (error instanceof StaleSessionError) return;
        result = { ok: false, kind: "unexpected" };
      }
      if (!result.ok && (result.kind === "session-ended" || result.kind === "signed-out")) {
        if (mounted.current) endedRef.current();
        return;
      }
      if (!isCurrent()) return;
      if (!result.ok) {
        const text = result.kind === "unexpected" ? `${QUOTE_WRITE_TEXT.agentsFailed} ${QUOTE_WRITE_TEXT.unexpected}` : failureReason(QUOTE_WRITE_TEXT.agentsFailed, result.kind, "status" in result ? result.status : undefined);
        setAgentSearch({ kind: "failed", text });
        return;
      }
      setAgentSearch({ kind: "listed", agents: result.data.agents, more: result.data.more });
    },
    [api, session],
  );

  const adjustment = quote?.adjustment;
  // The client that the platform creates from the current answers of a new business quote. It follows each change.
  const proposed: ProposedClientResult | null = useMemo(
    () => (quote === null || quote.adjustment !== undefined ? null : proposedClient(quote.set, quote.body)),
    [quote],
  );
  const effectiveDate = dateSet ?? adjustment?.effectiveFact ?? "";

  // The input of the proposal: only with the check Valid for the current body.
  // The proposal waits for the reads of the ids of a quote request.
  const input: WriteInput | null = useMemo(() => {
    if (quote === null || check.kind !== "valid" || prefillReading) return null;
    const attach = file === null ? undefined : { fileName: file.name, bytes: file.content.size, visibleToAgentsAndClients: visible };
    if (quote.adjustment?.purpose === "renewal") {
      const { caseId, caseRecordId, changes, inceptionQuestions } = quote.adjustment;
      const value: RenewalInput = {
        caseId,
        caseRecordId,
        changes,
        inceptionQuestions,
        checkedAt: check.at,
        openDecisions: quote.openDecisions,
        openFacts: quote.openFacts,
        openRequestIssues: quote.openRequestIssues,
        madeUpAnswers: quote.madeUpAnswers,
      };
      if (attach !== undefined) value.attach = attach;
      return { kind: "renewal", input: value };
    }
    if (quote.adjustment !== undefined) {
      const { caseId, caseRecordId, changes, inceptionQuestions, expiryDate, recordInception, recordExpiry, today, expiryOrderOpen } = quote.adjustment;
      const value: AdjustmentInput = {
        caseId,
        caseRecordId,
        changes,
        effectiveDate,
        inceptionQuestions,
        checkedAt: check.at,
        openDecisions: quote.openDecisions,
        openFacts: quote.openFacts,
        openRequestIssues: quote.openRequestIssues,
        madeUpAnswers: quote.madeUpAnswers,
        recordInception,
        recordExpiry,
        today,
        expiryOrderOpen,
      };
      if (expiryDate !== undefined) value.expiryDate = expiryDate;
      if (attach !== undefined) value.attach = attach;
      return { kind: "adjustment", input: value };
    }
    const value: NewBusinessInput = {
      schemeId: quote.schemeId,
      initialise: quote.initialise,
      body: quote.body,
      draft: quote.draft,
      cover: quote.cover,
      checkedAt: check.at,
      openDecisions: quote.openDecisions,
      openFacts: quote.openFacts,
      openRequestIssues: quote.openRequestIssues,
      madeUpAnswers: quote.madeUpAnswers,
    };
    if (client !== null) value.clientId = client.clientId;
    else if (proposed !== null) value.newClient = proposed;
    if (agent !== null) value.agentId = agent.agentId;
    if (attach !== undefined) value.attach = attach;
    if (quote.submission === null) value.noSubmission = true;
    return { kind: "quote", input: value };
  }, [quote, check, client, agent, file, visible, effectiveDate, proposed, prefillReading]);

  const built = useMemo(() => {
    if (input === null || !writable) return null;
    return build(input, session.identity);
  }, [input, writable, session.identity]);
  const proposal = confirmed?.proposal ?? built;

  // Search first: when the proposal shows with no client picked, one search goes with the proposed name. A name of TEMP
  // or of spaces only sends no search.
  const searchClients = autoClientSearch.search;
  const inputClient = input?.kind === "quote" ? input.input.newClient : undefined;
  const proposedName = inputClient?.client.name.trim();
  const searchable = built !== null && confirmed === null && client === null && inputClient?.issue === null && proposedName !== undefined && proposedName !== "";
  useEffect(() => {
    if (!searchable || proposedName === undefined || autoSearched.current === proposedName) return;
    autoSearched.current = proposedName;
    searchClients(proposedName);
  }, [searchable, proposedName, searchClients]);

  // What the proposal shows beside its steps. Confirm fixes it.
  const { questions, review, reviewRows } = ingest;
  const facts: ProposalFacts = useMemo(
    () => ({ period: adjustment === undefined ? null : periodOf(adjustment.recordInception, adjustment.recordExpiry), stay: adjustment?.stay ?? null, notes: answerNotes({ questions, review, reviewRows }) }),
    [adjustment, questions, review, reviewRows],
  );

  const beginWrite = ingest.beginWrite;
  const outdated = ingest.outdated === true;
  const progress = proposal ? confirmer.runs.get(proposal.id) : undefined;
  // The problems of the proposal, and why Confirm is off. Undefined when the person can press it. confirm does nothing while it
  // has a reason. The step runner (useConfirm.ts) checks the issues again.
  const issues = useMemo(() => (proposal ? validateProposal(proposal, { readOnly: !writable }) : []), [proposal, writable]);
  const confirmOff = proposal ? quoteConfirmOffReason({ issues, steps: proposal.change.steps.length, outdated: outdated && confirmed === null, confirming: confirmer.running, finished: confirmed !== null && progress?.kind === "finished" }) : QUOTE_PROPOSAL_VIEW_TEXT.waiting;
  // Only the Confirm button calls it. The step function is made here, when the person presses it.
  const confirm = useCallback(() => {
    if (confirming.current !== null || confirmed !== null || built === null || input === null || confirmOff !== undefined) return;
    const own = {};
    confirming.current = own;
    const id = built.id;
    // The record id from the result of step 1. Step 2 runs only when step 1 is "done", so it has one then.
    let caseRecordId: number | undefined;
    // The write of step 1. The read-back of an adjustment or a renewal compares the changes, the only answers that it
    // sends.
    let write: QuoteWriteRequest;
    let sent: readonly QuoteAnswer[];
    let newClient: ProposedClientResult | undefined;
    if (input.kind === "adjustment") {
      write = { kind: "adjustment", request: adjustmentRequestOf(input.input) };
      sent = write.request.answers;
    } else if (input.kind === "renewal") {
      write = { kind: "renewal", request: renewalRequestOf(input.input) };
      sent = write.request.answers;
    } else {
      write = { kind: "quote", request: quoteRequestOf(input.input) };
      sent = draftAnswersSent(input.input.body, input.input.draft);
      if (input.input.clientId === undefined) newClient = input.input.newClient;
    }
    const runs: StepFn[] = [
      {
        operation: OPERATION_OF[input.kind],
        run: () =>
          quoteStep({
            api,
            write,
            sent,
            today: localDate(new Date()),
            ...(newClient === undefined ? {} : { newClient }),
            onDetail: (detail) => {
              if (detail.result.kind === "done" || detail.result.kind === "held") caseRecordId = detail.result.record.caseRecordId;
              if (mounted.current) setDetails((current) => new Map(current).set(id, detail));
            },
          }),
      },
    ];
    const attach = input.input.attach;
    if (attach !== undefined && file !== null) {
      runs.push({
        operation: "case.attach-file",
        run: () => attachStep({ api, file, caseRecordId: () => caseRecordId, visibleToAgentsAndClients: attach.visibleToAgentsAndClients }),
        after: ["done", "held"],
      });
    }
    const included = attachIncluded;
    const writeEnded = beginWrite?.();
    // The proposal is fixed while the run goes. When the step runner does not start the run, for example because
    // another run goes, it is not fixed, so the person can press Confirm again.
    setConfirmed({ proposal: built, input, attachIncluded: included, facts, signOff: { at: new Date().toISOString(), ...(userName === undefined ? {} : { by: userName }) } });
    void confirmer.confirm(built, runs, (step) => step.operation !== "case.attach-file" || included).then((run) => {
      if (run === undefined) {
        if (confirming.current === own) confirming.current = null;
        writeEnded?.(undefined);
        if (mounted.current) setConfirmed((current) => (current?.proposal.id === id && !confirmer.runs.has(id) ? null : current));
        return;
      }
      const step = run.result.steps[0];
      // The job of the ingestion ends here (slice 14 Task 12). SchemeServe made the record of a
      // done and of a held quote, so both are confirmed, also when Assist could not read the answers again.
      writeEnded?.(step?.state === "done" || step?.state === "held");
      if (!step?.message) return;
      const reply = QUOTE_WRITE_TEXT.reply(STATE_WORD[step.state], step.message.split("\n")[0]);
      const attached = run.result.steps.find((result) => result.n === 2);
      const line = attached === undefined ? undefined : ATTACH_LINE[attached.state];
      loop.say("assist", line === undefined ? reply : `${reply} ${line}`);
    });
  }, [confirmed, built, input, confirmer, api, loop, file, attachIncluded, beginWrite, confirmOff, facts, userName]);

  const purpose: WritePurpose = confirmed !== null ? purposeOf(confirmed.input.kind) : (adjustment?.purpose ?? "new-business");
  const detail = proposal ? details.get(proposal.id) : undefined;

  // Run again: only on the finished result of a new business quote request. An adjustment or a renewal would keep the
  // latest record of the case from before the first run. It sends no write.
  const runAgainIngest = ingest.runAgain;
  const finishedStep = confirmed !== null && progress?.kind === "finished" ? progress.run.result.steps[0] : undefined;
  const canRunAgain = submission?.kind === "quote-request" && quote?.adjustment === undefined && finishedStep !== undefined && runAgainIngest !== undefined && !confirmer.running;
  const runAgain = useCallback(() => {
    if (!canRunAgain || finishedStep === undefined || runAgainIngest === undefined) return;
    // The result stays when the read of useIngest does not start.
    if (!runAgainIngest()) return;
    setPreviousRun(previousRunText(finishedStep.state, detail));
    confirming.current = null;
    setConfirmed(null);
  }, [canRunAgain, finishedStep, detail, runAgainIngest]);

  return {
    // False in a read-only session (session.ts, openSession).
    writable,
    proposal,
    input: confirmed?.input ?? input,
    // What the proposal makes. For an adjustment or a renewal of the open case, the picks do not show.
    purpose,
    // True for a form with no submission.
    noSubmission: quote !== null && quote.submission === null,
    // An adjustment of the open case. Then the effective date control shows.
    adjustment: purpose === "adjustment",
    effectiveDate: confirmed?.input.kind === "adjustment" ? confirmed.input.input.effectiveDate : effectiveDate,
    // True when the date came from a fact and the person did not change it.
    effectiveFromFact: dateSet === null && adjustment?.effectiveFact != null,
    setEffectiveDate: (value: string) => setDateSet(value),
    caseId: adjustment?.caseId,
    confirmed: confirmed !== null,
    // Who pressed Confirm, and when. Null before Confirm.
    signOff: confirmed?.signOff ?? null,
    // The time of the Valid check of the confirmed answers. Null before Confirm.
    checkedAt: confirmed?.input.input.checkedAt ?? null,
    // True when the confirmed write is finished. The view then folds the work of the submission.
    isWritten: isQuoteWritten({ confirmed: confirmed !== null, progress }),
    facts: confirmed?.facts ?? facts,
    progress,
    detail,
    running: confirmer.running,
    // True when a Publish of the scheme ran after the check. Confirm is then off.
    outdated: outdated && confirmed === null,
    issues,
    confirmOff,
    confirm,
    // Run again on the result of a quote request, or undefined when it does not show.
    runAgain: canRunAgain ? runAgain : undefined,
    // The line of the previous run, above the new proposal, or null.
    previousRun,
    // Step 2: whether it runs, and whether the file is visible to agents and clients. After Confirm, the choice of the run.
    attachIncluded: confirmed?.attachIncluded ?? attachIncluded,
    // The model mapped a clean copy, and the attached file is the original (slice 13 Task 44).
    isFromCleanCopy: quote?.fromCleanCopy === true,
    // The person edited the text of the submission, and the attached file is the original (slice 19 Task 26).
    isFromEdits: submission?.isEdited === true,
    setAttachIncluded,
    visible: confirmed?.input.input.attach?.visibleToAgentsAndClients ?? visible,
    setVisible,
    viaAgent,
    client,
    // The client that Confirm creates: with no pick, from the current answers, and after Confirm, as it was confirmed.
    newClient: confirmed !== null ? (confirmed.input.kind === "quote" ? (confirmed.input.input.newClient ?? null) : null) : client === null ? proposed : null,
    clientSearch: clientSearch.state.search,
    autoClientSearch: autoClientSearch.state.search,
    searchClients: clientSearch.search,
    pickClient,
    clearClient: () => pickClient(null),
    // The note of the read of the ClientId of a quote request, or null.
    clientNote: noteView("client", clientPrefill, leaveOutClient),
    agent,
    agentSearch,
    searchAgents: (text: string) => void searchAgents(text),
    pickAgent,
    clearAgent: () => pickAgent(null),
    // The note of the read of the AgentId of a quote request, or null.
    agentNote: noteView("agent", agentPrefill, leaveOutAgent),
  };
}

export type QuoteWrite = ReturnType<typeof useQuoteWrite>;

// Q2 of slice 19: the view folds the work of the submission when this is true.
// True when the confirmed quote is finished. The submission is then no work in progress. A quote is finished when its step is
// done or held by SchemeServe, and its file step is done or not there. A done quote is also finished when the person left the
// file out. A held quote whose file is not attached is not finished.
export function isQuoteWritten(write: { confirmed: boolean; progress: ConfirmProgress | undefined } | undefined): boolean {
  if (write?.confirmed !== true || write.progress?.kind !== "finished") return false;
  const [quote, file] = write.progress.run.result.steps;
  const isFileDone = file === undefined || file.state === "done";
  return quote?.state === "done" ? isFileDone || file.state === "not run" : quote?.state === "held" && isFileDone;
}

// The result of the automatic search for the proposed client. Null when the search is for an earlier name, or when it did
// not run. noMatch is true when SchemeServe has no client of this name.
export function proposedMatches(newClient: ProposedClientResult | null, search: ClientSearchResult = { kind: "none" }) {
  const query = newClient?.client.name.trim() ?? "";
  const autoSearch = newClient !== null && query !== "" && search.kind !== "none" && search.kind !== "blank" && search.query === query ? search : null;
  return { autoSearch, noMatch: autoSearch?.kind === "listed" && autoSearch.clients.length === 0 };
}
