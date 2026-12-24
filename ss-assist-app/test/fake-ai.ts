// A fake Workers AI binding for tests. Tests run offline.
// Each call to run() takes the next scripted step. A reply step returns its value.
// An error step throws its value. The fake records each call.
// A call with stream: true gets a scripted reply that has text or tool calls as a stream, as the platform gives it (streamedReply).
// A step { whole } gives its value with no stream, also then.

export type FakeAiCall = { model: string; inputs: Record<string, unknown> };

export type FakeAiStep = { reply: unknown } | { whole: unknown } | { error: unknown };

export class FakeAi {
  readonly calls: FakeAiCall[] = [];
  private readonly steps: FakeAiStep[];

  constructor(steps: FakeAiStep[]) {
    this.steps = [...steps];
  }

  async run(model: string, inputs: Record<string, unknown>): Promise<unknown> {
    this.calls.push({ model, inputs: structuredClone(inputs) });
    const step = this.steps.shift();
    if (step === undefined) throw new Error("FakeAi: no scripted step is left.");
    if ("error" in step) throw step.error;
    if ("whole" in step) return step.whole;
    return inputs.stream === true ? streamedReply(step.reply, model) : step.reply;
  }
}

// The traditional Workers AI text generation shape.
export function responseReply(text: string): { response: string } {
  return { response: text };
}

// The OpenAI-compatible chat completion shape.
export function choicesReply(text: string | null): { choices: { message: { content: string | null } }[] } {
  return { choices: [{ message: { content: text } }] };
}

// A platform error with an HTTP status, as the binding can throw it.
export function platformError(status: number, message = `status ${status}`): Error {
  return Object.assign(new Error(message), { status });
}

// One tool call in the OpenAI-compatible shape. The arguments are a JSON string in that shape.
// A test can give an object to check that the adapter also reads arguments as an object.
export type FakeToolCall = { name: string; arguments: string | Record<string, unknown> };

// The OpenAI-compatible chat completion shape with tool calls and no text.
export function toolCallsReply(calls: FakeToolCall[]): {
  choices: { message: { content: null; tool_calls: unknown[] } }[];
} {
  const toolCalls = calls.map((call, index) => ({
    id: `call_${index}`,
    type: "function",
    function: { name: call.name, arguments: call.arguments },
  }));
  return { choices: [{ message: { content: null, tool_calls: toolCalls } }] };
}

// The traditional Workers AI shape: tool_calls at the top level, arguments as an object.
export function traditionalToolCallsReply(calls: { name: string; arguments: unknown }[]): { tool_calls: unknown[] } {
  return { tool_calls: calls.map((call) => ({ name: call.name, arguments: call.arguments })) };
}

// Add the token usage of the OpenAI-compatible shape to a reply.
export function withUsage<T extends object>(reply: T, promptTokens: number, completionTokens: number): T & { usage: Record<string, number> } {
  return { ...reply, usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: promptTokens + completionTokens } };
}

// A Clef reply for one choice question, in the shape of the Clef output schema:
// { model, answers: { <question id>: { type: "choice", choice, probabilities, confidence } }, usage }.
// choice defaults to the label with the highest probability. confidence defaults to that probability.
export function clefChoiceReply(
  probabilities: Record<string, number>,
  options: { questionId?: string; model?: string; choice?: string; confidence?: number; inputTokens?: number } = {},
): { model: string; answers: Record<string, unknown>; usage: { input_tokens: number; output_tokens: number } } {
  const labels = Object.keys(probabilities);
  const top = labels.reduce((best, label) => (probabilities[label]! > probabilities[best]! ? label : best), labels[0] ?? "");
  const answer = {
    type: "choice",
    choice: options.choice ?? top,
    probabilities,
    confidence: options.confidence ?? probabilities[top] ?? 0,
  };
  return {
    model: options.model ?? "clef",
    answers: { [options.questionId ?? "answer"]: answer },
    usage: { input_tokens: options.inputTokens ?? 120, output_tokens: 0 },
  };
}

// The parts of a chat stream of GLM 5.3, in the shape that the probe of slice 13 Task 5 recorded on 2026-12-24.
// Each part has a usage with its own tokens only. The first part has the prompt tokens.
type StreamPart = Record<string, unknown>;

function partUsage(prompt: number, completion: number, cached = 0): Record<string, unknown> {
  return { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion, prompt_tokens_details: { cached_tokens: cached }, neurons: 0 };
}

export function deltaPart(delta: Record<string, unknown>, finish: string | null = null, usage = partUsage(0, 2)): StreamPart {
  return {
    id: "chatcmpl-made-up",
    object: "chat.completion.chunk",
    created: 1798084614,
    model: "@cf/zai-org/glm-5.3",
    choices: [{ index: 0, delta, logprobs: null, finish_reason: finish, token_ids: null }],
    usage,
    p: "x1y2z3",
  };
}

