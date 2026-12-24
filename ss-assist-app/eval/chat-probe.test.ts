import { describe, expect, it } from "vitest";
import { FakeAi, platformError, type FakeAiStep } from "../test/fake-ai";
import { CHAT_SCENARIOS, chatProbeHash, chatProbeResponse, toolResult, type ProbeLine } from "./chat-probe";
import worker from "./worker";

const MODEL = "@cf/zai-org/glm-5.3";

function streamOf(pieces: (string | Uint8Array)[], failure?: Error): ReadableStream<Uint8Array> {
  const left = [...pieces];
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = left.shift();
      if (next !== undefined) controller.enqueue(typeof next === "string" ? new TextEncoder().encode(next) : next);
      else if (failure !== undefined) controller.error(failure);
      else controller.close();
    },
  });
}

async function call(body: unknown, steps: FakeAiStep[]) {
  const ai = new FakeAi(steps);
  const request = new Request("http://localhost:8790/chat-probe", { method: "POST", body: JSON.stringify(body) });
  const response = await worker.fetch(request, { AI: ai, AI_MODEL: MODEL });
  const text = await response.text();
  const lines = response.status === 200 ? text.trim().split("\n").map((line) => JSON.parse(line) as ProbeLine) : [];
  return { ai, status: response.status, lines, text };
}

describe("POST /chat-probe", () => {
  it("streams the raw parts with their times, and sends the tools, the effort, and no output cap", async () => {
    const { ai, status, lines } = await call({ scenario: "rounds", effort: "high" }, [{ reply: streamOf(["data: a\n\n", "data: b\n\n"]) }]);
    expect(status).toBe(200);
    expect(lines[0]).toEqual({ type: "start", model: MODEL, promptHash: await chatProbeHash() });
    expect(lines[1]).toMatchObject({ type: "open", stream: true });
    expect(lines.slice(2)).toMatchObject([{ type: "part", text: "data: a\n\n" }, { type: "part", text: "data: b\n\n" }, { type: "end" }]);
    expect(lines.slice(1).every((line) => "atMs" in line && line.atMs >= 0)).toBe(true);

    const inputs = ai.calls[0]!.inputs;
    expect(ai.calls[0]!.model).toBe(MODEL);
    expect(inputs).toMatchObject({ stream: true, stream_options: { include_usage: true }, reasoning_effort: "high", tool_choice: "auto" });
    expect((inputs.tools as unknown[]).length).toBeGreaterThan(1);
    expect(inputs).not.toHaveProperty("max_tokens");
    expect(inputs).not.toHaveProperty("max_completion_tokens");
  });

  it("adds the history of the conversation after the messages of the scenario", async () => {
    const history = [
      { role: "assistant", content: null, tool_calls: [{ id: "a", type: "function", function: { name: "read_rule", arguments: '{"id":"R-12"}' } }] },
      { role: "tool", tool_call_id: "a", content: "Rule R-12" },
    ];
    const { ai } = await call({ scenario: "rounds", effort: "max", history }, [{ reply: streamOf([]) }]);
    const messages = ai.calls[0]!.inputs.messages as { role: string }[];
    expect(messages.map((message) => message.role)).toEqual(["system", "user", "assistant", "tool"]);
    expect(messages.slice(2)).toEqual(history);
  });

  it("does not ask for the token counts in the scenario that tests their default, and sends no tools in the long scenario", async () => {
    const noUsage = await call({ scenario: "answer-no-usage", effort: "low" }, [{ reply: streamOf([]) }]);
    expect(noUsage.ai.calls[0]!.inputs).not.toHaveProperty("stream_options");
    const long = await call({ scenario: "long", effort: "max" }, [{ reply: streamOf([]) }]);
    expect(long.ai.calls[0]!.inputs).not.toHaveProperty("tools");
    expect(long.ai.calls[0]!.inputs).not.toHaveProperty("tool_choice");
  });

  it("keeps a character whose bytes arrive in two pieces", async () => {
    const bytes = new TextEncoder().encode("£");
    const { lines } = await call({ scenario: "answer", effort: "low" }, [{ reply: streamOf([bytes.slice(0, 1), bytes.slice(1)]) }]);
    expect(lines.flatMap((line) => (line.type === "part" ? [line.text] : [])).join("")).toBe("£");
  });

  it("gives a reply that is not a stream as one reply line", async () => {
    const reply = { choices: [{ message: { content: "Whole" } }] };
    const { lines } = await call({ scenario: "answer", effort: "low" }, [{ whole: reply }]);
    expect(lines.slice(1)).toMatchObject([{ type: "open", stream: false }, { type: "reply", value: reply }, { type: "end" }]);
  });

  it("gives an error line with numbers and no platform text, before the stream and during it", async () => {
    const before = await call({ scenario: "answer", effort: "low" }, [{ error: platformError(429, "3040: secret platform text") }]);
    expect(before.lines.at(-1)).toMatchObject({ type: "error", error: "rate-limited", status: 429, code: 3040, duringStream: false });
    const during = await call({ scenario: "answer", effort: "low" }, [{ reply: streamOf(["data: a\n\n"], platformError(504, "secret platform text")) }]);
    expect(during.lines.map((line) => line.type)).toEqual(["start", "open", "part", "error"]);
    expect(during.lines.at(-1)).toMatchObject({ error: "unavailable", status: 504, duringStream: true });
    expect(before.text + during.text).not.toContain("secret");
  });

  it("sends a tick while the model is silent, and stops the model stream when the runner leaves", async () => {
    let cancelled = false;
    const silent = new ReadableStream<Uint8Array>({ cancel: () => void (cancelled = true) });
    const response = await chatProbeResponse({ AI: new FakeAi([{ reply: silent }]), AI_MODEL: MODEL }, { scenario: "answer", effort: "low" }, 5);
    const reader = response.body!.getReader();
    let text = "";
    while (!text.includes('"tick"')) text += new TextDecoder().decode((await reader.read()).value);
    await reader.cancel();
    await new Promise((done) => setTimeout(done, 0));
    expect(cancelled).toBe(true);
  });

  it.each([
    [{ scenario: "other", effort: "low" }],
    [{ scenario: "answer", effort: "medium" }],
    [{ scenario: "answer", effort: "low", extra: 1 }],
    [{ scenario: "answer", effort: "low", history: [{ role: "system", content: "x" }] }],
    [[]],
  ])("refuses the body %j and makes no call", async (body) => {
    const { ai, status } = await call(body, []);
    expect(status).toBe(400);
    expect(ai.calls).toEqual([]);
  });

  it("answers no binding with an error line, and another method with 405", async () => {
    const response = await chatProbeResponse({ AI_MODEL: MODEL }, { scenario: "answer", effort: "low" });
    expect(await response.text()).toContain('"error":"no-binding"');
    expect((await worker.fetch(new Request("http://localhost:8790/chat-probe"), {})).status).toBe(405);
  });
});

