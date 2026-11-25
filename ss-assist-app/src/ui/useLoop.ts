import { useCallback, useEffect, useRef, useState } from "react";
import { createApiClient } from "../client/api";
import type { FetchLike } from "../client/auth";
import { StaleSessionError, type Session } from "../client/session";
import type { Issue, Proposal, Source } from "../domain/proposal";
import { validateProposal } from "../domain/validate-proposal";

// The echo loop of slice 0. The state lives in memory only. Nothing here writes to browser storage.
// Workspace mounts the composer again when the width crosses 1100, so the draft lives here and not in the composer.

export const ACT_ROUTE = "/apps/assist/api/act";
const USER_PATH = "/users/self";
const USER_SOURCE_NAME = "Signed-in user";

// The same rule as FIELD_NAME in src/worker/routes/act.ts. The Worker refuses a summary with another field name.
const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_.-]{0,99}$/;
const MAX_ERROR_CHARS = 300;

const TEXT = {
  loadFailed: "Load failed",
  actFailed: "Act failed",
  userUnreadable: "Assist could not read your user record from SchemeServe.",
  workerUnreachable: "Assist could not reach the Assist server.",
  workerFailed: "The Assist server did not return a proposal.",
  repeatedId: "The proposal has the id of an earlier proposal in this session.",
  otherEnvironment: "The proposal is for another environment than this session.",
  unexpected: "Assist stopped because of an unexpected error.",
} as const;

export type LoopStage = "Load" | "Act";

export type Message = {
  id: number;
  speaker: "you" | "assist";
  text: string;
  // An Assist reply that links to a proposal of this session.
  proposalId?: string;
};

// The sources are the summaries that the browser read. Part 1 shows them, not the copy in the Worker reply.
export type SessionProposal = { number: number; proposal: Proposal; sources: Source[] };

export type LoopView =
  | { kind: "empty" }
  | { kind: "running"; stage: LoopStage }
  | { kind: "failed"; stage: LoopStage; issue: Issue; sources: Source[] }
  | { kind: "proposal"; id: string };

type Outcome =
  | { kind: "proposal"; proposal: Proposal; sources: Source[]; ready: boolean }
  | { kind: "failed"; stage: LoopStage; issue: Issue; sources: Source[] }
  | { kind: "session-ended" }
  | { kind: "dropped" };

type LoopOptions = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function failed(stage: LoopStage, reason: string, sources: Source[] = []): Outcome {
  return {
    kind: "failed",
    stage,
    issue: { id: `loop:${stage.toLowerCase()}`, title: stage === "Load" ? TEXT.loadFailed : TEXT.actFailed, reason, blocking: true },
    sources,
  };
}

// The summary of one read. It holds fixed text, the path, the time, and the field names and their count.
// It never holds a value of the record.
export function userSource(record: Record<string, unknown>, environment: Source["environment"], readAt: Date): Source {
  const fields = Object.keys(record).filter((field) => FIELD_NAME.test(field));
  return {
    id: "source-1",
    name: USER_SOURCE_NAME,
    environment,
    path: USER_PATH,
    readAt: readAt.toISOString(),
    size: { fields: fields.length },
    fields,
  };
}

// The body of the act request. Only the keys that the Worker allows go out. The id stays in the browser.
// A deployed Worker ignores the environment. Local dev mode uses it, because it has no ss_access token.
function actBody(message: string, environment: Source["environment"], sources: Source[]) {
  return {
    message,
    environment,
    sources: sources.map(({ name, environment, path, readAt, size, fields }) => ({ name, environment, path, readAt, size, fields })),
  };
}

// The plain message of a Worker error body { error, message }, else a fixed text.
async function errorText(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (isObject(body) && typeof body.message === "string" && body.message.trim() && body.message.length <= MAX_ERROR_CHARS) {
      return body.message;
    }
  } catch {
    // A body that is not JSON gives the fixed text.
  }
  return TEXT.workerFailed;
}

