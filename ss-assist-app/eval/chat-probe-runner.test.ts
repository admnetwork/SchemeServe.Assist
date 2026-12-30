import { describe, expect, it } from "vitest";
import { chatProbeHash, type ProbeLine } from "./chat-probe";
import { parseProbeArgs, runProbe, summarise, summaryText, PROBE_LINES_FILE, PROBE_SUMMARY_FILE, type CallRecord, type ProbeDeps } from "./chat-probe-runner";

const MODEL = "@cf/zai-org/glm-5.3";
const OUT = "/out";
const USAGE = { prompt_tokens: 500, completion_tokens: 50, total_tokens: 550 };

type Body = { scenario: string; effort: string; history?: { role: string }[] };

const part = (atMs: number, value: unknown): ProbeLine => ({ type: "part", atMs, text: `data: ${JSON.stringify(value)}\n\n` });
const textPart = (atMs: number, content: string, finish: string | null = null) => part(atMs, { choices: [{ delta: { content }, finish_reason: finish }] });
const callsPart = (atMs: number, calls: [string, object][]) =>
  part(atMs, {
    choices: [{ delta: { tool_calls: calls.map(([name, args], index) => ({ index, id: `${name}-${atMs}`, type: "function", function: { name, arguments: JSON.stringify(args) } })) }, finish_reason: "tool_calls" }],
  });
const usagePart = (atMs: number) => part(atMs, { choices: [], usage: USAGE });

const ROUNDS: ProbeLine[][] = [
  [textPart(100, "I will look."), callsPart(200, [["search_rules", { text: "thatched" }], ["read_page", { name: "Premises" }]]), usagePart(300)],
  [callsPart(200, [["read_rule", { id: "R-12" }]]), usagePart(300)],
  [callsPart(200, [["read_endorsement", { id: "E-07" }]]), usagePart(300)],
  [textPart(100, "The code is HX-417.", "stop"), usagePart(300)],
];

// The fake eval Worker: the model reply of each body, by scenario and by the number of assistant messages so far.
function replyOf(body: Body): ProbeLine[] {
  if (body.scenario === "rounds") return ROUNDS[(body.history ?? []).filter((message) => message.role === "assistant").length]!;
  if (body.scenario === "answer-no-usage") return [textPart(100, "Three pages.", "stop")];
  return [textPart(100, "Three pages.", "stop"), usagePart(300)];
}

function fake(reply: (body: Body, call: number) => ProbeLine[] | "hang" | "refused" = replyOf) {
  const files = new Map<string, string>();
  const bodies: Body[] = [];
  const progress: string[] = [];
  let now = 0;
  const deps: ProbeDeps = {
    fetch: async (_url, init) => {
      const body = JSON.parse(init.body as string) as Body;
      bodies.push(body);
      const lines = reply(body, bodies.length);
      if (lines === "refused") throw new TypeError("fetch failed");
      const encode = (line: ProbeLine) => new TextEncoder().encode(`${JSON.stringify(line)}\n`);
      const start: ProbeLine = { type: "start", model: MODEL, promptHash: await chatProbeHash() };
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encode(start));
          if (lines === "hang") {
            init.signal?.addEventListener("abort", () => controller.error(new DOMException("aborted", "AbortError")));
            return;
          }
          controller.enqueue(encode({ type: "open", atMs: 50, stream: true }));
          for (const line of lines) controller.enqueue(encode(line));
          const last = lines.at(-1);
          if (last !== undefined && last.type !== "start" && last.type !== "error") controller.enqueue(encode({ type: "end", atMs: last.atMs + 10 }));
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    },
    now: () => now,
    sleep: async (ms) => void (now += ms),
    progress: (text) => void progress.push(text),
    read: (path) => files.get(path),
    append: (path, text) => void files.set(path, (files.get(path) ?? "") + text),
    write: (path, text) => void files.set(path, text),
    processes: () => "1 /sbin/init",
    ownPid: 10,
  };
  const records = () => (files.get(`${OUT}/${PROBE_LINES_FILE}`) ?? "").split("\n").filter(Boolean).map((line) => JSON.parse(line) as CallRecord);
  return { deps, files, bodies, progress, records };
}

