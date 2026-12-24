import { ACT_ACCEPT, wholeActReply } from "../../src/domain/act-stream";
import type { FetchLike } from "../../src/client/auth";
import { documentParts, findPersonal } from "../../src/domain/privacy/find";
import { runParts, waitingPart } from "../../src/ui/privacy/personal-run";
import { DOCUMENTS } from "./documents";
import { scoreDocument } from "./score";

// The runner of the personal data evaluation (slice 13 Task 42). It uses the parts, the calls, and the quote check of the
// product. The documents are made up.

export { totalOf } from "./score";
export const DOCUMENT_NAMES = Object.keys(DOCUMENTS);

export async function runDocument(name: string, run: number, send: FetchLike) {
  const document = DOCUMENTS[name]!;
  const { text } = document;
  const calls: { status: number; seconds: number }[] = [];
  const timed: FetchLike = async (url, init) => {
    const started = Date.now();
    const response = await send(url, init);
    calls.push({ status: response.status, seconds: Math.round((Date.now() - started) / 100) / 10 });
    return response;
  };
  const parts = await runParts({ send: timed, signal: new AbortController().signal, current: () => true, text, parts: documentParts(text).map(waitingPart), onProgress: () => undefined });
  const items = parts.flatMap((part) => part.items ?? []);
  const { refused } = findPersonal(text, items);
  const open = parts.filter(({ state }) => state !== "answered");
  return { name, run, parts: parts.length, failures: open.map(({ number, failure }) => ({ number, failure })), calls, refused, items, score: scoreDocument(document, items, { refused: refused.length, notChecked: open.length }) };
}

export const sendTo = (base: string): FetchLike => async (_url, init) => wholeActReply(await fetch(`${base}/personal`, { ...init, headers: { "content-type": "application/json", accept: ACT_ACCEPT, origin: base } }));