describe("the scenarios", () => {
  it("give the long question its own system message, which does not ask for a short answer or name the open scheme", async () => {
    const { ai } = await call({ scenario: "long", effort: "max" }, [{ reply: streamOf([]) }]);
    const [system, user] = ai.calls[0]!.inputs.messages as { role: string; content: string }[];
    expect(system!.role).toBe("system");
    expect(system!.content).not.toMatch(/short|Lantern/i);
    expect(user!.content).toContain("Case 1 to Case 200");
    expect(user!.content).toMatch(/never offer to continue/i);
  });

  it("ask for two reads that do not depend on each other in the smoke call", () => {
    expect(CHAT_SCENARIOS.smoke.question).toContain("Premises");
    expect(CHAT_SCENARIOS.smoke.question).toContain("thatched");
  });

  it("need three rounds of reads: only the last read gives the approval code", () => {
    const search = toolResult("search_rules", '{"text":"thatched roof"}');
    const rule = toolResult("read_rule", '{"id":"R-12"}');
    const endorsement = toolResult("read_endorsement", '{"id":"E-07"}');
    const code = CHAT_SCENARIOS.rounds.expects!;
    expect(search).toContain("R-12");
    expect(search).not.toContain("E-07");
    expect(rule).toContain("E-07");
    expect(endorsement).toContain(code);
    expect(CHAT_SCENARIOS.rounds.question + search + rule).not.toContain(code);
  });

  it("answer a call that is not known, or that has broken arguments, with a fixed text", () => {
    expect(toolResult("delete_rule", "{}")).toMatch(/no tool/i);
    expect(toolResult("read_rule", '{"id":')).toMatch(/arguments/i);
    expect(toolResult("read_rule", '{"id":"R-99"}')).toMatch(/no rule/i);
  });
});
