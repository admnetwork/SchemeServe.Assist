// The one model adapter. All model calls go through a Model.
// workersAiModel calls Workers AI through env.AI. A second provider can implement Model later.
//
// Rules (docs/specs/doing/model-analysis.md, "Rules for GLM 5.3 calls"):
// - Send no max_tokens, no max_completion_tokens, and no reasoning_effort. The model defaults apply.
// - Read each reply strictly. A reply with no text is a bad-reply error, never a default.
// - A ModelError message is a fixed sentence. It never holds platform text or model text.

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type ModelRequest = { task: string; messages: ChatMessage[] };

export type ModelReply = { text: string; model: string; durationMs: number };

export interface Model {
  run(request: ModelRequest): Promise<ModelReply>;
}

export type ModelErrorKind = "rate-limited" | "unavailable" | "no-binding" | "bad-reply" | "failed";

const ERROR_TEXT: Readonly<Record<ModelErrorKind, string>> = {
  "rate-limited": "The model has too many requests now. Try again in a minute.",
  unavailable: "The model is not available now. Try again later.",
  "no-binding": "The model is not available here. Local dev needs a Cloudflare token in the keychain.",
  "bad-reply": "The model sent a reply that Assist cannot read.",
  failed: "The model call failed.",
};

export class ModelError extends Error {
  readonly kind: ModelErrorKind;

  constructor(kind: ModelErrorKind) {
    super(ERROR_TEXT[kind]);
    this.name = "ModelError";
    this.kind = kind;
  }
}

// The one method of the Workers AI binding that the adapter uses.
export type AiBinding = { run(model: string, inputs: Record<string, unknown>): Promise<unknown> };

export type ModelEnv = { AI?: AiBinding; AI_MODEL?: string };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Workers AI chat models return { response } or the OpenAI-compatible { choices: [{ message: { content } }] }.
// Return the text, or null for any other shape or for empty text.
function replyText(reply: unknown): string | null {
  if (!isObject(reply)) return null;
  let text: unknown = reply.response;
  if (text == null && Array.isArray(reply.choices)) {
    const first: unknown = reply.choices[0];
    const message = isObject(first) ? first.message : undefined;
    text = isObject(message) ? message.content : undefined;
  }
  return typeof text === "string" && text.trim() !== "" ? text : null;
}

// Map a thrown platform error to a kind. Read only the status and the error text. Keep neither.
// Workers AI error 3040 is "Capacity temporarily exceeded", which the platform answers with 429.
function errorKind(error: unknown): ModelErrorKind {
  if (!isObject(error) && !(error instanceof Error)) return "failed";
  const record = error as Record<string, unknown>;
  const status = typeof record.status === "number" ? record.status : undefined;
  const name = typeof record.name === "string" ? record.name : "";
  const message = typeof record.message === "string" ? record.message : "";
  if (status === 429 || /\b(?:429|3040)\b|too many requests|rate limit|capacity/i.test(message)) return "rate-limited";
  if (status === 502 || status === 503 || status === 504) return "unavailable";
  if (name === "TimeoutError" || name === "AbortError" || /\b(?:502|503|504)\b|timed? ?out|unavailable/i.test(message)) return "unavailable";
  return "failed";
}

export function workersAiModel(env: ModelEnv, clock: () => number = Date.now): Model {
  return {
    async run({ messages }: ModelRequest): Promise<ModelReply> {
      const ai = env.AI;
      if (ai === undefined) throw new ModelError("no-binding");
      const model = env.AI_MODEL;
      if (typeof model !== "string" || model === "") throw new ModelError("failed");

      const started = clock();
      let reply: unknown;
      try {
        // Only messages. No output cap and no reasoning cap.
        reply = await ai.run(model, { messages });
      } catch (error) {
        throw new ModelError(errorKind(error));
      }
      const durationMs = Math.max(0, Math.round(clock() - started));

      const text = replyText(reply);
      if (text === null) throw new ModelError("bad-reply");
      return { text, model, durationMs };
    },
  };
}
