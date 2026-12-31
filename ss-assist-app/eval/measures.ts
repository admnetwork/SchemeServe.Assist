import type { FetchLike } from "../src/client/auth";
import { ACT_STREAM_TYPE, fetchAct, type ModelPhase } from "../src/domain/act-stream";
import { UNIT_PARALLEL_LIMIT } from "../src/domain/ingest/units";
import { neuronsOf, usdOf, type CallCounts } from "../src/domain/usage/rates";
import { retryWait, UNIT_RETRY } from "../src/jobs/submission/mapping-run";

// The cost of a run and the time that a person waits, for the comparison of a choice before and after a change. The price
// comes from the rate table of the product.

export type CallUsage = { model: string | null } & Pick<CallCounts, "promptTokens" | "cachedPromptTokens" | "completionTokens"> & { reasoningTokens?: number; atLimit?: boolean };

// usdFullRate has all input at the full rate, so that a run with no record of its cache compares with one that has it. usd is
// the cost with the cache. A call with no count of its cached tokens, such as a stream that broke, has all its input at the
// full rate, so callsWithNoCacheCount above 0 means that usd is a high estimate. usd is null when no call has the count. A
// call with no tokens adds no cost, so callsWithNoTokens above 0 means that each cost is too low. A call with only one of the two
// token counts is in callsWithOneCount, and its cost is too low also. The completion tokens hold the reasoning tokens.
// repliesAtLimit counts the replies that the platform stopped at the output limit (finish reason length). It is null when no call
// says it, such as in a run before 2026-12-25. callsWithNoLimitMark counts the calls that do not say it, such as a call that failed
// before its stream. With such a call, repliesAtLimit can be too low.
export type Costs = {
  calls: number;
  callsWithNoTokens: number;
  callsWithOneCount: number;
  repliesAtLimit: number | null;
  callsWithNoLimitMark: number;
  tokensIn: number;
  tokensOut: number;
  cachedTokensIn: number | null;
  callsWithNoCacheCount: number;
  reasoningTokens: number | null;
  usdFullRate: number | null;
  usd: number | null;
};

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
// Null when one value is not known.
const sumOfAll = (values: readonly (number | undefined)[]) => (values.length > 0 && values.every((value) => value !== undefined) ? sum(values as number[]) : null);

export function costsOf(calls: readonly CallUsage[]): Costs {
  const counted = calls.filter(({ promptTokens, completionTokens }) => promptTokens !== undefined || completionTokens !== undefined);
  const usd = (list: readonly CallUsage[]) => {
    const neurons = sumOfAll(list.map(({ model, ...counts }) => neuronsOf(model ?? "", counts)));
    return neurons === null ? null : usdOf(neurons);
  };
  const cached = counted.flatMap(({ cachedPromptTokens }) => cachedPromptTokens ?? []);
  const cachedTokensIn = sumOfAll(cached);
  return {
    calls: calls.length,
    callsWithNoTokens: calls.length - counted.length,
    callsWithOneCount: counted.filter(({ promptTokens, completionTokens }) => promptTokens === undefined || completionTokens === undefined).length,
    repliesAtLimit: calls.every(({ atLimit }) => atLimit === undefined) ? null : calls.filter(({ atLimit }) => atLimit === true).length,
    callsWithNoLimitMark: calls.filter(({ atLimit }) => atLimit === undefined).length,
    tokensIn: sum(counted.map((call) => call.promptTokens ?? 0)),
    tokensOut: sum(counted.map((call) => call.completionTokens ?? 0)),
    cachedTokensIn,
    callsWithNoCacheCount: counted.length - cached.length,
    reasoningTokens: sumOfAll(counted.map((call) => call.reasoningTokens)),
    usdFullRate: usd(counted.map(({ cachedPromptTokens: _cached, ...call }) => call)),
    usd: cachedTokensIn === null ? null : usd(counted),
  };
}

// The time of a group of units from the duration of each call, as callUnits of the browser runs them: in order, at most
// atOneTime at one time, and a unit keeps its place while it waits for its next call. A unit gives the duration of
// each of its calls. The start of a call in the runner has no use here, because the runner mixes the calls of all cases.
export function unitsWaitMs(units: readonly (readonly number[])[], atOneTime = UNIT_PARALLEL_LIMIT): number {
  const places = Array.from({ length: atOneTime }, () => 0);
  let retries = 0;
  for (const durations of units) {
    const place = places.indexOf(Math.min(...places));
    durations.forEach((duration, index) => {
      if (index > 0) places[place]! += retryWait(UNIT_RETRY, retries++);
      places[place]! += duration;
    });
  }
  return Math.max(...places);
}

