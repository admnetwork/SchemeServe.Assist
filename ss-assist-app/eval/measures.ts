import type { FetchLike } from "../src/client/auth";
import { UNIT_PARALLEL_LIMIT } from "../src/domain/ingest/units";
import { neuronsOf, usdOf, type CallCounts } from "../src/domain/usage/rates";
import { retryWait, UNIT_RETRY } from "../src/ui/ingest/mapping-run";

// The cost of a run and the time that a person waits, for the comparison of a choice before and after a change. The price
// comes from the rate table of the product.

export type CallUsage = { model: string | null } & Pick<CallCounts, "promptTokens" | "cachedPromptTokens" | "completionTokens"> & { reasoningTokens?: number };

// usdFullRate has all input at the full rate, so that a run with no record of its cache compares with one that has it. usd is
// the cost with the cache. It is null when a call does not give its cached tokens. A call with no tokens adds no cost, so
// callsWithNoTokens above 0 means that each cost is too low. The completion tokens hold the reasoning tokens.
export type Costs = {
  calls: number;
  callsWithNoTokens: number;
  tokensIn: number;
  tokensOut: number;
  cachedTokensIn: number | null;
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
  const cachedTokensIn = sumOfAll(counted.map((call) => call.cachedPromptTokens));
  return {
    calls: calls.length,
    callsWithNoTokens: calls.length - counted.length,
    tokensIn: sum(counted.map((call) => call.promptTokens ?? 0)),
    tokensOut: sum(counted.map((call) => call.completionTokens ?? 0)),
    cachedTokensIn,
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

// The usage that the eval Worker gives beside the body of an act reply.
export function usageOf(envelope: unknown): CallUsage {
  const usage = ((envelope as { usage?: unknown } | null | undefined)?.usage ?? {}) as Record<string, unknown>;
  const counts = Object.fromEntries((["promptTokens", "cachedPromptTokens", "completionTokens", "reasoningTokens"] as const).flatMap((name) => (isCount(usage[name]) ? [[name, usage[name]]] : [])));
  return { model: typeof usage.model === "string" ? usage.model : null, ...counts };
}

// One call of a runner that uses the run of the browser, with its status, its time, and its usage.
export type MeasuredCall = { status: number; seconds: number; usage: CallUsage };

export async function measuredCall(send: FetchLike, url: string, init: RequestInit): Promise<{ response: Response; call: MeasuredCall }> {
  const started = Date.now();
  const response = await send(url, init);
  const envelope: unknown = await response.clone().json().catch(() => null);
  return { response, call: { status: response.status, seconds: seconds(Date.now() - started), usage: usageOf(envelope) } };
}
