import { describe, expect, it } from "vitest";
import type { ToolCall } from "./tool";
import { afterReply, continueTurn, MAX_MODEL_CALLS, NEW_TURN, type TurnState } from "./turn";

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
    expect(afterReply(turnAfter(11), calls)).toEqual({ kind: "pause", reason: "model-calls", calls });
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
    expect(afterReply(turnAfter(1, first.turn), calls)).toEqual({ kind: "pause", reason: "repeated-call", calls });
  });

  it("pauses when one reply holds the same call twice, and runs none of its calls", () => {
    const calls = [call({ text: "a" }), call({ text: "a" }, "find_scheme", "call-2")];
    expect(afterReply(NEW_TURN, calls)).toEqual({ kind: "pause", reason: "repeated-call", calls });
  });

  it("pauses when a call that is not valid JSON comes twice", () => {
    const calls = [call("{"), call("{", "find_scheme", "call-2")];
    expect(afterReply(NEW_TURN, calls)).toMatchObject({ kind: "pause", reason: "repeated-call" });
  });

  it("runs the same arguments for another tool, and other arguments for the same tool", () => {
    const calls = [call({ text: "a" }), call({ text: "a" }, "open_scheme"), call({ text: "A" }), call({ text: ["a"] })];
    expect(afterReply(NEW_TURN, calls).kind).toBe("run");
  });

  it("does not change the turn that it gets", () => {
    const turn = turnAfter(2);
    const before = structuredClone(turn);
    afterReply(turn, [call({ text: "new" })]);
    expect(turn).toEqual(before);
  });
});

describe("continueTurn", () => {
  it("runs the calls of the pause and starts a new count", () => {
    const calls = [call({ text: "one more" })];
    const step = continueTurn(calls);
    expect(step).toMatchObject({ kind: "run", calls, turn: { modelCalls: 0 } });
    expect(afterReply(turnAfter(11, step.turn), [call({ text: "last" })])).toMatchObject({ kind: "pause", reason: "model-calls" });
  });

  it("pauses again when the model repeats the call that the person let through", () => {
    const calls = [call({ text: "a" })];
    expect(afterReply(continueTurn(calls).turn, calls)).toMatchObject({ kind: "pause", reason: "repeated-call" });
  });
});