describe("parseProbeArgs", () => {
  it("has a full run of five by default, a smoke run, and a long run", () => {
    expect(parseProbeArgs([])).toMatchObject({ mode: "full", runs: 5, retryFailed: false });
    expect(parseProbeArgs(["--smoke"])).toMatchObject({ mode: "smoke", runs: 1 });
    expect(parseProbeArgs(["--long", "--limit-s", "900"])).toMatchObject({ mode: "long", runs: 1, limitMs: 900_000 });
    expect(parseProbeArgs(["--runs", "6", "--out", "x", "--retry-failed"])).toMatchObject({ runs: 6, outDir: "x", retryFailed: true });
  });

  it.each([[["--smoke", "--long"]], [["--runs", "0"]], [["--runs"]], [["--limit-s", "x"]], [["--interval-ms", "3499"]], [["--base", "https://example.com"]], [["--other", "1"]]])("refuses %j", (argv) => {
    expect(() => parseProbeArgs(argv)).toThrow();
  });
});

describe("runProbe", () => {
  it("starts two calls at least 3.5 s apart by default", async () => {
    expect(parseProbeArgs([]).intervalMs).toBe(3500);
    const { deps } = fake();
    const starts: number[] = [];
    const send = deps.fetch;
    await runProbe(parseProbeArgs(["--smoke"]), OUT, { ...deps, fetch: (url, init) => (starts.push(deps.now()), send(url, init)) });
    expect(starts).toEqual([0, 3500, 7000]);
  });

  it("runs one short call for each effort in a smoke run, and saves the raw parts of each", async () => {
    const { deps, bodies, files, progress, records } = fake();
    await runProbe(parseProbeArgs(["--smoke"]), OUT, deps);
    expect(bodies.map((body) => [body.scenario, body.effort])).toEqual([["smoke", "max"], ["smoke", "high"], ["smoke", "low"]]);
    expect(records()).toHaveLength(3);
    expect(files.get(`${OUT}/raw/smoke~max~run-1~call-1.jsonl`)).toContain("Three pages.");
    expect(progress.filter((text) => text.startsWith("Call "))).toHaveLength(3);
    expect(files.has(`${OUT}/${PROBE_SUMMARY_FILE}`)).toBe(true);
  });

  it("sends the results of each tool call back, and records each call of the conversation", async () => {
    const { deps, bodies, files, records } = fake();
    const summary = await runProbe(parseProbeArgs(["--runs", "1"]), OUT, deps);
    // For each effort: 1 answer, 4 calls of the rounds, and 1 answer without the token option.
    expect(bodies).toHaveLength(18);
    const last = bodies.filter((body) => body.scenario === "rounds" && body.effort === "max").at(-1)!;
    expect(last.history!.map((message) => message.role)).toEqual(["assistant", "tool", "tool", "assistant", "tool", "assistant", "tool"]);
    expect(last.history![0]).toMatchObject({ content: "I will look.", tool_calls: [{ id: "search_rules-200", type: "function", function: { name: "search_rules" } }, { id: "read_page-200" }] });
    expect(last.history![1]).toMatchObject({ role: "tool", tool_call_id: "search_rules-200" });
    expect(last.history![3]).toMatchObject({ content: null });
    const first = records().find((record) => record.id === "rounds~max~run-1~call-1")!;
    expect(first).toMatchObject({ status: "ok", model: MODEL, streamed: true, tools: true, includeUsage: true, worker: { openMs: 50, firstTextMs: 100, firstToolCallMs: 200, totalMs: 310 } });
    expect(files.has(`${OUT}/raw/rounds~low~run-1~call-4.jsonl`)).toBe(true);
    expect(summary.questions).toMatchObject({
      streamWithTools: { answer: "yes" },
      textAndSeveralCalls: { answer: "yes" },
      toolMessages: { answer: "yes" },
      usageInLastPart: { answer: "yes" },
      longStream: { answer: "not measured" },
    });
  });

  it("keeps the raw parts of every call of every run", async () => {
    const { deps, files, records } = fake();
    await runProbe(parseProbeArgs(["--runs", "2"]), OUT, deps);
    expect(records().some((record) => record.run === 2)).toBe(true);
    for (const record of records()) expect(files.has(`${OUT}/raw/${record.id}.jsonl`), record.id).toBe(true);
  });

  it("changes the order of the efforts in each run", async () => {
    const { deps, bodies } = fake();
    await runProbe(parseProbeArgs(["--smoke", "--runs", "4"]), OUT, deps);
    expect(bodies.map((body) => body.effort)).toEqual(["max", "high", "low", "high", "low", "max", "low", "max", "high", "max", "high", "low"]);
  });

  it("marks a call with content in a shape that the reader does not know, in the record, the progress line, and the summary", async () => {
    const list = part(100, { choices: [{ delta: { content: [{ type: "text", text: "Hi" }] }, finish_reason: "stop" }] });
    const { deps, records, progress } = fake((body, call) => (call === 1 ? [list, usagePart(300)] : replyOf(body)));
    const summary = await runProbe(parseProbeArgs(["--smoke"]), OUT, deps);
    expect(records()[0]).toMatchObject({ status: "ok", marks: ["unknown-shape"], unknown: ["delta.content:[{type:string,text:string}]"] });
    expect(records()[1]!.marks).toEqual([]);
    expect(progress[0]).toContain("unknown-shape");
    expect(summary.marks).toEqual({ "unknown-shape": 1 });
    expect(summary.unknownShapes).toEqual({ "delta.content:[{type:string,text:string}]": 1 });
    expect(summaryText(summary)).toContain("delta.content:[{type:string,text:string}]");
  });

  it("records a stream with [DONE] and no finish reason as ok, with a mark", async () => {
    const done: ProbeLine = { type: "part", atMs: 200, text: "data: [DONE]\n\n" };
    const { deps, records } = fake((body, call) => (call === 1 ? [textPart(100, "Whole"), done] : replyOf(body)));
    const summary = await runProbe(parseProbeArgs(["--smoke"]), OUT, deps);
    expect(records()[0]).toMatchObject({ status: "ok", marks: ["no-finish-reason"] });
    expect(records()[0]!.error).toBeUndefined();
    expect(summary.marks).toEqual({ "no-finish-reason": 1 });
  });

  it("records a failed call, does not send it again, and goes on with the next conversation", async () => {
    const failed: ProbeLine[] = [{ type: "error", atMs: 900, error: "unavailable", status: 504, duringStream: true }];
    const { deps, bodies, records, files } = fake((body, call) => (call === 1 ? failed : replyOf(body)));
    await runProbe(parseProbeArgs(["--smoke"]), OUT, deps);
    expect(records()[0]).toMatchObject({ status: "failed", error: "unavailable", platformStatus: 504, duringStream: true, worker: { totalMs: 900 } });
    expect(bodies).toHaveLength(3);
    await runProbe(parseProbeArgs(["--smoke"]), OUT, deps);
    expect(bodies).toHaveLength(3);
    await runProbe(parseProbeArgs(["--smoke", "--retry-failed"]), OUT, deps);
    expect(bodies).toHaveLength(4);
    expect(records().at(-1)).toMatchObject({ id: "smoke~max~run-1~call-1", attempt: 2, status: "ok" });
    expect(files.has(`${OUT}/raw/smoke~max~run-1~call-1.jsonl`)).toBe(true);
    expect(files.has(`${OUT}/raw/smoke~max~run-1~call-1~attempt-2.jsonl`)).toBe(true);
  });

  it("continues a stopped conversation from its saved calls", async () => {
    const { deps, bodies, records } = fake((body, call) => (call === 4 ? "refused" : replyOf(body)));
    await expect(runProbe(parseProbeArgs(["--runs", "1"]), OUT, deps)).rejects.toThrow(/eval Worker/);
    expect(records()).toHaveLength(3);
    await runProbe(parseProbeArgs(["--runs", "1"]), OUT, deps);
    expect(bodies[4]).toEqual(bodies[3]);
    expect(records()).toHaveLength(18);
    expect(new Set(records().map((record) => record.id)).size).toBe(18);
  });

  it("continues a run of one round with the later rounds only", async () => {
    const { deps, bodies, records } = fake();
    await runProbe(parseProbeArgs(["--runs", "1"]), OUT, deps);
    expect(bodies).toHaveLength(18);
    await runProbe(parseProbeArgs([]), OUT, deps);
    expect(records().slice(18).every((record) => record.run > 1)).toBe(true);
    expect(bodies).toHaveLength(18 + 4 * 15);
  });

  it("stops a call at its own time limit and records what arrived", async () => {
    const { deps, records } = fake((body, call) => (call === 1 ? "hang" : replyOf(body)));
    await runProbe({ ...parseProbeArgs(["--smoke"]), limitMs: 10 }, OUT, deps);
    expect(records().map((record) => record.status)).toEqual(["timed-out", "ok", "ok"]);
  });

  it("records a stream that ends with no finish reason and no [DONE] as cut", async () => {
    const { deps, records } = fake((body, call) => (call === 1 ? [textPart(100, "Half")] : replyOf(body)));
    await runProbe(parseProbeArgs(["--smoke"]), OUT, deps);
    expect(records()[0]).toMatchObject({ status: "failed", error: "cut", text: "Half" });
  });

  it("stops after three failed calls in a row", async () => {
    const { deps, bodies } = fake(() => [{ type: "error", atMs: 1, error: "no-binding", duringStream: false }]);
    await expect(runProbe(parseProbeArgs([]), OUT, deps)).rejects.toThrow(/3 calls in a row/);
    expect(bodies).toHaveLength(3);
  });

  it("does not mix results of another prompt, and does not start beside another test run", async () => {
    const { deps, files } = fake();
    await runProbe(parseProbeArgs(["--smoke"]), OUT, deps);
    const path = `${OUT}/${PROBE_LINES_FILE}`;
    files.set(path, files.get(path)!.replaceAll(/"promptHash":"[0-9a-f]+"/g, '"promptHash":"old"'));
    await expect(runProbe(parseProbeArgs(["--smoke"]), OUT, deps)).rejects.toThrow(/--out/);
    await expect(runProbe(parseProbeArgs(["--smoke"]), "/new", { ...deps, processes: () => "77 node (vitest)" })).rejects.toThrow(/vitest/);
  });
});

