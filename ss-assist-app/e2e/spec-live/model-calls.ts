import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { neuronsOf, usdOf } from "../../src/domain/usage/rates";
import { callKey, partHashes, type ModelCall as Request } from "../recorder/key";
import { readRecordings, RECORDING_VERSION, type RecordingFile } from "../recorder/server";

// The collector of the model calls of the start-to-end run. It listens on 127.0.0.1 only. The binding of the e2e Worker (recorder/watching.ts)
// posts the start, a sign, and the end of each call to it, with counts only. It also posts the request and the reply of each call, and the
// collector saves them in the results folder, which Git ignores. A complete reply has the form of a recording (recorder/server.ts), so the
// replay mode can read the folder. A reply that broke is in its own folder, because a replay cannot use it.
//
// replies: the saved replies of an earlier run. The same request then gets the saved reply, and any other request goes to the model. When
// that run has the same request more than one time, each reply comes one time, in its order. So a second reading is not always the first reply.

export type Usage = { promptTokens?: number; cachedPromptTokens?: number; completionTokens?: number };
// task is the name of the output schema. With no effort, the model uses its default.
export type ModelCall = { id: string; model: string; task?: string; effort?: string; startedAt: number; endedAt?: number; usage?: Usage; error?: string; reply?: string; isSaved?: true };
// saved: the calls whose reply came from the folder of an earlier run. They are in calls, and they have no tokens and no cost here.
export type CallTotals = { calls: number; saved: number; open: number; failed: number; promptTokens: number; cachedPromptTokens: number; completionTokens: number; usd: number; withoutUsage: number };

export function totalsOf(calls: readonly ModelCall[]): CallTotals {
  const paid = calls.filter(({ isSaved }) => isSaved !== true);
  const sum = (own: (usage: Usage) => number | undefined) => paid.reduce((total, { usage }) => total + (own(usage ?? {}) ?? 0), 0);
  return {
    calls: calls.length,
    saved: calls.length - paid.length,
    open: calls.filter(({ endedAt }) => endedAt === undefined).length,
    failed: calls.filter(({ error }) => error !== undefined).length,
    promptTokens: sum(({ promptTokens }) => promptTokens),
    cachedPromptTokens: sum(({ cachedPromptTokens }) => cachedPromptTokens),
    completionTokens: sum(({ completionTokens }) => completionTokens),
    usd: paid.reduce((total, { model, usage }) => total + usdOf(neuronsOf(model, usage ?? {}) ?? 0), 0),
    // The cost is too low when a call has no usage, such as a call that the page stopped.
    withoutUsage: paid.filter(({ model, usage }) => neuronsOf(model, usage ?? {}) === undefined).length,
  };
}

// One line for each call, with the file of its reply, its start, and its time in seconds from the start of the run.
export type CallLine = { task: string; effort: string; startedAt: number; seconds: number | null; usage?: Usage; error?: string; reply?: string; isSaved?: true };
export const callLines = (calls: readonly ModelCall[], start: number): CallLine[] =>
  calls.map(({ task = "", effort = "default", startedAt, endedAt, usage, error, reply, isSaved }) => ({
    task,
    effort,
    startedAt: Math.round((startedAt - start) / 100) / 10,
    seconds: endedAt === undefined ? null : Math.round((endedAt - startedAt) / 100) / 10,
    ...(usage === undefined ? {} : { usage }),
    ...(error === undefined ? {} : { error }),
    ...(reply === undefined ? {} : { reply }),
    ...(isSaved === undefined ? {} : { isSaved }),
  }));

export type ModelCalls = { url: string; calls: ModelCall[]; signs: () => number; stop: () => Promise<void> };

const LIMIT = 10_000;
// A request can hold the image of a page.
const REPLY_LIMIT = 64 * 1024 * 1024;
export const REPLIES_DIR = "replies";
export const NOT_COMPLETE_DIR = `${REPLIES_DIR}/not-complete`;

const isRequest = (value: unknown): value is Request => typeof value === "object" && value !== null && typeof (value as Request).model === "string" && typeof (value as Request).inputs === "object" && (value as Request).inputs !== null;

// The replies of an earlier run, from its results folder or from the folder of replies in it.
export const readReplies = (folder: string): Promise<RecordingFile[]> => readRecordings([existsSync(join(folder, REPLIES_DIR)) ? join(folder, REPLIES_DIR) : folder]);

export async function collectModelCalls(port: number, { now = Date.now, save, replies = [] }: { now?: () => number; save?: (name: string, text: string) => void; replies?: readonly RecordingFile[] } = {}): Promise<ModelCalls> {
  const waiting = new Map<string, unknown[]>();
  for (const { key, reply } of [...replies].sort((a, b) => a.sequence - b.sequence)) waiting.set(key.id, [...(waiting.get(key.id) ?? []), reply]);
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
  // The saved reply of a request, or an empty answer when the model must give it.
  const savedReply = async ({ id, request }: Record<string, unknown>): Promise<Record<string, unknown> | undefined> => {
    const call = calls.find((one) => one.id === id);
    if (call === undefined || !isRequest(request)) return undefined;
    const own = waiting.get((await callKey(request)).id) ?? [];
    if (own.length === 0) return {};
    call.isSaved = true;
    return { reply: own.shift() };
  };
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
      if (size > (request.url === "/reply" || request.url === "/saved" ? REPLY_LIMIT : LIMIT)) request.destroy();
    });
    request.on("end", async () => {
      let status = 400;
      let answer: Record<string, unknown> = {};
      try {
        const body: unknown = JSON.parse(parts.join(""));
        if (request.method === "POST" && typeof body === "object" && body !== null) {
          if (request.url === "/saved") {
            const found = await savedReply(body as Record<string, unknown>);
            [status, answer] = [found === undefined ? 400 : 200, found ?? {}];
          } else {
            status = await take(request.url, body as Record<string, unknown>);
            if (request.url === "/start") answer = { hasReplies: replies.length > 0 };
          }
        }
      } catch {
        // A body that is not JSON gives 400, and so does a reply that cannot be saved.
      }
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(answer));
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
