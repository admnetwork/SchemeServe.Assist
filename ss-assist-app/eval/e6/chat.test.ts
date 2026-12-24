import { describe, expect, it } from "vitest";
import type { ChatPorts, ChatState } from "../../src/domain/chat/tool";
import { runCall } from "../../src/domain/chat/registry";
import type { ChatTurn, TurnResult } from "../e7/run";
import casesJson from "./cases.json";
import { chatCaseLine, chatCaseSummary, stateOf } from "./chat";
import type { E6Case } from "./score";

// E6 through the chat (slice 13 Task 17). No model runs: a double makes the calls of the model.

const CASES = casesJson as E6Case[];
const caseOf = (id: string) => CASES.find((c) => c.id === id)!;
type Call = [string, unknown];

const model = (...calls: Call[]) => async ({ messages, state, ports, until }: ChatTurn): Promise<TurnResult> => {
  const said = messages.flatMap((message) => (message.role === "user" ? [message.content] : []));
  const tools: string[] = [];
  for (const [name, args] of calls) {
    if (until?.()) break;
    const outcome = await runCall({ id: "c1", name, arguments: JSON.stringify(args) }, { ...state, said } as ChatState, ports as ChatPorts);
    tools.push(`${name}: ${outcome.line}`);
  }
  return { text: "Made-up reply.", tools, modelCalls: 1 };
};
const line = (id: string, ...calls: Call[]) => chatCaseLine(caseOf(id), "http://localhost:1", "h", undefined, model(...calls));

describe("E6 through the chat", () => {
  it("gives the request of each tool", async () => {
    expect((await line("e6-list-02", ["list_cases", { statuses: ["On Cover"] }])).value).toEqual({ kind: "list-scheme-cases", statuses: ["On Cover"] });
    expect((await line("e6-search-01", ["search_clients", { text: "Pemberton" }])).value).toEqual({ kind: "search-clients", text: "Pemberton" });
    expect((await line("e6-open-03", ["open_case", { caseId: 915502 }])).value).toEqual({ kind: "open-case", caseId: 915502 });
    expect((await line("e6-status-02", ["propose_status_change", { status: "NTU" }])).value).toEqual({ kind: "propose-status", status: "NTU" });
  });

  it("takes the proposal after an open of its case, and not the open", async () => {
    const reply = await line("e6-status-01", ["open_case", { caseId: 913377 }], ["propose_status_change", { status: "On Cover", caseId: 913377 }]);
    expect(reply.value).toEqual({ kind: "propose-status", status: "On Cover", caseId: 913377 });
  });

  it("gives none for a turn with no call, and for a call that code refuses", async () => {
    expect((await line("e6-none-06")).value).toMatchObject({ kind: "none" });
    expect((await line("e6-status-02", ["propose_status_change", { status: "Lapsed" }])).value).toMatchObject({ kind: "none" });
    expect((await line("e6-none-01", ["propose_status_change", { status: "On Cover" }])).value).toMatchObject({ kind: "none" });
    expect((await line("e6-none-02", ["propose_status_change", { status: "NTU", caseId: 912345 }])).value).toMatchObject({ kind: "none" });
  });

  it("opens nothing for words that ask for no change, also when the model calls the tool", async () => {
    const reply = await line("e6-none-06", ["propose_status_change", { status: "Declined" }]);
    expect(reply.value).toMatchObject({ kind: "none" });
    expect(chatCaseSummary([reply], CASES)).toMatchObject({ cases: 1, errors: [], totals: { wrongAction: { count: 0, of: 1 } } });
  });

  it("gives the date of the fixture to the chat", async () => {
    let today: string | undefined;
    await chatCaseLine(caseOf("e6-list-01"), "http://localhost:1", "h", undefined, async (turn) => {
      today = turn.today;
      return { text: "", tools: [], modelCalls: 1 };
    });
    expect(today).toBe("2026-11-26");
  });

  it("sends the same facts of the open case as the page, also after open_case", async () => {
    const facts = async (id: string, ...replies: unknown[][]) => {
      const sent: unknown[] = [];
      await chatCaseLine(caseOf(id), "http://localhost:1", "h", async (_url, init) => {
        const { caseOpen, caseShared } = JSON.parse(String(init.body));
        sent.push([caseOpen, caseShared]);
        return new Response((replies.shift() ?? [{ type: "end", end: "complete", calls: [] }]).map((event) => `${JSON.stringify(event)}\n`).join(""));
      });
      return sent;
    };
    expect(await facts("e6-status-13")).toEqual([[true, false]]);
    const open = [{ type: "end", end: "complete", calls: [{ id: "c1", name: "open_case", arguments: '{"caseId":915502}' }] }];
    expect(await facts("e6-status-05", open)).toEqual([[false, false], [true, false]]);
  });

  it("gives the page of the fixture, with no source of the case on", () => {
    expect(stateOf(caseOf("e6-open-03"))).toMatchObject({ environment: "dev", scheme: undefined, openCase: undefined });
    expect(stateOf(caseOf("e6-status-02"))).toMatchObject({ scheme: { schemeId: 9901 }, openCase: { caseId: 912345 }, shares: { scheme: 1, case: 0, submission: 0 } });
  });

  it("keeps an error apart from the score", async () => {
    const failed = await chatCaseLine(caseOf("e6-open-01"), "http://localhost:1", "h", undefined, async () => ({ text: "", tools: [], modelCalls: 1, error: "busy" }));
    expect(chatCaseSummary([failed], CASES)).toMatchObject({ cases: 0, errors: ["e6-open-01"] });
  });
});
