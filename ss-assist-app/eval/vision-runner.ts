// The vision runner (slice 5 Task 18c, review R2 of 2026-11-28). pnpm eval:vision runs it through eval/run-vision.mjs.
// It measures the read-page request of the act route on a real model, one page at a time:
// 1. It reads a PDF with the browser layout code (readPdfPages and layoutPdf, with the legacy build of pdf.js in Node),
//    and finds the pages not read, with the option words and the box states of each (pageOptions).
// 2. It takes the JPEG of each such page from a folder that pdftoppm made: pdftoppm -jpeg -jpegopt quality=90
//    -scale-to 1600 <file.pdf> <folder>/page. The browser renders a page at the same size and quality.
// 3. It sends the image and the option words to POST /read-page of the eval Worker, which sends the request of the act
//    route through the one model adapter. The states stay in the runner, as they stay in the browser.
// 4. It judges each reply with judgePage, the check of the browser, and writes one JSON line for each page and a summary.
// The lines and the summary hold the text that the model read. Write them to inputs/, which git ignores. The runner
// sends the page id "vision~page-<n>" and never the file name. It never calls SchemeServe.

import { ACT_ACCEPT, ActNoAnswer } from "../src/domain/act-stream";
import { judgePage, pageOptions } from "../src/domain/ingest/page-vision";
import { layoutPdf, type UnreadReason } from "../src/domain/ingest/pdf-layout";
import { readPdfPages, type PdfJsLib } from "../src/jobs/submission/pdf-text";
import { readPageLines, VISION_MODEL } from "../src/worker/prompts/read-page";
import { VISION_PARALLEL_LIMIT } from "../src/jobs/submission/page-vision-run";
import { costsOf, measuredAct, seconds, unitsWaitMs, type CallUsage, type Costs } from "./measures";
import { DEFAULT_BASE_URL, readBase } from "./runner";

export const VISION_LINES_FILE = "vision.jsonl";
export const VISION_SUMMARY_FILE = "vision-summary.json";

export type VisionArgs = { pdf: string; images: string; baseUrl: string; outDir?: string };

// The status of a page: read, unchecked, or not-read, as the browser judges it (judgePage), or error when the call gave
// no reply to judge. error is no-image (no JPEG for the page), unreadable (a reply that does not parse), no-answer (no
// byte in ACT_SILENCE_LIMIT_MS), or the error kind of the model call.
export type VisionLine = {
  caseId: string;
  page: number;
  reason: UnreadReason;
  // The count of option words, and whether each box has an option word and a known state.
  options: number;
  complete: boolean;
  status: "read" | "unchecked" | "not-read" | "error";
  unchecked?: string;
  missing?: number;
  wrong?: number;
  extra?: number;
  order?: boolean;
  error?: string;
  model?: string;
  promptHash?: string;
  durationMs?: number;
  promptTokens?: number;
  completionTokens?: number;
  cachedPromptTokens?: number;
  atLimit?: boolean;
  lines?: string[];
};

export type VisionSummary = {
  model: string;
  pages: number;
  notReadByLayout: number;
  read: number;
  unchecked: number;
  notRead: number;
  errors: Record<string, number>;
  medianDurationMs: number | null;
  maxDurationMs: number | null;
  promptTokens: number;
  completionTokens: number;
  // The cost, and the time that a person waits: the runner sends one page at a time, and the browser VISION_PARALLEL_LIMIT.
  measures: Costs & { estimatedWaitSeconds: number };
};

export type VisionDeps = {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  loadPdf: () => Promise<PdfJsLib>;
  readBytes: (path: string) => Uint8Array | undefined;
  list: (dir: string) => string[];
  write: (path: string, text: string) => void;
  append: (path: string, text: string) => void;
  progress: (text: string) => void;
};

const USAGE = "Use: pnpm eval:vision --pdf <file.pdf> --images <folder> [--base <url>] [--out <folder>].";

export function parseVisionArgs(argv: readonly string[]): VisionArgs {
  const args: Partial<VisionArgs> = { baseUrl: DEFAULT_BASE_URL };
  for (let index = 0; index < argv.length; index += 2) {
    const name = argv[index];
    const value = argv[index + 1];
    if (value === undefined) throw new Error(`${name} needs a value. ${USAGE}`);
    switch (name) {
      case "--pdf":
        args.pdf = value;
        break;
      case "--images":
        args.images = value;
        break;
      case "--base":
        args.baseUrl = readBase(value);
        break;
      case "--out":
        args.outDir = value;
        break;
      default:
        throw new Error(`${name} is not an option. ${USAGE}`);
    }
  }
  if (args.pdf === undefined || args.images === undefined) throw new Error(USAGE);
  return args as VisionArgs;
}

function base64Of(bytes: Uint8Array): string {
  let text = "";
  for (let index = 0; index < bytes.length; index += 0x8000) text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(text);
}

// The JPEG of a page in the folder: "<prefix>-<n>.jpg", with the number zero-padded or not, as pdftoppm names it.
function imageOf(deps: VisionDeps, folder: string, page: number): Uint8Array | undefined {
  const pattern = new RegExp(`-0*${page}\\.jpe?g$`, "i");
  const name = deps.list(folder).find((file) => pattern.test(file));
  return name === undefined ? undefined : deps.readBytes(`${folder}/${name}`);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}

