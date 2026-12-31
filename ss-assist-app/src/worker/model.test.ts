import { describe, expect, it } from "vitest";
import {
  callPart,
  choicesReply,
  deltaPart,
  FakeAi,
  fakeStream,
  firstPart,
  platformError,
  reasoningPart,
  responseReply,
  SSE_DONE,
  sse,
  textPart,
  toolCallsReply,
  totalParts,
  traditionalToolCallsReply,
  withUsage,
} from "../../test/fake-ai";
import {
  ModelError,
  ModelStopped,
  REASONING_EFFORTS,
  workersAiModel,
  type ChatListener,
  type ChatRequest,
  type ModelCallReport,
  type ModelErrorKind,
  type ModelOutput,
  type ModelRequest,
} from "./model";
import { findPersonalRequest } from "./prompts/find-personal";
import { readPageRequest } from "./prompts/read-page";

const MODEL = "@cf/zai-org/glm-5.3";
const MESSAGES = [
  { role: "system" as const, content: "Restate the message." },
  { role: "user" as const, content: "Hello there" },
];

// Each chat model call streams, and asks for the total of the tokens.
const STREAM = { stream: true, stream_options: { include_usage: true } };

function clock(...times: number[]): () => number {
  return () => times.shift() ?? 0;
}

async function kindOf(promise: Promise<unknown>): Promise<ModelErrorKind> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ModelError);
    return (error as ModelError).kind;
  }
  throw new Error("The call did not fail.");
}

describe("workersAiModel", () => {
  it("sends only the messages, with no output cap and no reasoning cap", async () => {
    const ai = new FakeAi([{ reply: responseReply("Hi") }]);
    await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "echo", messages: MESSAGES });
    expect(ai.calls).toEqual([{ model: MODEL, inputs: { messages: MESSAGES, ...STREAM } }]);
    expect(Object.keys(ai.calls[0]!.inputs)).toEqual(["messages", "stream", "stream_options"]);
  });

  it("reads the text of a traditional reply", async () => {
    const ai = new FakeAi([{ reply: responseReply("Hi from response") }]);
    const reply = await workersAiModel({ AI: ai, AI_MODEL: MODEL }, clock(1000, 1250)).run({ task: "echo", messages: MESSAGES });
    expect(reply).toEqual({ text: "Hi from response", model: MODEL, durationMs: 250 });
  });

  it("reads the text of a chat completion reply", async () => {
    const ai = new FakeAi([{ reply: choicesReply("Hi from choices") }]);
    const reply = await workersAiModel({ AI: ai, AI_MODEL: MODEL }, clock(5, 45)).run({ task: "echo", messages: MESSAGES });
    expect(reply).toEqual({ text: "Hi from choices", model: MODEL, durationMs: 40 });
  });

  it("reads choices when response is null", async () => {
    const ai = new FakeAi([{ reply: { response: null, ...choicesReply("Hi from choices") } }]);
    const reply = await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "echo", messages: MESSAGES });
    expect(reply.text).toBe("Hi from choices");
  });

  it("gives no-binding when env.AI is absent", async () => {
    expect(await kindOf(workersAiModel({ AI_MODEL: MODEL }).run({ task: "echo", messages: MESSAGES }))).toBe("no-binding");
  });

  it("gives failed when AI_MODEL is absent, and makes no call", async () => {
    const ai = new FakeAi([]);
    expect(await kindOf(workersAiModel({ AI: ai }).run({ task: "echo", messages: MESSAGES }))).toBe("failed");
    expect(ai.calls).toEqual([]);
  });

  it.each([
    [platformError(429), "rate-limited"],
    [new Error("AiError: 3040: Capacity temporarily exceeded, please try again."), "rate-limited"],
    [new Error("Too many requests"), "rate-limited"],
    [platformError(502), "unavailable"],
    [platformError(503), "unavailable"],
    [platformError(504), "unavailable"],
    [new Error("The request timed out"), "unavailable"],
    [Object.assign(new Error("aborted"), { name: "TimeoutError" }), "unavailable"],
    [Object.assign(new Error("The operation was aborted"), { name: "AbortError" }), "unavailable"],
    [new Error("boom"), "failed"],
    ["not an error", "failed"],
  ] as const)("maps the platform error %s to %s", async (error, kind) => {
    const ai = new FakeAi([{ error }]);
    expect(await kindOf(workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "echo", messages: MESSAGES }))).toBe(kind);
  });

  it.each([
    ["no text field", {}],
    ["null", null],
    ["an empty response", responseReply("   ")],
    ["a response that is not a string", { response: { answer: 1 } }],
    ["a null chat content", choicesReply(null)],
    ["no choices", { choices: [] }],
  ])("gives bad-reply for %s", async (_name, reply) => {
    const ai = new FakeAi([{ reply }]);
    expect(await kindOf(workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "echo", messages: MESSAGES }))).toBe("bad-reply");
  });

  // Task 9o (Nic, 2026-11-29): the error keeps the HTTP status and the Workers AI error code as numbers only.
  async function errorOf(error: unknown): Promise<ModelError> {
    const ai = new FakeAi([{ error }]);
    try {
      await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "echo", messages: MESSAGES });
    } catch (caught) {
      expect(caught).toBeInstanceOf(ModelError);
      return caught as ModelError;
    }
    throw new Error("The call did not fail.");
  }

  it.each([
    ["a code in the message after the error name", platformError(500, "AiError: 5007: Synthetic platform text"), "failed", 500, 5007],
    ["a code at the start of the message", new Error("3040: Capacity temporarily exceeded, please try again."), "rate-limited", undefined, 3040],
    ["a number code field", Object.assign(new Error("Synthetic platform text"), { code: 5007 }), "failed", undefined, 5007],
    ["a text code field of 4 digits", Object.assign(new Error("Synthetic platform text"), { code: "3040", status: 429 }), "rate-limited", 429, 3040],
    ["a status only", platformError(504), "unavailable", 504, undefined],
    ["no status and no code", new Error("boom"), "failed", undefined, undefined],
    ["digits inside the message only", new Error("Synthetic text with 4105 and 2026 in it"), "failed", undefined, undefined],
    ["digits after a name and a phrase", new Error("Error: Invalid input: 2024: Synthetic text"), "failed", undefined, undefined],
    ["digits after two error names", new Error("Error: Invalid: 2024: Synthetic text"), "failed", undefined, undefined],
    ["a code field that is not 4 digits", Object.assign(new Error("x"), { code: 42, status: 99 }), "failed", undefined, undefined],
    ["a code field with text", Object.assign(new Error("x"), { code: "5007 Synthetic", status: "500" }), "failed", undefined, undefined],
    ["a thrown text", "AiError: 5007: Synthetic platform text", "failed", undefined, 5007],
  ] as const)("keeps the status and the code of %s as numbers only", async (_name, error, kind, status, code) => {
    const failure = await errorOf(error);
    expect(failure.kind).toBe(kind);
    expect(failure.status).toBe(status);
    expect(failure.code).toBe(code);
  });

  it("keeps no platform text in any field of the error", async () => {
    const failure = await errorOf(Object.assign(platformError(500, "AiError: 5007: Synthetic secret text"), { code: 5007, detail: "Synthetic secret text" }));
    expect(failure.code).toBe(5007);
    const fields = JSON.stringify({ ...failure, message: failure.message, name: failure.name });
    expect(fields).not.toContain("Synthetic secret text");
    expect(fields).not.toContain("AiError");
    expect(Object.keys(failure).sort()).toEqual(["code", "kind", "name", "status"]);
  });

  it("puts no platform text in the error message", async () => {
    const ai = new FakeAi([{ error: platformError(502, "upstream said: secret prompt text") }]);
    try {
      await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "echo", messages: MESSAGES });
    } catch (error) {
      expect((error as Error).message).not.toContain("secret prompt text");
      return;
    }
    throw new Error("The call did not fail.");
  });
});