export const seconds = (ms: number) => Math.round(ms / 100) / 10;

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

// The usage that the eval Worker gives beside the body in its envelope.
export function usageOf(envelope: unknown): CallUsage {
  const usage = ((envelope as { usage?: unknown } | null | undefined)?.usage ?? {}) as Record<string, unknown>;
  const counts = Object.fromEntries((["promptTokens", "cachedPromptTokens", "completionTokens", "reasoningTokens"] as const).flatMap((name) => (isCount(usage[name]) ? [[name, usage[name]]] : [])));
  return { model: typeof usage.model === "string" ? usage.model : null, ...counts, ...(typeof usage.atLimit === "boolean" ? { atLimit: usage.atLimit } : {}) };
}

// One call of the eval Worker with fetchAct, and the usage of its envelope. The usage is on the last line of the stream, and
// fetchAct drops it, so this reads a copy of the stream. A reply of the other form has no usage. It fails as fetchAct does.
// onLine hears of each working line, with its phase when it has one.
export async function measuredAct(send: FetchLike, url: string, init: RequestInit, onLine?: (phase?: ModelPhase) => void): Promise<{ response: Response; usage: CallUsage }> {
  let copy: Response | undefined;
  const response = await fetchAct(
    async (to, options) => {
      const raw = await send(to, options);
      if ((raw.headers.get("Content-Type") ?? "").startsWith(ACT_STREAM_TYPE)) copy = raw.clone();
      return raw;
    },
    url,
    init,
    onLine,
  );
  if (copy === undefined) return { response, usage: usageOf(null) };
  return { response, usage: usageOf(await envelopeIn(copy)) };
}

// The envelope in the copy. fetchAct read the same bytes and found it, so it is here already. The read stops at the envelope, because the
// connection can stay open after it, and a wait for its end has no limit.
async function envelopeIn(copy: Response): Promise<unknown> {
  const reader = copy.body!.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      const lines = (rest + (done ? decoder.decode() : decoder.decode(value, { stream: true }))).split("\n");
      rest = done ? "" : lines.pop()!;
      const envelope = lines.filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as { type?: unknown } | null).find((line) => line?.type === "result");
      if (envelope !== undefined || done) return envelope ?? null;
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
}

// One call of a runner that uses the run of the browser, with its status, its time, and its usage. status is null when the
// connection broke.
export type MeasuredCall = { status: number | null; seconds: number; usage: CallUsage };

// send gives the reply of the eval Worker as it came. record gets each call, also one that fails.
export async function measuredCall(send: FetchLike, url: string, init: RequestInit, record: (call: MeasuredCall) => void): Promise<Response> {
  const started = Date.now();
  const time = () => seconds(Date.now() - started);
  try {
    const { response, usage } = await measuredAct(send, url, init);
    record({ status: response.status, seconds: time(), usage });
    return response;
  } catch (error) {
    record({ status: null, seconds: time(), usage: usageOf(null) });
    throw error;
  }
}

// The measures of one document for a line of progress text.
export function costText({ waitSeconds, tokensIn, tokensOut, usdFullRate, usd, callsWithNoCacheCount, callsWithNoTokens, callsWithOneCount, repliesAtLimit, callsWithNoLimitMark }: Costs & { waitSeconds: number }): string {
  const full = usdFullRate === null ? "cost not known" : `$${usdFullRate.toFixed(4)} at the full rate`;
  const estimate = callsWithNoCacheCount === 0 ? "" : ` (a high estimate: ${callsWithNoCacheCount} calls with no cached count)`;
  const real = usd === null ? "" : `, $${usd.toFixed(4)} with the cache${estimate}`;
  const unmarked = callsWithNoLimitMark === 0 ? "" : ` (${callsWithNoLimitMark} calls do not say it)`;
  const limit = repliesAtLimit === null ? "replies at the output limit not known" : `${repliesAtLimit} replies at the output limit${unmarked}`;
  return `waits ${waitSeconds} s, ${tokensIn} tokens in, ${tokensOut} out, ${full}${real}, ${callsWithNoTokens} calls with no tokens, ${callsWithOneCount} calls with one token count only, ${limit}`;
}
