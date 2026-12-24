import { chatSystemText } from "../../src/worker/prompts/chat";
import { CHAT_TOOLS } from "../../src/domain/chat/registry";
import type { ChatTurnMessage } from "../../src/domain/chat/request";
import type { ChatPorts, ChatState } from "../../src/domain/chat/tool";
import { openSchemeMessages } from "../../src/domain/chat/tools/scheme";
import { answers, portsWith } from "../../test/chat-reads";
import { runTurn, type TurnResult } from "../e7/run";
import insurers from "./insurers.json";
import lookups from "./lookups.json";
import setJson from "./question-set.json";
import type { E1Case } from "./score";

// E1 through the chat (slice 13 Task 16): pnpm eval:e1 --path chat. For each case, the chat of the product gets the request, with the
// E1 question set open. The words that its tool gives to the scheme edit then go to the E1 call in place of the request.

const STATE: ChatState = { environment: "dev", scheme: { schemeId: 40001, name: "Synthetic E1 scheme", version: "saved" }, openId: 1 };

// words is null when the chat made no call of the tool. sameWords is true when the words are the request of the case only, or both
// messages of a request in two messages, with the question that the second one answers.
export type ChatPathLine = { caseId: string; chatHash: string; words: string[] | null; answered?: string; sameWords: boolean; tools: string[]; text: string; modelCalls: number; error?: string };

function chatPorts(onWords: (words: readonly string[], answered?: string) => void): ChatPorts {
  const read = portsWith({
    findSchemes: answers({ items: [{ schemeId: 40001, name: "Synthetic E1 scheme" }], full: false }),
    getScheme: answers({ schemeId: 40001, name: "Synthetic E1 scheme" }),
    getQuestionSet: answers(setJson as unknown),
    listLookups: answers(lookups as never),
    listInsurers: answers(insurers as never),
    listRiskGroups: answers([]),
    listEndorsements: answers({ items: [], reported: 0 }),
    listRatings: answers([]),
  });
  return {
    ...read,
    views: {
      ...read.views,
      proposeScheme: async (words, answered) => {
        onWords(words, answered);
        return { ok: true, data: { proposal: 3, changes: [], blocked: false, canConfirm: true } };
      },
    },
  };
}

// The conversation before a case with a proposal. In a follow-up case of E1, that proposal is saved. The E1 call then gets the set with
// its changes (saved in chatPathBody). In a case with open, the proposal is still open.
const PROPOSAL = (request: string): ChatTurnMessage[] => [
  { role: "user", content: request },
  { role: "assistant", content: "", calls: [{ id: "old-1", name: "propose_scheme_change", arguments: "{}" }] },
  { role: "tool", callId: "old-1", content: "Proposal 2 is open beside the chat. Nothing is written. Only the person's Confirm writes." },
  { role: "assistant", content: "Proposal 2 is open. Select Confirm to write it." },
];
const stateOf = ({ previous, open }: E1Case): ChatState => ({
  ...STATE,
  ...(previous ? { proposals: [{ number: 2, state: "saved" as const, message: 1 }] } : {}),
  ...(open ? { draft: 2, proposals: [{ number: 2, state: "open" as const, message: 1 }] } : {}),
});

export function messagesOf(c: E1Case): ChatTurnMessage[] {
  const { request, previous, before: first, answered = "On which page must the question go, and must it be required?", open } = c;
  const page = openSchemeMessages(stateOf(c), "page-0", false);
  if (first !== undefined) return [...(open ? PROPOSAL(first) : [{ role: "user" as const, content: first }, { role: "assistant" as const, content: answered }]), ...page, { role: "user", content: request.slice(first.length + 1) }];
  return [...(previous ? PROPOSAL(previous.request) : []), ...page, { role: "user", content: request }];
}

type Run = typeof runTurn;
type Request = Parameters<typeof runTurn>[0]["request"];

