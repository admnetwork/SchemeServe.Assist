import { describe, expect, it } from "vitest";
import { ChatRead, SseReader, type At } from "./chat-probe-read";

// Each stream is synthetic. The shapes are the OpenAI-compatible chunks and the older Workers AI { response } parts.
// The probe records which one GLM 5.3 sends.

const at = (worker: number): At => ({ worker, client: worker + 5 });

const chunk = (delta: unknown, finish: string | null = null, extra: object = {}) =>
  `data: ${JSON.stringify({ id: "c1", choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;

const USAGE = {
  prompt_tokens: 900,
  completion_tokens: 120,
  total_tokens: 1020,
  prompt_tokens_details: { cached_tokens: 64 },
  completion_tokens_details: { reasoning_tokens: 80 },
};

function readAll(texts: string[]) {
  const read = new ChatRead();
  texts.forEach((text, index) => read.push(text, at((index + 1) * 10)));
  read.end(at((texts.length + 1) * 10));
  return read.result();
}

describe("SseReader", () => {
  it("joins an event that arrives in pieces, and splits two events that arrive together", () => {
    const reader = new SseReader();
    expect(reader.push('data: {"a"')).toEqual([]);
    expect(reader.push(':1}\n\ndata: {"b":2}\n\nda')).toEqual(['{"a":1}', '{"b":2}']);
    expect(reader.push("ta: [DONE]\n\n")).toEqual(["[DONE]"]);
    expect(reader.end()).toEqual([]);
  });

  it("reads CRLF lines that are split between the two characters, joins data lines, and ignores comments", () => {
    const reader = new SseReader();
    expect(reader.push(": keep-alive\r\n\r\nevent: x\r\ndata: one\r")).toEqual([]);
    expect(reader.push("\ndata: two\r\n\r\n")).toEqual(["one\ntwo"]);
  });

  it("gives the last event when the stream ends without a blank line", () => {
    const reader = new SseReader();
    expect(reader.push("data: last")).toEqual([]);
    expect(reader.end()).toEqual(["last"]);
  });
});

describe("ChatRead", () => {
  it("reads reasoning, text, two tool calls, the finish reason, and the token counts, with the time of each first part", () => {
    const result = readAll([
      chunk({ role: "assistant", content: "" }),
      chunk({ reasoning_content: "Think." }),
      chunk({ content: "I will " }),
      chunk({ content: "look." }),
      chunk({ tool_calls: [{ index: 0, id: "a", type: "function", function: { name: "search_rules", arguments: "" } }] }),
      chunk({ tool_calls: [{ index: 0, function: { arguments: '{"text":' } }] }),
      chunk({ tool_calls: [{ index: 0, function: { arguments: '"roof"}' } }, { index: 1, id: "b", type: "function", function: { name: "read_page", arguments: '{"name":"Premises"}' } }] }),
      chunk({}, "tool_calls"),
      `data: ${JSON.stringify({ id: "c1", choices: [], usage: USAGE })}\n\n`,
      "data: [DONE]\n\n",
    ]);
    expect(result).toMatchObject({
      parts: 9,
      text: "I will look.",
      reasoningChars: 6,
      reasoningFields: ["reasoning_content"],
      toolCalls: [
        { id: "a", name: "search_rules", arguments: '{"text":"roof"}', pieces: 3, valid: true },
        { id: "b", name: "read_page", arguments: '{"name":"Premises"}', pieces: 1, valid: true },
      ],
      finishReason: "tool_calls",
      tokens: { promptTokens: 900, cachedPromptTokens: 64, completionTokens: 120, reasoningTokens: 80 },
      usageParts: 1,
      usageInLastPart: true,
      done: true,
      unparsed: 0,
      errorParts: 0,
    });
    expect(result.first).toEqual({ part: at(10), reasoning: at(20), text: at(30), toolCall: at(50) });
    expect(result.last).toEqual(at(90));
  });

  it("says that the last part has no token counts when a part follows them, or when none has them", () => {
    expect(readAll([chunk({ content: "Hi" }, null, { usage: USAGE }), chunk({}, "stop")])).toMatchObject({ usageParts: 1, usageInLastPart: false, done: false });
    expect(readAll([chunk({ content: "Hi" }, "stop", { usage: null })])).toMatchObject({ tokens: null, usageParts: 0, usageInLastPart: false });
  });

  it("does not count white space as the first text, but keeps it in the text", () => {
    const result = readAll([chunk({ content: "\n" }), chunk({ content: "Yes" })]);
    expect(result.first.text).toEqual(at(20));
    expect(result.text).toBe("\nYes");
  });

  it("marks a tool call whose arguments are not a JSON object", () => {
    const result = readAll([chunk({ tool_calls: [{ index: 0, id: "a", function: { name: "read_rule", arguments: '{"id":' } }] }, "tool_calls")]);
    expect(result.toolCalls).toEqual([{ id: "a", name: "read_rule", arguments: '{"id":', pieces: 1, valid: false }]);
  });

  it("reads the older Workers AI parts, with response text and whole tool calls", () => {
    const result = readAll(['data: {"response":"Hello"}\n\n', 'data: {"response":"","tool_calls":[{"name":"read_rule","arguments":{"id":"R-12"}}]}\n\n']);
    expect(result.text).toBe("Hello");
    expect(result.toolCalls).toEqual([{ id: null, name: "read_rule", arguments: '{"id":"R-12"}', pieces: 1, valid: true }]);
  });

  it("counts a part that is not JSON, and an error part, and reads on", () => {
    const result = readAll(["data: {oops\n\n", 'data: {"error":{"message":"synthetic"}}\n\n', chunk({ content: "ok" }, "stop")]);
    expect(result).toMatchObject({ unparsed: 1, errorParts: 1, text: "ok", finishReason: "stop" });
  });

  it("lists each different shape once, with its count and its first part", () => {
    const { shapes } = readAll([chunk({ content: "a" }), chunk({ content: "b" }), chunk({}, "stop")]);
    expect(shapes).toEqual([
      { shape: "{id:string,choices:[{index:number,delta:{content:string},finish_reason:null}]}", count: 2, firstPart: 1 },
      { shape: "{id:string,choices:[{index:number,delta:{},finish_reason:string}]}", count: 1, firstPart: 3 },
    ]);
  });

  it("reads one complete reply that is not a stream", () => {
    const read = new ChatRead();
    read.value({ choices: [{ message: { content: "Whole", tool_calls: [] }, finish_reason: "stop" }], usage: USAGE }, at(70));
    expect(read.result()).toMatchObject({ text: "Whole", finishReason: "stop", parts: 1, usageInLastPart: true, first: { text: at(70), toolCall: null } });
  });
});
