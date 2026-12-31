import type { CaseRequest } from "../../src/domain/case/case-request";
import type { CaseData, ChatPorts, ChatState } from "../../src/domain/chat/tool";
import { openSchemeMessages } from "../../src/domain/chat/tools/scheme";
import { answers, portsWith } from "../../test/chat-reads";
import setJson from "../e1/question-set.json";
import { runTurn, type TurnResult } from "../e7/run";
import { scoreRun, type E6Case, type E6RunScore } from "./score";

// E6 through the chat (slice 13 Task 17): pnpm eval:e6 --path chat. For each case, the chat of the product gets the request, with the
// fixture context as the state of the page. The view action that its tools start is the reply of the case. README.md has the rules.

export type ChatCaseLine = { caseId: string; chatHash: string; value: CaseRequest; tools: string[]; text: string; modelCalls: number; error?: string };

const NO_CALL: CaseRequest = { kind: "none", reason: "The chat started no action." };
const NO_WRITE = "This session cannot write, so Assist does not change a status.";

const openCaseOf = (caseId: number, schemeId: number): CaseData => ({
  openId: "case-1",
  caseId,
  records: 1,
  record: { caseRecordId: caseId + 1, schemeId, riskGroupIds: [], values: { CaseId: caseId, Status: "Quotation" } },
  history: null,
  referrals: null,
  answers: { ok: true, answers: [] },
  client: { kind: "not-read", clientId: null },
  notRead: [],
});

export function stateOf({ context }: E6Case): ChatState {
  const { environment, schemeId, caseId } = context;
  return {
    environment,
    scheme: schemeId === null ? undefined : { schemeId, name: "Synthetic E6 scheme", version: "saved" },
    openId: 1,
    shares: { scheme: 1, case: 0, submission: 0 },
    openCase: caseId === null || schemeId === null ? undefined : openCaseOf(caseId, schemeId),
  };
}

// The page takes each action. The counts are made up.
function casePorts({ context }: E6Case, onRequest: (request: CaseRequest) => void): ChatPorts {
  const name = "Synthetic E6 scheme";
  const schemeId = context.schemeId ?? 9901;
  const read = portsWith({
    findSchemes: answers({ items: [{ schemeId, name }], full: false }),
    getScheme: answers({ schemeId, name }),
    getQuestionSet: answers(setJson as unknown),
    listEndorsements: answers({ items: [], reported: 0 }),
    listRatings: answers([]),
  });
  const LISTED = { ok: true, data: { shown: 5, total: 5, notReadable: 0 } } as const;
  return {
    ...read,
    views: {
      ...read.views,
      listCases: async (request) => {
        onRequest(request);
        return LISTED;
      },
      findCases: async (text) => {
        onRequest({ kind: "search-clients", text });
        return { ok: true, data: { client: { found: 1, more: false } } };
      },
      openCase: async (caseId) => {
        onRequest({ kind: "open-case", caseId });
        return { ok: true, data: { schemeId } };
      },
      proposeStatus: async ({ status, caseId }) => {
        if (!context.canWrite) return { ok: false, refused: NO_WRITE };
        onRequest({ kind: "propose-status", status, ...(caseId === undefined ? {} : { caseId }) });
        return { ok: true, data: { proposal: 2, warnings: 1, blocked: false } };
      },
    },
  };
}

type Request = Parameters<typeof runTurn>[0]["request"];

export async function chatCaseLine(c: E6Case, base: string, chatHash: string, request?: Request, run: typeof runTurn = runTurn): Promise<ChatCaseLine> {
  let value = NO_CALL;
  const state = stateOf(c);
  const ports = casePorts(c, (made) => {
    value = made;
  });
  const messages = [...(state.scheme ? openSchemeMessages(state, "page-0", false) : []), { role: "user" as const, content: c.request }];
  // An open of a case can be the first step of a proposal, so the turn goes on after it.
  const { text, tools, modelCalls, error }: TurnResult = await run({ messages, state, ports, mode: "fast", base, today: c.context.today, request, until: () => value.kind !== "none" && value.kind !== "open-case" });
  return { caseId: c.id, chatHash, value, tools, text, modelCalls, ...(error ? { error } : {}) };
}

// An error is a fault of the setup or the platform, so its case is not in the score.
export type ChatCaseSummary = { cases: number; errors: string[]; totals: E6RunScore["totals"]; status: E6RunScore["status"]; wrong: { id: string; request: string; value: CaseRequest; text: string }[] };

export function chatCaseSummary(lines: readonly ChatCaseLine[], cases: readonly E6Case[]): ChatCaseSummary {
  const last = new Map(lines.map((line) => [line.caseId, line]));
  const good = cases.filter(({ id }) => last.has(id) && last.get(id)?.error === undefined);
  const { cases: scores, totals, status } = scoreRun(good, new Map(good.map(({ id }) => [id, { value: last.get(id)?.value }])));
  return {
    cases: good.length,
    errors: cases.filter(({ id }) => last.get(id)?.error !== undefined).map(({ id }) => id),
    totals,
    status,
    wrong: good.flatMap(({ id, request }, index) => (scores[index].fields ? [] : [{ id, request, value: last.get(id)!.value, text: last.get(id)!.text }])),
  };
}
