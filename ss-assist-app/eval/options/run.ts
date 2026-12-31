import { ACT_ACCEPT } from "../../src/domain/act-stream";
import type { FetchLike } from "../../src/client/auth";
import { UNIT_OUTPUT_RESERVE_TOKENS, UNIT_RESERVED_TOKENS } from "../../src/domain/ingest/units";
import { runLists } from "../../src/jobs/submission/list-run";
import type { RetryWaits } from "../../src/jobs/submission/mapping-run";
import { costsOf, measuredCall, seconds, type MeasuredCall } from "../measures";
import { LISTS } from "./lists";
import { scoreList } from "./score";

// The runner of the evaluation of long lists (slice 13 Task 49). It uses the calls, the parts, and the list check of the product.
// The lists and the values are made up.

export { scoreText, totalOf } from "./score";
export { costText } from "../measures";
export const LIST_NAMES = Object.keys(LISTS);

// The room for the list and the values in one call, from --room-tokens. A small room puts the list in parts, so that a run can
// measure what the parts do to the answers. Absent: the window of the product.
export function readRoomTokens(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value) || Number(value) < 1000) throw new Error("--room-tokens takes a whole number of 1000 or more.");
  return UNIT_RESERVED_TOKENS + UNIT_OUTPUT_RESERVE_TOKENS + Number(value);
}

export async function runList(name: string, run: number, send: FetchLike, windowTokens?: number, retryWaits?: RetryWaits) {
  const { question, options, values } = LISTS[name]!;
  const calls: MeasuredCall[] = [];
  const timed: FetchLike = (url, init) => measuredCall(send, url, init, (call) => calls.push(call));
  const started = Date.now();
  const { answers } = await runLists({
    send: timed,
    signal: new AbortController().signal,
    current: () => true,
    asks: values.map(({ value }, index) => ({ key: String(index), question, value, options })),
    windowTokens,
    retryWaits,
  });
  const waitSeconds = seconds(Date.now() - started);
  const { score, faults } = scoreList(values, (index) => answers.get(String(index)));
  const [first] = answers.values();
  return { name, run, options: options.length, parts: first?.parts ?? 0, missedParts: first?.missed ?? 0, calls, measures: { ...costsOf(calls.map(({ usage }) => usage)), waitSeconds }, score, faults };
}

export const sendTo = (base: string): FetchLike => (_url, init) => fetch(`${base}/options`, { ...init, headers: { "content-type": "application/json", accept: ACT_ACCEPT, origin: base } });
