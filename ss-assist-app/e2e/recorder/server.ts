import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { callKey, canonicalJson, partHashes, requestHash, type CallKey, type ModelCall, type PartHashes } from "./key";
import { cleanErrorText } from "./errorText";
import { STALE_PREFIX, staleReport, type RecordedCall } from "./stale";

// The recorder of the e2e tests (slice 5 Task 28, plan "One recorder for record and replay"). It is a Node HTTP server
// that listens on 127.0.0.1 only. It refuses each request whose remote address is not loopback, and each request with an
// Origin header, so that a browser page cannot reach it. The Playwright global setup starts and stops it
// (e2e/global-setup.ts). The e2e Worker reaches it through the bindings of e2e/recorder/bindings.ts.
//
// Routes:
// - POST /record (record mode): { key, parts, request, reply, generation }. The recorder computes the key and the parts of the request
//   again and refuses a mismatch. It writes one file for each call. It writes only the fields of RecordingFile, never an
//   HTTP header, a token, or a cookie. A second call with the same key gets the next sequence number and its own file, so
//   no file is overwritten. The file flag "wx" also refuses a file that exists.
// - POST /replay (replay mode): { key, parts }. It gives { reply } with the raw reply of the next sequence number of the
//   key, or 409 with { stale } and a stale report. It never calls a model. It looks only in the selected recordings: at
//   the start, all folders; after a reset with { recordings }, one folder or none (slice 5 Task 30).
// - GET /misses: { misses }, the stale reports since the start or the last reset.
// - GET /unused: { unused }, the file name of each selected recording that no call used since the last reset. In record
//   mode, the list is empty (review O4 of Task 30).
// - POST /attempt (record mode): { key }. It gives { generation }. The record binding counts each call before the real
//   call. POST /failed (record mode): { key, generation, error? }. The binding counts each real call that failed, with a
//   short error text (errorText.ts). The recorder cleans the text again, and keeps it for the status. A failed real
//   call records nothing, so the live tier compares the counts to find a run with a failed call (slice 5 Task 29).
// - Generations (review R1 of Task 29): each reset starts a new generation. A call of an earlier generation can end
//   after the reset of the next run. Its /record or /failed counts as a stray, gives 200 with { stray: true }, and
//   writes no file. So it never lands in the folder of the next run, and never counts as a call of that run.
// - GET /status: { attempts, recorded, failed, stray, failures } since the start or the last reset. In replay mode,
//   attempts counts the lookups, recorded the served replies, and failed the misses (slice 5 Task 30). failures holds the
//   error text of each failed call of this generation, at most MAX_FAILURES.
// - POST /reset: starts a new generation, and sets each sequence count, each call count, and the list of misses back to
//   the start. In record mode a body { run: <n> } also sends the next recordings to <outDir>/run-<n>/recordings. n is a
//   whole number from 1, so a caller cannot name another folder. In replay mode a body { recordings: <folder> } selects
//   the replies of one loaded folder, and { recordings: null } selects none. So the test of one corpus entry never gets
//   a reply of another entry with the same key (review O3 of Task 28). A folder that the recorder did not load gets 400.

export const RECORDING_VERSION = 1;

export type RecordingFile = { version: 1; key: CallKey; parts: PartHashes; sequence: number; request: ModelCall; reply: unknown };

// maxBodyBytes is the largest request body. The default is MAX_BODY_BYTES. A test sets a small value.
export type RecorderOptions = ({ mode: "record"; outDir: string } | { mode: "replay"; recordingsDirs: readonly string[] }) & { port?: number; maxBodyBytes?: number };

// stray: the recordings and failures of calls that started before the last reset (review R1 of Task 29).
export type CallCounts = { attempts: number; recorded: number; failed: number; stray: number };

const NO_CALLS: CallCounts = { attempts: 0, recorded: 0, failed: 0, stray: 0 };

// The status: the counts, and the error texts of the failed calls of the run.
export type RecorderStatus = CallCounts & { failures: string[] };

export type Recorder = { url: string; port: number; misses(): string[]; status(): RecorderStatus; stop(): Promise<void> };

const MAX_FAILURES = 20;
const NO_ERROR_TEXT = "no error text";

// The largest request body: a read-page call holds an image of up to 6 MiB as a data URI.
const MAX_BODY_BYTES = 64 * 1024 * 1024;

// True for an IPv4 address in 127.0.0.0/8, for ::1, and for an IPv4 loopback address in IPv6 form.
export function isLoopback(address: string | undefined): boolean {
  if (address === undefined) return false;
  if (address === "::1") return true;
  const ipv4 = address.startsWith("::ffff:") ? address.slice("::ffff:".length) : address;
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ipv4);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