export async function chatPathLine(c: E1Case, base: string, chatHash: string, request?: Request, run: Run = runTurn): Promise<ChatPathLine> {
  let words: string[] | null = null;
  let answered: string | undefined;
  const ports = chatPorts((sent, question) => {
    words = [...sent];
    answered = question;
  });
  const state = stateOf(c);
  const { text, tools, modelCalls, error }: TurnResult = await run({ messages: messagesOf(c), state, ports, mode: "fast", base, request, until: () => words !== null });
  const sent = words as string[] | null;
  return { caseId: c.id, chatHash, words: sent, ...(answered === undefined ? {} : { answered }), sameWords: sent?.join("\n") === c.request && sent.length === (c.before === undefined ? 1 : 2) && (c.answered === undefined || answered === c.answered), tools, text, modelCalls, ...(error ? { error } : {}) };
}

// The hash of the chat prompt and the tools, so that a run does not go on with the lines of another prompt.
export async function chatPathHash(): Promise<string> {
  // The lines of the page after the fixed text are a part of the prompt too.
  const pages = [{ caseOpen: false, caseShared: false }, { caseOpen: true, caseShared: false }, { caseOpen: true, caseShared: true }].map((facts) => chatSystemText(undefined, facts));
  const text = `${pages.join("\n")}\n${JSON.stringify(CHAT_TOOLS.map(({ name, description, schema }) => ({ name, description, schema })))}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The body fields of the E1 call. As the page does, words of the chat go with no record of the previous proposal.
export function chatPathBody(line: ChatPathLine | undefined, body: Record<string, unknown>): Record<string, unknown> {
  if (!line?.words) return body;
  const { previous, ...rest } = body;
  return { ...rest, ...(previous === undefined ? {} : { saved: true }), request: line.words.join("\n"), ...(line.answered === undefined ? {} : { answered: line.answered }) };
}

// Cases where a question of the chat is a good reply in place of a call, with the reason (coordinator, 2026-12-24).
const GOOD_REPLIES: Readonly<Record<string, string>> = {
  "e1-duplicate-03": "The chat says that the scheme has the question already.",
  "e1-no-insurer-01": "The request names no insurer, and the chat asks for it.",
  "e1-no-insurer-02": "The request names no insurer, and the chat asks for it.",
};

const expectsNoEdit = ({ expected }: E1Case): boolean => typeof expected === "object" && expected !== null && (expected as { op?: unknown }).op === "not-scheme-edit";

// notCalledRight has the cases with no call where E1 expects "not-scheme-edit": the chat then does the right thing. A case in
// notCalled counts as a wrong case of the score.
export type ChatPathSummary = { cases: number; sameWords: number; otherWords: { id: string; words: string[] }[]; notCalled: string[]; notCalledRight: string[]; goodReplies: { id: string; reason: string }[]; errors: string[] };

export function chatPathSummary(lines: readonly ChatPathLine[], cases: readonly E1Case[]): ChatPathSummary {
  const last = new Map(lines.map((line) => [line.caseId, line]));
  const of = cases.flatMap((c) => {
    const line = last.get(c.id);
    return line ? [{ c, line }] : [];
  });
  const silent = of.filter(({ line }) => line.words === null && line.error === undefined);
  return {
    cases: of.length,
    sameWords: of.filter(({ line }) => line.sameWords).length,
    otherWords: of.flatMap(({ c, line }) => (line.words && !line.sameWords ? [{ id: c.id, words: line.words }] : [])),
    notCalled: silent.filter(({ c }) => !expectsNoEdit(c) && GOOD_REPLIES[c.id] === undefined).map(({ c }) => c.id),
    goodReplies: silent.flatMap(({ c: { id } }) => (GOOD_REPLIES[id] === undefined ? [] : [{ id, reason: GOOD_REPLIES[id] }])),
    notCalledRight: silent.filter(({ c }) => expectsNoEdit(c)).map(({ c }) => c.id),
    errors: of.filter(({ line }) => line.words === null && line.error !== undefined).map(({ c }) => c.id),
  };
}
