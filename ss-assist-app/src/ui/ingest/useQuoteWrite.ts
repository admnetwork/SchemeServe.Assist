import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listAgents, type AgentRow } from "../../client/agents";
import { createApiClient } from "../../client/api";
import type { FetchLike } from "../../client/auth";
import { getScheme } from "../../client/schemes";
import { StaleSessionError, type Session } from "../../client/session";
import type { ClientRow } from "../../domain/case/clients";
import type { Proposal } from "../../domain/proposal";
import { localDate } from "../../domain/quote/quote-answers";
import { buildQuoteProposal, draftAnswersSent, quoteRequestOf, type NewBusinessInput } from "../../domain/quote/quote-proposal";
import { useClientSearch } from "../case/useClientSearch";
import { failureReason } from "../text";
import type { StepFn, useConfirm } from "../useConfirm";
import type { Loop } from "../useLoop";
import { quoteStep, type QuoteRunDetail } from "./quote-step";
import type { Ingest } from "./useIngest";

// The new business proposal of a submission (slice 5 Task 14, artboards S06, S08, S09). Spec A2 and A3.
// With the check Valid, code builds the proposal from the body of that check, the draft, and the picks. A change of an
// answer gives a new body, so the check is no longer Valid for it, and no proposal shows until the check is Valid again.
// Only the Confirm button runs the step. After Confirm the proposal is fixed: the result shows, and a second quote needs
// a new submission. The client and agent picks, the names, and the answers stay in React state only.

export const QUOTE_WRITE_TEXT = {
  agentsFailed: "Assist could not read the agents.",
  unexpected: "Assist stopped because of an unexpected error.",
  more: "More agents match. Type more of the name.",
  reply: (state: string, line: string) => `${state}. ${line}`,
} as const;

export type AgentSearch =
  | { kind: "none" }
  | { kind: "reading" }
  | { kind: "failed"; text: string }
  | { kind: "listed"; agents: AgentRow[]; more: boolean };

// The proposal that the person confirmed, with the input that its step sends.
type Confirmed = { proposal: Proposal; input: NewBusinessInput };

type Options = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  loop: Pick<Loop, "say">;
  confirmer: ReturnType<typeof useConfirm>;
  ingest: Pick<Ingest, "quote" | "check">;
};

const STATE_WORD = { done: "Done", held: "Held", failed: "Failed", "not run": "Not run", "outcome unknown": "Outcome unknown" } as const;

export function useQuoteWrite({ session, fetch, onSessionEnded, loop, confirmer, ingest }: Options) {
  const api = useMemo(() => createApiClient(session, { fetch }), [session, fetch]);
  const { environment, readOnly } = session.identity;
  const writable = !readOnly && environment !== "live";
  const clientSearch = useClientSearch({ session, fetch, onSessionEnded });
  const [client, setClient] = useState<ClientRow | null>(null);
  const [agent, setAgent] = useState<AgentRow | null>(null);
  const [agentSearch, setAgentSearch] = useState<AgentSearch>({ kind: "none" });
  const [viaAgent, setViaAgent] = useState<boolean | null>(null);
  const [confirmed, setConfirmed] = useState<Confirmed | null>(null);
  const [details, setDetails] = useState<ReadonlyMap<string, QuoteRunDetail>>(() => new Map());
  const agentRequest = useRef(0);
  const mounted = useRef(false);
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

  // A new submission, or none, starts again: no pick and no confirmed proposal.
  const lastSubmission = useRef(submission);
  useEffect(() => {
    if (lastSubmission.current === submission) return;
    lastSubmission.current = submission;
    agentRequest.current += 1;
    setClient(null);
    setAgent(null);
    setAgentSearch({ kind: "none" });
    setConfirmed(null);
  }, [submission]);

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

  // The input of the proposal: only with the check Valid for the current body.
  const input: NewBusinessInput | null = useMemo(() => {
    if (quote === null || check.kind !== "valid") return null;
    const value: NewBusinessInput = {
      schemeId: quote.schemeId,
      initialise: quote.initialise,
      body: quote.body,
      draft: quote.draft,
      cover: quote.cover,
      checkedAt: check.at,
      openDecisions: quote.openDecisions,
    };
    if (client !== null) value.clientId = client.clientId;
    if (agent !== null) value.agentId = agent.agentId;
    return value;
  }, [quote, check, client, agent]);

  const built = useMemo(() => (input !== null && writable ? buildQuoteProposal(input, session.identity) : null), [input, writable, session.identity]);
  const proposal = confirmed?.proposal ?? built;

  // Only the Confirm button calls it. The step function is made here, when the person presses it.
  const confirm = useCallback(() => {
    if (confirmed !== null || built === null || input === null || confirmer.running) return;
    const id = built.id;
    const runs: StepFn[] = [
      {
        operation: "quote.create",
        run: () =>
          quoteStep({
            api,
            request: quoteRequestOf(input),
            sent: draftAnswersSent(input.body, input.draft),
            today: localDate(new Date()),
            onDetail: (detail) => {
              if (mounted.current) setDetails((current) => new Map(current).set(id, detail));
            },
          }),
      },
    ];
    // The proposal is fixed while the run goes. When the step runner does not start the run, for example because
    // another run goes, it is not fixed, so the person can press Confirm again.
    setConfirmed({ proposal: built, input });
    void confirmer.confirm(built, runs, () => true).then((run) => {
      if (run === undefined) {
        if (mounted.current) setConfirmed((current) => (current?.proposal.id === id && !confirmer.runs.has(id) ? null : current));
        return;
      }
      const step = run.result.steps[0];
      if (step?.message) loop.say("assist", QUOTE_WRITE_TEXT.reply(STATE_WORD[step.state], step.message.split("\n")[0]));
    });
  }, [confirmed, built, input, confirmer, api, loop]);

  const progress = proposal ? confirmer.runs.get(proposal.id) : undefined;
  const detail = proposal ? details.get(proposal.id) : undefined;

  return {
    writable,
    proposal,
    input: confirmed?.input ?? input,
    confirmed: confirmed !== null,
    progress,
    detail,
    running: confirmer.running,
    confirm,
    viaAgent,
    client,
    clientSearch: clientSearch.state.search,
    searchClients: clientSearch.search,
    pickClient: setClient,
    clearClient: () => setClient(null),
    agent,
    agentSearch,
    searchAgents: (text: string) => void searchAgents(text),
    pickAgent: setAgent,
    clearAgent: () => setAgent(null),
  };
}

export type QuoteWrite = ReturnType<typeof useQuoteWrite>;