// A body larger than maxBytes gets 413. The recorder reads the rest of the body and drops it, so that the client gets the
// answer and not a reset connection.
// With optional true, an empty body gives undefined.
function readBody(request: IncomingMessage, maxBytes: number, optional = false): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= maxBytes) chunks.push(chunk);
    });
    request.on("end", () => {
      if (size > maxBytes) {
        reject(new HttpError(413, "The body is too large."));
        return;
      }
      const text = Buffer.concat(chunks).toString("utf8");
      if (optional && text === "") {
        resolve(undefined);
        return;
      }
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new HttpError(400, "The body must be JSON."));
      }
    });
    request.on("error", reject);
  });
}

function send(response: ServerResponse, status: number, body?: unknown): void {
  if (body === undefined) {
    response.writeHead(status).end();
    return;
  }
  response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
}

// The model call of a body, with only the fields of a ModelCall.
function modelCallOf(value: unknown): ModelCall {
  if (!isObject(value) || typeof value.model !== "string" || !isObject(value.inputs) || (value.options !== undefined && !isObject(value.options))) {
    throw new HttpError(400, "request must be { model, inputs, options? }.");
  }
  return { model: value.model, inputs: value.inputs, ...(value.options === undefined ? {} : { options: value.options }) };
}

function same(a: unknown, b: unknown): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

// The key and the parts of a call, checked against the key and the parts that the caller gave.
async function checkedKey(call: ModelCall, key: unknown, parts: unknown): Promise<{ key: CallKey; parts: PartHashes }> {
  const computed = { key: await callKey(call), parts: await partHashes(call) };
  if (!same(computed.key, key)) throw new HttpError(400, "key does not match the request.");
  if (!same(computed.parts, parts)) throw new HttpError(400, "parts do not match the request.");
  return computed;
}

// A file name from the kind, the unit, a short hash, and the sequence number. Each character outside [A-Za-z0-9_-]
// becomes "_".
export function recordingFileName(key: CallKey, sequence: number): string {
  const safe = (text: string): string => text.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 60);
  const unit = key.unit === undefined ? "" : `-${safe(key.unit)}`;
  return `${safe(key.kind)}${unit}-${key.hash.slice(0, 16)}-${sequence}.json`;
}

function isCallKey(value: unknown): value is CallKey {
  return (
    isObject(value) &&
    typeof value.kind === "string" &&
    typeof value.hash === "string" &&
    typeof value.id === "string" &&
    (value.unit === undefined || typeof value.unit === "string")
  );
}

function isPartHashes(value: unknown): value is PartHashes {
  return isObject(value) && Object.values(value).every((hash) => typeof hash === "string");
}

// The recordings of each folder. At load the recorder checks only that the request still gives the stored hash. It keeps
// the stored kind, unit, and parts for the stale report, so a change to key.ts or to a schema name does not stop the
// start. name is the file name. file is the file name and the folder.
type LoadedRecording = RecordingFile & { name: string; file: string };

export async function readRecordings(dirs: readonly string[]): Promise<LoadedRecording[]> {
  const recordings: LoadedRecording[] = [];
  for (const dir of dirs) {
    for (const name of readdirSync(dir).filter((file) => file.endsWith(".json")).sort()) {
      const path = join(dir, name);
      const value: unknown = JSON.parse(readFileSync(path, "utf8"));
      if (!isObject(value) || value.version !== RECORDING_VERSION || typeof value.sequence !== "number" || !("reply" in value) || !isCallKey(value.key) || !isPartHashes(value.parts)) {
        throw new Error(`The recording ${path} is not a recording of version ${RECORDING_VERSION}.`);
      }
      const call = modelCallOf(value.request);
      if ((await requestHash(call)) !== value.key.hash) {
        throw new Error(`The recording ${path} is stale or edited: its request does not give its stored hash. Record it again.`);
      }
      recordings.push({ version: RECORDING_VERSION, key: value.key, parts: value.parts, sequence: value.sequence, request: call, reply: value.reply, name, file: `${name} in ${dir}` });
    }
  }
  return recordings;
}

// The replies of each key in the order of their sequence numbers, each with the name of its file, and the recordings for the
// stale report.
type Selection = { replies: Map<string, { name: string; reply: unknown }[]>; recordings: RecordedCall[] };

