import type { ToolCall } from "./tool";

// The rules of the loop in one turn. Spec: docs/specs/doing/slice-13-chat-and-generation.md, "One turn".
// The UI runs the loop. This module decides the next step after each model reply.

// The number of model calls in one turn before a pause. It protects the shared limit of 20 requests a minute.
export const MAX_MODEL_CALLS = 12;

// modelCalls counts the replies since the start of the turn or the last Continue. seen has the key of each tool call
// since the start of the turn. Continue stays in the same turn, so it keeps seen.
export type TurnState = Readonly<{ modelCalls: number; seen: readonly string[] }>;

export const NEW_TURN: TurnState = Object.freeze({ modelCalls: 0, seen: Object.freeze([]) });

export type PauseReason = "model-calls" | "repeated-call";

export type RunStep = Readonly<{ kind: "run"; calls: readonly ToolCall[]; turn: TurnState }>;

// calls are the calls that did not run. turn is the turn before the reply that has them.
export type PauseStep = Readonly<{ kind: "pause"; reason: PauseReason; calls: readonly ToolCall[]; turn: TurnState }>;

export type TurnStep = Readonly<{ kind: "end" }> | RunStep | PauseStep;

// The same value gives the same text, whatever the order of the keys.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value !== "object" || value === null) return JSON.stringify(value);
  const fields = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${fields.map(([key, field]) => `${JSON.stringify(key)}:${canonical(field)}`).join(",")}}`;
}

// The key of a call: its name and its arguments. The id is not in it, because each call has a new id.
function keyOf(call: ToolCall): string {
  let args = call.arguments;
  try {
    args = canonical(JSON.parse(call.arguments));
  } catch {
    // Arguments that are not JSON count as their text.
  }
  return JSON.stringify([call.name, args]);
}

// The next step after one model reply with these tool calls. At a pause, no call of the reply runs.
export function afterReply(turn: TurnState, calls: readonly ToolCall[]): TurnStep {
  if (calls.length === 0) return { kind: "end" };
  const seen = [...turn.seen, ...calls.map(keyOf)];
  if (new Set(seen).size !== seen.length) return { kind: "pause", reason: "repeated-call", calls, turn };
  const modelCalls = turn.modelCalls + 1;
  if (modelCalls >= MAX_MODEL_CALLS) return { kind: "pause", reason: "model-calls", calls, turn };
  return { kind: "run", calls, turn: { modelCalls, seen } };
}

// The step after the person presses Continue: run the calls of the pause, with a new count and the same earlier calls.
export function continueTurn({ calls, turn }: PauseStep): RunStep {
  return { kind: "run", calls, turn: { modelCalls: 0, seen: [...new Set([...turn.seen, ...calls.map(keyOf)])] } };
}
