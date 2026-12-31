import { createServer, type Server } from "node:http";
import { neuronsOf, usdOf } from "../../src/domain/usage/rates";

// The collector of the model calls of the start-to-end run. It listens on 127.0.0.1 only. The binding of the e2e Worker (recorder/watching.ts)
// posts the start, a sign, and the end of each call to it, with counts only: no text of a request or of a reply.

export type Usage = { promptTokens?: number; cachedPromptTokens?: number; completionTokens?: number };
// task is the name of the output schema. With no effort, the model uses its default.
export type ModelCall = { id: string; model: string; task?: string; effort?: string; startedAt: number; endedAt?: number; usage?: Usage; error?: string };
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

// One line for each call, with its start and its time in seconds from the start of the run.
export type CallLine = { task: string; effort: string; startedAt: number; seconds: number | null; usage?: Usage; error?: string };
export const callLines = (calls: readonly ModelCall[], start: number): CallLine[] =>
  calls.map(({ task = "", effort = "default", startedAt, endedAt, usage, error }) => ({
    task,
    effort,
    startedAt: Math.round((startedAt - start) / 100) / 10,
    seconds: endedAt === undefined ? null : Math.round((endedAt - startedAt) / 100) / 10,
    ...(usage === undefined ? {} : { usage }),
    ...(error === undefined ? {} : { error }),
  }));

export type ModelCalls = { url: string; calls: ModelCall[]; signs: () => number; stop: () => Promise<void> };

const LIMIT = 10_000;

export async function collectModelCalls(port: number, now: () => number = Date.now): Promise<ModelCalls> {
  const calls: ModelCall[] = [];
  let signs = 0;
  const take = (path: string | undefined, body: Record<string, unknown>): number => {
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
    if (path !== "/end") return 404;
    if (call.endedAt !== undefined) return 200;
    call.endedAt = now();
    if (typeof usage === "object" && usage !== null) call.usage = usage;
    if (typeof error === "string") call.error = error;
    return 200;
  };
  const server: Server = createServer((request, response) => {
    let text = "";
    request.setEncoding("utf8");
    request.on("data", (part: string) => {
      text += part;
      if (text.length > LIMIT) request.destroy();
    });
    request.on("end", () => {
      let status = 400;
      try {
        const body: unknown = JSON.parse(text);
        if (request.method === "POST" && typeof body === "object" && body !== null) status = take(request.url, body as Record<string, unknown>);
      } catch {
        // A body that is not JSON gives 400.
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
