import { DEFAULT_VERSION } from "../scheme-version";
import type { ToolCall } from "./tool";

// The rules of the loop in one turn. Spec: docs/specs/doing/slice-13-chat-and-generation.md, "One turn".
// The UI runs the loop. This module decides the next step after each model reply.

// The number of model calls in one turn before a pause. It protects the shared limit of 20 requests a minute.
export const MAX_MODEL_CALLS = 12;

// The most tool calls that run before a pause. One reply can hold any number of calls, and each one can send a request.
export const MAX_CALLS_AT_ONCE = 20;

// modelCalls counts the replies since the start of the turn or the last Continue. seen has the key of each tool call
// since the start of the turn. Continue stays in the same turn, so it keeps seen.
export type TurnState = Readonly<{ modelCalls: number; seen: readonly string[] }>;

export const NEW_TURN: TurnState = Object.freeze({ modelCalls: 0, seen: Object.freeze([]) });

export type PauseReason = "model-calls" | "repeated-call" | "many-calls";

// calls run now, and rest are the other calls of the same reply. See pauseBeforeRest.
export type RunStep = Readonly<{ kind: "run"; calls: readonly ToolCall[]; rest: readonly ToolCall[]; turn: TurnState }>;

// calls are the calls that did not run. turn is the turn before the reply that has them. For "many-calls",
// some calls of the reply did run, and turn is the turn after it.
export type PauseStep = Readonly<{ kind: "pause"; reason: PauseReason; calls: readonly ToolCall[]; turn: TurnState }>;

export type TurnStep = Readonly<{ kind: "end" }> | RunStep | PauseStep;

// The same value gives the same text, whatever the order of the keys.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value !== "object" || value === null) return JSON.stringify(value);
  const fields = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${fields.map(([key, field]) => `${JSON.stringify(key)}:${canonical(field)}`).join(",")}}`;
}

// What the answer of a read depends on: the open scheme, and the count of the writes of the session. Each is that of the time
// of the reply. sources names the sources that the person shares and the open case. The same read for another scheme, after a write, or after a change of a source is not a repeated call.
export type CallContext = Readonly<{ schemeId?: number; version?: string; opening?: boolean; writes: number; sources?: string }>;

const NO_CONTEXT: CallContext = { writes: 0 };

// The arguments of these tools say the whole question, so the same call is a repeat with each open scheme.
const WITH_NO_CONTEXT: ReadonlySet<string> = new Set(["find_scheme", "open_scheme"]);

// The keys of the calls of one reply: the name, the arguments, and the context. The id is not in a key, because each call has
// a new id. A call after an open_scheme of the same reply has the context of that scheme.
function keysOf(calls: readonly ToolCall[], context: CallContext): string[] {
  let at = context;
  return calls.map((call) => {
    let args = call.arguments;
    let given: unknown;
    try {
      given = JSON.parse(call.arguments);
      args = canonical(given);
    } catch {
      // Arguments that are not JSON count as their text.
    }
    if (call.name === "open_scheme" && typeof given === "object" && given !== null) {
      const { schemeId, version } = given as Record<string, unknown>;
      at = { writes: at.writes, sources: at.sources, schemeId: Number(schemeId), version: typeof version === "string" ? version : at.schemeId === Number(schemeId) && at.version !== undefined ? at.version : DEFAULT_VERSION };
    }
    return JSON.stringify(WITH_NO_CONTEXT.has(call.name) ? [call.name, args, at.sources] : [call.name, args, at.sources, at.schemeId, at.version, at.opening === true, at.writes]);
  });
}

const runStep = (calls: readonly ToolCall[], turn: TurnState): RunStep => ({ kind: "run", calls: calls.slice(0, MAX_CALLS_AT_ONCE), rest: calls.slice(MAX_CALLS_AT_ONCE), turn });

// The next step after one model reply with these tool calls. At a pause, no call of the reply runs.
export function afterReply(turn: TurnState, calls: readonly ToolCall[], context: CallContext = NO_CONTEXT): TurnStep {
  if (calls.length === 0) return { kind: "end" };
  const seen = [...turn.seen, ...keysOf(calls, context)];
  if (new Set(seen).size !== seen.length) return { kind: "pause", reason: "repeated-call", calls, turn };
  const modelCalls = turn.modelCalls + 1;
  if (modelCalls >= MAX_MODEL_CALLS) return { kind: "pause", reason: "model-calls", calls, turn };
  return runStep(calls, { modelCalls, seen });
}

// The pause after the calls of a step ran, before the rest of its reply. Undefined when no call is left.
export function pauseBeforeRest({ rest, turn }: RunStep): PauseStep | undefined {
  return rest.length === 0 ? undefined : { kind: "pause", reason: "many-calls", calls: rest, turn };
}

// The step after the person presses Continue: run the calls of the pause, with a new count and the same earlier calls.
export function continueTurn({ calls, turn }: PauseStep, context: CallContext = NO_CONTEXT): RunStep {
  return runStep(calls, { modelCalls: 0, seen: [...new Set([...turn.seen, ...keysOf(calls, context)])] });
}
