import type { FetchLike } from "../../client/auth";
import { fileSections, type BundleFile, type FileSection } from "../../domain/ingest/file-bundle";
import { judgePage, mergeVisionPages, PAGE_IMAGE_MAX_CHARS, type UncheckedReason, type VisionPage, type VisionRead } from "../../domain/ingest/page-vision";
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
//    that misses an option word, gives another state, or does not parse, and a model error, leave the page not read. A page
//    call has no time limit (Nic, 2026-12-24). The person can stop the job, and then each call stops. The person can also go
//    on without the open pages. Each of them is then not read, and the pages already read stay.
//    Nic's decision of 2026-11-28: a page is "read" only when code checked each box of
//    it. A page with no text layer, with no box, or with a box of no known state or no option word is "unchecked".
// 5. The text of each page read goes into the submission at the place of the page, under a header that says the vision
//    model read it. The caller starts the mapping only after this job ends, so the facts come from the full text.
// The images and the replies stay in memory for the job only. Nothing here logs or stores them.
// Task 18g (Nic, 2026-11-30): each PDF of a bundle with pages not read gets the same job, one file after the other, so
// that at most VISION_PARALLEL_LIMIT pages of the bundle go at one time. The job of a file runs on the text of its
// section, and the text of each page read goes back into that section. A reply that would make a line read as a file
// header leaves the pages of that file not read. Each page of the progress names its file.

export const VISION_PARALLEL_LIMIT = 2;

const SKIPPED = Symbol("skipped");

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
  | "too-long"
  | "session-ended"
  | "forbidden"
  | "file-header"
  // The build of a specification gives this one (src/jobs/build/spec-pages.ts).
  | "no-page-text"
  | "skipped";

export type { UncheckedReason };