const SCHEMA = {
  type: "object",
  properties: { op: { type: "string" } },
  required: ["op"],
};
const TOOLS: ModelOutput = { method: "tools", name: "propose_change", schema: SCHEMA };
const RESPONSE_FORMAT: ModelOutput = { method: "response_format", name: "one_change", schema: SCHEMA };
const JSON_TEXT: ModelOutput = { method: "json" };
const CAP_KEYS = ["max_tokens", "max_completion_tokens", "reasoning_effort"];

describe("workersAiModel output methods", () => {
  it("sends the schema as one function tool with tool_choice required", async () => {
    const ai = new FakeAi([{ reply: toolCallsReply([{ name: "propose_change", arguments: '{"op":"duplicate"}' }]) }]);
    await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output: TOOLS });
    expect(ai.calls[0]!.inputs).toEqual({
      messages: MESSAGES,
      tools: [{ type: "function", function: { name: "propose_change", parameters: SCHEMA } }],
      tool_choice: "required",
      parallel_tool_calls: false,
      ...STREAM,
    });
  });

  it("sends the schema as a json_schema response_format", async () => {
    const ai = new FakeAi([{ reply: choicesReply('{"op":"duplicate"}') }]);
    await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output: RESPONSE_FORMAT });
    expect(ai.calls[0]!.inputs).toEqual({
      messages: MESSAGES,
      response_format: { type: "json_schema", json_schema: { name: "one_change", schema: SCHEMA } },
      ...STREAM,
    });
  });

  it("sends only the messages for the json method", async () => {
    const ai = new FakeAi([{ reply: choicesReply('{"op":"duplicate"}') }]);
    await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output: JSON_TEXT });
    expect(ai.calls[0]!.inputs).toEqual({ messages: MESSAGES, ...STREAM });
  });

  it.each([
    ["tools", TOOLS, toolCallsReply([{ name: "propose_change", arguments: '{"op":"duplicate"}' }])],
    ["response_format", RESPONSE_FORMAT, choicesReply('{"op":"duplicate"}')],
    ["json", JSON_TEXT, choicesReply('{"op":"duplicate"}')],
  ] as const)("sends no output cap and no reasoning cap for the %s method", async (_name, output, reply) => {
    const ai = new FakeAi([{ reply }]);
    await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output });
    for (const key of CAP_KEYS) expect(ai.calls[0]!.inputs).not.toHaveProperty(key);
  });

  // T9c (Nic, 2026-11-27). Only the eval Worker sets an effort. https://developers.cloudflare.com/workers-ai/models/glm-5.3/
  it("accepts the reasoning efforts of GLM 5.3: max, high, and low", () => {
    expect(REASONING_EFFORTS).toEqual(["max", "high", "low"]);
  });

  it.each(["max", "high", "low"] as const)("sends reasoning_effort %s when the request sets it, for each output method", async (effort) => {
    const ai = new FakeAi([{ reply: choicesReply('{"op":"duplicate"}') }, { reply: choicesReply('{"op":"duplicate"}') }]);
    const model = workersAiModel({ AI: ai, AI_MODEL: MODEL });
    await model.run({ task: "e3", messages: MESSAGES, output: RESPONSE_FORMAT, effort });
    await model.run({ task: "e3", messages: MESSAGES, output: JSON_TEXT, effort });
    expect(ai.calls[0]!.inputs).toEqual({
      messages: MESSAGES,
      response_format: { type: "json_schema", json_schema: { name: "one_change", schema: SCHEMA } },
      reasoning_effort: effort,
      ...STREAM,
    });
    expect(ai.calls[1]!.inputs).toEqual({ messages: MESSAGES, reasoning_effort: effort, ...STREAM });
  });

  it("sends no reasoning_effort when the request sets none, so the model default max applies", async () => {
    const ai = new FakeAi([{ reply: choicesReply('{"op":"duplicate"}') }]);
    await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e3", messages: MESSAGES, output: RESPONSE_FORMAT, effort: undefined });
    expect(ai.calls[0]!.inputs).not.toHaveProperty("reasoning_effort");
  });

  it("reads the value of a tool call with arguments as a JSON string", async () => {
    const ai = new FakeAi([{ reply: toolCallsReply([{ name: "propose_change", arguments: '{"op":"duplicate"}' }]) }]);
    const reply = await workersAiModel({ AI: ai, AI_MODEL: MODEL }, clock(10, 30)).run({ task: "e1", messages: MESSAGES, output: TOOLS });
    expect(reply).toEqual({ text: '{"op":"duplicate"}', value: { op: "duplicate" }, model: MODEL, durationMs: 20 });
  });

  it("reads the value of a tool call with arguments as an object", async () => {
    const ai = new FakeAi([{ reply: toolCallsReply([{ name: "propose_change", arguments: { op: "duplicate" } }]) }]);
    const reply = await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output: TOOLS });
    expect(reply.value).toEqual({ op: "duplicate" });
    expect(reply.text).toBe('{"op":"duplicate"}');
  });

  it("reads the value of a traditional tool call at the top level", async () => {
    const ai = new FakeAi([{ reply: traditionalToolCallsReply([{ name: "propose_change", arguments: { op: "duplicate" } }]) }]);
    const reply = await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output: TOOLS });
    expect(reply.value).toEqual({ op: "duplicate" });
  });

  it.each([
    ["no tool call", toolCallsReply([])],
    ["text and no tool call", choicesReply('{"op":"duplicate"}')],
    ["two tool calls", toolCallsReply([{ name: "propose_change", arguments: "{}" }, { name: "propose_change", arguments: "{}" }])],
    ["a call to another tool", toolCallsReply([{ name: "other_tool", arguments: '{"op":"duplicate"}' }])],
    ["arguments that are not JSON", toolCallsReply([{ name: "propose_change", arguments: "{op: duplicate}" }])],
    ["arguments that are a JSON array", toolCallsReply([{ name: "propose_change", arguments: "[1]" }])],
    ["arguments in a code fence", toolCallsReply([{ name: "propose_change", arguments: '```json\n{"op":"duplicate"}\n```' }])],
    ["a custom tool call", { choices: [{ message: { content: null, tool_calls: [{ id: "c", type: "custom", custom: { name: "propose_change", input: "{}" } }] } }] }],
    ["a call with no arguments", { choices: [{ message: { content: null, tool_calls: [{ id: "c", type: "function", function: { name: "propose_change" } }] } }] }],
  ])("gives bad-reply for the tools method and %s", async (_name, reply) => {
    const ai = new FakeAi([{ reply }]);
    expect(await kindOf(workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output: TOOLS }))).toBe("bad-reply");
  });

  it("reads the value of a response_format reply from the chat content", async () => {
    const ai = new FakeAi([{ reply: choicesReply('{"op":"duplicate"}') }]);
    const reply = await workersAiModel({ AI: ai, AI_MODEL: MODEL }, clock(0, 7)).run({ task: "e1", messages: MESSAGES, output: RESPONSE_FORMAT });
    expect(reply).toEqual({ text: '{"op":"duplicate"}', value: { op: "duplicate" }, model: MODEL, durationMs: 7 });
  });

  it("reads the value of a response_format reply that gives response as an object", async () => {
    const ai = new FakeAi([{ reply: { response: { op: "duplicate" } } }]);
    const reply = await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output: RESPONSE_FORMAT });
    expect(reply.value).toEqual({ op: "duplicate" });
    expect(reply.text).toBe('{"op":"duplicate"}');
  });

  it("reads the value of a response_format reply that gives response as a string", async () => {
    const ai = new FakeAi([{ reply: responseReply('{"op":"duplicate"}') }]);
    const reply = await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output: RESPONSE_FORMAT });
    expect(reply.value).toEqual({ op: "duplicate" });
  });

  it.each([
    ["no content", choicesReply(null)],
    ["content that is not JSON", choicesReply("The change is a duplicate.")],
    ["content of JSON null", choicesReply("null")],
    ["a response of null", { response: null }],
    ["only a tool call", toolCallsReply([{ name: "one_change", arguments: '{"op":"duplicate"}' }])],
  ])("gives bad-reply for the response_format method and %s", async (_name, reply) => {
    const ai = new FakeAi([{ reply }]);
    expect(await kindOf(workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output: RESPONSE_FORMAT }))).toBe("bad-reply");
  });

  it("returns the text and the strict parse of a json reply", async () => {
    const ai = new FakeAi([{ reply: choicesReply(' {"op":"duplicate"} ') }]);
    const reply = await workersAiModel({ AI: ai, AI_MODEL: MODEL }, clock(1, 4)).run({ task: "e1", messages: MESSAGES, output: JSON_TEXT });
    expect(reply).toEqual({ text: ' {"op":"duplicate"} ', value: { op: "duplicate" }, model: MODEL, durationMs: 3 });
  });

  it.each([
    ["text that is not JSON", choicesReply("The change is a duplicate.")],
    ["JSON in a code fence", choicesReply('```json\n{"op":"duplicate"}\n```')],
    ["JSON with text after it", choicesReply('{"op":"duplicate"} Done.')],
    ["JSON null", choicesReply("null")],
    ["no text", choicesReply(null)],
  ])("gives bad-reply for the json method and %s", async (_name, reply) => {
    const ai = new FakeAi([{ reply }]);
    expect(await kindOf(workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output: JSON_TEXT }))).toBe("bad-reply");
  });

  it.each([
    ["no output", undefined, choicesReply("Hi")],
    ["tools", TOOLS, toolCallsReply([{ name: "propose_change", arguments: '{"op":"duplicate"}' }])],
    ["response_format", RESPONSE_FORMAT, choicesReply('{"op":"duplicate"}')],
    ["json", JSON_TEXT, choicesReply('{"op":"duplicate"}')],
  ] as const)("returns the token usage that the platform gives for %s", async (_name, output, reply) => {
    const ai = new FakeAi([{ reply: withUsage(reply, 1200, 340) }]);
    const result = await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output });
    expect(result.promptTokens).toBe(1200);
    expect(result.completionTokens).toBe(340);
  });

  it("returns no token usage when the usage is absent or not a number", async () => {
    const ai = new FakeAi([{ reply: { ...choicesReply("Hi"), usage: { prompt_tokens: "many" } } }]);
    const result = await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "echo", messages: MESSAGES });
    expect(result).not.toHaveProperty("promptTokens");
    expect(result).not.toHaveProperty("completionTokens");
  });

  it("puts no model text in the bad-reply message", async () => {
    const ai = new FakeAi([{ reply: choicesReply("secret model text") }]);
    try {
      await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output: JSON_TEXT });
    } catch (error) {
      expect((error as Error).message).toBe("The model sent a reply that Assist cannot read.");
      return;
    }
    throw new Error("The call did not fail.");
  });
});

