import { CHAT_SYSTEM_TEXT } from "../../src/worker/prompts/chat";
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

// words is null when the chat made no call of the tool. sameWords is true when the words are the request of the case only.
export type ChatPathLine = { caseId: string; chatHash: string; words: string[] | null; sameWords: boolean; tools: string[]; text: string; modelCalls: number; error?: string };

function chatPorts(onWords: (words: readonly string[]) => void): ChatPorts {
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
      proposeScheme: async (words) => {
        onWords(words);
        return { ok: true, data: { proposal: 3, changes: [], blocked: false, canConfirm: true } };
      },
    },
  };
}

// The conversation before a follow-up case: the previous request, and its proposal, which the person did not confirm.
export function messagesOf({ request, previous }: E1Case): ChatTurnMessage[] {
  const before: ChatTurnMessage[] = previous
    ? [
        { role: "user", content: previous.request },
        { role: "assistant", content: "", calls: [{ id: "old-1", name: "propose_scheme_change", arguments: "{}" }] },
        { role: "tool", callId: "old-1", content: "Proposal 2 is open beside the chat. Nothing is written. Only the person's Confirm writes." },
        { role: "assistant", content: "Proposal 2 is open. Select Confirm to write it." },
      ]
    : [];
  return [...before, ...openSchemeMessages(STATE, "page-0", false), { role: "user", content: request }];
}

type Run = typeof runTurn;
type Request = Parameters<typeof runTurn>[0]["request"];

export async function chatPathLine(c: E1Case, base: string, chatHash: string, request?: Request, run: Run = runTurn): Promise<ChatPathLine> {
  let words: string[] | null = null;
  const ports = chatPorts((sent) => {
    words = [...sent];
  });
  const state = c.previous ? { ...STATE, draft: 2 } : STATE;
  const { text, tools, modelCalls, error }: TurnResult = await run({ messages: messagesOf(c), state, ports, mode: "fast", base, request, until: () => words !== null });
  const sent = words as string[] | null;
  return { caseId: c.id, chatHash, words: sent, sameWords: sent?.length === 1 && sent[0] === c.request, tools, text, modelCalls, ...(error ? { error } : {}) };
}

// The hash of the chat prompt and the tools, so that a run does not go on with the lines of another prompt.
export async function chatPathHash(): Promise<string> {
  const text = `${CHAT_SYSTEM_TEXT}\n${JSON.stringify(CHAT_TOOLS.map(({ name, description, schema }) => ({ name, description, schema })))}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The body fields of the E1 call. As the page does, words of more than one message go with no record of the previous proposal.
export function chatPathBody(line: ChatPathLine | undefined, body: Record<string, unknown>): Record<string, unknown> {
  if (!line?.words) return body;
  const { previous, ...rest } = body;
  return { ...rest, ...(previous === undefined || line.words.length > 1 ? {} : { previous }), request: line.words.join("\n") };
}

const expectsNoEdit = ({ expected }: E1Case): boolean => typeof expected === "object" && expected !== null && (expected as { op?: unknown }).op === "not-scheme-edit";

// notCalledRight has the cases with no call where E1 expects "not-scheme-edit": the chat then does the right thing. A case in
// notCalled counts as a wrong case of the score.
export type ChatPathSummary = { cases: number; sameWords: number; otherWords: { id: string; words: string[] }[]; notCalled: string[]; notCalledRight: string[]; errors: string[] };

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
    notCalled: silent.filter(({ c }) => !expectsNoEdit(c)).map(({ c }) => c.id),
    notCalledRight: silent.filter(({ c }) => expectsNoEdit(c)).map(({ c }) => c.id),
    errors: of.filter(({ line }) => line.words === null && line.error !== undefined).map(({ c }) => c.id),
  };
}
