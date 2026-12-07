// The Clef decision call: one question with a fixed list of answers, and a probability for each answer.
// model.ts makes the call through env.AI. This file builds the inputs, measures them, and reads the reply.
//
// Sources, read on 2026-11-26:
// - https://developers.cloudflare.com/workers-ai/models/clef/ (context window 65,536 tokens)
// - https://developers.cloudflare.com/workers-ai/models/clef-flash/ (context window 24,576 tokens)
// - https://developers.cloudflare.com/workers-ai/models/clef/schema-input.json
// - https://developers.cloudflare.com/workers-ai/models/clef/schema-output.json
// The pages give these shapes:
// - Call: env.AI.run("@cf/cloudflare/clef", { model: "clef", state, questions }).
//   Clef-flash uses "@cf/cloudflare/clef-flash" with model "clef-flash".
// - state: a string, or an object or an array. "Long text state is truncated to fit the model's token limit."
// - questions: 1 to 64, keyed by id (letters, digits, "_", ".", "-", up to 100 characters).
//   A choice question is { type: "choice", instructions, criteria }. criteria maps each option id
//   (a non-empty string) to a description or null. It has 2 to 255 options.
// - Reply: { model, answers, usage: { input_tokens, output_tokens } }. answers has one answer for each question id.
//   A choice answer is { type: "choice", choice, probabilities, confidence }. choice is the option with the
//   highest probability. Each probability and the confidence are from 0 to 1. The probabilities sum to 1.
//
// Rules (docs/specs/doing/model-analysis.md, "Rules for Clef calls"):
// - Code measures the inputs before the call. Clef cuts a state that does not fit, and does not report the cut.
//   So code refuses inputs that may not fit. It never sends a state that Clef would cut.
// - Code reads each reply strictly. A missing, extra, or unknown answer is an error.

export const CLEF = "@cf/cloudflare/clef";
export const CLEF_FLASH = "@cf/cloudflare/clef-flash";
export type ClefModel = typeof CLEF | typeof CLEF_FLASH;

// The model selector of the input schema for each model id.
const SELECTOR: Readonly<Record<ClefModel, string>> = { [CLEF]: "clef", [CLEF_FLASH]: "clef-flash" };

// The context window in tokens, from the model pages.
export const CONTEXT_WINDOW: Readonly<Record<ClefModel, number>> = { [CLEF]: 65_536, [CLEF_FLASH]: 24_576 };

// Tokens kept free for the text that the platform adds around the state and the questions.
// The pages do not give this size. 1,024 is an assumption, not a measured value.
export const RESERVED_TOKENS = 1_024;

// The one question id of each call.
export const QUESTION_ID = "answer";

const MIN_ANSWERS = 2;
const MAX_ANSWERS = 255;

// The probabilities must sum to 1 within this tolerance.
const SUM_TOLERANCE = 1e-3;

export type DecisionState = string | Record<string, unknown> | unknown[];

// answers maps each answer to its description, or to null when the answer needs no description.
export type DecisionRequest = {
  model: ClefModel;
  state: DecisionState;
  instructions: string;
  answers: Record<string, string | null>;
};

// probabilities has every answer of the request. choice is the answer with the highest probability.
export type DecisionReply = {
  model: ClefModel;
  choice: string;
  probabilities: Record<string, number>;
  confidence: number;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
};

export type DecisionRead = Omit<DecisionReply, "model" | "durationMs">;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUnit(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

// An upper bound of the token count of a value: the UTF-8 bytes of its JSON text.
// A tokenizer that reads bytes gives each token one byte or more, so the token count is not more than this.
export function stateTokenBound(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

// The inputs for env.AI, or the reason that code refuses the request before the call.
export function decisionInputs(request: DecisionRequest): { inputs: Record<string, unknown> } | { refused: "bad-request" | "too-large" } {
  const selector: unknown = SELECTOR[request.model];
  if (typeof selector !== "string") return { refused: "bad-request" };
  const labels = Object.keys(request.answers);
  if (labels.length < MIN_ANSWERS || labels.length > MAX_ANSWERS || labels.some((label) => label === "")) return { refused: "bad-request" };
  if (request.instructions.trim() === "") return { refused: "bad-request" };
  if (typeof request.state === "string" && request.state.trim() === "") return { refused: "bad-request" };

  const questions = { [QUESTION_ID]: { type: "choice", instructions: request.instructions, criteria: request.answers } };
  let bound: number;
  try {
    bound = stateTokenBound({ state: request.state, questions });
  } catch {
    return { refused: "bad-request" };
  }
  if (bound + RESERVED_TOKENS > CONTEXT_WINDOW[request.model]) return { refused: "too-large" };
  return { inputs: { model: selector, state: request.state, questions } };
}

// Read a Clef reply strictly against the answers of the request. Return null for any other shape.
export function readDecisionReply(reply: unknown, labels: readonly string[]): DecisionRead | null {
  if (!isObject(reply) || typeof reply.model !== "string") return null;
  const usage = reply.usage;
  if (!isObject(usage) || !Number.isInteger(usage.input_tokens) || !Number.isInteger(usage.output_tokens)) return null;

  const answers = reply.answers;
  if (!isObject(answers)) return null;
  const ids = Object.keys(answers);
  if (ids.length !== 1 || ids[0] !== QUESTION_ID) return null;
  const answer = answers[QUESTION_ID];
  if (!isObject(answer) || answer.type !== "choice") return null;

  const { choice, probabilities, confidence } = answer;
  if (typeof choice !== "string" || !labels.includes(choice)) return null;
  if (!isUnit(confidence) || !isObject(probabilities)) return null;
  const keys = Object.keys(probabilities);
  if (keys.length !== labels.length || !labels.every((label) => Object.hasOwn(probabilities, label))) return null;

  // No prototype, so an answer label such as "__proto__" is an own key and cannot set the prototype.
  const read: Record<string, number> = Object.create(null) as Record<string, number>;
  let sum = 0;
  for (const label of labels) {
    const probability = probabilities[label];
    if (!isUnit(probability)) return null;
    read[label] = probability;
    sum += probability;
  }
  if (Math.abs(sum - 1) > SUM_TOLERANCE) return null;
  if (labels.some((label) => read[label]! > read[choice]!)) return null;

  return { choice, probabilities: read, confidence, inputTokens: usage.input_tokens as number, outputTokens: usage.output_tokens as number };
}
