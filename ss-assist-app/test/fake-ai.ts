// A fake Workers AI binding for tests. Tests run offline.
// Each call to run() takes the next scripted step. A reply step returns its value.
// An error step throws its value. The fake records each call.

export type FakeAiCall = { model: string; inputs: Record<string, unknown> };

export type FakeAiStep = { reply: unknown } | { error: unknown };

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
    return step.reply;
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
