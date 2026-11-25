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