describe("workersAiModel output review findings", () => {
  it("sends function.strict only when the tools output sets it", async () => {
    const ai = new FakeAi([
      { reply: toolCallsReply([{ name: "propose_change", arguments: '{"op":"duplicate"}' }]) },
      { reply: toolCallsReply([{ name: "propose_change", arguments: '{"op":"duplicate"}' }]) },
    ]);
    const model = workersAiModel({ AI: ai, AI_MODEL: MODEL });
    await model.run({ task: "e1", messages: MESSAGES, output: { ...TOOLS, strict: true } });
    await model.run({ task: "e1", messages: MESSAGES, output: TOOLS });
    expect(ai.calls[0]!.inputs.tools).toEqual([{ type: "function", function: { name: "propose_change", parameters: SCHEMA, strict: true } }]);
    expect(ai.calls[1]!.inputs.tools).toEqual([{ type: "function", function: { name: "propose_change", parameters: SCHEMA } }]);
  });

  it("sends json_schema.strict only when the response_format output sets it", async () => {
    const ai = new FakeAi([{ reply: choicesReply('{"op":"duplicate"}') }, { reply: choicesReply('{"op":"duplicate"}') }]);
    const model = workersAiModel({ AI: ai, AI_MODEL: MODEL });
    await model.run({ task: "e1", messages: MESSAGES, output: { ...RESPONSE_FORMAT, strict: false } });
    await model.run({ task: "e1", messages: MESSAGES, output: RESPONSE_FORMAT });
    expect(ai.calls[0]!.inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: "one_change", schema: SCHEMA, strict: false } });
    expect(ai.calls[1]!.inputs.response_format).toEqual({ type: "json_schema", json_schema: { name: "one_change", schema: SCHEMA } });
  });

  it("sends parallel_tool_calls false for the tools method", async () => {
    const ai = new FakeAi([{ reply: toolCallsReply([{ name: "propose_change", arguments: '{"op":"duplicate"}' }]) }]);
    await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output: TOOLS });
    expect(ai.calls[0]!.inputs.parallel_tool_calls).toBe(false);
  });

  it.each([
    ["response_format", "a string", RESPONSE_FORMAT, choicesReply('"duplicate"')],
    ["response_format", "a number", RESPONSE_FORMAT, choicesReply("42")],
    ["response_format", "an array", RESPONSE_FORMAT, choicesReply('[{"op":"duplicate"}]')],
    ["json", "a string", JSON_TEXT, choicesReply('"duplicate"')],
    ["json", "a number", JSON_TEXT, choicesReply("42")],
    ["json", "an array", JSON_TEXT, choicesReply('[{"op":"duplicate"}]')],
  ] as const)("gives bad-reply for the %s method and JSON that is %s", async (_method, _kind, output, reply) => {
    const ai = new FakeAi([{ reply }]);
    expect(await kindOf(workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output }))).toBe("bad-reply");
  });

  function withFinishReason(reply: { choices: object[] }, reason: string): { choices: object[] } {
    return { ...reply, choices: [{ ...reply.choices[0], finish_reason: reason }] };
  }

  it.each([
    ["no output", "length", undefined, choicesReply("Hi")],
    ["tools", "length", TOOLS, toolCallsReply([{ name: "propose_change", arguments: '{"op":"duplicate"}' }])],
    ["response_format", "length", RESPONSE_FORMAT, choicesReply('{"op":"duplicate"}')],
    ["json", "length", JSON_TEXT, choicesReply('{"op":"duplicate"}')],
    ["json", "content_filter", JSON_TEXT, choicesReply('{"op":"duplicate"}')],
    ["json", "function_call", JSON_TEXT, choicesReply('{"op":"duplicate"}')],
  ] as const)("gives bad-reply for %s when the finish reason is %s", async (_name, reason, output, reply) => {
    const ai = new FakeAi([{ reply: withFinishReason(reply, reason) }]);
    expect(await kindOf(workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output }))).toBe("bad-reply");
  });

  it.each([
    ["tools", "tool_calls", TOOLS, toolCallsReply([{ name: "propose_change", arguments: '{"op":"duplicate"}' }])],
    ["json", "stop", JSON_TEXT, choicesReply('{"op":"duplicate"}')],
  ] as const)("reads the %s reply when the finish reason is %s", async (_name, reason, output, reply) => {
    const ai = new FakeAi([{ reply: withFinishReason(reply, reason) }]);
    const result = await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output });
    expect(result.value).toEqual({ op: "duplicate" });
  });

  it("maps the JSON Mode platform error to bad-reply with the fixed message", async () => {
    const ai = new FakeAi([{ error: new Error("AiError: JSON Mode couldn't be met") }]);
    try {
      await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output: RESPONSE_FORMAT });
    } catch (error) {
      expect(error).toBeInstanceOf(ModelError);
      expect((error as ModelError).kind).toBe("bad-reply");
      expect((error as Error).message).toBe("The model sent a reply that Assist cannot read.");
      return;
    }
    throw new Error("The call did not fail.");
  });
});