export const firstPart = (promptTokens = 600): StreamPart => deltaPart({ role: "assistant", content: "" }, null, partUsage(promptTokens, 0));

export const textPart = (content: string, finish: string | null = null): StreamPart => deltaPart({ content }, finish);

export const reasoningPart = (text: string, content?: string): StreamPart =>
  deltaPart({ ...(content === undefined ? {} : { content }), reasoning: text, reasoning_content: text });

// A piece of a tool call. The first piece of a call has the id and the name.
export type FakeCallPiece = { index: number; id?: string; name?: string; arguments?: string };

export const callPart = (pieces: FakeCallPiece[], finish: string | null = null): StreamPart =>
  deltaPart(
    {
      tool_calls: pieces.map(({ index, id, name, arguments: args }) => ({
        ...(id === undefined ? {} : { id, type: "function" }),
        index,
        function: { ...(name === undefined ? {} : { name }), ...(args === undefined ? {} : { arguments: args }) },
      })),
    },
    finish,
  );

// The two parts after the finish reason: a part with no choice, and the total of the call.
export const totalParts = (promptTokens: number, completionTokens: number, cachedTokens = 0): StreamPart[] => [
  { ...deltaPart({}), choices: [], usage: partUsage(0, 0, cachedTokens) },
  { response: "", usage: partUsage(promptTokens, completionTokens, cachedTokens) },
];

export const sse = (part: unknown): string => `data: ${JSON.stringify(part)}\n\n`;

export const SSE_DONE = "data: [DONE]\n\n";

// A stream of these chunks. A string chunk becomes its UTF-8 bytes. after says what follows the last chunk: the end of
// the stream, a read that waits, or a read that fails with error. cancelled tells whether the reader cancelled it.
export function fakeStream(chunks: (string | Uint8Array)[], after: "close" | "wait" | { error: unknown } = "close"): { stream: ReadableStream<Uint8Array>; cancelled(): boolean } {
  // jsdom has a Uint8Array of its own, and TextEncoder gives the one of Node. from() gives the one that the code under test sees.
  const left = chunks.map((chunk) => (typeof chunk === "string" ? Uint8Array.from(new TextEncoder().encode(chunk)) : chunk));
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const next = left.shift();
        if (next !== undefined) controller.enqueue(next);
        else if (after === "close") controller.close();
        else if (after === "wait") return new Promise<void>(() => undefined);
        else controller.error(after.error);
        return undefined;
      },
      cancel() {
        cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, cancelled: () => cancelled };
}

// The older stream form of Workers AI: { response } parts, a part with the usage, and no finish reason. The docs of the vision
// model give the form { response } for a reply. Nobody has measured its stream.
// A part of the vision model. It has its text in choices and again in response (docs/model-results.md, 2026-12-24).
export const visionPart = (text: string, finish: string | null = null): StreamPart => ({ ...deltaPart(finish === null ? { content: text } : {}, finish, {}), ...(finish === null ? { response: text } : {}) });

// A scripted whole reply as the stream of the platform. GLM gives reasoning first, then the content in two parts, or its tool
// calls, then the finish reason, and the total. A model of Meta gives each text two times. A reply of another shape stays as it is.
export function streamedReply(reply: unknown, model: string): unknown {
  if (typeof reply !== "object" || reply === null || reply instanceof ReadableStream) return reply;
  const whole = reply as { response?: unknown; usage?: unknown; choices?: { finish_reason?: string; message?: { content?: unknown; tool_calls?: { id: string; function?: { name: string; arguments: unknown } }[] } }[] };
  const choice = whole.choices?.[0];
  const text = whole.response ?? choice?.message?.content;
  const calls = choice?.message?.tool_calls;
  const total = whole.usage === undefined ? [] : [{ response: "", usage: whole.usage }];
  const send = (parts: unknown[]) => fakeStream([...parts.map(sse), SSE_DONE]).stream;
  if (typeof text === "string") {
    const middle = Math.ceil(text.length / 2);
    if (model.startsWith("@cf/meta/")) return send([visionPart(text.slice(0, middle)), visionPart(text.slice(middle)), visionPart("", choice?.finish_reason ?? "stop"), ...total]);
    const bare = (delta: Record<string, unknown>, finish: string | null = null) => deltaPart(delta, finish, {});
    return send([bare({ role: "assistant", content: "" }), bare({ reasoning: "Made-up thought" }), bare({ content: text.slice(0, middle) }), bare({ content: text.slice(middle) }, choice?.finish_reason ?? "stop"), ...total]);
  }
  if (calls?.every((call) => typeof call.function?.arguments === "string")) {
    const pieces = calls.map(({ id, function: call }, index) => ({ index, id, type: "function", function: call }));
    return send([deltaPart({ tool_calls: pieces }, choice?.finish_reason ?? "tool_calls", {}), ...total]);
  }
  return reply;
}
