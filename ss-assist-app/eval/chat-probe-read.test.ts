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

  const whole = (id: string | undefined, name: string, args: unknown, index?: number) =>
    chunk({ tool_calls: [{ ...(index === undefined ? {} : { index }), ...(id === undefined ? {} : { id }), type: "function", function: { name, arguments: JSON.stringify(args) } }] });

  it.each([
    ["no index", undefined],
    ["the index 0 on both", 0],
  ])("keeps two whole tool calls in separate parts apart, with %s", (_name, index) => {
    const result = readAll([whole("a", "search_rules", { text: "roof" }, index), whole("b", "read_page", { name: "Premises" }, index)]);
    expect(result.toolCalls).toMatchObject([
      { id: "a", name: "search_rules", arguments: '{"text":"roof"}', valid: true },
      { id: "b", name: "read_page", arguments: '{"name":"Premises"}', valid: true },
    ]);
  });

  it("keeps two whole tool calls with no id and no index apart", () => {
    const result = readAll([whole(undefined, "read_rule", { id: "R-12" }), whole(undefined, "read_page", { name: "Premises" })]);
    expect(result.toolCalls.map((call) => [call.name, call.valid])).toEqual([["read_rule", true], ["read_page", true]]);
  });

  it("joins the pieces of one call when each piece repeats its id, and after a second call with the same index", () => {
    const piece = (id: string | undefined, args: string) => chunk({ tool_calls: [{ index: 0, ...(id === undefined ? {} : { id }), function: { name: "read_rule", arguments: args } }] });
    const result = readAll([piece("a", '{"id":'), piece("a", '"R-12"}'), piece("b", '{"id":'), piece(undefined, '"R-13"}')]);
    expect(result.toolCalls.map((call) => [call.id, call.arguments])).toEqual([["a", '{"id":"R-12"}'], ["b", '{"id":"R-13"}']]);
  });

  it.each([
    ["delta.content:[{type:string,text:string}]", chunk({ content: [{ type: "text", text: "Hi" }] })],
    ["delta.thinking:string", chunk({ thinking: "Hm" })],
    ["delta.reasoning:{text:string}", chunk({ reasoning: { text: "Hm" } })],
    ["delta.tool_calls:{name:string}", chunk({ tool_calls: { name: "x" } })],
    ["part:{type:string,text:string}", 'data: {"type":"text","text":"Hi"}\n\n'],
    ["line outside an event", '{"response":"Hi"}\n'],
  ])("lists content in a shape that it does not know: %s", (name, text) => {
    expect(readAll([text]).unknown).toEqual([name]);
  });

  it("lists no unknown content for a part with empty fields, a role, or token counts only", () => {
    const usage = `data: ${JSON.stringify({ choices: [], usage: USAGE })}\n\n`;
    expect(readAll([chunk({ role: "assistant", content: null, refusal: null, tool_calls: [], reasoning_content: "" }), chunk({}, "stop"), usage, ": ping\n\n", "event: x\nid: 1\n\n"]).unknown).toEqual([]);
  });

  // The exact shape of the parts that GLM 5.3 sent in the smoke run of 2026-12-24. The text and the ids are made up.
  it("reads the parts of GLM 5.3: both reasoning fields once, calls by index, and the total in the last part", () => {
    const usage = (prompt: number, completion: number) => ({ prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion, prompt_tokens_details: { cached_tokens: 0 }, neurons: 2.4 });
    const event = (value: object) => `data: ${JSON.stringify(value)}\n\n`;
    const head = { id: "chatcmpl-1", object: "chat.completion.chunk", created: 1798000000, model: "@cf/zai-org/glm-5.3" };
    const glm = (delta: object, completion: number, end: object = { finish_reason: null, token_ids: null }) =>
      event({ ...head, choices: [{ index: 0, delta, logprobs: null, ...end }], usage: usage(0, completion), p: "abc123" });
    const result = readAll([
      event({ ...head, choices: [{ index: 0, delta: { role: "assistant", content: "" }, logprobs: null, finish_reason: null }], usage: usage(600, 0), prompt_token_ids: null, prompt_text: null, p: "abc" }),
      glm({ reasoning: "Two reads.", reasoning_content: "Two reads." }, 3),
      glm({ content: "I will", reasoning: " Go.", reasoning_content: " Go." }, 4),
      glm({ content: " read both." }, 3),
      glm({ tool_calls: [{ id: "tool-a", type: "function", index: 0, function: { name: "read_page" } }] }, 5),
      glm({ tool_calls: [{ index: 0, function: { arguments: '{"name": "Premises"}' } }] }, 6),
      glm({ tool_calls: [{ id: "tool-b", type: "function", index: 1, function: { name: "search_rules" } }] }, 6),
      glm({ tool_calls: [{ index: 1, function: { arguments: '{"text": "thatched"}' } }] }, 6, { finish_reason: "tool_calls", stop_reason: 154829, token_ids: null }),
      event({ ...head, choices: [], usage: usage(0, 0), p: "abc" }),
      event({ response: "", usage: usage(600, 33) }),
      "data: [DONE]\n\n",
    ]);
    expect(result).toMatchObject({
      text: "I will read both.",
      textParts: 2,
      reasoningChars: "Two reads. Go.".length,
      reasoningFields: ["reasoning_content", "reasoning"],
      toolCalls: [
        { id: "tool-a", name: "read_page", arguments: '{"name": "Premises"}', pieces: 2, valid: true },
        { id: "tool-b", name: "search_rules", arguments: '{"text": "thatched"}', pieces: 2, valid: true },
      ],
      finishReason: "tool_calls",
      tokens: { promptTokens: 600, cachedPromptTokens: 0, completionTokens: 33 },
      usageInLastPart: true,
      done: true,
      unknown: [],
      unparsed: 0,
    });
    expect(result.first).toMatchObject({ part: at(10), reasoning: at(20), text: at(30), toolCall: at(50) });
    expect(result.lastText).toEqual(at(40));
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
