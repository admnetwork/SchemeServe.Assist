import type { FetchLike } from "../../client/auth";
import { judgePage, mergeVisionPages, PAGE_IMAGE_MAX_CHARS, VISION_CALL_LIMIT_MS, type UncheckedReason, type VisionRead } from "../../domain/ingest/page-vision";
import type { UnreadPage } from "../../domain/ingest/pdf-layout";
import { characterCount, SUBMISSION_MAX_CHARACTERS, type Submission } from "../../domain/ingest/submission";
import { inPool, sendAct } from "./mapping-run";
import type { OpenPageImages } from "./page-render";

// The vision calls of a PDF drop (slice 5 Task 18c, Nic's decisions of 2026-11-28):
// 1. Only the pages that the transcript marks "not read" go to the vision model, a page with no text layer included.
// 2. The calls start when the PDF is dropped, with no click, at most VISION_PARALLEL_LIMIT pages at one time.
// 3. The browser renders each page to an image (page-render.ts), and sends it to the read-page task of the act route
//    for one request only. The body holds the image and the option words of the page. It holds no file name and no
//    page number.
// 4. Code checks each reply against the option words of the page and the state of each box (page-vision.ts). A reply
//    that misses an option word, gives another state, does not parse, or comes after VISION_CALL_LIMIT_MS, and a model
//    error, leave the page not read. Nic's decision of 2026-11-28: a page is "read" only when code checked each box of
//    it. A page with no text layer, with no box, or with a box of no known state or no option word is "unchecked".
// 5. The text of each page read goes into the submission at the place of the page, under a header that says the vision
//    model read it. The caller starts the mapping only after this job ends, so the facts come from the full text.
// The images and the replies stay in memory for the job only. Nothing here logs or stores them.

export const VISION_PARALLEL_LIMIT = 2;

// The time limit of one page call (VISION_CALL_LIMIT_MS of page-vision.ts). A page call past it stays not read.
export { VISION_CALL_LIMIT_MS };

// The progress of one page. unchecked: read, with no text layer to check against.
export type PageReadStatus = "waiting" | "reading" | "read" | "unchecked" | "not-read";

// Why a page stays not read. The kind comes from code, the HTTP status, and the error code only, never from the
// platform text or the model text.
export type VisionFailure =
  | "render"
  | "image-too-large"
  | "failed"
  | "rate-limited"
  | "unreadable"
  | "box-check"
  | "timed-out"
  | "too-long"
  | "session-ended"
  | "forbidden";

export type { UncheckedReason };

// One page of the job. detail is the fixed reason of the transcript. For the failure box-check, the counts and order come
// from the check (ReplyCheck of page-vision.ts): missing, extra, wrong, and order.
export type PageRead = {
  page: number;
  detail: string;
  status: PageReadStatus;
  failure: VisionFailure | null;
  missing?: number;
  wrong?: number;
  extra?: number;
  order?: boolean;
  unchecked?: UncheckedReason;
};

export type VisionInput = {
  send: FetchLike;
  // A PDF submission with its original file and its pages not read.
  submission: Submission;
  open: OpenPageImages;
  signal: AbortSignal;
  // False after the person removed the submission, or the session changed. The job then sends no more calls.
  current: () => boolean;
  onProgress: (reads: PageRead[]) => void;
  onSessionEnded?: () => void;
};

export type VisionResult = { submission: Submission; reads: PageRead[] };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The lines of a read-page reply, read strictly, or null.
function linesOf(body: unknown): string[] | null {
  if (!isObject(body) || !Array.isArray(body.lines)) return null;
  return body.lines.every((line): line is string => typeof line === "string") ? body.lines : null;
}

function failureOf(status: number): VisionFailure {
  if (status === 401) return "session-ended";
  if (status === 403) return "forbidden";
  if (status === 429) return "rate-limited";
  return "failed";
}

// True when the submission has the text of a PDF with a page not read, and the original file.
export function wantsVision(submission: Submission): boolean {
  return submission.kind === "pdf" && submission.original !== undefined && (submission.unreadPages?.length ?? 0) > 0;
}