async function runLoop(
  session: Session,
  send: FetchLike,
  message: string,
  setStage: (stage: LoopStage) => void,
  seen: ReadonlySet<string>,
): Promise<Outcome> {
  const identity = session.identity;

  // 1. Load. The browser reads the user record again for each message, so the time read is true.
  const read = await createApiClient(session, { fetch: send }).get(USER_PATH);
  if (!read.ok) {
    if (read.kind === "session-ended" || read.kind === "signed-out") return { kind: "session-ended" };
    return failed("Load", TEXT.userUnreadable);
  }
  if (!isObject(read.data)) return failed("Load", TEXT.userUnreadable);
  const sources = [userSource(read.data, identity.environment, new Date())];

  // 2. Act. A same-origin call to the Worker. It carries the message and the summary, and no token.
  setStage("Act");
  let response: Response;
  try {
    response = await send(ACT_ROUTE, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(actBody(message, identity.environment, sources)),
    });
  } catch {
    return failed("Act", TEXT.workerUnreachable, sources);
  }
  if (session.current() === undefined) return { kind: "dropped" };
  if (response.status !== 200) return failed("Act", await errorText(response), sources);

  let parsed: unknown;
  try {
    parsed = JSON.parse(await response.text());
  } catch {
    parsed = undefined;
  }

  // Validate in the browser too. A proposal outside the contract never shows as a proposal.
  const issues = validateProposal(parsed as Proposal);
  const shape = issues.find((issue) => issue.id === "validate:shape");
  if (shape) return { kind: "failed", stage: "Act", issue: shape, sources };
  const proposal = parsed as Proposal;
  if (proposal.environment !== identity.environment) return failed("Act", TEXT.otherEnvironment, sources);
  if (seen.has(proposal.id)) return failed("Act", TEXT.repeatedId, sources);
  return { kind: "proposal", proposal, sources, ready: issues.length === 0 };
}

export function useLoop({ session, fetch, onSessionEnded }: LoopOptions) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [proposals, setProposals] = useState<SessionProposal[]>([]);
  const [view, setView] = useState<LoopView>({ kind: "empty" });
  const [busy, setBusy] = useState(false);

  // Refs give one request at a time and the next numbers without a wait for a render.
  const running = useRef(false);
  const nextMessage = useRef(1);
  const nextProposal = useRef(1);
  // A reply link and the session strip find a proposal by its id, so each id must be new.
  const seen = useRef(new Set<string>());
  const ended = useRef(onSessionEnded);
  ended.current = onSessionEnded;
  // False after unmount. A loop that ends after unmount changes no state.
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const say = useCallback((speaker: Message["speaker"], text: string, proposalId?: string) => {
    const id = nextMessage.current++;
    setMessages((current) => [...current, { id, speaker, text, proposalId }]);
  }, []);

  const send = useCallback(
    async (text: string) => {
      if (running.current || !text.trim()) return;
      running.current = true;
      setBusy(true);
      setDraft("");
      say("you", text);
      setView({ kind: "running", stage: "Load" });

      // The same session is still open and the workspace is still on the page.
      const current = () => mounted.current && session.current() === session.identity;
      let stage: LoopStage = "Load";
      const toStage = (next: LoopStage) => {
        stage = next;
        if (current()) setView({ kind: "running", stage: next });
      };

      let outcome: Outcome;
      try {
        outcome = await runLoop(session, fetch, text, toStage, seen.current);
      } catch (error) {
        // A stale answer belongs to a session that is already gone. Drop it.
        // Any other error stops the loop with a blocking issue, so the view never stays on "running".
        outcome = error instanceof StaleSessionError ? { kind: "dropped" } : failed(stage, TEXT.unexpected);
      } finally {
        running.current = false;
      }

      if (!mounted.current) return;
      setBusy(false);
      // A session that ended has no current identity, so check the end before the identity.
      if (outcome.kind === "session-ended") return ended.current();
      if (outcome.kind === "dropped" || !current()) return;
      if (outcome.kind === "failed") {
        setView({ kind: "failed", stage: outcome.stage, issue: outcome.issue, sources: outcome.sources });
        say("assist", outcome.issue.reason);
        return;
      }
      const number = nextProposal.current++;
      const { proposal, sources } = outcome;
      seen.current.add(proposal.id);
      setProposals((list) => [...list, { number, proposal, sources }]);
      setView({ kind: "proposal", id: proposal.id });
      say(
        "assist",
        outcome.ready ? `Proposal ${number} is ready.` : `Proposal ${number} has an issue that blocks sign-off.`,
        proposal.id,
      );
    },
    [session, fetch, say],
  );

  // A reply link selects its proposal. A loop that runs keeps the panel.
  const select = useCallback((id: string) => {
    if (!running.current) setView({ kind: "proposal", id });
  }, []);

  return { messages, draft, setDraft, proposals, view, busy, send, select };
}