// Slice 5 Task 18c: the read-page task calls a vision model with an image part, a bare json_schema, and max_tokens.
describe("workersAiModel for a vision call", () => {
  const VISION = "@cf/meta/llama-4-scout-17b-16e-instruct";
  const IMAGE_MESSAGES = [
    { role: "system" as const, content: "Read the page." },
    { role: "user" as const, content: [{ type: "text" as const, text: "The page." }, { type: "image_url" as const, image_url: { url: "data:image/png;base64,iVBORw0KGgo=" } }] },
  ];
  const SCHEMA = { type: "object", properties: { lines: { type: "array", items: { type: "string" } } }, required: ["lines"], additionalProperties: false };

  it("calls the model of the request in place of AI_MODEL, with the image part, the bare schema, and max_tokens", async () => {
    const ai = new FakeAi([{ reply: { response: { lines: ["a"] } } }]);
    const reply = await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({
      task: "read-page",
      model: VISION,
      messages: IMAGE_MESSAGES,
      output: { method: "json_schema", schema: SCHEMA },
      maxTokens: 100_000,
    });
    expect(ai.calls).toEqual([
      { model: VISION, inputs: { messages: IMAGE_MESSAGES, response_format: { type: "json_schema", json_schema: SCHEMA }, max_tokens: 100_000, ...STREAM } },
    ]);
    expect(reply).toMatchObject({ value: { lines: ["a"] }, model: VISION });
  });

  it("reads a json_schema reply from the text of the response", async () => {
    const ai = new FakeAi([{ reply: responseReply('{"lines":["b"]}') }]);
    const reply = await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "read-page", model: VISION, messages: IMAGE_MESSAGES, output: { method: "json_schema", schema: SCHEMA } });
    expect(reply.value).toEqual({ lines: ["b"] });
    expect(ai.calls[0]!.inputs).not.toHaveProperty("max_tokens");
  });

  it("gives bad-reply for a json_schema reply that is not a JSON object", async () => {
    const ai = new FakeAi([{ reply: responseReply("not json") }]);
    expect(await kindOf(workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "read-page", model: VISION, messages: IMAGE_MESSAGES, output: { method: "json_schema", schema: SCHEMA } }))).toBe("bad-reply");
  });
});