// One page of the job. detail is the fixed reason of the transcript. For the failure box-check, the counts and order come
// from the check (ReplyCheck of page-vision.ts): missing, extra, wrong, and order. file is the name of the PDF of a
// bundle that holds the page (Task 18g). A single PDF has no file.
export type PageRead = {
  file?: string;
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
  // Present for the pages of a specification. Their usage counts for the workflow of the build (readPage in src/worker/routes/act.ts).
  document?: "specification";
  signal: AbortSignal;
  // Aborted when the person goes on without the pages that have no result yet.
  skip?: AbortSignal;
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

// A PDF of a bundle that the vision model reads: a file read, with its file and a page not read.
function wantsFileVision(file: BundleFile): boolean {
  return file.kind === "pdf" && file.number !== undefined && file.original !== undefined && (file.unreadPages?.length ?? 0) > 0;
}

// True when the submission has the text of a PDF with a page not read, and the original file. For a bundle: true when
// one of its PDF files has a page not read and its file (Task 18g).
export function wantsVision(submission: Submission): boolean {
  if (submission.kind === "bundle") return (submission.files ?? []).some(wantsFileVision);
  return submission.kind === "pdf" && submission.original !== undefined && (submission.unreadPages?.length ?? 0) > 0;
}

// Reads each page not read with the vision model, and gives the submission with the text of each page read. Null when
// the job stopped because the person removed the submission, or the session changed. A bundle reads each of its PDF
// files with the job of a single PDF (Task 18g).
export async function readUnreadPages(input: VisionInput): Promise<VisionResult | null> {
  if (input.submission.kind === "bundle") return readBundlePages(input);
  return readPdfPages(input, SUBMISSION_MAX_CHARACTERS);
}

// True when the sections of the merged text are the sections before the merge, with only the body of the file changed:
// the same names, the files before it at the same place, and the files after it moved by the change of its length.
function sameSections(before: readonly FileSection[], after: readonly FileSection[] | null, changed: FileSection, length: number): boolean {
  if (after === null || after.length !== before.length) return false;
  const delta = length - (changed.end - changed.start);
  return before.every((section, at) => {
    const next = after[at]!;
    const shift = section.number < changed.number ? 0 : delta;
    const start = section.number <= changed.number ? section.start : section.start + delta;
    return next.name === section.name && next.number === section.number && next.start === start && next.end === section.end + shift;
  });
}

// The job of a bundle: the job of a single PDF for each PDF file with a page not read, in the order of the files. The
// character limit of a file is the limit of the submission less the text of the other files.
async function readBundlePages(input: VisionInput): Promise<VisionResult | null> {
  const { submission, signal } = input;
  const files = [...(submission.files ?? [])];
  const jobs = files.map((file, index) => ({ file, index })).filter(({ file }) => wantsFileVision(file));
  const reads: PageRead[] = jobs.flatMap(({ file }) =>
    (file.unreadPages ?? []).map((page): PageRead => ({ file: file.name, page: page.page, detail: page.detail, status: "waiting", failure: null })),
  );
  const live = () => input.current() && !signal.aborted;
  if (!live()) return null;
  const report = () => {
    if (live()) input.onProgress(reads.map((read) => ({ ...read })));
  };
  report();
  // The session ends once, though the calls of more than one file get a 401.
  let ended = false;
  const onSessionEnded = () => {
    if (ended) return;
    ended = true;
    input.onSessionEnded?.();
  };

  let text = submission.text;
  const visionPages: VisionPage[] = [...(submission.visionPages ?? [])];
  let first = 0;
  for (const { file, index } of jobs) {
    const at = first;
    const count = file.unreadPages?.length ?? 0;
    first += count;
    const put = (fileReads: readonly PageRead[]) => fileReads.forEach((read, offset) => (reads[at + offset] = { ...read, file: file.name }));
    const sections = fileSections(text);
    const section = sections?.find((entry) => entry.number === file.number);
    if (section === undefined) {
      // Not expected: bundleText checked the sections. The pages stay not read, never dropped.
      for (let offset = 0; offset < count; offset += 1) reads[at + offset] = { ...reads[at + offset]!, status: "not-read", failure: "failed" };
      report();
      continue;
    }
    const body = text.slice(section.start, section.end);
    const bodyCharacters = characterCount(body);
    const result = await readPdfPages(
      {
        ...input,
        submission: { name: file.name, kind: "pdf", text: body, characters: bodyCharacters, original: file.original, unreadPages: file.unreadPages },
        onProgress: (fileReads) => {
          put(fileReads);
          report();
        },
        onSessionEnded,
      },
      SUBMISSION_MAX_CHARACTERS - (characterCount(text) - bodyCharacters),
    );
    if (result === null) return null;
    put(result.reads);
    const merged = `${text.slice(0, section.start)}${result.submission.text}${text.slice(section.end)}`;
    if (!sameSections(sections!, fileSections(merged), section, result.submission.text.length)) {
      // A line of the vision text reads as a file header, so code could not keep the files apart. The text of the file
      // stays as it was, and each page that the vision model read stays not read.
      for (let offset = 0; offset < count; offset += 1) {
        const read = reads[at + offset]!;
        if (read.status === "read" || read.status === "unchecked") {
          const { unchecked: _unchecked, ...rest } = read;
          reads[at + offset] = { ...rest, status: "not-read", failure: "file-header" };
        }
      }
      report();
      continue;
    }
    text = merged;
    const pages = (result.submission.visionPages ?? []).map((page) => ({ ...page, start: page.start + section.start, end: page.end + section.start, file: file.name }));
    visionPages.push(...pages);
    const { unreadPages: _unread, visionPages: _vision, ...rest } = file;
    const left = result.submission.unreadPages ?? [];
    files[index] = {
      ...rest,
      characters: characterCount(result.submission.text),
      ...(left.length === 0 ? {} : { unreadPages: left }),
      ...(pages.length === 0 ? {} : { visionPages: pages }),
    };
  }
  if (!live()) return null;
  report();
  const next: Submission = { ...submission, text, characters: characterCount(text), files, ...(visionPages.length === 0 ? {} : { visionPages }) };
  return { submission: next, reads: reads.map((read) => ({ ...read })) };
}

// The job of one PDF. maxCharacters is the character limit of its text.
async function readPdfPages(input: VisionInput, maxCharacters: number): Promise<VisionResult | null> {
  const { send, submission, signal, skip } = input;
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

  // One signal for each page call. A step that ignores its signal must not hold the job, so each wait also ends with the skip.
  const calls = new AbortController();
  const stop = () => calls.abort();
  const skipped = new Promise<typeof SKIPPED>((resolve) => {
    if (skip?.aborted) resolve(SKIPPED);
    skip?.addEventListener("abort", () => resolve(SKIPPED), { once: true });
  });
  const orSkip = <T,>(step: Promise<T>) => Promise.race([skipped, step]);
  if (skip?.aborted) stop();
  for (const one of [signal, skip]) one?.addEventListener("abort", stop, { once: true });

  const done: VisionRead[] = [];
  // The session ends once, though more than one page call gets a 401.
  let ended = false;
  const original = submission.original;
  const opening = original === undefined || skip?.aborted ? Promise.resolve(null) : input.open(original).catch(() => null);
  const opened = await orSkip(opening);
  const images = opened === SKIPPED ? null : opened;
  if (opened === SKIPPED) void opening.then((late) => late?.close()).catch(() => undefined);
  if (!live()) {
    if (images !== null) await orSkip(images.close());
    return null;
  }
  try {
    await inPool(
      unread.map((page, index) => ({ page, index })),
      VISION_PARALLEL_LIMIT,
      async ({ page, index }: { page: UnreadPage; index: number }) => {
        if (!live()) return;
        const leaveOut = () => set(index, { status: "not-read", failure: "skipped" });
        if (skip?.aborted) return leaveOut();
        set(index, { status: "reading" });
        const rendered = images === null ? null : await orSkip(images.read(page.page));
        if (rendered === SKIPPED) return leaveOut();
        if (rendered === null) return set(index, { status: "not-read", failure: "render" });
        if (rendered.image.length > PAGE_IMAGE_MAX_CHARS) return set(index, { status: "not-read", failure: "image-too-large" });
        // The body holds the words only. The states stay in the browser, so that the model cannot copy them.
        const reply = await orSkip(sendAct(send, { task: "read-page", image: rendered.image, options: rendered.options.map((option) => option.word), ...(input.document === undefined ? {} : { document: input.document }) }, calls.signal));
        if (!live()) return;
        if (reply === SKIPPED) return leaveOut();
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
    // A worker that hangs never ends its close, so a skip does not wait for it. The race also handles a late failure.
    if (images !== null) await orSkip(images.close());
  }
  if (!live()) return null;

  const merged = mergeVisionPages(submission.text, done, maxCharacters);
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
