import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { AiBinding } from "../../src/worker/model";
import { FakeAi, choicesReply } from "../../test/fake-ai";
import { chooseAi } from "../ai-mode";
import { recorderOptionsOf, workerVarFlags } from "../global-setup";
import { callsModel, isLiveMode } from "../helpers/configParts";
import { callLines, collectModelCalls, NOT_COMPLETE_DIR, readReplies, REPLIES_DIR, totalsOf, type ModelCalls } from "../spec-live/model-calls";
import { replayingAi } from "./bindings";
import { startRecorder } from "./server";
import { watchingAi } from "./watching";

// The watch mode of the e2e Worker and the collector of its calls, on 127.0.0.1. The model is fake.

const MODEL = "@cf/zai-org/glm-5.3";
const open: ModelCalls[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((one) => one.stop()));
});
async function collector() {
  const made = await collectModelCalls(0);
  open.push(made);
  return made;
}
const bytes = (text: string) => new TextEncoder().encode(text);
const usage = { prompt_tokens: 1000, completion_tokens: 200, prompt_tokens_details: { cached_tokens: 400 } };
const binding = (stream: ReadableStream): AiBinding => ({ run: async () => stream });

describe("watchingAi", () => {
  it("gives each part of the stream at once, unchanged, and counts the usage", async () => {
    const calls = await collector();
    let model!: ReadableStreamDefaultController<Uint8Array>;
    const real = new ReadableStream<Uint8Array>({ start: (controller) => void (model = controller) });
    const reader = ((await watchingAi(binding(real), new URL(calls.url)).run(MODEL, {})) as ReadableStream<Uint8Array>).getReader();
    model.enqueue(bytes('data: {"response":"a"}\n\n'));
    // The model has not ended yet.
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('data: {"response":"a"}\n\n');
    expect(totalsOf(calls.calls)).toMatchObject({ calls: 1, open: 1 });
    const last = `data: ${JSON.stringify({ usage })}\n\ndata: [DONE]\n\n`;
    model.enqueue(bytes(last.slice(0, 20)));
    model.enqueue(bytes(last.slice(20)));
    model.close();
    let text = "";
    for (let part = await reader.read(); !part.done; part = await reader.read()) text += new TextDecoder().decode(part.value);
    expect(text).toBe(last);
    const totals = totalsOf(calls.calls);
    expect(totals).toMatchObject({ calls: 1, open: 0, failed: 0, promptTokens: 1000, cachedPromptTokens: 400, completionTokens: 200, withoutUsage: 0 });
    expect(totals.usd).toBeGreaterThan(0);
  });

  it("counts the usage before it gives the last part, because the platform stops an open fetch when the page leaves", async () => {
    const calls = await collector();
    const last = `data: ${JSON.stringify({ usage })}\n\ndata: [DONE]\n\n`;
    const real = new ReadableStream<Uint8Array>({ start: (controller) => controller.enqueue(bytes(last)) });
    const held: Promise<unknown>[] = [];
    const settings = { reasoning_effort: "high", response_format: { type: "json_schema", json_schema: { name: "build_rules" } } };
    const watch = watchingAi(binding(real), new URL(calls.url), undefined, undefined, (task) => void held.push(task));
    const reader = ((await watch.run(MODEL, settings)) as ReadableStream<Uint8Array>).getReader();
    await reader.read();
    // The adapter cancels the stream at [DONE]. That is no second end, and no failure.
    await reader.cancel();
    expect(totalsOf(calls.calls)).toMatchObject({ calls: 1, open: 0, failed: 0, promptTokens: 1000, withoutUsage: 0 });
    expect(callLines(calls.calls, calls.calls[0]!.startedAt)).toMatchObject([{ task: "build_rules", effort: "high", startedAt: 0, usage: { completionTokens: 200 } }]);
    expect(held).toHaveLength(1);
  });

  it("gives a sign while the model works, so that a long call is no quiet call", async () => {
    const calls = await collector();
    let clock = 0;
    const real = new ReadableStream<Uint8Array>({ pull: (controller) => (clock < 60_000 ? controller.enqueue(bytes(`data: ${(clock += 10_000)}\n\n`)) : controller.close()) });
    await new Response((await watchingAi(binding(real), new URL(calls.url), undefined, () => clock).run(MODEL, {})) as ReadableStream).text();
    expect(calls.signs()).toBeGreaterThan(3);
  });

  it("counts a call that breaks, a call that the page stops, and a call that the model refuses", async () => {
    const calls = await collector();
    const url = new URL(calls.url);
    const broken = new ReadableStream<Uint8Array>({ pull: (controller) => controller.error(new Error("The stream broke.")) });
    await expect(new Response((await watchingAi(binding(broken), url).run(MODEL, {})) as ReadableStream).text()).rejects.toThrow("The stream broke.");
    let isStopped = false;
    const slow = new ReadableStream<Uint8Array>({ cancel: () => void (isStopped = true) });
    await ((await watchingAi(binding(slow), url).run(MODEL, {})) as ReadableStream).cancel();
    expect(isStopped).toBe(true);
    await expect(watchingAi(new FakeAi([{ error: new Error("No capacity.") }]), url).run(MODEL, {})).rejects.toThrow("No capacity.");
    expect(totalsOf(calls.calls)).toMatchObject({ calls: 3, open: 0, failed: 3, withoutUsage: 3 });
  });

  it("saves each reply in a form that the replay mode gives back with no model call", async () => {
    const saved = new Map<string, string>();
    const calls = await collectModelCalls(0, { save: (name, text) => void saved.set(name, text) });
    open.push(calls);
    const url = new URL(calls.url);
    const text = `data: ${JSON.stringify({ response: "Kennel £ é ".repeat(5000) })}\n\ndata: ${JSON.stringify({ usage })}\n\ndata: [DONE]\n\n`;
    // The parts cut a character of two bytes.
    const parts = bytes(text);
    const stream = () => new ReadableStream<Uint8Array>({ start: (controller) => { for (let at = 0; at < parts.length; at += 4001) controller.enqueue(parts.slice(at, at + 4001)); controller.close(); } });
    const inputs = { messages: [{ role: "user", content: "x".repeat(20_000) }], response_format: { type: "json_schema", json_schema: { name: "build_rules" } } };
    for (let times = 0; times < 2; times += 1) await new Response((await watchingAi(binding(stream()), url).run(MODEL, inputs)) as ReadableStream).text();
    const broken = new ReadableStream<Uint8Array>({ start: (controller) => controller.enqueue(bytes("data: half")), pull: (controller) => controller.error(new Error("The stream broke.")) });
    await expect(new Response((await watchingAi(binding(broken), url).run(MODEL, inputs)) as ReadableStream).text()).rejects.toThrow();
    expect(totalsOf(calls.calls)).toMatchObject({ calls: 3, open: 0, failed: 1 });
    const names = [...saved.keys()];
    expect(names).toEqual([expect.stringMatching(/^replies\/001-build_rules-[0-9a-f]+-1\.json$/), expect.stringMatching(/^replies\/002-build_rules-[0-9a-f]+-2\.json$/), expect.stringMatching(/^replies\/not-complete\/003-build_rules-[0-9a-f]+\.json$/)]);
    expect(callLines(calls.calls, 0).map(({ reply }) => reply)).toEqual(names);
    // The recorder of the replay mode takes the folder.
    const folder = mkdtempSync(join(tmpdir(), "assist-replies-"));
    try {
      for (const name of names.slice(0, 2)) writeFileSync(join(folder, name.split("/").at(-1)!), saved.get(name)!);
      expect(readdirSync(folder)).toHaveLength(2);
      expect(readFileSync(join(folder, names[0]!.split("/").at(-1)!), "utf8")).toContain("build_rules");
      const recorder = await startRecorder({ mode: "replay", recordingsDirs: [folder] });
      try {
        expect(await new Response((await replayingAi(new URL(recorder.url)).run(MODEL, inputs)) as ReadableStream).text()).toBe(text);
      } finally {
        await recorder.stop();
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("takes the saved reply of an earlier run for the same request, and sends each other request to the model", async () => {
    const root = mkdtempSync(join(tmpdir(), "assist-replies-"));
    try {
      mkdirSync(join(root, NOT_COMPLETE_DIR), { recursive: true });
      const save = (name: string, text: string) => writeFileSync(join(root, name), text);
      const reply = (response: string) => `data: ${JSON.stringify({ response, usage })}\n\ndata: [DONE]\n\n`;
      const inputs = (content: string) => ({ messages: [{ role: "user", content }], stream: true });
      const real = (...replies: string[]) => {
        const asked: unknown[] = [];
        return { asked, run: async (_model: string, own: Record<string, unknown>) => (asked.push(own), new Response(reply(replies.shift()!)).body) };
      };
      const ask = async (calls: ModelCalls, ai: AiBinding, content: string) => new Response((await watchingAi(ai, new URL(calls.url)).run(MODEL, inputs(content))) as ReadableStream).text();
      const before = await collectModelCalls(0, { save });
      open.push(before);
      const first = real("one", "two £");
      expect([await ask(before, first, "A"), await ask(before, first, "A")]).toEqual([reply("one"), reply("two £")]);

      const saved = new Map<string, string>();
      // The results folder and its folder of replies are both good.
      expect(await readReplies(join(root, REPLIES_DIR))).toHaveLength(2);
      const calls = await collectModelCalls(0, { save: (name, text) => void saved.set(name, text), replies: await readReplies(root) });
      open.push(calls);
      const model = real("new", "third");
      // The two replies of one request come in their order. After them, the request is new.
      expect([await ask(calls, model, "A"), await ask(calls, model, "B"), await ask(calls, model, "A"), await ask(calls, model, "A")]).toEqual([reply("one"), reply("new"), reply("two £"), reply("third")]);
      expect(model.asked).toEqual([inputs("B"), inputs("A")]);
      // A saved reply costs nothing, and the new folder has it too, so the next run can start from that folder.
      expect(totalsOf(calls.calls)).toMatchObject({ calls: 4, saved: 2, open: 0, failed: 0, promptTokens: 2000, completionTokens: 400, withoutUsage: 0 });
      expect(totalsOf(calls.calls).usd).toBeCloseTo(totalsOf(before.calls).usd);
      expect(callLines(calls.calls, 0).map(({ isSaved }) => isSaved)).toEqual([true, undefined, true, undefined]);
      expect(saved.size).toBe(4);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("gives the saved replies in the order of the earlier run, also when a request does not come", async () => {
    const root = mkdtempSync(join(tmpdir(), "assist-replies-"));
    try {
      mkdirSync(join(root, REPLIES_DIR));
      const inputs = (content: string) => ({ messages: [{ role: "user", content }], stream: true });
      const real: AiBinding = { run: async (_model: string, own: Record<string, unknown>) => new Response(`data: ${JSON.stringify({ response: (own.messages as { content: string }[])[0]!.content, usage })}\n\ndata: [DONE]\n\n`).body };
      const ended: string[] = [];
      const ask = async (calls: ModelCalls, content: string) => {
        await new Response((await watchingAi(real, new URL(calls.url)).run(MODEL, inputs(content))) as ReadableStream).text();
        ended.push(content);
      };
      const before = await collectModelCalls(0, { save: (name, text) => writeFileSync(join(root, name), text) });
      open.push(before);
      for (const content of ["slow", "fast", "after fast", "gone"]) await ask(before, content);
      // The slow call ended after the start of the call that needs the fast one.
      const times = { slow: [0, 60], fast: [0, 20], "after fast": [20, 90], gone: [30, 40] } as const;
      const lines = callLines(before.calls, 0).map((line, index) => ({ ...line, startedAt: Object.values(times)[index]![0], seconds: Object.values(times)[index]![1] - Object.values(times)[index]![0] }));
      writeFileSync(join(root, "run.json"), JSON.stringify({ calls: lines }));
      const replies = await readReplies(root);
      expect(replies.map(({ time }) => time?.end).sort()).toEqual([20, 40, 60, 90]);
      const calls = await collectModelCalls(0, { replies, patience: 600, gap: 50 });
      open.push(calls);
      ended.length = 0;
      let slowWasThere = true;
      await Promise.all([ask(calls, "slow"), ask(calls, "fast").then(() => ((slowWasThere = ended.includes("slow")), ask(calls, "after fast")))]);
      expect(slowWasThere).toBe(false);
      expect(ended).toEqual(["fast", "slow", "after fast"]);
      expect(totalsOf(calls.calls)).toMatchObject({ calls: 3, saved: 3 });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("sends no call to the model when the collector counts the call and then does not say if it has a reply", async () => {
    const real = new FakeAi([{ whole: choicesReply("{}") }]);
    const fetcher = async (url: string) => (url.endsWith("/start") ? { ok: true, status: 200, json: async () => ({ hasReplies: true }) } : { ok: false, status: 500, json: async () => ({}) });
    await expect(watchingAi(real, new URL("http://127.0.0.1:1"), fetcher).run(MODEL, {})).rejects.toThrow(/No model call was sent/);
    expect(real.calls).toEqual([]);
  });

  it("sends no call to the model when the collector does not answer", async () => {
    const { url, stop } = await collectModelCalls(0);
    await stop();
    const real = new FakeAi([{ whole: choicesReply("{}") }]);
    await expect(watchingAi(real, new URL(url)).run(MODEL, {})).rejects.toThrow(/No model call was sent/);
    expect(real.calls).toEqual([]);
  });
});

it("chooses the watch mode with its settings, and starts no recorder", async () => {
  const calls = await collector();
  const real = new FakeAi([{ whole: { ...choicesReply("{}"), usage } }]);
  await chooseAi({ AI: real, E2E_AI_MODE: "watch", E2E_RECORDER_URL: calls.url }).run(MODEL, {});
  expect(totalsOf(calls.calls)).toMatchObject({ calls: 1, promptTokens: 1000 });
  const env = { ASSIST_E2E_AI_MODE: "watch" };
  expect(recorderOptionsOf(env)).toBeUndefined();
  expect(workerVarFlags(env)).toBe(" --var E2E_AI_MODE:watch --var E2E_RECORDER_URL:http://127.0.0.1:8792");
  expect([callsModel(env), isLiveMode(env), callsModel({})]).toEqual([true, false, false]);
});