// Slice 14 Task 5: the adapter reports each platform call to an observer. It reports and never delivers.
describe("workersAiModel observer", () => {
  const VISION = "@cf/meta/llama-4-scout-17b-16e-instruct";
  const PROMPT_BYTES = new TextEncoder().encode(JSON.stringify(MESSAGES)).length;

  function observed(): { reports: ModelCallReport[]; observer: (report: ModelCallReport) => void } {
    const reports: ModelCallReport[] = [];
    return { reports, observer: (report) => reports.push(report) };
  }

  it("reports one ok call with the model, task, effort, duration, prompt bytes, and every token count", async () => {
    const reply = {
      ...choicesReply('{"op":"duplicate"}'),
      usage: {
        prompt_tokens: 1200,
        completion_tokens: 340,
        total_tokens: 1540,
        prompt_tokens_details: { cached_tokens: 800 },
        completion_tokens_details: { reasoning_tokens: 200 },
      },
    };
    const ai = new FakeAi([{ reply }]);
    const { reports, observer } = observed();
    await workersAiModel({ AI: ai, AI_MODEL: MODEL }, clock(1000, 1250), observer).run({ task: "extract-facts", messages: MESSAGES, output: JSON_TEXT, effort: "high" });
    expect(reports).toEqual([
      {
        model: MODEL,
        task: "extract-facts",
        effort: "high",
        outcome: "ok",
        durationMs: 250,
        promptBytes: PROMPT_BYTES,
        promptTokens: 1200,
        cachedPromptTokens: 800,
        completionTokens: 340,
        reasoningTokens: 200,
      },
    ]);
  });

  it("reports a reply with no usage with no token count and no failure", async () => {
    const ai = new FakeAi([{ reply: choicesReply("Hi") }]);
    const { reports, observer } = observed();
    const result = await workersAiModel({ AI: ai, AI_MODEL: MODEL }, clock(5, 45), observer).run({ task: "echo", messages: MESSAGES });
    expect(result.text).toBe("Hi");
    expect(reports).toEqual([{ model: MODEL, task: "echo", outcome: "ok", durationMs: 40, promptBytes: PROMPT_BYTES }]);
  });

  it("reports no token count that is not a whole number", async () => {
    const reply = {
      ...choicesReply("Hi"),
      usage: { prompt_tokens: "many", completion_tokens: 1.5, prompt_tokens_details: { cached_tokens: -1 }, completion_tokens_details: null },
    };
    const ai = new FakeAi([{ reply }]);
    const { reports, observer } = observed();
    await workersAiModel({ AI: ai, AI_MODEL: MODEL }, clock(0, 0), observer).run({ task: "echo", messages: MESSAGES });
    expect(reports).toEqual([{ model: MODEL, task: "echo", outcome: "ok", durationMs: 0, promptBytes: PROMPT_BYTES }]);
  });

  it("reports one platform error with its kind, status, and code, and no text", async () => {
    const ai = new FakeAi([{ error: platformError(429, "AiError: 3040: Synthetic platform text") }]);
    const { reports, observer } = observed();
    const kind = await kindOf(workersAiModel({ AI: ai, AI_MODEL: MODEL }, clock(10, 70), observer).run({ task: "echo", messages: MESSAGES }));
    expect(kind).toBe("rate-limited");
    expect(reports).toEqual([
      { model: MODEL, task: "echo", outcome: "rate-limited", durationMs: 60, promptBytes: PROMPT_BYTES, platformStatus: 429, platformCode: 3040 },
    ]);
    expect(JSON.stringify(reports)).not.toContain("Synthetic");
  });

  it("reports one bad reply with the tokens that the platform gave, and no reply text", async () => {
    const ai = new FakeAi([{ reply: withUsage(choicesReply("secret model text"), 50, 7) }]);
    const { reports, observer } = observed();
    const kind = await kindOf(workersAiModel({ AI: ai, AI_MODEL: MODEL }, clock(0, 9), observer).run({ task: "build-plan", messages: MESSAGES, output: JSON_TEXT }));
    expect(kind).toBe("bad-reply");
    expect(reports).toEqual([
      { model: MODEL, task: "build-plan", outcome: "bad-reply", durationMs: 9, promptBytes: PROMPT_BYTES, promptTokens: 50, completionTokens: 7 },
    ]);
    expect(JSON.stringify(reports)).not.toContain("secret");
  });

  it("reports no call when no platform call starts", async () => {
    const { reports, observer } = observed();
    expect(await kindOf(workersAiModel({ AI_MODEL: MODEL }, Date.now, observer).run({ task: "echo", messages: MESSAGES }))).toBe("no-binding");
    expect(await kindOf(workersAiModel({ AI: new FakeAi([]) }, Date.now, observer).run({ task: "echo", messages: MESSAGES }))).toBe("failed");
    expect(reports).toEqual([]);
  });

  it("reports prompt bytes 0 and still makes the call when the messages have no JSON form", async () => {
    const messages = [{ role: "user" as const, content: 1n as unknown as string }];
    const ai = new FakeAi([{ reply: choicesReply("Hi") }]);
    const { reports, observer } = observed();
    const reply = await workersAiModel({ AI: ai, AI_MODEL: MODEL }, clock(0, 1), observer).run({ task: "echo", messages });
    expect(reply.text).toBe("Hi");
    expect(ai.calls).toHaveLength(1);
    expect(reports).toEqual([{ model: MODEL, task: "echo", outcome: "ok", durationMs: 1, promptBytes: 0 }]);
  });

  it("returns the same reply when the observer throws", async () => {
    const ai = new FakeAi([{ reply: withUsage(choicesReply("Hi"), 3, 4) }]);
    const reply = await workersAiModel({ AI: ai, AI_MODEL: MODEL }, clock(1, 2), () => {
      throw new Error("observer failed");
    }).run({ task: "echo", messages: MESSAGES });
    expect(reply).toEqual({ text: "Hi", model: MODEL, durationMs: 1, promptTokens: 3, completionTokens: 4 });
  });

  it("gives the same error when the observer throws on a failed call", async () => {
    const ai = new FakeAi([{ error: platformError(503) }]);
    const throwing = () => {
      throw new Error("observer failed");
    };
    expect(await kindOf(workersAiModel({ AI: ai, AI_MODEL: MODEL }, Date.now, throwing).run({ task: "echo", messages: MESSAGES }))).toBe("unavailable");
  });

  it("returns the same reply when the observer gives a promise that fails", async () => {
    const ai = new FakeAi([{ reply: choicesReply("Hi") }]);
    const reply = await workersAiModel({ AI: ai, AI_MODEL: MODEL }, clock(1, 2), (() => Promise.reject(new Error("observer failed"))) as unknown as (report: ModelCallReport) => void).run({
      task: "echo",
      messages: MESSAGES,
    });
    expect(reply.text).toBe("Hi");
  });

  const IMAGE_MESSAGES = [
    { role: "user" as const, content: [{ type: "text" as const, text: "The page." }, { type: "image_url" as const, image_url: { url: "data:image/png;base64,iVBORw0KGgo=" } }] },
  ];

  // The request form of each generative act task (act.ts, prompts/build-plan.ts, prompts/build-page.ts,
  // prompts/read-page.ts). Each task except echo and read-page sends response_format with strict on. extract-facts
  // and map-submission add effort high. read-page sends json_schema to the vision model with maxTokens.
  // The route test of Task 9 sends each real act task through the Worker.
  const STRICT_FORMAT: ModelOutput = { method: "response_format", name: "one_change", schema: SCHEMA, strict: true };
  it.each<[string, ModelRequest]>([
    ["echo: no output", { task: "echo", messages: MESSAGES }],
    ["scheme-edit: response_format strict", { task: "scheme-edit", messages: MESSAGES, output: STRICT_FORMAT }],
    ["rules-request: response_format strict", { task: "rules-request", messages: MESSAGES, output: STRICT_FORMAT }],
    ["case-request: response_format strict", { task: "case-request", messages: MESSAGES, output: STRICT_FORMAT }],
    ["extract-facts: response_format strict, effort high", { task: "extract-facts", messages: MESSAGES, output: STRICT_FORMAT, effort: "high" }],
    ["map-submission: response_format strict, effort high", { task: "map-submission", messages: MESSAGES, output: STRICT_FORMAT, effort: "high" }],
    ["build-plan: response_format strict, default effort", { task: "build-plan", messages: MESSAGES, output: STRICT_FORMAT }],
    ["build-page: response_format strict, default effort", { task: "build-page", messages: MESSAGES, output: STRICT_FORMAT }],
    ["build-correct: response_format strict, default effort", { task: "build-correct", messages: MESSAGES, output: STRICT_FORMAT }],
    ["build-suggest: response_format strict, default effort", { task: "build-suggest", messages: MESSAGES, output: STRICT_FORMAT }],
    ["build-rules: response_format strict, default effort", { task: "build-rules", messages: MESSAGES, output: STRICT_FORMAT }],
    ["build-ratings: response_format strict, default effort", { task: "build-ratings", messages: MESSAGES, output: STRICT_FORMAT }],
    ["build-sections: response_format strict, default effort", { task: "build-sections", messages: MESSAGES, output: STRICT_FORMAT }],
    ["build-checklist: response_format strict, default effort", { task: "build-checklist", messages: MESSAGES, output: STRICT_FORMAT }],
    ["write-submission: response_format strict, default effort", { task: "write-submission", messages: MESSAGES, output: STRICT_FORMAT }],
    ["find-personal: response_format strict, default effort", { task: "find-personal", messages: MESSAGES, output: STRICT_FORMAT }],
    ["scheme-summary: response_format strict, default effort", { task: "scheme-summary", messages: MESSAGES, output: STRICT_FORMAT }],
    ["read-page: json_schema, vision model, maxTokens", { task: "read-page", model: VISION, messages: IMAGE_MESSAGES, output: { method: "json_schema", schema: SCHEMA }, maxTokens: 100_000 }],
    // Forms that no act task sends today. The adapter still supports them.
    ["tools", { task: "scheme-edit", messages: MESSAGES, output: TOOLS }],
    ["json", { task: "scheme-edit", messages: MESSAGES, output: JSON_TEXT }],
  ])("sends the same inputs with and without an observer: %s", async (_name, request) => {
    const plain = new FakeAi([{ reply: choicesReply("Hi") }]);
    const watched = new FakeAi([{ reply: choicesReply("Hi") }]);
    await workersAiModel({ AI: plain, AI_MODEL: MODEL })
      .run(request)
      .catch(() => undefined);
    const { reports, observer } = observed();
    await workersAiModel({ AI: watched, AI_MODEL: MODEL }, Date.now, observer)
      .run(request)
      .catch(() => undefined);
    expect(watched.calls).toEqual(plain.calls);
    expect(reports).toHaveLength(1);
    if (request.maxTokens === undefined) expect(watched.calls[0]!.inputs).not.toHaveProperty("max_tokens");
    if (request.effort === undefined) expect(watched.calls[0]!.inputs).not.toHaveProperty("reasoning_effort");
  });
});

