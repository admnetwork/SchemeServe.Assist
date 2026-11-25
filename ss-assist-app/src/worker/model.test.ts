import { describe, expect, it } from "vitest";
import { FakeAi, choicesReply, platformError, responseReply } from "../../test/fake-ai";
import { ModelError, workersAiModel, type ModelErrorKind } from "./model";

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
