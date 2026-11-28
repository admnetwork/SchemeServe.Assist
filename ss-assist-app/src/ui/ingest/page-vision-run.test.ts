import { describe, expect, it, vi } from "vitest";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { visionHeader } from "../../domain/ingest/page-vision";
import { unreadBlock, type UnreadPage } from "../../domain/ingest/pdf-layout";
import { SUBMISSION_MAX_CHARACTERS, type Submission } from "../../domain/ingest/submission";
import { ACT_ROUTE } from "../useLoop";
import type { PageImages, RenderedPage } from "./page-render";
import { readUnreadPages, VISION_CALL_LIMIT_MS, VISION_PARALLEL_LIMIT, type PageRead } from "./page-vision-run";

// Slice 5 Task 18c (Nic's decisions of 2026-11-28): the browser sends an image of each page not read to the read-page
// task, at most 2 at a time, one request for each page. Code checks each reply against the option words of the page.
// The text of each page read goes into the submission at the place of the page. Synthetic data only.

const PAGES: UnreadPage[] = [
  { page: 2, reason: "no-text", detail: "The page has no text layer." },
  { page: 3, reason: "column-shift", detail: "The page has a tick box or a column header that the layout would move to another column." },
  { page: 4, reason: "box-own-line", detail: "The page has a tick box on a line with no text." },
  { page: 5, reason: "unknown-glyph", detail: "The page has a box glyph that Assist does not know: U+F071 in Wingdings-Regular." },
  { page: 6, reason: "box-between-lines", detail: "The page has a tick box between two lines of text." },
];
const FIRST = "Page 1\nName       A. Sample";
const TEXT = [FIRST, ...PAGES.map(unreadBlock)].join("\n\n");

function submission(text = TEXT, pages = PAGES): Submission {
  return { name: "broker.pdf", kind: "pdf", text, characters: [...text].length, original: new File([new Uint8Array([1])], "broker.pdf"), unreadPages: pages };
}

// The image of each page names the page, so that the fake route knows which page it reads.
const imageOf = (page: number) => `data:image/jpeg;base64,${btoa(`page-${page}`)}`;
const pageOf = (image: string) => Number(atob(image.slice("data:image/jpeg;base64,".length)).slice("page-".length));
// The option words of each page with a text layer, with the state of each box. complete: each box has a word and a state.
const OPTIONS = [
  { word: "None", state: "empty" as const },
  { word: "CCTV", state: "ticked" as const },
];
const WORDS = OPTIONS.map((option) => option.word);

function images(
  read: (page: number) => RenderedPage | null = (page) => ({ image: imageOf(page), options: page === 2 ? [] : OPTIONS, complete: page !== 2 }),
): PageImages & { closed: boolean } {
  const state = {
    closed: false,
    read: async (page: number) => read(page),
    close: async () => {
      state.closed = true;
    },
  };
  return state;
}

const GOOD = ["Alarm [ ] None [x] CCTV"];

// The reply of each page: 2 scanned text, 3 good, 4 misses None, 5 does not parse, 6 a model error.
function route(page: number): Response {
  switch (page) {
    case 2:
      return json(200, { lines: ["Scanned line", "[x] Yes [ ] No"], model: "vision", durationMs: 40000, issues: [] });
    case 3:
      return json(200, { lines: GOOD, model: "vision", durationMs: 40000, issues: [] });
    case 4:
      return json(200, { lines: ["Alarm [x] CCTV"], model: "vision", durationMs: 40000, issues: [] });
    case 5:
      return json(200, { lines: null, model: "vision", durationMs: 40000, issues: [{ id: "act:unreadable-page", title: "x", reason: "y", blocking: true }] });
    default:
      return json(502, { error: "unavailable", message: "x" });
  }
}

function run(options: { api?: ReturnType<typeof fakeFetch>; pdf?: PageImages | null; text?: Submission; signal?: AbortSignal; onProgress?: (reads: PageRead[]) => void; onSessionEnded?: () => void } = {}) {
  const api = options.api ?? fakeFetch((_url, init) => route(pageOf(String(JSON.parse(String(init.body)).image))));
  const pdf = options.pdf === undefined ? images() : options.pdf;
  const promise = readUnreadPages({
    send: api.fetch,
    submission: options.text ?? submission(),
    open: async () => pdf,
    signal: options.signal ?? new AbortController().signal,
    current: () => true,
    onProgress: options.onProgress ?? (() => {}),
    onSessionEnded: options.onSessionEnded,
  });
  return { api, pdf, promise };
}