// Slice 11 Task 36: run streams each call, and collects the reply. A part of a reply is an error, never a shorter reply.
describe("workersAiModel run, the stream", () => {
  const VALUE = '{"items":[{"kind":"Person","quote":"Jane Testley"}]}';
  const PERSONAL = findPersonalRequest("Jane Testley runs the shop.");
  const PAGE = readPageRequest("data:image/png;base64,iVBORw0KGgo=", []);
  const THINKING = [sse(firstPart()), sse(reasoningPart("Made-up thought")), sse(reasoningPart(" of the model"))];
  const GOOD = [...THINKING, sse(textPart(VALUE.slice(0, 20))), sse(textPart(VALUE.slice(20), "stop")), ...totalParts(600, 30, 512).map(sse), SSE_DONE];

  // Make one call. The clock starts at 1000 and reads 401000 at the end of the stream.
  function start(step: ReturnType<typeof fakeStream> | { whole: unknown }, request: ModelRequest = PERSONAL, signal?: AbortSignal) {
    const ai = new FakeAi(["stream" in step ? { reply: step.stream } : step]);
    const reports: ModelCallReport[] = [];
    const reply = workersAiModel({ AI: ai, AI_MODEL: MODEL }, clock(1000, 401_000), (report) => reports.push(report)).run(request, signal);
    return { ai, reports, reply };
  }

  it("gives the whole reply after the reasoning, with the total of the tokens and the time to the end of the stream", async () => {
    const { reports, reply } = start(fakeStream(GOOD));
    const counts = { durationMs: 400_000, promptTokens: 600, completionTokens: 30 };
    expect(await reply).toEqual({ text: VALUE, value: JSON.parse(VALUE), model: MODEL, ...counts });
    expect(reports).toMatchObject([{ task: "find-personal", outcome: "ok", ...counts, cachedPromptTokens: 512 }]);
    expect(JSON.stringify([await reply, reports])).not.toContain("thought");
  });

  // The list of each stream is valid JSON, and a name can be missing from it. So only the end of the stream can show the fault.
  it.each<[string, ReturnType<typeof fakeStream>, ModelErrorKind]>([
    ["ends with no finish reason", fakeStream([...THINKING, sse(textPart(VALUE))]), "unavailable"],
    ["says [DONE] with no finish reason", fakeStream([...THINKING, sse(textPart(VALUE)), SSE_DONE]), "unavailable"],
    ["ends with length", fakeStream([...THINKING, sse(textPart(VALUE, "length")), SSE_DONE]), "bad-reply"],
    ["ends with content_filter", fakeStream([...THINKING, sse(textPart(VALUE, "content_filter")), SSE_DONE]), "bad-reply"],
    ["breaks during a read", fakeStream([...THINKING, sse(textPart(VALUE))], { error: new Error("Synthetic Network connection lost") }), "failed"],
    ["has an error part", fakeStream([...THINKING, sse(textPart(VALUE)), sse({ error: { message: "Synthetic", code: 3040 } })]), "rate-limited"],
    ["has a part of an unknown shape", fakeStream([sse(textPart(VALUE)), sse({ response: "more" }), sse(textPart("", "stop")), SSE_DONE]), "bad-reply"],
    ["stops in the middle of the JSON", fakeStream([sse(textPart(VALUE.slice(0, 30), "stop")), SSE_DONE]), "bad-reply"],
    ["has reasoning only", fakeStream([...THINKING, sse(deltaPart({}, "stop")), SSE_DONE]), "bad-reply"],
  ])("gives an error, never a shorter list of personal data, when the stream %s", async (_name, fake, kind) => {
    const { reports, reply } = start(fake);
    expect(await kindOf(reply)).toBe(kind);
    expect(reports).toMatchObject([{ outcome: kind, durationMs: 400_000 }]);
    expect(JSON.stringify([await reply.catch((error: ModelError) => ({ ...error, message: error.message })), reports])).not.toMatch(/Testley|thought|Synthetic/);
  });

  it("reads one tool call from its pieces, and refuses two calls", async () => {
    const request: ModelRequest = { task: "scheme-edit", messages: MESSAGES, output: { method: "tools", name: "change", schema: {} } };
    const one = [sse(callPart([{ index: 0, id: "a", name: "change", arguments: '{"op":' }])), sse(callPart([{ index: 0, arguments: '"x"}' }], "tool_calls")), SSE_DONE];
    expect((await start(fakeStream(one), request).reply).value).toEqual({ op: "x" });
    const two = callPart([{ index: 0, id: "a", name: "change", arguments: "{}" }, { index: 1, id: "b", name: "change", arguments: "{}" }], "tool_calls");
    expect(await kindOf(start(fakeStream([sse(two), SSE_DONE]), request).reply)).toBe("bad-reply");
  });

  it("cancels the stream and reports once when the caller stops during the reasoning", async () => {
    const stop = new AbortController();
    const fake = fakeStream(THINKING, "wait");
    const { reports, reply } = start(fake, PERSONAL, stop.signal);
    setTimeout(() => stop.abort(), 0);
    await expect(reply).rejects.toBeInstanceOf(ModelStopped);
    expect(fake.cancelled()).toBe(true);
    expect(reports).toMatchObject([{ outcome: "stopped", durationMs: 400_000, promptTokens: 600 }]);
  });

  it("cancels the late stream when the caller stops before the platform accepts the call", async () => {
    const stop = new AbortController();
    const fake = fakeStream(GOOD);
    let open: (stream: unknown) => void = () => undefined;
    const AI = { run: () => new Promise<unknown>((resolve) => (open = resolve)) };
    const reply = workersAiModel({ AI, AI_MODEL: MODEL }).run(PERSONAL, stop.signal);
    stop.abort();
    await expect(reply).rejects.toBeInstanceOf(ModelStopped);
    open(fake.stream);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.cancelled()).toBe(true);
  });

  it("makes no call and no report when the signal is already aborted", async () => {
    const { ai, reports, reply } = start(fakeStream(GOOD), PERSONAL, AbortSignal.abort());
    await expect(reply).rejects.toBeInstanceOf(ModelStopped);
    expect([ai.calls, reports]).toEqual([[], []]);
  });

  // The real form of 2026-12-24 (docs/model-results.md): each part has its text in choices and again in response.
  describe("of the vision model", () => {
    const LINES = '{"lines":["a","1"]}';
    // The platform reads response as JSON, so a digit comes as a number.
    const both = (content: string, response: unknown = content) => sse({ ...textPart(content), response });
    const PARTS = [both('{"lines":["a","'), both("1", 1), both('"]}')];
    const STOP = sse(deltaPart({}, "stop"));
    const TOTAL = sse({ response: "", usage: { prompt_tokens: 50, completion_tokens: 7 } });

    it("sends the image request with stream, and reads each text once", async () => {
      const { ai, reply } = start(fakeStream([...PARTS, STOP, TOTAL, SSE_DONE]), PAGE);
      expect(await reply).toMatchObject({ value: { lines: ["a", "1"] }, promptTokens: 50, completionTokens: 7 });
      expect(ai.calls[0]!.inputs).toMatchObject({ ...STREAM, messages: PAGE.messages, max_tokens: PAGE.maxTokens });
    });

    it("reads a whole reply with no stream", async () => {
      expect((await start({ whole: responseReply(LINES) }, PAGE).reply).value).toEqual({ lines: ["a", "1"] });
    });

    it.each<[string, string[], ModelErrorKind]>([
      ["has no finish reason, also with whole JSON and [DONE]", [...PARTS, TOTAL, SSE_DONE], "unavailable"],
      ["stops in the middle", PARTS.slice(0, 1), "unavailable"],
      ["has text in response only", [...PARTS, sse({ response: " " }), STOP, SSE_DONE], "bad-reply"],
      ["has a part with text in response and an empty text in choices", [...PARTS, both("", "more"), STOP, SSE_DONE], "bad-reply"],
    ])("gives an error when the stream %s", async (_name, chunks, kind) => {
      expect(await kindOf(start(fakeStream(chunks), PAGE).reply)).toBe(kind);
    });
  });
});