describe("summarise", () => {
  async function longRecord(totalMs: number, change: Partial<CallRecord> = {}): Promise<CallRecord> {
    const { deps, records } = fake(() => [textPart(5_000, "Item 1"), textPart(totalMs, "Item 250", "stop"), usagePart(totalMs)]);
    await runProbe(parseProbeArgs(["--long"]), OUT, deps);
    return { ...records()[0]!, ...change };
  }

  it("answers the long stream question from the time of the last part", async () => {
    const answer = async (record: Promise<CallRecord>) => summarise([await record]).questions.longStream.answer;
    expect(await answer(longRecord(300_000))).toBe("yes");
    expect(await answer(longRecord(120_000))).toBe("not proven");
    expect(await answer(longRecord(235_100, { status: "failed", error: "unavailable" }))).toBe("no");
    expect(await answer(longRecord(300_000, { status: "failed", error: "unavailable" }))).toBe("yes");
    expect(await answer(longRecord(60_000, { status: "failed", error: "unavailable" }))).toBe("not proven");
    // A stop at the length limit of the model is not the time limit of the platform.
    expect(await answer(longRecord(232_000, { status: "failed", error: "length", finishReason: "length" }))).toBe("not proven");
    expect(await answer(longRecord(237_000, { status: "failed", error: "length", finishReason: "length" }))).toBe("yes");
  });

  it("does not say that stream works with tools when the parts arrive together, and gives the time between the first and the last part", async () => {
    const ask = async (first: number, last: number) => {
      const { deps } = fake((body) => (body.scenario === "smoke" ? [callsPart(first, [["read_page", { name: "Premises" }]]), usagePart(last)] : replyOf(body)));
      return (await runProbe(parseProbeArgs(["--smoke"]), OUT, deps)).questions.streamWithTools;
    };
    const together = await ask(9_000, 9_003);
    expect(together.answer).toBe("no");
    expect(together.evidence).toContain("0.003 s");
    const apart = await ask(1_000, 3_500);
    expect(apart.answer).toBe("yes");
    expect(apart.evidence).toContain("2.500 s");
  });

  it("does not count a reply with a tool call that is too short to measure, but counts a held reply of any size", async () => {
    const reply = (tokens: number, times: [number, number]) => [
      callsPart(times[0], [["read_rule", { id: "R-12" }]]),
      part(times[1], { choices: [], usage: { prompt_tokens: 700, completion_tokens: tokens, total_tokens: 700 + tokens } }),
    ];
    const ask = async (...replies: ProbeLine[][]) => {
      const { deps } = fake((_body, call) => replies[call - 1]!);
      return (await runProbe(parseProbeArgs(["--smoke"]), OUT, deps)).questions.streamWithTools;
    };
    const mixed = await ask(reply(14, [300, 300]), reply(60, [300, 700]), reply(60, [300, 700]));
    expect(mixed.answer).toBe("yes");
    expect(mixed.evidence).toContain("2 of 2 replies");
    expect(mixed.evidence).toContain("1 more reply was too short to measure");
    expect((await ask(reply(14, [300, 300]), reply(400, [3_000, 3_000]), reply(60, [300, 700]))).answer).toBe("sometimes");
    expect((await ask(reply(14, [300, 300]), reply(14, [300, 300]), reply(14, [300, 300]))).answer).toBe("not measured");
  });

  const reasoningPart = (atMs: number) => part(atMs, { choices: [{ delta: { reasoning_content: "Hm" } }] });

  it("does not say that the text arrives live when only the reasoning streams, and gives the time of the text for each effort", async () => {
    const ask = async (texts: number[]) => {
      const answer = [reasoningPart(100), reasoningPart(3_000), ...texts.map((atMs, index) => textPart(atMs, "Word ", index === texts.length - 1 ? "stop" : null)), usagePart(9_000)];
      const { deps } = fake((body) => (body.scenario === "answer" ? answer : replyOf(body)));
      return runProbe(parseProbeArgs(["--runs", "1"]), OUT, deps);
    };
    const together = await ask([8_000, 8_002]);
    expect(together.questions.textLive.answer).toBe("no");
    expect(together.groups.find((group) => group.scenario === "answer" && group.effort === "low")!.worker).toMatchObject({ spanMs: { median: 8_900 }, textSpanMs: { median: 2 } });
    expect((await ask([8_000])).questions.textLive.answer).toBe("no");
    const apart = await ask([4_000, 5_000, 6_250]);
    expect(apart.questions.textLive.answer).toBe("yes");
    for (const effort of ["max", "high", "low"]) expect(apart.questions.textLive.evidence).toContain(`${effort}: 2.250 s`);
    expect(summaryText(apart)).toContain("- Does the text arrive live with tools on offer? yes.");
  });

  it("does not answer the live text question from a smoke run", async () => {
    const { deps } = fake();
    expect((await runProbe(parseProbeArgs(["--smoke"]), OUT, deps)).questions.textLive.answer).toBe("not measured");
  });

  it("does not count a call with no name or with broken arguments in several calls", async () => {
    const piece = (name: string, args: string) => ({ index: name === "read_page" ? 0 : 1, id: `id-${name}`, function: { name, arguments: args } });
    const ask = async (name: string, args: string) => {
      const calls = part(200, { choices: [{ delta: { tool_calls: [piece("read_page", '{"name":"Premises"}'), piece(name, args)] }, finish_reason: "tool_calls" }] });
      const { deps } = fake(() => [textPart(100, "I look."), calls, usagePart(300)]);
      return (await runProbe(parseProbeArgs(["--smoke"]), OUT, deps)).questions.textAndSeveralCalls.answer;
    };
    expect(await ask("search_rules", '{"text":"thatched"}')).toBe("yes");
    expect(await ask("", '{"text":"thatched"}')).toBe("not proven");
    expect(await ask("search_rules", '{"text":')).toBe("not proven");
  });

  it("does not take the token counts of one part, with no prompt tokens, for the total", async () => {
    const { deps } = fake(() => [textPart(100, "Hi", "stop"), part(200, { choices: [], usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } })]);
    expect((await runProbe(parseProbeArgs(["--smoke"]), OUT, deps)).questions.usageInLastPart.answer).toBe("no");
  });

  it.each(["HX-417", "HX\u2011417", "HX\u2013417"])("finds the approval code written as %s", async (code) => {
    const { deps } = fake((body) => {
      const lines = replyOf(body);
      return lines === ROUNDS[3] ? [textPart(100, `The code is ${code}.`, "stop"), usagePart(300)] : lines;
    });
    expect((await runProbe(parseProbeArgs(["--runs", "1"]), OUT, deps)).questions.toolMessages.answer).toBe("yes");
  });

  it("shows the first part, the first reasoning, and the order of the efforts with the prompt cache", async () => {
    const reasoning = part(70, { choices: [{ delta: { reasoning_content: "Hm" } }] });
    const { deps } = fake((body) => [reasoning, ...replyOf(body)]);
    const text = summaryText(await runProbe(parseProbeArgs(["--smoke"]), OUT, deps));
    expect(text).toMatch(/\| First part, Worker \| First reasoning, Worker \|/);
    expect(text).toMatch(/order of the efforts.*prompt cache/i);
  });

  it("gives the median, the least, and the most of each time for each effort and scenario, from the ok calls only", async () => {
    const { deps, records } = fake();
    await runProbe(parseProbeArgs(["--smoke"]), OUT, deps);
    const base = records()[2]!;
    const at = (firstTextMs: number): CallRecord => ({ ...base, worker: { ...base.worker, firstTextMs } });
    const summary = summarise([at(100), at(300), at(1100), { ...at(9000), status: "failed", error: "cut" }]);
    expect(summary.groups).toHaveLength(1);
    expect(summary.groups[0]).toMatchObject({ effort: "low", scenario: "smoke", calls: 4, ok: 3, errors: { cut: 1 }, worker: { firstTextMs: { count: 3, median: 300, min: 100, max: 1100 }, firstToolCallMs: null } });
    expect(summaryText(summary)).toContain("| low | smoke | 3/4 |");
  });
});
