import { describe, expect, it } from "vitest";
import { FakeAi, SSE_DONE, fakeStream, firstPart, reasoningPart, sse, textPart, totalParts } from "../../test/fake-ai";
import { ModelError, workersAiModel, type ModelCallReport, type RepeatWatch } from "./model";
import { findPersonalRequest } from "./prompts/find-personal";

// The place for the guard of a model that repeats itself (slice 11 Task 35). repeat-watch.test.ts has the tests of its rule, so
// these tests give their own. All values are made up.

const VALUE = '{"items":[]}';
const parts = [sse(firstPart()), sse(reasoningPart("bee ")), sse(reasoningPart("bee ")), sse(reasoningPart("bee ")), sse(textPart(VALUE, "stop")), ...totalParts(600, 30).map(sse), SSE_DONE];
const request = findPersonalRequest("Jane Testley runs the shop.");

function run(makeWatch?: () => RepeatWatch) {
  const reports: ModelCallReport[] = [];
  const { stream } = fakeStream(parts);
  const model = workersAiModel({ AI: new FakeAi([{ reply: stream }]), AI_MODEL: "synth" }, Date.now, (report) => reports.push(report), makeWatch);
  return { reply: model.run(request), reports };
}

describe("a model call that repeats itself", () => {
  it("stops as a failure of its own kind, with a report", async () => {
    let seen = "";
    const { reply, reports } = run(() => (piece) => (seen += piece.text).endsWith("bee bee "));
    const failure = await reply.catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ModelError);
    expect(failure).toMatchObject({ kind: "repeated" });
    expect((failure as Error).message).toBe("The model repeated itself, so Assist stopped the call.");
    expect(reports).toEqual([expect.objectContaining({ outcome: "repeated" })]);
  });

  it("gives the watch each piece of the reasoning and of the reply, in order", async () => {
    const seen: unknown[] = [];
    await run(() => (piece) => (seen.push(piece), false)).reply;
    expect(seen).toEqual([...Array.from({ length: 3 }, () => ({ kind: "thinking", text: "bee " })), { kind: "writing", text: VALUE }]);
  });

  it("makes a new watch for each call, and stops no normal call", async () => {
    expect((await run().reply).value).toEqual({ items: [] });
  });

  it("has the rule of repeat-watch.ts when the caller gives none", async () => {
    const { stream } = fakeStream([sse(firstPart()), sse(textPart(" ".repeat(20_000))), sse(textPart(VALUE, "stop")), ...totalParts(600, 30).map(sse), SSE_DONE]);
    const model = workersAiModel({ AI: new FakeAi([{ reply: stream }]), AI_MODEL: "synth" });
    await expect(model.run(request)).rejects.toMatchObject({ kind: "repeated" });
  });
});