describe("workersAiModel chat", () => {
  const TOOLS: ChatRequest["tools"] = [
    { type: "function", function: { name: "find_scheme", description: "Find a scheme.", parameters: { type: "object", properties: { text: { type: "string" } } } } },
  ];
  const REQUEST: ChatRequest = { task: "chat", messages: MESSAGES, tools: TOOLS, effort: "high" };
  const PROMPT_BYTES = new TextEncoder().encode(JSON.stringify(MESSAGES)).length;
  const BASE = { model: MODEL, task: "chat", effort: "high", promptBytes: PROMPT_BYTES };

  const FIND = callPart([{ index: 0, id: "call-a", name: "find_scheme", arguments: '{"text": "Shops"}' }], "tool_calls");
  const COMPLETE = [sse(firstPart()), sse(reasoningPart("Made-up thought")), sse(textPart("Hello ")), sse(textPart("there", "stop")), ...totalParts(600, 30, 512).map(sse), SSE_DONE];

  type Fake = ReturnType<typeof fakeStream>;

  // Make one chat call. The clock starts at 1000 and reads 1250 at the end.
  function start(step: Fake | { reply: unknown } | { whole: unknown } | { error: unknown }, request: ChatRequest = REQUEST, listener: Partial<ChatListener> = {}) {
    const ai = new FakeAi(["stream" in step ? { reply: step.stream } : step]);
    const reports: ModelCallReport[] = [];
    const texts: string[] = [];
    const reply = workersAiModel({ AI: ai, AI_MODEL: MODEL }, clock(1000, 1250), (report) => reports.push(report)).chat(request, {
      onText: (text) => void texts.push(text),
      ...listener,
    });
    return { ai, reports, texts, reply };
  }

  it("sends the messages, the tools, the effort, and stream, with no output cap", async () => {
    const { ai, reply } = start(fakeStream(COMPLETE));
    await reply;
    expect(ai.calls).toEqual([
      {
        model: MODEL,
        inputs: { messages: MESSAGES, tools: TOOLS, tool_choice: "auto", stream: true, stream_options: { include_usage: true }, reasoning_effort: "high" },
      },
    ]);
  });

  it("sends no tool field for an empty list and no effort when the request sets none", async () => {
    const { ai, reply } = start(fakeStream(COMPLETE), { task: "chat", messages: MESSAGES, tools: [] });
    await reply;
    expect(ai.calls[0]!.inputs).toEqual({ messages: MESSAGES, stream: true, stream_options: { include_usage: true } });
  });

  it("sends the earlier calls and their results in the form of the platform", async () => {
    const call = { id: "call-a", name: "find_scheme", arguments: '{"text": "Shops"}' };
    const wire = { id: "call-a", type: "function", function: { name: "find_scheme", arguments: '{"text": "Shops"}' } };
    const { ai, reply } = start(fakeStream(COMPLETE), {
      ...REQUEST,
      messages: [
        { role: "user", content: "Find Shops" },
        { role: "assistant", content: "", calls: [call] },
        { role: "tool", callId: "call-a", content: "No scheme" },
        { role: "assistant", content: "I will look again.", calls: [call] },
        { role: "assistant", content: "Done", calls: [] },
      ],
    });
    await reply;
    expect(ai.calls[0]!.inputs.messages).toEqual([
      { role: "user", content: "Find Shops" },
      { role: "assistant", content: null, tool_calls: [wire] },
      { role: "tool", tool_call_id: "call-a", content: "No scheme" },
      { role: "assistant", content: "I will look again.", tool_calls: [wire] },
      { role: "assistant", content: "Done" },
    ]);
  });

  it("gives each text part live, then the complete reply, and one report", async () => {
    const { reports, texts, reply } = start(fakeStream(COMPLETE));
    expect(await reply).toEqual({ end: "complete", text: "Hello there", calls: [], model: MODEL, durationMs: 250, promptTokens: 600, completionTokens: 30 });
    expect(texts).toEqual(["Hello ", "there"]);
    expect(reports).toEqual([{ ...BASE, outcome: "ok", durationMs: 250, promptTokens: 600, cachedPromptTokens: 512, completionTokens: 30 }]);
  });

  it("says that the model thinks for each chunk with reasoning and no text, and gives no reasoning", async () => {
    const seen: unknown[][] = [];
    const thought = sse(reasoningPart("Made-up thought"));
    const { reply } = start(fakeStream([sse(firstPart()), thought, thought + sse(textPart("Hel")), thought, sse(textPart("lo", "stop")), SSE_DONE]), REQUEST, {
      onThinking: (...args: unknown[]) => void seen.push(["thinking", ...args]),
      onText: (text) => void seen.push([text]),
    });
    expect(await reply).toMatchObject({ end: "complete", text: "Hello" });
    expect(seen).toEqual([["thinking"], ["Hel"], ["thinking"], ["lo"]]);
  });

  it("gives one call", async () => {
    const { reply } = start(fakeStream([sse(firstPart()), sse(FIND), SSE_DONE]));
    expect(await reply).toMatchObject({ end: "complete", text: "", calls: [{ id: expect.any(String), name: "find_scheme", arguments: '{"text": "Shops"}' }] });
  });

  it("gives several calls with text", async () => {
    const both = callPart([{ index: 0, arguments: "}" }, { index: 1, id: "call-b", name: "find_scheme", arguments: "{}" }], "tool_calls");
    const { reply } = start(fakeStream([sse(textPart("I will look.")), sse(callPart([{ index: 0, id: "call-a", name: "find_scheme", arguments: "{" }])), sse(both), SSE_DONE]));
    expect(await reply).toMatchObject({
      end: "complete",
      text: "I will look.",
      calls: [
        { id: expect.any(String), name: "find_scheme", arguments: "{}" },
        { id: expect.any(String), name: "find_scheme", arguments: "{}" },
      ],
    });
  });

  it("gives cut with the text so far and no calls, and reports the sum of the parts", async () => {
    const { reports, reply } = start(fakeStream([sse(firstPart()), sse(textPart("Hel")), sse(callPart([{ index: 0, id: "call-a", name: "find_scheme", arguments: "{}" }]))]));
    expect(await reply).toEqual({ end: "cut", text: "Hel", model: MODEL, durationMs: 250, promptTokens: 600, completionTokens: 4 });
    expect(reports).toEqual([{ ...BASE, outcome: "cut", durationMs: 250, promptTokens: 600, completionTokens: 4 }]);
  });

  it("gives bad-reply for broken arguments, with one report that has the tokens and no text", async () => {
    const broken = callPart([{ index: 0, id: "call-a", name: "find_scheme", arguments: '{"text": "Sho' }], "tool_calls");
    const { reports, reply } = start(fakeStream([sse(firstPart()), sse(broken), ...totalParts(600, 30).map(sse), SSE_DONE]));
    expect(await kindOf(reply)).toBe("bad-reply");
    expect(reports).toEqual([{ ...BASE, outcome: "bad-reply", durationMs: 250, promptTokens: 600, cachedPromptTokens: 0, completionTokens: 30 }]);
  });

  it("stops the stream at a part with an unknown shape", async () => {
    const fake = fakeStream([sse(firstPart()), sse(deltaPart({ tool_calls: [{ index: 0 }] }))], "wait");
    const { reports, reply } = start(fake);
    expect(await kindOf(reply)).toBe("bad-reply");
    expect(fake.cancelled()).toBe(true);
    expect(reports).toHaveLength(1);
  });

  it("gives bad-reply when the platform gives no stream", async () => {
    const { reports, reply } = start({ whole: choicesReply("Hi") });
    expect(await kindOf(reply)).toBe("bad-reply");
    expect(reports).toEqual([{ ...BASE, outcome: "bad-reply", durationMs: 250 }]);
  });

  it("gives the kind of a platform error before the stream, and does not say that it opened", async () => {
    let opened = false;
    const { reports, reply } = start({ error: platformError(429, "AiError: 3040: Synthetic platform text") }, REQUEST, { onOpen: () => void (opened = true) });
    expect(await kindOf(reply)).toBe("rate-limited");
    expect(opened).toBe(false);
    expect(reports).toEqual([{ ...BASE, outcome: "rate-limited", durationMs: 250, platformStatus: 429, platformCode: 3040 }]);
  });

  it.each<[string, Fake]>([
    ["a read that fails", fakeStream([sse(firstPart()), sse(textPart("Hel"))], { error: platformError(504, "Synthetic platform text") })],
    ["an error part", fakeStream([sse(firstPart()), sse(textPart("Hel")), sse({ error: { message: "Request timed out", status: 504 } })])],
  ])("gives the kind of a platform error during the stream: %s", async (_, fake) => {
    const { reports, texts, reply } = start(fake);
    const error = await reply.then(() => undefined, (reason: unknown) => reason);
    expect(error).toMatchObject({ kind: "unavailable", status: 504, message: "The model is not available now. Try again later." });
    expect(texts).toEqual(["Hel"]);
    expect(reports).toEqual([{ ...BASE, outcome: "unavailable", durationMs: 250, promptTokens: 600, completionTokens: 2, platformStatus: 504 }]);
  });

  // The codes of https://developers.cloudflare.com/workers-ai/platform/errors/, and an HTTP status in the code field.
  it.each<[unknown, ModelErrorKind, Record<string, number>, true | undefined]>([
    [3040, "rate-limited", { platformCode: 3040 }, undefined],
    [3036, "rate-limited", { platformCode: 3036 }, undefined],
    [429, "rate-limited", { platformStatus: 429 }, undefined],
    [502, "unavailable", { platformStatus: 502 }, undefined],
    [503, "unavailable", { platformStatus: 503 }, undefined],
    [504, "unavailable", { platformStatus: 504 }, true],
    ["504", "unavailable", { platformStatus: 504 }, true],
    [408, "unavailable", { platformStatus: 408 }, true],
    [3007, "unavailable", { platformCode: 3007 }, true],
    [5007, "failed", { platformCode: 5007 }, undefined],
    [400, "failed", { platformStatus: 400 }, undefined],
  ])("maps the code %s of an error part to %s", async (code, kind, detail, timedOut) => {
    const { reports, reply } = start(fakeStream([sse(firstPart()), sse({ error: { message: "Synthetic platform text", code } })]));
    const error = await reply.then(() => undefined, (reason: unknown) => reason);
    expect(error).toMatchObject({ kind });
    expect((error as ModelError).timedOut).toBe(timedOut);
    expect(reports).toEqual([{ ...BASE, outcome: kind, durationMs: 250, promptTokens: 600, completionTokens: 0, ...detail }]);
  });

  it.each<[string, unknown, true | undefined]>([
    ["a 504", platformError(504), true],
    ["a TimeoutError", Object.assign(new Error("Synthetic"), { name: "TimeoutError" }), true],
    ["a timeout text", new Error("AiError: 3007: Request timed out"), true],
    ["a 503", platformError(503), undefined],
    ["a rate limit", platformError(429, "Synthetic timeout text"), undefined],
  ])("marks a time limit on the error, before and during the stream: %s", async (_, error, timedOut) => {
    for (const step of [{ error }, fakeStream([sse(firstPart())], { error })]) {
      const failure = await start(step).reply.then(() => undefined, (reason: unknown) => reason);
      expect(failure).toBeInstanceOf(ModelError);
      expect((failure as ModelError).timedOut).toBe(timedOut);
    }
  });

  it("says that the stream opened before the first text", async () => {
    const order: string[] = [];
    await start(fakeStream(COMPLETE), REQUEST, { onOpen: () => void order.push("open"), onText: (text) => void order.push(text) }).reply;
    expect(order).toEqual(["open", "Hello ", "there"]);
  });

  it("stops the read and reports once when the caller aborts during a read that waits", async () => {
    const stop = new AbortController();
    const fake = fakeStream([sse(firstPart()), sse(textPart("Hel"))], "wait");
    const { reports, reply } = start(fake, REQUEST, { signal: stop.signal, onText: () => void setTimeout(() => stop.abort(), 0) });
    expect(await reply).toEqual({ end: "stopped", text: "Hel", model: MODEL, durationMs: 250, promptTokens: 600, completionTokens: 2 });
    expect(fake.cancelled()).toBe(true);
    expect(reports).toEqual([{ ...BASE, outcome: "stopped", durationMs: 250, promptTokens: 600, completionTokens: 2 }]);
  });

  it("stops when the caller aborts while its own onText waits", async () => {
    const stop = new AbortController();
    const fake = fakeStream(COMPLETE);
    const onText = () => {
      stop.abort();
      return new Promise<void>(() => undefined);
    };
    const { reports, reply } = start(fake, REQUEST, { signal: stop.signal, onText });
    expect(await reply).toMatchObject({ end: "stopped", text: "Hello " });
    expect(fake.cancelled()).toBe(true);
    expect(reports).toMatchObject([{ outcome: "stopped" }]);
  });

  it("reports once when the caller aborts before the stream opens, and cancels the late stream", async () => {
    const stop = new AbortController();
    const fake = fakeStream(COMPLETE);
    let open: (stream: unknown) => void = () => undefined;
    const reports: ModelCallReport[] = [];
    const AI = { run: () => new Promise<unknown>((resolve) => (open = resolve)) };
    const reply = workersAiModel({ AI, AI_MODEL: MODEL }, clock(1000, 1250), (report) => reports.push(report)).chat(REQUEST, { signal: stop.signal, onText: () => undefined });
    stop.abort();
    expect(await reply).toEqual({ end: "stopped", text: "", model: MODEL, durationMs: 250 });
    open(fake.stream);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.cancelled()).toBe(true);
    expect(reports).toEqual([{ ...BASE, outcome: "stopped", durationMs: 250 }]);
  });

  it("makes no call and no report when the signal is already aborted", async () => {
    const { ai, reports, reply } = start(fakeStream(COMPLETE), REQUEST, { signal: AbortSignal.abort() });
    expect(await reply).toEqual({ end: "stopped", text: "", model: MODEL, durationMs: 0 });
    expect(ai.calls).toEqual([]);
    expect(reports).toEqual([]);
  });

  it("stops the stream, reports, and gives the error of the caller when onText fails", async () => {
    const fake = fakeStream(COMPLETE);
    const { reports, reply } = start(fake, REQUEST, { onText: () => Promise.reject(new Error("the writer closed")) });
    await expect(reply).rejects.toThrow("the writer closed");
    expect(fake.cancelled()).toBe(true);
    expect(reports).toMatchObject([{ outcome: "stopped", promptTokens: 600 }]);
  });

  it("gives no-binding and failed with no report, as run does", async () => {
    const reports: ModelCallReport[] = [];
    const chat = (env: Parameters<typeof workersAiModel>[0]) => workersAiModel(env, clock(), (report) => reports.push(report)).chat(REQUEST, { onText: () => undefined });
    expect(await kindOf(chat({ AI_MODEL: MODEL }))).toBe("no-binding");
    expect(await kindOf(chat({ AI: new FakeAi([]) }))).toBe("failed");
    expect(reports).toEqual([]);
  });
});
