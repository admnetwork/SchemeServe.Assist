import { describe, expect, it } from "vitest";
import type { ToolCall } from "./tool";
import { afterReply, continueTurn, MAX_CALLS_AT_ONCE, MAX_MODEL_CALLS, pauseBeforeRest, NEW_TURN, type CallContext, type PauseStep, type TurnState } from "./turn";

function call(args: unknown, name = "find_scheme", id = "call-1"): ToolCall {
  return { id, name, arguments: typeof args === "string" ? args : JSON.stringify(args) };
}

// The turn after count replies, each with one call that no other reply has.
function turnAfter(count: number, start: TurnState = NEW_TURN): TurnState {
  let turn = start;
  for (let n = 1; n <= count; n += 1) {
    const step = afterReply(turn, [call({ text: `Synthetic ${n}` })]);
    if (step.kind !== "run") throw new Error(`reply ${n} gave ${step.kind}`);
    turn = step.turn;
  }
  return turn;
}

describe("afterReply", () => {
  it("ends the turn when the reply has no tool call", () => {
    expect(afterReply(NEW_TURN, [])).toEqual({ kind: "end" });
  });

  it("runs the calls of a reply and counts one model call for the reply", () => {
    const calls = [call({ text: "a" }), call({ text: "b" }, "find_scheme", "call-2")];
    expect(afterReply(NEW_TURN, calls)).toMatchObject({ kind: "run", calls, turn: { modelCalls: 1 } });
  });

  it("pauses at the twelfth model call when the reply asks for more", () => {
    expect(MAX_MODEL_CALLS).toBe(12);
    const calls = [call({ text: "one more" })];
    const turn = turnAfter(11);
    expect(afterReply(turn, calls)).toEqual({ kind: "pause", reason: "model-calls", calls, turn });
  });

  it("ends, and does not pause, when the twelfth reply has no tool call", () => {
    expect(afterReply(turnAfter(11), [])).toEqual({ kind: "end" });
  });

  it.each([
    ["the same text", '{"schemeId":12,"version":"saved"}'],
    ["another key order", '{"version":"saved","schemeId":12}'],
    ["other white space", '{ "schemeId" : 12,\n "version" : "saved" }'],
  ])("pauses when the same call comes again in a later reply, with %s", (_label, again) => {
    const first = afterReply(NEW_TURN, [call({ schemeId: 12, version: "saved" }, "open_scheme")]);
    if (first.kind !== "run") throw new Error("the first reply must run");
    const calls = [call(again, "open_scheme", "call-9")];
    const turn = turnAfter(1, first.turn);
    expect(afterReply(turn, calls)).toEqual({ kind: "pause", reason: "repeated-call", calls, turn });
  });

  it("pauses when one reply holds the same call twice, and runs none of its calls", () => {
    const calls = [call({ text: "a" }), call({ text: "a" }, "find_scheme", "call-2")];
    expect(afterReply(NEW_TURN, calls)).toEqual({ kind: "pause", reason: "repeated-call", calls, turn: NEW_TURN });
  });

  it("pauses when a call that is not valid JSON comes twice", () => {
    const calls = [call("{"), call("{", "find_scheme", "call-2")];
    expect(afterReply(NEW_TURN, calls)).toMatchObject({ kind: "pause", reason: "repeated-call" });
  });

  it("runs the same arguments for another tool, and other arguments for the same tool", () => {
    const calls = [call({ text: "a" }), call({ text: "a" }, "open_scheme"), call({ text: "A" }), call({ text: ["a"] })];
    expect(afterReply(NEW_TURN, calls).kind).toBe("run");
  });

  // The scheme and the writes at the time of a reply.
  const A = { schemeId: 1, version: "saved", writes: 0 };
  const nextAfter = (calls: ToolCall[], first: CallContext, second: CallContext, again = calls) => {
    const step = afterReply(NEW_TURN, calls, first);
    if (step.kind !== "run") throw new Error("the first reply must run");
    return afterReply(step.turn, again, second);
  };

  it.each([
    ["another scheme", { ...A, schemeId: 2 }],
    ["another version", { ...A, version: "published" }],
    ["a scheme that is open now", { writes: 0, opening: true }],
    ["a write", { ...A, writes: 2 }],
  ])("runs the same read again after %s, and pauses with no change", (_label, other) => {
    const calls = [call({}, "read_rules")];
    expect(nextAfter(calls, A, other).kind).toBe("run");
    expect(nextAfter(calls, A, { ...A })).toMatchObject({ kind: "pause", reason: "repeated-call" });
  });

  it("knows the scheme of a read after an open in the same reply", () => {
    const read = (id: string) => call({}, "read_rules", id);
    const both = [call({ schemeId: "1" }, "open_scheme", "a"), read("b"), call({ schemeId: 2, version: "published" }, "open_scheme", "c"), read("d")];
    expect(nextAfter(both, { writes: 0 }, { schemeId: 2, version: "published", writes: 0 }, [read("e")]).kind).toBe("pause");
    expect(nextAfter(both, { writes: 0 }, { schemeId: 3, version: "saved", writes: 0 }, [read("e")]).kind).toBe("run");
  });

  it("pauses at a second search or open with the same arguments, also with another open scheme", () => {
    for (const name of ["find_scheme", "open_scheme"]) expect(nextAfter([call({ schemeId: 1 }, name)], { writes: 0 }, A)).toMatchObject({ kind: "pause", reason: "repeated-call" });
  });

  it("does not change the turn that it gets", () => {
    const turn = turnAfter(2);
    const before = structuredClone(turn);
    afterReply(turn, [call({ text: "new" })]);
    expect(turn).toEqual(before);
  });
});