export async function runVision(args: VisionArgs, outDir: string, deps: VisionDeps): Promise<VisionSummary> {
  const bytes = deps.readBytes(args.pdf);
  if (bytes === undefined) throw new Error("Assist could not read the PDF file.");
  let pages;
  try {
    // pdf.js can take over the buffer that it gets, so it gets a copy.
    pages = await readPdfPages(await deps.loadPdf(), bytes.slice());
  } catch {
    throw new Error("Assist could not read the PDF file.");
  }
  const { unread } = layoutPdf(pages);
  deps.progress(`${pages.length === 1 ? "1 page" : `${pages.length} pages`}, ${unread.length} not read by the layout.`);
  const linesPath = `${outDir}/${VISION_LINES_FILE}`;
  const results: VisionLine[] = [];
  for (const page of unread) {
    const text = pages.find((item) => item.page === page.page);
    const { options, complete } = text === undefined ? { options: [], complete: false } : pageOptions(text);
    const caseId = `vision~page-${page.page}`;
    const base: VisionLine = { caseId, page: page.page, reason: page.reason, options: options.length, complete, status: "error" };
    let line: VisionLine;
    const jpeg = imageOf(deps, args.images, page.page);
    if (jpeg === undefined) line = { ...base, error: "no-image" };
    else {
      const body = { caseId, image: `data:image/jpeg;base64,${base64Of(jpeg)}`, options: options.map((option) => option.word) };
      let record: Record<string, unknown> = {};
      try {
        const { response, usage } = await measuredAct(deps.fetch, `${args.baseUrl}/read-page`, {
          method: "POST",
          headers: { "content-type": "application/json", accept: ACT_ACCEPT },
          body: JSON.stringify(body),
        });
        const parsed: unknown = await response.json();
        const { model: _model, ...tokens } = usage;
        if (isObject(parsed)) record = { ...parsed, ...tokens };
      } catch (error) {
        record = { error: error instanceof ActNoAnswer ? "no-answer" : "failed" };
      }
      const call = {
        ...(typeof record.model === "string" ? { model: record.model } : {}),
        ...(typeof record.promptHash === "string" ? { promptHash: record.promptHash } : {}),
        ...(typeof record.durationMs === "number" ? { durationMs: record.durationMs } : {}),
        ...(typeof record.promptTokens === "number" ? { promptTokens: record.promptTokens } : {}),
        ...(typeof record.cachedPromptTokens === "number" ? { cachedPromptTokens: record.cachedPromptTokens } : {}),
        ...(typeof record.atLimit === "boolean" ? { atLimit: record.atLimit } : {}),
        ...(typeof record.completionTokens === "number" ? { completionTokens: record.completionTokens } : {}),
      };
      const lines = readPageLines(record.value);
      if (typeof record.error === "string" || !("value" in record)) line = { ...base, ...call, error: typeof record.error === "string" ? record.error : "failed" };
      else if (lines === null) line = { ...base, ...call, error: "unreadable" };
      else {
        const judgement = judgePage(page.reason, lines, options, complete);
        line =
          judgement.status === "not-read"
            ? { ...base, ...call, status: "not-read", missing: judgement.missing, wrong: judgement.wrong, extra: judgement.extra, order: judgement.order, lines }
            : judgement.status === "unchecked"
              ? { ...base, ...call, status: "unchecked", unchecked: judgement.unchecked, lines }
              : { ...base, ...call, status: "read", lines };
      }
    }
    results.push(line);
    deps.append(linesPath, `${JSON.stringify(line)}\n`);
    deps.progress(`Page ${page.page}: ${line.status}${line.error === undefined ? "" : ` (${line.error})`}${line.durationMs === undefined ? "" : ` in ${line.durationMs} ms`}.`);
  }
  const errors: Record<string, number> = {};
  for (const line of results) if (line.error !== undefined) errors[line.error] = (errors[line.error] ?? 0) + 1;
  const durations = results.flatMap((line) => (line.durationMs === undefined ? [] : [line.durationMs]));
  const calls = results.filter((line) => line.error !== "no-image");
  const summary: VisionSummary = {
    model: VISION_MODEL,
    pages: pages.length,
    notReadByLayout: unread.length,
    read: results.filter((line) => line.status === "read").length,
    unchecked: results.filter((line) => line.status === "unchecked").length,
    notRead: results.filter((line) => line.status === "not-read").length,
    errors,
    medianDurationMs: median(durations),
    maxDurationMs: durations.length === 0 ? null : Math.max(...durations),
    promptTokens: results.reduce((sum, line) => sum + (line.promptTokens ?? 0), 0),
    completionTokens: results.reduce((sum, line) => sum + (line.completionTokens ?? 0), 0),
    measures: {
      ...costsOf(calls.map(({ model = null, promptTokens, cachedPromptTokens, completionTokens, atLimit }): CallUsage => ({ model, promptTokens, cachedPromptTokens, completionTokens, atLimit }))),
      estimatedWaitSeconds: seconds(unitsWaitMs(calls.map((line) => [line.durationMs ?? 0]), VISION_PARALLEL_LIMIT)),
    },
  };
  deps.write(`${outDir}/${VISION_SUMMARY_FILE}`, `${JSON.stringify(summary, null, 2)}\n`);
  return summary;
}
