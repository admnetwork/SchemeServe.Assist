import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { callKey, partHashes, type ModelCall } from "./key";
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

async function payload(call: ModelCall, reply: unknown): Promise<Record<string, unknown>> {
  return { key: await callKey(call), parts: await partHashes(call), request: call, reply };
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
