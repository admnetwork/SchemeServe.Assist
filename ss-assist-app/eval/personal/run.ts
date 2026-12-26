import { ACT_ACCEPT } from "../../src/domain/act-stream";
import type { FetchLike } from "../../src/client/auth";
import { documentParts, findPersonal, OVERLAP_CHARS } from "../../src/domain/privacy/find";
import { runParts, waitingPart } from "../../src/ui/privacy/personal-run";
import { costsOf, measuredCall, seconds, type MeasuredCall } from "../measures";
import { DOCUMENTS } from "./documents";
import { scoreDocument } from "./score";

// The runner of the personal data evaluation (slice 13 Task 42). It uses the parts, the calls, and the quote check of the
// product. The documents are made up.

export { totalOf } from "./score";
export { costText } from "../measures";
export const DOCUMENT_NAMES = Object.keys(DOCUMENTS);

// The size of --part-chars: a number, or none for the whole document in one part. A part must be longer than its overlaps.
export const MIN_PART_CHARS = 5 * OVERLAP_CHARS;
export function readPartChars(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (value === "none") return Number.POSITIVE_INFINITY;
  if (!/^\d+$/.test(value) || Number(value) < MIN_PART_CHARS) throw new Error(`--part-chars takes a whole number of ${MIN_PART_CHARS} or more, or none.`);
  return Number(value);
}

// partChars is the size of the product when it is absent.
export async function runDocument(name: string, run: number, send: FetchLike, partChars?: number) {
  const document = DOCUMENTS[name]!;
  const { text } = document;
  const calls: MeasuredCall[] = [];
  const timed: FetchLike = (url, init) => measuredCall(send, url, init, (call) => calls.push(call));
  const started = Date.now();
  const parts = await runParts({ send: timed, signal: new AbortController().signal, current: () => true, text, parts: documentParts(text, partChars).map(waitingPart), onProgress: () => undefined });
  const waitSeconds = seconds(Date.now() - started);
  const items = parts.flatMap((part) => part.items ?? []);
  const { refused } = findPersonal(text, items);
  const open = parts.filter(({ state }) => state !== "answered");
  return { name, run, parts: parts.length, failures: open.map(({ number, failure }) => ({ number, failure })), calls, measures: { ...costsOf(calls.map(({ usage }) => usage)), waitSeconds }, refused, items, score: scoreDocument(document, items, { refused: refused.length, notChecked: open.length }) };
}

// effort takes the place of the default effort of the product (eval/worker.ts).
export const sendTo = (base: string, effort?: string): FetchLike => (_url, init) => fetch(`${base}/personal${effort === undefined ? "" : `?effort=${effort}`}`, { ...init, headers: { "content-type": "application/json", accept: ACT_ACCEPT, origin: base } });
