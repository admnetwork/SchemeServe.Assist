import { describe, expect, it } from "vitest";
import { callPart, FakeAi, SSE_DONE, fakeStream, firstPart, reasoningPart, sse, textPart, totalParts } from "../../test/fake-ai";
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

  it("reads the arguments of a tool call too", async () => {
    const { stream } = fakeStream([sse(firstPart()), sse(callPart([{ index: 0, id: "call-a", name: "answer", arguments: '{"text":"' }])), ...Array.from({ length: 400 }, () => sse(callPart([{ index: 0, arguments: " I must check the roof again." }])))], "wait");
    const model = workersAiModel({ AI: new FakeAi([{ reply: stream }]), AI_MODEL: "synth" });
    await expect(model.run({ ...request, output: { method: "tools", name: "answer", schema: {} } }, AbortSignal.timeout(2000))).rejects.toMatchObject({ kind: "repeated" });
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

// Slice 13. The chat has the same rule as run. These tests use the real rule of repeat-watch.ts.
describe("a chat call that repeats itself", () => {
  const LOOP = " I must check the roof again.";
  const inPieces = (text: string, size = 20) => Array.from({ length: Math.ceil(text.length / size) }, (_, n) => text.slice(n * size, (n + 1) * size));
  const call = (args: string) => [callPart([{ index: 0, id: "call-a", name: "draft_note", arguments: "" }]), ...inPieces(args).map((piece) => callPart([{ index: 0, arguments: piece }]))];

  // A stream that never ends by itself, or one that ends normally.
  function chat(streamed: unknown[], end?: "stop" | "tool_calls") {
    const reports: ModelCallReport[] = [];
    const texts: string[] = [];
    const last = end === undefined ? [] : [sse(end === "stop" ? textPart("", end) : callPart([], end)), ...totalParts(600, 30).map(sse), SSE_DONE];
    const fake = fakeStream([sse(firstPart()), ...streamed.map(sse), ...last], end === undefined ? "wait" : "close");
    const model = workersAiModel({ AI: new FakeAi([{ reply: fake.stream }]), AI_MODEL: "synth" }, Date.now, (report) => reports.push(report));
    const reply = model.chat({ task: "chat", messages: [{ role: "user", content: "Go" }], tools: [] }, { onText: (text) => void texts.push(text), signal: AbortSignal.timeout(2000) });
    return { reply, reports, texts, fake };
  }

  it.each<[string, unknown[]]>([
    ["the reasoning", inPieces(LOOP.repeat(400)).map((text) => reasoningPart(text))],
    ["the text", inPieces(LOOP.repeat(400)).map((text) => textPart(text))],
    ["the arguments of a tool call", call(`{"text":"${LOOP.repeat(400)}`)],
    ["tool calls with no end", Array.from({ length: 600 }, (_, index) => callPart([{ index, id: `call-${index}`, name: "read_rules", arguments: "{}" }]))],
  ])("stops for a repetition in %s, closes the stream, and reports the outcome with no text", async (_, streamed) => {
    const { reply, reports, texts, fake } = chat([textPart("The roof is flat."), ...streamed]);
    await expect(reply).rejects.toMatchObject({ kind: "repeated" });
    expect(fake.cancelled()).toBe(true);
    expect(texts[0]).toBe("The roof is flat.");
    expect(reports).toEqual([expect.objectContaining({ task: "chat", outcome: "repeated" })]);
    expect(JSON.stringify(reports)).not.toContain("roof");
  });

  const TABLE = `| Row | Cover | Excess |\n| --- | --- | --- |\n${Array.from({ length: 300 }, (_, n) => `| ${n + 1} | Buildings and contents | £250 |\n`).join("")}`;
  const RULES = Array.from({ length: 300 }, (_, n) => `- Refer the case to an underwriter when the sum insured of the building is more than £${(n + 1) * 1000} and the roof is flat.\n`).join("");

  it.each([["a table with 300 rows", TABLE], ["300 rules with nearly the same words", RULES]])("lets %s pass in the reasoning, the text, and a tool call", async (_, text) => {
    const written = chat([...inPieces(text).map((piece) => reasoningPart(piece)), ...inPieces(text).map((piece) => textPart(piece))], "stop");
    expect(await written.reply).toMatchObject({ end: "complete", text });
    const args = JSON.stringify({ text });
    expect(await chat(call(args), "tool_calls").reply).toMatchObject({ end: "complete", calls: [{ name: "draft_note", arguments: args }] });
  });

  it("lets 200 calls of one tool with different arguments pass", async () => {
    const calls = Array.from({ length: 200 }, (_, index) => callPart([{ index, id: `call-${index}`, name: "read_rules", arguments: `{"page":${index}}` }]));
    const last = await chat(calls, "tool_calls").reply;
    expect(last.end === "complete" && last.calls).toHaveLength(200);
  });
});