// Reads each page not read with the vision model, and gives the submission with the text of each page read. Null when
// the job stopped because the person removed the submission, or the session changed.
export async function readUnreadPages(input: VisionInput): Promise<VisionResult | null> {
  const { send, submission, signal } = input;
  const unread = submission.unreadPages ?? [];
  const reads: PageRead[] = unread.map((page) => ({ page: page.page, detail: page.detail, status: "waiting", failure: null }));
  const live = () => input.current() && !signal.aborted;
  if (!live()) return null;
  const report = () => {
    if (live()) input.onProgress(reads.map((read) => ({ ...read })));
  };
  report();
  const set = (index: number, change: Partial<PageRead>) => {
    reads[index] = { ...reads[index]!, ...change };
    report();
  };

  const done: VisionRead[] = [];
  // The session ends once, though more than one page call gets a 401.
  let ended = false;
  // One page call, stopped after VISION_CALL_LIMIT_MS or on the abort of the job.
  const callPage = async (body: Record<string, unknown>) => {
    const own = new AbortController();
    const stop = () => own.abort();
    signal.addEventListener("abort", stop);
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      own.abort();
    }, VISION_CALL_LIMIT_MS);
    try {
      return { reply: await sendAct(send, body, own.signal), late };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
    }
  };
  const original = submission.original;
  const images = original === undefined ? null : await input.open(original).catch(() => null);
  if (!live()) {
    await images?.close();
    return null;
  }
  try {
    await inPool(
      unread.map((page, index) => ({ page, index })),
      VISION_PARALLEL_LIMIT,
      async ({ page, index }: { page: UnreadPage; index: number }) => {
        if (!live()) return;
        set(index, { status: "reading" });
        const rendered = images === null ? null : await images.read(page.page);
        if (rendered === null) return set(index, { status: "not-read", failure: "render" });
        if (rendered.image.length > PAGE_IMAGE_MAX_CHARS) return set(index, { status: "not-read", failure: "image-too-large" });
        // The body holds the words only. The states stay in the browser, so that the model cannot copy them.
        const { reply, late } = await callPage({ task: "read-page", image: rendered.image, options: rendered.options.map((option) => option.word) });
        if (!live()) return;
        if (late) return set(index, { status: "not-read", failure: "timed-out" });
        if (reply === null) return set(index, { status: "not-read", failure: "failed" });
        if (reply.status !== 200) {
          const failure = failureOf(reply.status);
          if (failure === "session-ended" && !ended) {
            ended = true;
            input.onSessionEnded?.();
          }
          return set(index, { status: "not-read", failure });
        }
        const lines = linesOf(reply.body);
        if (lines === null) return set(index, { status: "not-read", failure: "unreadable" });
        // The same judgement as the vision runner of eval/ (judgePage).
        const judgement = judgePage(page.reason, lines, rendered.options, rendered.complete);
        if (judgement.status === "not-read") {
          const { missing, wrong, extra, order } = judgement;
          return set(index, { status: "not-read", failure: "box-check", missing, wrong, extra, order });
        }
        done.push({ unread: page, lines, checked: judgement.status === "read" });
        set(index, judgement.status === "read" ? { status: "read" } : { status: "unchecked", unchecked: judgement.unchecked });
      },
    );
  } finally {
    await images?.close();
  }
  if (!live()) return null;

  const merged = mergeVisionPages(submission.text, done, SUBMISSION_MAX_CHARACTERS);
  for (const page of merged.tooLong) {
    const index = reads.findIndex((read) => read.page === page);
    if (index !== -1) reads[index] = { ...reads[index]!, status: "not-read", failure: "too-long" };
  }
  report();
  const readPages = new Set(merged.pages.map((page) => page.page));
  const next: Submission = {
    ...submission,
    text: merged.text,
    characters: characterCount(merged.text),
    unreadPages: unread.filter((page) => !readPages.has(page.page)),
    visionPages: merged.pages,
  };
  return { submission: next, reads: reads.map((read) => ({ ...read })) };
}
