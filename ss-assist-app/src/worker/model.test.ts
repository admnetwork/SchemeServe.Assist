import { describe, expect, it } from "vitest";
import { FakeAi, choicesReply, platformError, responseReply, toolCallsReply, traditionalToolCallsReply, withUsage } from "../../test/fake-ai";
import { ModelError, REASONING_EFFORTS, workersAiModel, type ModelErrorKind, type ModelOutput } from "./model";

const MODEL = "@cf/zai-org/glm-5.3";
const MESSAGES = [
  { role: "system" as const, content: "Restate the message." },
  { role: "user" as const, content: "Hello there" },
];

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
    expect(ai.calls).toEqual([{ model: MODEL, inputs: { messages: MESSAGES } }]);
    expect(Object.keys(ai.calls[0]!.inputs)).toEqual(["messages"]);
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
    ["a thrown text", "AiError: 5007: Synthetic platform text", "failed", undefined, undefined],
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
    });
  });

  it("sends the schema as a json_schema response_format", async () => {
    const ai = new FakeAi([{ reply: choicesReply('{"op":"duplicate"}') }]);
    await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output: RESPONSE_FORMAT });
    expect(ai.calls[0]!.inputs).toEqual({
      messages: MESSAGES,
      response_format: { type: "json_schema", json_schema: { name: "one_change", schema: SCHEMA } },
    });
  });

  it("sends only the messages for the json method", async () => {
    const ai = new FakeAi([{ reply: choicesReply('{"op":"duplicate"}') }]);
    await workersAiModel({ AI: ai, AI_MODEL: MODEL }).run({ task: "e1", messages: MESSAGES, output: JSON_TEXT });
    expect(ai.calls[0]!.inputs).toEqual({ messages: MESSAGES });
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
    });
    expect(ai.calls[1]!.inputs).toEqual({ messages: MESSAGES, reasoning_effort: effort });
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
      { model: VISION, inputs: { messages: IMAGE_MESSAGES, response_format: { type: "json_schema", json_schema: SCHEMA }, max_tokens: 100_000 } },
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