// The pause after a reply with these calls.
function pauseAfter(turn: TurnState, calls: ToolCall[]): PauseStep {
  const step = afterReply(turn, calls);
  if (step.kind !== "pause") throw new Error(`the reply gave ${step.kind}`);
  return step;
}

describe("continueTurn", () => {
  it("runs the calls of the pause and starts a new count", () => {
    const calls = [call({ text: "one more" })];
    const step = continueTurn(pauseAfter(turnAfter(11), calls));
    expect(step).toMatchObject({ kind: "run", calls, turn: { modelCalls: 0 } });
    let turn = step.turn;
    for (let n = 1; n < MAX_MODEL_CALLS; n += 1) {
      const next = afterReply(turn, [call({ text: `Later ${n}` })]);
      if (next.kind !== "run") throw new Error(`reply ${n} gave ${next.kind}`);
      turn = next.turn;
    }
    expect(afterReply(turn, [call({ text: "last" })])).toMatchObject({ kind: "pause", reason: "model-calls" });
  });

  it("pauses when a call from before a pause for the count comes again", () => {
    const step = continueTurn(pauseAfter(turnAfter(11), [call({ text: "one more" })]));
    expect(afterReply(step.turn, [call({ text: "Synthetic 1" })])).toMatchObject({ kind: "pause", reason: "repeated-call" });
  });

  it("pauses when another call from before a pause for a repeat comes again", () => {
    const step = continueTurn(pauseAfter(turnAfter(2), [call({ text: "Synthetic 1" })]));
    expect(afterReply(step.turn, [call({ text: "Synthetic 2" })])).toMatchObject({ kind: "pause", reason: "repeated-call" });
  });

  it("pauses again when the model repeats the call that the person let through", () => {
    const calls = [call({ text: "Synthetic 1" })];
    const step = continueTurn(pauseAfter(turnAfter(2), calls));
    expect(afterReply(step.turn, calls)).toMatchObject({ kind: "pause", reason: "repeated-call" });
  });

  it("runs a new call after a pause for a repeat", () => {
    const calls = [call({ text: "a" }), call({ text: "a" }, "find_scheme", "call-2")];
    const step = continueTurn(pauseAfter(turnAfter(2), calls));
    expect(afterReply(step.turn, [call({ text: "b" })])).toMatchObject({ kind: "run", turn: { modelCalls: 1 } });
  });
});

describe("a reply with many calls", () => {
  const many = (count: number) => Array.from({ length: count }, (_, n) => call({ text: `Synthetic ${n}` }, "find_scheme", `call-${n}`));
  const ran = (step: ReturnType<typeof afterReply>) => {
    if (step.kind !== "run") throw new Error(`the reply gave ${step.kind}`);
    return step;
  };

  it("runs 20 calls with no pause", () => {
    expect(MAX_CALLS_AT_ONCE).toBe(20);
    const step = ran(afterReply(NEW_TURN, many(20)));
    expect(step.calls).toHaveLength(20);
    expect(pauseBeforeRest(step)).toBeUndefined();
  });

  it("runs the first 20 calls, pauses, and runs the next 20 after each Continue", () => {
    const calls = many(45);
    let step = ran(afterReply(NEW_TURN, calls));
    expect(step.calls).toEqual(calls.slice(0, 20));
    let pause = pauseBeforeRest(step);
    expect(pause).toMatchObject({ kind: "pause", reason: "many-calls", calls: calls.slice(20) });
    step = continueTurn(pause as PauseStep);
    expect(step.calls).toEqual(calls.slice(20, 40));
    pause = pauseBeforeRest(step);
    step = continueTurn(pause as PauseStep);
    expect(step.calls).toEqual(calls.slice(40));
    expect(pauseBeforeRest(step)).toBeUndefined();
    // Each call counts as an earlier call.
    expect(afterReply(step.turn, [calls[44]])).toMatchObject({ kind: "pause", reason: "repeated-call" });
  });

  it("does not run more than 20 calls after a pause for another reason", () => {
    const step = continueTurn(pauseAfter(turnAfter(11), many(30)));
    expect(step.calls).toHaveLength(20);
    expect(pauseBeforeRest(step)?.calls).toHaveLength(10);
  });
});

describe("the same call after a change of a source", () => {
  it("is not a repeated call", () => {
    const context: CallContext = { writes: 0, sources: "1 0 0" };
    const first = afterReply(NEW_TURN, [call({}, "read_case")], context);
    if (first.kind !== "run") throw new Error("no run");
    expect(afterReply(first.turn, [call({}, "read_case")], context)).toMatchObject({ kind: "pause", reason: "repeated-call" });
    expect(afterReply(first.turn, [call({}, "read_case")], { ...context, sources: "1 2 0" })).toMatchObject({ kind: "run" });
  });
});
