import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { callKey, partHashes, type ModelCall } from "./key";
import { STALE_PREFIX } from "./stale";
import { isLoopback, startRecorder, type Recorder } from "./server";
import { extractFactsBody, mapSubmissionBody, modelCallOf } from "./sample-requests";

// The recorder (slice 5 Task 28): a Node HTTP server on 127.0.0.1. In record mode it writes one file for each call. In
// replay mode it serves a recorded reply by key, and gives a stale report on a miss. The tests reach it on loopback only.

const folders: string[] = [];
const recorders: Recorder[] = [];

afterEach(async () => {
  await Promise.all(recorders.splice(0).map((recorder) => recorder.stop()));
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function folder(): string {
  const path = mkdtempSync(join(tmpdir(), "assist-recorder-"));
  folders.push(path);
  return path;
}

async function started(options: Parameters<typeof startRecorder>[0]): Promise<Recorder> {
  const recorder = await startRecorder(options);
  recorders.push(recorder);
  return recorder;
}

// generation is the run of the recorder that the call started in (slice 5 Task 29). It starts at 1, and each reset adds 1.
async function payload(call: ModelCall, reply: unknown, generation = 1): Promise<Record<string, unknown>> {
  return { key: await callKey(call), parts: await partHashes(call), request: call, reply, generation };
}

function post(recorder: Recorder, path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(`${recorder.url}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}

function files(path: string): string[] {
  return readdirSync(path).filter((name) => name.endsWith(".json")).sort();
}

const REPLY = { choices: [{ message: { content: '{"facts":[]}' } }] };
const OTHER_REPLY = { choices: [{ message: { content: '{"facts":[{"label":"x"}]}' } }] };

describe("isLoopback", () => {
  it("accepts the loopback addresses only", () => {
    expect(isLoopback("127.0.0.1")).toBe(true);
    expect(isLoopback("::1")).toBe(true);
    expect(isLoopback("::ffff:127.0.0.1")).toBe(true);
    expect(isLoopback("10.0.0.5")).toBe(false);
    expect(isLoopback("192.168.1.20")).toBe(false);
    expect(isLoopback("::ffff:10.0.0.5")).toBe(false);
    expect(isLoopback("128.0.0.1")).toBe(false);
    expect(isLoopback(undefined)).toBe(false);
  });
});

describe("the recorder in record mode", () => {
  it("listens on 127.0.0.1 on a port that the system gives", async () => {
    const recorder = await started({ mode: "record", outDir: folder(), port: 0 });
    expect(recorder.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(recorder.port).toBeGreaterThan(0);
  });

  it("writes one file for each call, with the key, the parts, the request, and the raw reply", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const extract = await modelCallOf(extractFactsBody());
    const map = await modelCallOf(mapSubmissionBody());
    expect((await post(recorder, "/record", await payload(extract, REPLY))).status).toBe(201);
    expect((await post(recorder, "/record", await payload(map, OTHER_REPLY))).status).toBe(201);
    expect(files(out)).toHaveLength(2);
    const written = files(out).map((name) => JSON.parse(readFileSync(join(out, name), "utf8")) as Record<string, unknown>);
    const extractFile = written.find((file) => (file.key as { kind: string }).kind === "extract-facts");
    expect(Object.keys(extractFile ?? {}).sort()).toEqual(["key", "parts", "reply", "request", "sequence", "version"]);
    expect(extractFile).toMatchObject({ version: 1, sequence: 1, key: await callKey(extract), parts: await partHashes(extract), request: extract, reply: REPLY });
  });

  it("writes no header, no token, and no cookie", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const call = await modelCallOf(extractFactsBody());
    const response = await post(recorder, "/record", { ...(await payload(call, REPLY)), headers: { authorization: "Bearer synthetic-token-value" } }, {
      authorization: "Bearer synthetic-token-value",
      cookie: "ss_access=synthetic-cookie-value",
    });
    expect(response.status).toBe(201);
    const text = readFileSync(join(out, files(out)[0]!), "utf8");
    expect(text).not.toMatch(/synthetic-token-value|synthetic-cookie-value|authorization|cookie|headers/i);
  });

  it("keeps a count for a second call with the same key, so no file is overwritten", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const call = await modelCallOf(extractFactsBody());
    await post(recorder, "/record", await payload(call, REPLY));
    await post(recorder, "/record", await payload(call, OTHER_REPLY));
    const written = files(out).map((name) => JSON.parse(readFileSync(join(out, name), "utf8")) as { sequence: number; reply: unknown });
    expect(written.map((file) => file.sequence).sort()).toEqual([1, 2]);
    expect(written.find((file) => file.sequence === 2)?.reply).toEqual(OTHER_REPLY);
  });

  it("refuses a key or parts that do not match the request, and writes nothing", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const call = await modelCallOf(extractFactsBody());
    const other = await modelCallOf(extractFactsBody("Another synthetic submission."));
    expect((await post(recorder, "/record", { ...(await payload(call, REPLY)), key: await callKey(other) })).status).toBe(400);
    expect((await post(recorder, "/record", { ...(await payload(call, REPLY)), parts: await partHashes(other) })).status).toBe(400);
    expect(files(out)).toEqual([]);
  });

  it("refuses a request with an Origin header, so a browser page cannot write", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const call = await modelCallOf(extractFactsBody());
    expect((await post(recorder, "/record", await payload(call, REPLY), { origin: "http://127.0.0.1:8791" })).status).toBe(403);
    expect(files(out)).toEqual([]);
  });

  it("refuses a lookup in record mode", async () => {
    const recorder = await started({ mode: "record", outDir: folder(), port: 0 });
    const call = await modelCallOf(extractFactsBody());
    expect((await post(recorder, "/replay", { key: await callKey(call), parts: await partHashes(call) })).status).toBe(404);
  });
});

describe("the recorder in replay mode", () => {
  async function recordedFolder(calls: [ModelCall, unknown][]): Promise<string> {
    const out = folder();
    const recorder = await startRecorder({ mode: "record", outDir: out, port: 0 });
    for (const [call, reply] of calls) await post(recorder, "/record", await payload(call, reply));
    await recorder.stop();
    return out;
  }

  async function lookup(recorder: Recorder, call: ModelCall): Promise<Response> {
    return post(recorder, "/replay", { key: await callKey(call), parts: await partHashes(call) });
  }

  it("serves the raw reply of a recorded key", async () => {
    const call = await modelCallOf(extractFactsBody());
    const recorder = await started({ mode: "replay", recordingsDirs: [await recordedFolder([[call, REPLY]])], port: 0 });
    const response = await lookup(recorder, call);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ reply: REPLY });
  });

  it("serves the replies of a key in the order of the count, and starts again after a reset", async () => {
    const call = await modelCallOf(extractFactsBody());
    const recorder = await started({ mode: "replay", recordingsDirs: [await recordedFolder([[call, REPLY], [call, OTHER_REPLY]])], port: 0 });
    expect(await (await lookup(recorder, call)).json()).toEqual({ reply: REPLY });
    expect(await (await lookup(recorder, call)).json()).toEqual({ reply: OTHER_REPLY });
    const third = await lookup(recorder, call);
    expect(third.status).toBe(409);
    expect(((await third.json()) as { stale: string }).stale).toMatch(/^stale recording: .*2 replies/);
    expect((await post(recorder, "/reset", {})).status).toBe(204);
    expect(await (await lookup(recorder, call)).json()).toEqual({ reply: REPLY });
  });

  it("gives a stale report on a miss, and keeps it in the list of misses", async () => {
    const call = await modelCallOf(extractFactsBody());
    const recorder = await started({ mode: "replay", recordingsDirs: [await recordedFolder([[call, REPLY]])], port: 0 });
    const response = await lookup(recorder, await modelCallOf(extractFactsBody("A changed synthetic submission.")));
    expect(response.status).toBe(409);
    const { stale } = (await response.json()) as { stale: string };
    expect(stale).toMatch(/^stale recording: /);
    expect(stale).toContain("the transcript");
    expect(recorder.misses()).toEqual([stale]);
    const listed = await fetch(`${recorder.url}/misses`);
    expect(await listed.json()).toEqual({ misses: [stale] });
  });

  it("refuses a record in replay mode", async () => {
    const call = await modelCallOf(extractFactsBody());
    const recorder = await started({ mode: "replay", recordingsDirs: [await recordedFolder([[call, REPLY]])], port: 0 });
    expect((await post(recorder, "/record", await payload(call, REPLY))).status).toBe(404);
  });
});

// A POST with a Host header of the caller's choice. fetch does not let a caller set Host.
function postWithHost(recorder: Recorder, path: string, host: string, body: unknown): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = httpRequest({ host: "127.0.0.1", port: recorder.port, path, method: "POST", headers: { host, "content-type": "application/json" } }, (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    request.on("error", reject);
    request.end(JSON.stringify(body));
  });
}

describe("the recorder checks of review round 1", () => {
  async function recordedFolder(calls: [ModelCall, unknown][]): Promise<string> {
    const out = folder();
    const recorder = await startRecorder({ mode: "record", outDir: out, port: 0 });
    for (const [call, reply] of calls) await post(recorder, "/record", await payload(call, reply));
    await recorder.stop();
    return out;
  }

  function rewrite(dir: string, edit: (file: Record<string, unknown>) => void): void {
    const name = files(dir)[0]!;
    const file = JSON.parse(readFileSync(join(dir, name), "utf8")) as Record<string, unknown>;
    edit(file);
    writeFileSync(join(dir, name), JSON.stringify(file));
  }

  it("starts with a recording whose stored kind and parts differ from what key.ts computes now, and serves it by its stored key", async () => {
    const call = await modelCallOf(extractFactsBody());
    const dir = await recordedFolder([[call, REPLY]]);
    rewrite(dir, (file) => {
      (file.parts as Record<string, string>).system = "0".repeat(64);
      const key = file.key as { kind: string; id: string; hash: string };
      key.kind = "other";
      key.id = `other||${key.hash}`;
    });
    const recorder = await started({ mode: "replay", recordingsDirs: [dir], port: 0 });
    const key = await callKey(call);
    const response = await post(recorder, "/replay", { key: { ...key, kind: "other", id: `other||${key.hash}` }, parts: await partHashes(call) });
    expect(response.status).toBe(200);
  });

  it("refuses to start with a recording whose request no longer gives its stored hash, and says that it is stale or edited", async () => {
    const call = await modelCallOf(extractFactsBody());
    const dir = await recordedFolder([[call, REPLY]]);
    rewrite(dir, (file) => {
      ((file.request as { inputs: { messages: { content: string }[] } }).inputs.messages[1]!).content = "The submission:\nAn edited synthetic text.";
    });
    await expect(startRecorder({ mode: "replay", recordingsDirs: [dir], port: 0 })).rejects.toThrow(/stale or edited.*record it again/i);
  });

  it("refuses a request whose Host header is not 127.0.0.1 and the port of the recorder", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const body = await payload(await modelCallOf(extractFactsBody()), REPLY);
    expect(await postWithHost(recorder, "/record", `rebound.example:${recorder.port}`, body)).toBe(403);
    expect(await postWithHost(recorder, "/record", "127.0.0.1:1", body)).toBe(403);
    expect(await postWithHost(recorder, "/record", `localhost:${recorder.port}`, body)).toBe(403);
    expect(files(out)).toEqual([]);
    expect(await postWithHost(recorder, "/record", `127.0.0.1:${recorder.port}`, body)).toBe(201);
  });

  it("answers 413 to a body that is too large, and the client gets the answer", async () => {
    const recorder = await started({ mode: "record", outDir: folder(), port: 0, maxBodyBytes: 1000 });
    const response = await fetch(`${recorder.url}/record`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "x".repeat(200_000) }) });
    expect(response.status).toBe(413);
  });

  it("names the nearest recording by its file and its recordings folder", async () => {
    const first = await recordedFolder([[await modelCallOf(extractFactsBody("A far synthetic submission.")), REPLY]]);
    const call = await modelCallOf(extractFactsBody());
    const second = await recordedFolder([[call, REPLY]]);
    const recorder = await started({ mode: "replay", recordingsDirs: [first, second], port: 0 });
    const miss = structuredClone(call);
    miss.inputs.reasoning_effort = "max";
    const response = await post(recorder, "/replay", { key: await callKey(miss), parts: await partHashes(miss) });
    const { stale } = (await response.json()) as { stale: string };
    expect(stale.startsWith(STALE_PREFIX)).toBe(true);
    expect(stale).toContain(`${files(second)[0]} in ${second}`);
    expect(stale).not.toContain(first);
    expect(recorder.misses()).toEqual([stale]);
  });
});

// The live tier (slice 5 Task 29). A failed real model call records nothing, so the recorder counts each call that the
// record binding starts, each call that it records, and each call that failed. A run with a failed call is incomplete.
describe("the call counts and the run folders of the live tier", () => {
  async function count(recorder: Recorder, path: "/attempt" | "/failed", call: ModelCall, generation = 1): Promise<number> {
    return (await post(recorder, path, { key: await callKey(call), generation })).status;
  }

  async function status(recorder: Recorder): Promise<unknown> {
    return (await fetch(`${recorder.url}/status`)).json();
  }

  it("counts the calls that started, the calls that it recorded, and the calls that failed", async () => {
    const recorder = await started({ mode: "record", outDir: folder(), port: 0 });
    const call = await modelCallOf(extractFactsBody());
    expect(await status(recorder)).toEqual({ attempts: 0, recorded: 0, failed: 0, stray: 0, failures: [] });
    expect(await count(recorder, "/attempt", call)).toBe(200);
    await post(recorder, "/record", await payload(call, REPLY));
    expect(await count(recorder, "/attempt", call)).toBe(200);
    expect(await count(recorder, "/failed", call)).toBe(200);
    expect(await count(recorder, "/attempt", call)).toBe(200);
    expect(await status(recorder)).toEqual({ attempts: 3, recorded: 1, failed: 1, stray: 0, failures: ["no error text"] });
    expect(recorder.status()).toEqual({ attempts: 3, recorded: 1, failed: 1, stray: 0, failures: ["no error text"] });
  });

  it("refuses a count with no key, and a count in replay mode", async () => {
    const recorder = await started({ mode: "record", outDir: folder(), port: 0 });
    expect((await post(recorder, "/attempt", {})).status).toBe(400);
    expect((await post(recorder, "/failed", { key: "x" })).status).toBe(400);
    const replay = await started({ mode: "replay", recordingsDirs: [folder()], port: 0 });
    const call = await modelCallOf(extractFactsBody());
    expect(await count(replay, "/attempt", call)).toBe(404);
  });

  it("sets the counts back to zero at a reset, and writes the next recordings to the folder of the run", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const call = await modelCallOf(extractFactsBody());
    await count(recorder, "/attempt", call);
    await post(recorder, "/record", await payload(call, REPLY));
    expect((await post(recorder, "/reset", { run: 2 })).status).toBe(204);
    expect(await status(recorder)).toEqual({ attempts: 0, recorded: 0, failed: 0, stray: 0, failures: [] });
    await post(recorder, "/record", await payload(call, OTHER_REPLY, 2));
    const runFiles = files(join(out, "run-2", "recordings"));
    expect(runFiles).toHaveLength(1);
    expect(JSON.parse(readFileSync(join(out, "run-2", "recordings", runFiles[0]!), "utf8"))).toMatchObject({ sequence: 1, reply: OTHER_REPLY });
    expect(files(out)).toHaveLength(1);
  });

  it("refuses a run that is not a whole number from 1, and keeps the folder", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    for (const run of [0, -1, 1.5, "2", "../x"]) expect((await post(recorder, "/reset", { run })).status).toBe(400);
    const call = await modelCallOf(extractFactsBody());
    await post(recorder, "/record", await payload(call, REPLY));
    expect(files(out)).toHaveLength(1);
  });
});

// Review R1 of Task 29: a call of an earlier run can end after the reset of the next run. Each reset starts a new
// generation. /attempt gives the generation, and /record and /failed send it back. A call of an earlier generation is a
// stray: the recorder counts it, and writes no file into the folder of the new run.
describe("the generations of the live tier", () => {
  async function status(recorder: Recorder): Promise<unknown> {
    return (await fetch(`${recorder.url}/status`)).json();
  }

  it("gives the generation at /attempt, and a new generation at each reset", async () => {
    const recorder = await started({ mode: "record", outDir: folder(), port: 0 });
    const call = await modelCallOf(extractFactsBody());
    const first = await post(recorder, "/attempt", { key: await callKey(call) });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ generation: 1 });
    await post(recorder, "/reset", { run: 2 });
    expect(await (await post(recorder, "/attempt", { key: await callKey(call) })).json()).toEqual({ generation: 2 });
  });

  it("counts a recording of an earlier generation as a stray, and writes no file into the folder of the new run", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const call = await modelCallOf(extractFactsBody());
    await post(recorder, "/reset", { run: 1 });
    await post(recorder, "/attempt", { key: await callKey(call) });
    await post(recorder, "/reset", { run: 2 });
    const late = await post(recorder, "/record", await payload(call, REPLY, 2));
    expect(late.status).toBe(200);
    expect(await late.json()).toEqual({ stray: true });
    expect(files(join(out, "run-2", "recordings"))).toEqual([]);
    expect(files(join(out, "run-1", "recordings"))).toEqual([]);
    expect(await status(recorder)).toEqual({ attempts: 0, recorded: 0, failed: 0, stray: 1, failures: [] });
  });

  it("counts a failure of an earlier generation as a stray, not as a failure of the new run", async () => {
    const recorder = await started({ mode: "record", outDir: folder(), port: 0 });
    const call = await modelCallOf(extractFactsBody());
    await post(recorder, "/reset", { run: 2 });
    expect((await post(recorder, "/failed", { key: await callKey(call), generation: 1 })).status).toBe(200);
    expect(await status(recorder)).toEqual({ attempts: 0, recorded: 0, failed: 0, stray: 1, failures: [] });
  });

  it("refuses a recording or a failure with no generation", async () => {
    const out = folder();
    const recorder = await started({ mode: "record", outDir: out, port: 0 });
    const call = await modelCallOf(extractFactsBody());
    const { generation: _generation, ...noGeneration } = await payload(call, REPLY);
    expect((await post(recorder, "/record", noGeneration)).status).toBe(400);
    expect((await post(recorder, "/failed", { key: await callKey(call) })).status).toBe(400);
    expect(files(out)).toEqual([]);
  });

  it("refuses /attempt and /status with an Origin header", async () => {
    const recorder = await started({ mode: "record", outDir: folder(), port: 0 });
    const call = await modelCallOf(extractFactsBody());
    expect((await post(recorder, "/attempt", { key: await callKey(call) }, { origin: "http://127.0.0.1:8791" })).status).toBe(403);
    expect((await fetch(`${recorder.url}/status`, { headers: { origin: "http://127.0.0.1:8791" } })).status).toBe(403);
    expect(await status(recorder)).toEqual({ attempts: 0, recorded: 0, failed: 0, stray: 0, failures: [] });
  });
});

// The first live run (2026-12-02): a failed extract-facts call left no reason. /failed now carries a short error text.
// The recorder cleans it again (errorText.ts), keeps it in the status, and drops it at a reset.
describe("the error text of a failed call", () => {
  async function status(recorder: Recorder): Promise<Record<string, unknown>> {
    return (await (await fetch(`${recorder.url}/status`)).json()) as Record<string, unknown>;
  }

  it("keeps the cleaned error text of each failed call of the run", async () => {
    const recorder = await started({ mode: "record", outDir: folder(), port: 0 });
    const call = await modelCallOf(extractFactsBody());
    const error = `Error (status 504): upstream timeout. Authorization: Bearer abc.DEF-123_xyz ${"x".repeat(400)}`;
    expect((await post(recorder, "/failed", { key: await callKey(call), generation: 1, error })).status).toBe(200);
    const failures = (await status(recorder)).failures as string[];
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatch(/^Error \(status 504\): upstream timeout\./);
    expect(failures[0]).not.toContain("abc.DEF-123_xyz");
    expect(failures[0]!.length).toBeLessThanOrEqual(300);
  });

  it("keeps no text of a stray failure, drops the texts at a reset, and refuses an error that is not text", async () => {
    const recorder = await started({ mode: "record", outDir: folder(), port: 0 });
    const call = await modelCallOf(extractFactsBody());
    await post(recorder, "/failed", { key: await callKey(call), generation: 1, error: "Error: one" });
    await post(recorder, "/reset", { run: 2 });
    expect((await status(recorder)).failures).toEqual([]);
    await post(recorder, "/failed", { key: await callKey(call), generation: 1, error: "Error: late" });
    expect((await status(recorder)).failures).toEqual([]);
    expect((await post(recorder, "/failed", { key: await callKey(call), generation: 2, error: { stack: "x" } })).status).toBe(400);
  });
});

// The replay tier (slice 5 Task 30, review O3 of Task 28). Each test of replay.spec.ts selects the recordings folder of
// its entry with POST /reset { recordings }. So two entries with the same key do not share replies. The status counts
// each replay: attempts are the lookups, recorded the served replies, and failed the misses. The replay spec waits on them.
describe("the recordings folder of each test in replay mode", () => {
  async function recordedFolder(calls: [ModelCall, unknown][]): Promise<string> {
    const out = folder();
    const recorder = await startRecorder({ mode: "record", outDir: out, port: 0 });
    for (const [call, reply] of calls) await post(recorder, "/record", await payload(call, reply));
    await recorder.stop();
    return out;
  }

  async function lookup(recorder: Recorder, call: ModelCall): Promise<Response> {
    return post(recorder, "/replay", { key: await callKey(call), parts: await partHashes(call) });
  }

  it("serves only the replies of the folder that the reset selects, so two folders with the same key stay apart", async () => {
    const call = await modelCallOf(extractFactsBody());
    const first = await recordedFolder([[call, REPLY]]);
    const second = await recordedFolder([[call, OTHER_REPLY]]);
    const recorder = await started({ mode: "replay", recordingsDirs: [first, second], port: 0 });
    expect((await post(recorder, "/reset", { recordings: second })).status).toBe(204);
    expect(await (await lookup(recorder, call)).json()).toEqual({ reply: OTHER_REPLY });
    const again = await lookup(recorder, call);
    expect(again.status).toBe(409);
    expect(((await again.json()) as { stale: string }).stale).toMatch(/1 replies/);
    expect((await post(recorder, "/reset", { recordings: first })).status).toBe(204);
    expect(await (await lookup(recorder, call)).json()).toEqual({ reply: REPLY });
    expect(recorder.misses()).toEqual([]);
  });

  it("names only a recording of the selected folder in a stale report", async () => {
    const call = await modelCallOf(extractFactsBody());
    const first = await recordedFolder([[call, REPLY]]);
    const second = await recordedFolder([[await modelCallOf(extractFactsBody("A far synthetic submission.")), REPLY]]);
    const recorder = await started({ mode: "replay", recordingsDirs: [first, second], port: 0 });
    await post(recorder, "/reset", { recordings: second });
    const { stale } = (await (await lookup(recorder, call)).json()) as { stale: string };
    expect(stale).toContain(second);
    expect(stale).not.toContain(first);
  });

  it("names each recording of the selected folder that no call used", async () => {
    const call = await modelCallOf(extractFactsBody());
    const other = await modelCallOf(mapSubmissionBody());
    const dir = await recordedFolder([[call, REPLY], [call, OTHER_REPLY], [other, REPLY]]);
    const recorder = await started({ mode: "replay", recordingsDirs: [dir], port: 0 });
    const unused = async (): Promise<unknown> => (await fetch(`${recorder.url}/unused`)).json();
    const [first, second, map] = files(dir);
    expect(await unused()).toEqual({ unused: [first, second, map] });
    await lookup(recorder, call);
    expect(await unused()).toEqual({ unused: [second, map] });
    await lookup(recorder, call);
    await lookup(recorder, other);
    expect(await unused()).toEqual({ unused: [] });
    await post(recorder, "/reset", { recordings: null });
    expect(await unused()).toEqual({ unused: [] });
    await post(recorder, "/reset", { recordings: dir });
    expect(await unused()).toEqual({ unused: [first, second, map] });
  });

  it("selects no recording with null, so each call misses", async () => {
    const call = await modelCallOf(extractFactsBody());
    const recorder = await started({ mode: "replay", recordingsDirs: [await recordedFolder([[call, REPLY]])], port: 0 });
    expect((await post(recorder, "/reset", { recordings: null })).status).toBe(204);
    const response = await lookup(recorder, call);
    expect(response.status).toBe(409);
    expect(((await response.json()) as { stale: string }).stale).toMatch(/no recording of the call kind extract-facts\. The recordings hold: no call/);
  });

  it("refuses a folder that the recorder did not load, and a reset with a run, and keeps the selection", async () => {
    const call = await modelCallOf(extractFactsBody());
    const loaded = await recordedFolder([[call, REPLY]]);
    const recorder = await started({ mode: "replay", recordingsDirs: [loaded], port: 0 });
    await post(recorder, "/reset", { recordings: loaded });
    expect((await post(recorder, "/reset", { recordings: folder() })).status).toBe(400);
    expect((await post(recorder, "/reset", { recordings: 3 })).status).toBe(400);
    expect((await post(recorder, "/reset", { run: 1 })).status).toBe(404);
    expect(await (await lookup(recorder, call)).json()).toEqual({ reply: REPLY });
  });

  it("checks the whole reset body before it changes anything (review N1)", async () => {
    const call = await modelCallOf(extractFactsBody());
    const first = await recordedFolder([[call, REPLY]]);
    const second = await recordedFolder([[call, OTHER_REPLY]]);
    const recorder = await started({ mode: "replay", recordingsDirs: [first, second], port: 0 });
    await post(recorder, "/reset", { recordings: first });
    expect((await post(recorder, "/reset", { recordings: second, run: 1 })).status).toBe(404);
    // The selection of the first folder stays.
    expect(await (await lookup(recorder, call)).json()).toEqual({ reply: REPLY });
  });

  it("counts each lookup, each served reply, and each miss, and sets the counts back at a reset", async () => {
    const call = await modelCallOf(extractFactsBody());
    const recorder = await started({ mode: "replay", recordingsDirs: [await recordedFolder([[call, REPLY]])], port: 0 });
    await lookup(recorder, call);
    await lookup(recorder, call);
    expect(recorder.status()).toEqual({ attempts: 2, recorded: 1, failed: 1, stray: 0, failures: [] });
    expect(await (await fetch(`${recorder.url}/status`)).json()).toEqual({ attempts: 2, recorded: 1, failed: 1, stray: 0, failures: [] });
    await post(recorder, "/reset", {});
    expect(recorder.status()).toEqual({ attempts: 0, recorded: 0, failed: 0, stray: 0, failures: [] });
  });
});