function statuses(reads: readonly PageRead[]) {
  return reads.map((read) => [read.page, read.status, read.failure]);
}

describe("readUnreadPages", () => {
  it("reads a page, marks a page with no text layer unchecked, and leaves a page not read for a missing option, a reply that does not parse, and a model error", async () => {
    const { promise, pdf } = run();
    const result = await promise;
    expect(result).not.toBeNull();
    expect(statuses(result!.reads)).toEqual([
      [2, "unchecked", null],
      [3, "read", null],
      [4, "not-read", "box-check"],
      [5, "not-read", "unreadable"],
      [6, "not-read", "failed"],
    ]);
    expect(result!.reads[0]!.unchecked).toBe("no-text");
    expect(result!.reads[2]).toMatchObject({ missing: 1, wrong: 0 });
    const merged = result!.submission;
    expect(merged.text).toBe(
      [FIRST, `${visionHeader(2, false)}\nScanned line\n[x] Yes [ ] No`, `${visionHeader(3, true)}\n${GOOD[0]}`, ...PAGES.slice(2).map(unreadBlock)].join("\n\n"),
    );
    expect(merged.characters).toBe([...merged.text].length);
    expect(merged.visionPages?.map(({ page, checked }) => [page, checked])).toEqual([
      [2, false],
      [3, true],
    ]);
    expect(merged.unreadPages?.map((page) => page.page)).toEqual([4, 5, 6]);
    expect(merged.original).toBeDefined();
    expect((pdf as unknown as { closed: boolean }).closed).toBe(true);
  });

  it("sends one request for each page, with the image and the option words only, and no file name or page number", async () => {
    const { api, promise } = run();
    await promise;
    expect(api.calls).toHaveLength(PAGES.length);
    for (const call of api.calls) {
      expect(call.url).toBe(ACT_ROUTE);
      expect(call.init.method).toBe("POST");
      expect(call.init.credentials).toBe("same-origin");
      const body = JSON.parse(String(call.init.body)) as Record<string, unknown>;
      expect(Object.keys(body).sort()).toEqual(["image", "options", "task"]);
      expect(body.task).toBe("read-page");
      expect(String(call.init.body)).not.toContain("broker");
    }
    expect(api.calls.map((call) => pageOf(String(JSON.parse(String(call.init.body)).image)))).toEqual([2, 3, 4, 5, 6]);
    expect(JSON.parse(String(api.calls[0]!.init.body)).options).toEqual([]);
    // The body holds the words only. The states stay in the browser, so the model cannot copy them.
    expect(JSON.parse(String(api.calls[1]!.init.body)).options).toEqual(WORDS);
  });

  it("sends at most 2 pages at a time, and shows the progress of each page", async () => {
    expect(VISION_PARALLEL_LIMIT).toBe(2);
    let open = 0;
    let most = 0;
    const api = fakeFetch(async (_url, init) => {
      open += 1;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 5));
      open -= 1;
      return route(pageOf(String(JSON.parse(String(init.body)).image)));
    });
    const seen: PageRead[][] = [];
    await run({ api, onProgress: (reads) => seen.push(reads.map((read) => ({ ...read }))) }).promise;
    expect(most).toBe(2);
    expect(statuses(seen[0]!)).toEqual(PAGES.map((page) => [page.page, "waiting", null]));
    expect(seen.some((reads) => reads.filter((read) => read.status === "reading").length === 2)).toBe(true);
    expect(seen.every((reads) => reads.filter((read) => read.status === "reading").length <= 2)).toBe(true);
    expect(statuses(seen[seen.length - 1]!)).toEqual([
      [2, "unchecked", null],
      [3, "read", null],
      [4, "not-read", "box-check"],
      [5, "not-read", "unreadable"],
      [6, "not-read", "failed"],
    ]);
  });

  it("leaves a page not read, with no request, when the browser cannot make its image or the image is too large", async () => {
    const pdf = images((page) => (page === 3 ? null : page === 4 ? { image: `data:image/jpeg;base64,${"A".repeat(7 * 1024 * 1024)}`, options: [], complete: false } : { image: imageOf(page), options: page === 2 ? [] : OPTIONS, complete: page !== 2 }));
    const { api, promise } = run({ pdf });
    const result = await promise;
    expect(statuses(result!.reads).slice(1, 3)).toEqual([
      [3, "not-read", "render"],
      [4, "not-read", "image-too-large"],
    ]);
    expect(api.calls).toHaveLength(3);
  });

  it("leaves each page not read, with no request, when pdf.js cannot open the file", async () => {
    const { api, promise } = run({ pdf: null });
    const result = await promise;
    expect(result!.reads.every((read) => read.status === "not-read" && read.failure === "render")).toBe(true);
    expect(result!.submission.text).toBe(TEXT);
    expect(api.calls).toEqual([]);
  });

  it("ends the session once on a 401, though two pages get one", async () => {
    const onSessionEnded = vi.fn();
    const api = fakeFetch(() => json(401, { error: "unauthenticated" }));
    const result = await run({ api, onSessionEnded }).promise;
    expect(onSessionEnded).toHaveBeenCalledTimes(1);
    expect(result!.reads[0]).toMatchObject({ status: "not-read", failure: "session-ended" });
  });

  it("gives rate-limited for a 429", async () => {
    const api = fakeFetch(() => json(429, { error: "rate-limited", message: "x" }));
    const result = await run({ api }).promise;
    expect(result!.reads[0]).toMatchObject({ status: "not-read", failure: "rate-limited" });
  });

  it("keeps a page not read when its text would take the submission past the character limit", async () => {
    const long = `${FIRST}${"x".repeat(SUBMISSION_MAX_CHARACTERS - TEXT.length - 5)}`;
    const text = [long, ...PAGES.map(unreadBlock)].join("\n\n");
    const result = await run({ text: submission(text) }).promise;
    // The text of page 2 is longer than its block. The text of page 3 is shorter, so it fits.
    expect(result!.reads.find((read) => read.page === 2)).toMatchObject({ status: "not-read", failure: "too-long" });
    expect(result!.reads.find((read) => read.page === 3)).toMatchObject({ status: "read" });
    expect([...result!.submission.text].length).toBeLessThanOrEqual(SUBMISSION_MAX_CHARACTERS);
  });

  it("gives null and sends nothing after an abort", async () => {
    const controller = new AbortController();
    controller.abort();
    const { api, promise } = run({ signal: controller.signal });
    expect(await promise).toBeNull();
    expect(api.calls).toEqual([]);
  });

  // Review R1 of 2026-11-28: the reply must give the state of the text layer beside each option word.
  it("leaves a page not read when the reply flips a tick", async () => {
    const api = fakeFetch(() => json(200, { lines: ["Alarm [x] None [ ] CCTV"], model: "vision", durationMs: 1, issues: [] }));
    const result = await run({ api, text: submission([FIRST, unreadBlock(PAGES[1]!)].join("\n\n"), [PAGES[1]!]) }).promise;
    expect(result!.reads[0]).toMatchObject({ status: "not-read", failure: "box-check", missing: 0, wrong: 2 });
  });

  // Nic's decision of 2026-11-28: a page is "read" only when code checked each box. Else it is "unchecked".
  it.each([
    ["partial", { image: imageOf(3), options: [{ word: "None", state: null }], complete: false }, ["Alarm [ ] None"]],
    ["no-option", { image: imageOf(3), options: [], complete: false }, ["Some text"]],
  ] as const)("marks a page with a text layer that code could not check in full as unchecked: %s", async (reason, rendered, lines) => {
    const api = fakeFetch(() => json(200, { lines, model: "vision", durationMs: 1, issues: [] }));
    const result = await run({ api, pdf: images(() => ({ ...rendered, options: [...rendered.options] })), text: submission([FIRST, unreadBlock(PAGES[1]!)].join("\n\n"), [PAGES[1]!]) }).promise;
    expect(result!.reads[0]).toMatchObject({ status: "unchecked", failure: null, unchecked: reason });
    expect(result!.submission.visionPages?.[0]?.checked).toBe(false);
  });

  // Review O3: a page call past 240 s stays not read, with a fixed reason.
  it("stops a page call after 240 s and leaves the page not read", async () => {
    vi.useFakeTimers();
    try {
      expect(VISION_CALL_LIMIT_MS).toBe(240_000);
      const api = fakeFetch(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
          }),
      );
      const { promise } = run({ api, text: submission([FIRST, unreadBlock(PAGES[1]!)].join("\n\n"), [PAGES[1]!]) });
      await vi.advanceTimersByTimeAsync(239_000);
      expect(api.calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(2_000);
      const result = await promise;
      expect(result!.reads[0]).toMatchObject({ status: "not-read", failure: "timed-out" });
    } finally {
      vi.useRealTimers();
    }
  });
});
