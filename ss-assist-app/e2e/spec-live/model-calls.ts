import { createServer, type Server } from "node:http";
import { neuronsOf, usdOf } from "../../src/domain/usage/rates";
import { callKey, partHashes, type ModelCall as Request } from "../recorder/key";
import { RECORDING_VERSION, type RecordingFile } from "../recorder/server";

// The collector of the model calls of the start-to-end run. It listens on 127.0.0.1 only. The binding of the e2e Worker (recorder/watching.ts)
// posts the start, a sign, and the end of each call to it, with counts only. It also posts the request and the reply of each call, and the
// collector saves them in the results folder, which Git ignores. A complete reply has the form of a recording (recorder/server.ts), so the
// replay mode can read the folder. A reply that broke is in its own folder, because a replay cannot use it.

export type Usage = { promptTokens?: number; cachedPromptTokens?: number; completionTokens?: number };
// task is the name of the output schema. With no effort, the model uses its default.
export type ModelCall = { id: string; model: string; task?: string; effort?: string; startedAt: number; endedAt?: number; usage?: Usage; error?: string; reply?: string };
export type CallTotals = { calls: number; open: number; failed: number; promptTokens: number; cachedPromptTokens: number; completionTokens: number; usd: number; withoutUsage: number };

export function totalsOf(calls: readonly ModelCall[]): CallTotals {
  const sum = (own: (usage: Usage) => number | undefined) => calls.reduce((total, { usage }) => total + (own(usage ?? {}) ?? 0), 0);
  return {
    calls: calls.length,
    open: calls.filter(({ endedAt }) => endedAt === undefined).length,
    failed: calls.filter(({ error }) => error !== undefined).length,
    promptTokens: sum(({ promptTokens }) => promptTokens),
    cachedPromptTokens: sum(({ cachedPromptTokens }) => cachedPromptTokens),
    completionTokens: sum(({ completionTokens }) => completionTokens),
    usd: calls.reduce((total, { model, usage }) => total + usdOf(neuronsOf(model, usage ?? {}) ?? 0), 0),
    // The cost is too low when a call has no usage, such as a call that the page stopped.
    withoutUsage: calls.filter(({ model, usage }) => neuronsOf(model, usage ?? {}) === undefined).length,
  };
}

// One line for each call, with the file of its reply, its start, and its time in seconds from the start of the run.
export type CallLine = { task: string; effort: string; startedAt: number; seconds: number | null; usage?: Usage; error?: string; reply?: string };
export const callLines = (calls: readonly ModelCall[], start: number): CallLine[] =>
  calls.map(({ task = "", effort = "default", startedAt, endedAt, usage, error, reply }) => ({
    task,
    effort,
    startedAt: Math.round((startedAt - start) / 100) / 10,
    seconds: endedAt === undefined ? null : Math.round((endedAt - startedAt) / 100) / 10,
    ...(usage === undefined ? {} : { usage }),
    ...(error === undefined ? {} : { error }),
    ...(reply === undefined ? {} : { reply }),
  }));

export type ModelCalls = { url: string; calls: ModelCall[]; signs: () => number; stop: () => Promise<void> };

const LIMIT = 10_000;
// A request can hold the image of a page.
const REPLY_LIMIT = 64 * 1024 * 1024;
export const REPLIES_DIR = "replies";
export const NOT_COMPLETE_DIR = `${REPLIES_DIR}/not-complete`;

const isRequest = (value: unknown): value is Request => typeof value === "object" && value !== null && typeof (value as Request).model === "string" && typeof (value as Request).inputs === "object" && (value as Request).inputs !== null;

export async function collectModelCalls(port: number, { now = Date.now, save }: { now?: () => number; save?: (name: string, text: string) => void } = {}): Promise<ModelCalls> {
  const calls: ModelCall[] = [];
  const sequences = new Map<string, number>();
  const keepReply = async (call: ModelCall, { request, reply, isComplete }: Record<string, unknown>): Promise<number> => {
    if (!isRequest(request) || reply === undefined) return 400;
    if (save === undefined) return 200;
    const [key, parts] = [await callKey(request), await partHashes(request)];
    const name = `${String(calls.indexOf(call) + 1).padStart(3, "0")}-${(call.task ?? key.kind).replace(/[^\w-]/g, "_")}-${key.hash.slice(0, 16)}`;
    const sequence = isComplete === true ? (sequences.get(key.id) ?? 0) + 1 : 0;
    const file: RecordingFile = { version: RECORDING_VERSION, key, parts, sequence, request, reply };
    const path = sequence > 0 ? `${REPLIES_DIR}/${name}-${sequence}.json` : `${NOT_COMPLETE_DIR}/${name}.json`;
    save(path, `${JSON.stringify(file, null, 2)}\n`);
    if (sequence > 0) sequences.set(key.id, sequence);
    call.reply = path;
    return 200;
  };
  let signs = 0;
  const take = async (path: string | undefined, body: Record<string, unknown>): Promise<number> => {
    const { id, model, task, effort, usage, error } = body;
    if (typeof id !== "string") return 400;
    signs += 1;
    if (path === "/start") {
      if (typeof model !== "string") return 400;
      calls.push({ id, model, ...(typeof task === "string" ? { task } : {}), ...(typeof effort === "string" ? { effort } : {}), startedAt: now() });
      return 200;
    }
    const call = calls.find((one) => one.id === id);
    if (call === undefined) return 404;
    if (path === "/sign") return 200;
    if (path === "/reply") return keepReply(call, body);
    if (path !== "/end") return 404;
    if (call.endedAt !== undefined) return 200;
    call.endedAt = now();
    if (typeof usage === "object" && usage !== null) call.usage = usage;
    if (typeof error === "string") call.error = error;
    return 200;
  };
  const server: Server = createServer((request, response) => {
    const parts: string[] = [];
    let size = 0;
    request.setEncoding("utf8");
    request.on("data", (part: string) => {
      parts.push(part);
      size += part.length;
      if (size > (request.url === "/reply" ? REPLY_LIMIT : LIMIT)) request.destroy();
    });
    request.on("end", async () => {
      let status = 400;
      try {
        const body: unknown = JSON.parse(parts.join(""));
        if (request.method === "POST" && typeof body === "object" && body !== null) status = await take(request.url, body as Record<string, unknown>);
      } catch {
        // A body that is not JSON gives 400, and so does a reply that cannot be saved.
      }
      response.writeHead(status, { "content-type": "application/json" }).end("{}");
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("The collector has no port.");
  return {
    url: `http://127.0.0.1:${address.port}`,
    calls,
    signs: () => signs,
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