function selectionOf(recordings: readonly LoadedRecording[]): Selection {
  const replies: Selection["replies"] = new Map();
  for (const recording of [...recordings].sort((a, b) => a.sequence - b.sequence)) {
    const list = replies.get(recording.key.id) ?? [];
    list.push({ name: recording.name, reply: recording.reply });
    replies.set(recording.key.id, list);
  }
  return { replies, recordings: recordings.map(({ file, key, parts }) => ({ file, key, parts })) };
}

export async function startRecorder(options: RecorderOptions): Promise<Recorder> {
  const counts = new Map<string, number>();
  const maxBodyBytes = options.maxBodyBytes ?? MAX_BODY_BYTES;
  let misses: string[] = [];
  let calls: CallCounts = { ...NO_CALLS };
  let generation = 1;
  let failures: string[] = [];
  const statusNow = (): RecorderStatus => ({ ...calls, failures: [...failures] });
  // Record mode: the folder of the next recordings. A reset with a run changes it.
  let outDir = options.mode === "record" ? options.outDir : "";

  // Replay mode: the recordings of each folder, and the selected replies and recordings. At the start, all folders.
  const folders = new Map<string, Selection>();
  let selected: Selection = selectionOf([]);
  if (options.mode === "replay") {
    const all: LoadedRecording[] = [];
    for (const dir of options.recordingsDirs) {
      const recordings = await readRecordings([dir]);
      folders.set(dir, selectionOf(recordings));
      all.push(...recordings);
    }
    selected = selectionOf(all);
  } else {
    mkdirSync(options.outDir, { recursive: true });
  }

  // The generation of a body, which must be a whole number from 1.
  function generationOf(body: Record<string, unknown>): number {
    const value = body.generation;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1) throw new HttpError(400, "generation must be a whole number from 1.");
    return value;
  }

  async function record(body: unknown): Promise<{ status: 201; file: string } | { status: 200; stray: true }> {
    if (options.mode !== "record") throw new HttpError(404, "The recorder is not in record mode.");
    if (!isObject(body)) throw new HttpError(400, "The body must be { key, parts, request, reply, generation }.");
    if (!("reply" in body)) throw new HttpError(400, "reply is missing.");
    const from = generationOf(body);
    const request = modelCallOf(body.request);
    const { key, parts } = await checkedKey(request, body.key, body.parts);
    if (from !== generation) {
      calls = { ...calls, stray: calls.stray + 1 };
      return { status: 200, stray: true };
    }
    const sequence = (counts.get(key.id) ?? 0) + 1;
    counts.set(key.id, sequence);
    const file: RecordingFile = { version: RECORDING_VERSION, key, parts, sequence, request, reply: body.reply };
    const name = recordingFileName(key, sequence);
    try {
      writeFileSync(join(outDir, name), `${JSON.stringify(file, null, 2)}\n`, { flag: "wx" });
    } catch {
      throw new HttpError(409, `The recording ${name} exists or cannot be written.`);
    }
    calls = { ...calls, recorded: calls.recorded + 1 };
    return { status: 201, file: name };
  }

  // The counts of the record binding. The key only shows that the body is a call. A count holds no request data.
  function keyed(body: unknown): Record<string, unknown> {
    if (options.mode !== "record") throw new HttpError(404, "The recorder is not in record mode.");
    if (!isObject(body) || !isObject(body.key) || typeof body.key.id !== "string") throw new HttpError(400, "The body must hold { key }.");
    return body;
  }

  function attempt(body: unknown): { generation: number } {
    keyed(body);
    calls = { ...calls, attempts: calls.attempts + 1 };
    return { generation };
  }

  function failed(body: unknown): { stray: boolean } {
    const checked = keyed(body);
    const from = generationOf(checked);
    if (checked.error !== undefined && typeof checked.error !== "string") throw new HttpError(400, "error must be text.");
    const stray = from !== generation;
    calls = stray ? { ...calls, stray: calls.stray + 1 } : { ...calls, failed: calls.failed + 1 };
    if (!stray && failures.length < MAX_FAILURES) failures.push(typeof checked.error === "string" && checked.error.trim() !== "" ? cleanErrorText(checked.error) : NO_ERROR_TEXT);
    return { stray };
  }

  // The whole body is checked before anything changes (review N1 of Task 30).
  function reset(body: unknown): void {
    const run = isObject(body) ? body.run : undefined;
    let folder: Selection | undefined;
    if (isObject(body) && "recordings" in body) {
      if (options.mode !== "replay") throw new HttpError(404, "The recorder is not in replay mode.");
      const dir = body.recordings;
      if (dir !== null && typeof dir !== "string") throw new HttpError(400, "recordings must name a loaded recordings folder, or be null.");
      folder = dir === null ? selectionOf([]) : folders.get(dir);
      if (folder === undefined) throw new HttpError(400, "The recorder did not load that recordings folder.");
    }
    if (run !== undefined) {
      if (options.mode !== "record") throw new HttpError(404, "The recorder is not in record mode.");
      if (typeof run !== "number" || !Number.isSafeInteger(run) || run < 1) throw new HttpError(400, "run must be a whole number from 1.");
    }
    if (folder !== undefined) selected = folder;
    if (typeof run === "number" && options.mode === "record") {
      outDir = join(options.outDir, `run-${run}`, "recordings");
      mkdirSync(outDir, { recursive: true });
    }
    counts.clear();
    misses = [];
    calls = { ...NO_CALLS };
    failures = [];
    generation += 1;
  }

  function replay(body: unknown): { status: 200; reply: unknown } | { status: 409; stale: string } {
    if (options.mode !== "replay") throw new HttpError(404, "The recorder is not in replay mode.");
    if (!isObject(body) || !isObject(body.key) || typeof body.key.id !== "string" || !isObject(body.parts)) {
      throw new HttpError(400, "The body must be { key, parts }.");
    }
    const miss = { key: body.key as CallKey, parts: body.parts as PartHashes };
    calls = { ...calls, attempts: calls.attempts + 1 };
    const list = selected.replies.get(miss.key.id);
    let stale: string;
    if (list === undefined) {
      stale = staleReport(miss, selected.recordings);
    } else {
      const sequence = (counts.get(miss.key.id) ?? 0) + 1;
      if (sequence <= list.length) {
        counts.set(miss.key.id, sequence);
        calls = { ...calls, recorded: calls.recorded + 1 };
        return { status: 200, reply: list[sequence - 1]?.reply };
      }
      stale = `${STALE_PREFIX}the run asked for reply ${sequence} of the key ${miss.key.id}, but the recordings hold ${list.length} replies for it.`;
    }
    calls = { ...calls, failed: calls.failed + 1 };
    misses.push(stale);
    return { status: 409, stale };
  }

  // The counts hold the served replies of each key, so the later files of the key are not used.
  const unusedNow = (): string[] => [...selected.replies].flatMap(([id, list]) => list.slice(counts.get(id) ?? 0).map(({ name }) => name)).sort();

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!isLoopback(request.socket.remoteAddress)) throw new HttpError(403, "The recorder answers on loopback only.");
    if (request.headers.origin !== undefined) throw new HttpError(403, "The recorder refuses a request from a browser page.");
    // A DNS rebinding page sends its own host name. The recorder answers only to its own address.
    if (request.headers.host !== `127.0.0.1:${port}`) throw new HttpError(403, "The recorder answers only to the host 127.0.0.1 and its port.");
    const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    if (request.method === "POST" && path === "/record") {
      const result = await record(await readBody(request, maxBodyBytes));
      return result.status === 201 ? send(response, 201, { file: result.file }) : send(response, 200, { stray: true });
    }
    if (request.method === "POST" && path === "/replay") {
      const result = replay(await readBody(request, maxBodyBytes));
      return result.status === 200 ? send(response, 200, { reply: result.reply }) : send(response, 409, { stale: result.stale });
    }
    if (request.method === "GET" && path === "/misses") return send(response, 200, { misses });
    if (request.method === "GET" && path === "/unused") return send(response, 200, { unused: unusedNow() });
    if (request.method === "GET" && path === "/status") return send(response, 200, statusNow());
    if (request.method === "POST" && path === "/attempt") return send(response, 200, attempt(await readBody(request, maxBodyBytes)));
    if (request.method === "POST" && path === "/failed") return send(response, 200, failed(await readBody(request, maxBodyBytes)));
    if (request.method === "POST" && path === "/reset") {
      reset(await readBody(request, maxBodyBytes, true));
      return send(response, 204);
    }
    throw new HttpError(404, "Not found.");
  }

  // The port that the server listens on. It is set after listen, before the first request.
  let port = 0;
  const server: Server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      const status = error instanceof HttpError ? error.status : 500;
      const message = error instanceof HttpError ? error.message : "The recorder failed.";
      if (!response.headersSent) send(response, status, { error: message });
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  port = (server.address() as AddressInfo).port;

  return {
    url: `http://127.0.0.1:${port}`,
    port,
    misses: () => [...misses],
    status: statusNow,
    stop: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((error) => (error === undefined ? resolve() : reject(error)));
      }),
  };
}
