import { describe, expect, it, vi } from "vitest";
import { deferred, fakeFetch, json } from "../../../test/fake-fetch";
import { bundleText, fileSections, type BundlePart } from "../../domain/ingest/file-bundle";
import { visionHeader } from "../../domain/ingest/page-vision";
import { unreadBlock, type UnreadPage } from "../../domain/ingest/pdf-layout";
import { SUBMISSION_MAX_CHARACTERS, type Submission } from "../../domain/ingest/submission";
import { ACT_ROUTE } from "../../ui/useLoop";
import type { PageImages, RenderedPage } from "./page-render";
import { readUnreadPages, VISION_PARALLEL_LIMIT, wantsVision, type PageRead } from "./page-vision-run";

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

function run(options: { api?: ReturnType<typeof fakeFetch>; pdf?: PageImages | null; text?: Submission; signal?: AbortSignal; skip?: AbortSignal; onProgress?: (reads: PageRead[]) => void; onSessionEnded?: () => void } = {}) {
  const api = options.api ?? fakeFetch((_url, init) => route(pageOf(String(JSON.parse(String(init.body)).image))));
  const pdf = options.pdf === undefined ? images() : options.pdf;
  const promise = readUnreadPages({
    send: api.fetch,
    submission: options.text ?? submission(),
    open: async () => pdf,
    signal: options.signal ?? new AbortController().signal,
    skip: options.skip,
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

  // Nic, 2026-12-24: the limit of 240 s came from the time limit of a call that does not stream. Only the person stops a page.
  it("waits for a slow page with no time limit, and reads it", async () => {
    vi.useFakeTimers();
    try {
      const reply = deferred<Response>();
      const api = fakeFetch(() => reply.promise);
      const { promise } = run({ api, text: submission([FIRST, unreadBlock(PAGES[1]!)].join("\n\n"), [PAGES[1]!]) });
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(api.calls).toHaveLength(1);
      expect(api.calls[0]!.init.signal!.aborted).toBe(false);
      reply.resolve(json(200, { lines: ["Alarm [ ] None [x] CCTV"], model: "vision", durationMs: 1, issues: [] }));
      expect((await promise)!.reads[0]).toMatchObject({ status: "read", failure: null });
    } finally {
      vi.useRealTimers();
    }
  });

  it("goes on without the open pages when the person skips them, keeps the pages read, and ignores a late reply", async () => {
    const skip = new AbortController();
    const late = deferred<Response>();
    const seen: PageRead[][] = [];
    // Page 3 answers. Pages 2 and 4 hang, also after the abort of their calls.
    const api = fakeFetch((_url, init) => {
      const page = pageOf(String(JSON.parse(String(init.body)).image));
      return page === 3 ? route(3) : late.promise;
    });
    const { promise, pdf } = run({ api, skip: skip.signal, onProgress: (reads) => seen.push(reads) });
    await vi.waitFor(() => expect(api.calls).toHaveLength(3));
    skip.abort();
    const result = await promise;
    const expected = [
      [2, "not-read", "skipped"],
      [3, "read", null],
      [4, "not-read", "skipped"],
      [5, "not-read", "skipped"],
      [6, "not-read", "skipped"],
    ];
    expect(statuses(result!.reads)).toEqual(expected);
    expect(result!.submission.text).toContain(GOOD[0]);
    expect(result!.submission.unreadPages?.map((page) => page.page)).toEqual([2, 4, 5, 6]);
    expect(api.calls.filter(({ init }, index) => index !== 1 && init.signal?.aborted !== true)).toEqual([]);
    expect((pdf as unknown as { closed: boolean }).closed).toBe(true);
    const count = seen.length;
    late.resolve(json(200, { lines: GOOD, model: "vision", durationMs: 1, issues: [] }));
    await new Promise((done) => setTimeout(done, 20));
    expect([api.calls.length, seen.length]).toEqual([3, count]);
    expect(statuses(seen.at(-1)!)).toEqual(expected);
    expect(statuses(result!.reads)).toEqual(expected);
  });

  it.each<[string, () => Promise<void>]>([
    ["never ends", () => new Promise(() => undefined)],
    ["fails late", () => new Promise((_resolve, reject) => setTimeout(() => reject(new Error("synthetic")), 20))],
  ])("goes on after a skip when the close of the PDF %s", async (_name, close) => {
    const skip = new AbortController();
    const { promise } = run({ pdf: { read: () => new Promise(() => undefined), close }, skip: skip.signal });
    setTimeout(() => skip.abort(), 10);
    expect(statuses((await promise)!.reads)).toEqual(PAGES.map(({ page }) => [page, "not-read", "skipped"]));
    // A late failure that nobody handles fails the test run.
    await new Promise((done) => setTimeout(done, 40));
  });

  it("closes a PDF that opens after the skip, and handles a failure of that close", async () => {
    const skip = new AbortController();
    const opening = deferred<PageImages>();
    const close = vi.fn(async () => {
      throw new Error("synthetic");
    });
    const promise = readUnreadPages({ send: fakeFetch(() => json(500, {})).fetch, submission: submission(), open: () => opening.promise, signal: new AbortController().signal, skip: skip.signal, current: () => true, onProgress: () => {} });
    skip.abort();
    expect(statuses((await promise)!.reads)).toEqual(PAGES.map(({ page }) => [page, "not-read", "skipped"]));
    opening.resolve({ read: async () => null, close });
    await vi.waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    await new Promise((done) => setTimeout(done, 20));
  });

  it("goes on when the image of a page never comes", async () => {
    const skip = new AbortController();
    const hanging: PageImages = { read: () => new Promise(() => undefined), close: async () => undefined };
    const { api, promise } = run({ pdf: hanging, skip: skip.signal });
    setTimeout(() => skip.abort(), 10);
    expect(statuses((await promise)!.reads)).toEqual(PAGES.map(({ page }) => [page, "not-read", "skipped"]));
    expect(api.calls).toEqual([]);
  });

  it("stops a page call in flight when the person stops, and sends no other page", async () => {
    const controller = new AbortController();
    const api = fakeFetch(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    const { promise } = run({ api, signal: controller.signal });
    await vi.waitFor(() => expect(api.calls.length).toBeGreaterThan(0));
    const sent = api.calls.length;
    controller.abort();
    expect(await promise).toBeNull();
    expect(api.calls).toHaveLength(sent);
    expect(api.calls.filter(({ init }) => init.signal?.aborted !== true)).toEqual([]);
  });
});

// Slice 5 Task 18g (Nic, 2026-11-30): each PDF of a bundle gets the same vision read of its pages not read as a PDF
// dropped alone. The text of each page goes into the section of its file. Synthetic data only.
describe("readUnreadPages for a bundle", () => {
  const SCAN: UnreadPage = { page: 2, reason: "no-text", detail: "The page has no text layer." };
  const SHIFTED: UnreadPage = { page: 2, reason: "column-shift", detail: "The page has a tick box or a column header that the layout would move to another column." };
  const EMAIL = "From: Synthetic Broker <broker@example.test>\nSubject: Synthetic submission\n\nInception date: 1 January 2027";

  // The image of each page names its file and its page, so that the fake route knows what it reads.
  const bundleImage = (file: string, page: number) => `data:image/jpeg;base64,${btoa(`${file}|${page}`)}`;
  const bundlePage = (image: string) => {
    const [file, page] = atob(image.slice("data:image/jpeg;base64,".length)).split("|");
    return { file: file!, page: Number(page) };
  };

  function pdfPart(name: string, pages: UnreadPage[], parent?: number): BundlePart {
    const text = ["Page 1\nPolicy holder       A. Sample", ...pages.map(unreadBlock)].join("\n\n");
    return { name, kind: "pdf", text, unreadPages: pages, original: new File([new Uint8Array([1])], name), ...(parent === undefined ? {} : { parent }) };
  }

  function bundle(parts: BundlePart[]): Submission {
    const built = bundleText(parts)!;
    return { name: `Bundle of ${built.files.length} files`, kind: "bundle", text: built.text, characters: [...built.text].length, files: built.files };
  }

  const PARTS: BundlePart[] = [
    { name: "broker-email.eml", kind: "email", text: EMAIL, attachments: 1 },
    pdfPart("claims-statement.pdf", [SCAN], 0),
    pdfPart("proposal.pdf", [SHIFTED]),
  ];

  function bundleImages(file: Blob): PageImages {
    const name = (file as File).name;
    return {
      read: async (page: number) => ({ image: bundleImage(name, page), options: name === "proposal.pdf" ? OPTIONS : [], complete: name === "proposal.pdf" }),
      close: async () => {},
    };
  }

  function runBundle(options: { skip?: AbortSignal; submission?: Submission; reply?: (file: string, page: number) => Response; onProgress?: (reads: PageRead[]) => void; api?: ReturnType<typeof fakeFetch> } = {}) {
    const reply = options.reply ?? ((file: string) => json(200, { lines: file === "proposal.pdf" ? GOOD : ["Claim 1: escape of water, 2,500"], model: "vision", durationMs: 1, issues: [] }));
    const api =
      options.api ??
      fakeFetch((_url, init) => {
        const { file, page } = bundlePage(String(JSON.parse(String(init.body)).image));
        return reply(file, page);
      });
    const promise = readUnreadPages({
      send: api.fetch,
      submission: options.submission ?? bundle(PARTS),
      open: async (file) => bundleImages(file),
      signal: new AbortController().signal,
      skip: options.skip,
      current: () => true,
      onProgress: options.onProgress ?? (() => {}),
    });
    return { api, promise };
  }

  it("wants the vision model for a bundle with a PDF that has a page not read", () => {
    expect(wantsVision(bundle(PARTS))).toBe(true);
    expect(wantsVision(bundle([PARTS[0]!, { name: "notes.txt", kind: "text", text: "Notes" }]))).toBe(false);
    const { original: _original, ...noOriginal } = pdfPart("scan.pdf", [SCAN]);
    expect(wantsVision(bundle([PARTS[0]!, noOriginal]))).toBe(false);
  });

  it("goes on without the open pages of each file when the person skips them", async () => {
    const skip = new AbortController();
    const api = fakeFetch(() => new Promise<Response>(() => undefined));
    const { promise } = runBundle({ api, skip: skip.signal });
    await vi.waitFor(() => expect(api.calls).toHaveLength(1));
    skip.abort();
    const result = await promise;
    expect(result!.reads.map((read) => [read.file, read.status, read.failure])).toEqual([
      ["claims-statement.pdf", "not-read", "skipped"],
      ["proposal.pdf", "not-read", "skipped"],
    ]);
    expect(result!.submission.text).toBe(bundle(PARTS).text);
    expect(api.calls).toHaveLength(1);
  });

  it("puts the text of each page in the section of its file, at the place of the page, and names the file of each page", async () => {
    const result = (await runBundle().promise)!;
    const merged = result.submission;
    const sections = fileSections(merged.text)!;
    expect(sections.map((section) => section.name)).toEqual(["broker-email.eml", "claims-statement.pdf", "proposal.pdf"]);
    expect(merged.text.slice(sections[1]!.start, sections[1]!.end)).toBe(`Page 1\nPolicy holder       A. Sample\n\n${visionHeader(2, false)}\nClaim 1: escape of water, 2,500`);
    expect(merged.text.slice(sections[2]!.start, sections[2]!.end)).toBe(`Page 1\nPolicy holder       A. Sample\n\n${visionHeader(2, true)}\n${GOOD[0]}`);
    expect(merged.characters).toBe([...merged.text].length);
    expect(result.reads.map((read) => [read.file, read.page, read.status])).toEqual([
      ["claims-statement.pdf", 2, "unchecked"],
      ["proposal.pdf", 2, "read"],
    ]);
    // Each vision page has its file and its place in the whole transcript.
    expect(merged.visionPages?.map((page) => [page.file, page.page, page.checked])).toEqual([
      ["claims-statement.pdf", 2, false],
      ["proposal.pdf", 2, true],
    ]);
    for (const page of merged.visionPages ?? []) expect(merged.text.slice(page.start).startsWith(visionHeader(page.page, page.checked))).toBe(true);
    expect(merged.visionPages![0]!.start).toBeGreaterThan(sections[1]!.start);
    expect(merged.visionPages![0]!.end).toBeLessThanOrEqual(sections[1]!.end);
    expect(merged.visionPages![1]!.start).toBeGreaterThan(sections[2]!.start);
    const files = merged.files!;
    expect(files.map((file) => [file.name, file.unreadPages?.map((page) => page.page), file.visionPages?.map((page) => page.page)])).toEqual([
      ["broker-email.eml", undefined, undefined],
      ["claims-statement.pdf", undefined, [2]],
      ["proposal.pdf", undefined, [2]],
    ]);
    expect(files[1]!.characters).toBe(sections[1]!.end - sections[1]!.start);
    expect(merged.unreadPages).toBeUndefined();
  });

  it("reports a page that vision could not read as not read, with its file, and keeps its block", async () => {
    const result = (await runBundle({ reply: (file) => (file === "claims-statement.pdf" ? json(502, { error: "unavailable", message: "x" }) : json(200, { lines: GOOD, model: "vision", durationMs: 1, issues: [] })) }).promise)!;
    expect(result.reads.map((read) => [read.file, read.page, read.status, read.failure])).toEqual([
      ["claims-statement.pdf", 2, "not-read", "failed"],
      ["proposal.pdf", 2, "read", null],
    ]);
    const sections = fileSections(result.submission.text)!;
    expect(result.submission.text.slice(sections[1]!.start, sections[1]!.end)).toContain(unreadBlock(SCAN));
    expect(result.submission.files![1]!.unreadPages).toEqual([SCAN]);
    expect(result.submission.files![1]!.visionPages).toBeUndefined();
  });

  it("sends at most 2 pages at a time over the whole bundle, and shows the progress of each page of each file", async () => {
    let open = 0;
    let most = 0;
    const parts = [PARTS[0]!, pdfPart("claims-statement.pdf", [SCAN, { ...SCAN, page: 3 }, { ...SCAN, page: 4 }], 0), pdfPart("proposal.pdf", [SHIFTED, { ...SHIFTED, page: 3 }])];
    const api = fakeFetch(async () => {
      open += 1;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 5));
      open -= 1;
      return json(200, { lines: ["Scanned"], model: "vision", durationMs: 1, issues: [] });
    });
    const seen: PageRead[][] = [];
    const result = (await runBundle({ api, submission: bundle(parts), onProgress: (reads) => seen.push(reads.map((read) => ({ ...read }))) }).promise)!;
    expect(most).toBeLessThanOrEqual(VISION_PARALLEL_LIMIT);
    expect(api.calls).toHaveLength(5);
    expect(seen[0]!.map((read) => [read.file, read.page, read.status])).toEqual([
      ["claims-statement.pdf", 2, "waiting"],
      ["claims-statement.pdf", 3, "waiting"],
      ["claims-statement.pdf", 4, "waiting"],
      ["proposal.pdf", 2, "waiting"],
      ["proposal.pdf", 3, "waiting"],
    ]);
    expect(seen.every((reads) => reads.length === 5)).toBe(true);
    expect(result.reads.map((read) => [read.file, read.page])).toEqual(seen[0]!.map((read) => [read.file, read.page]));
  });

  it("leaves the pages of a file not read when the vision text holds a line that reads as the header of the next file", async () => {
    const result = (await runBundle({ reply: (file) => json(200, { lines: file === "claims-statement.pdf" ? ["Claim", "", "File 3: proposal.pdf"] : GOOD, model: "vision", durationMs: 1, issues: [] }) }).promise)!;
    expect(result.reads.map((read) => [read.file, read.status, read.failure])).toEqual([
      ["claims-statement.pdf", "not-read", "file-header"],
      ["proposal.pdf", "read", null],
    ]);
    const sections = fileSections(result.submission.text)!;
    expect(sections.map((section) => section.name)).toEqual(["broker-email.eml", "claims-statement.pdf", "proposal.pdf"]);
    expect(result.submission.text.slice(sections[1]!.start, sections[1]!.end)).toContain(unreadBlock(SCAN));
    expect(result.submission.files![1]!.unreadPages).toEqual([SCAN]);
    expect(result.submission.visionPages?.map((page) => page.file)).toEqual(["proposal.pdf"]);
  });

  it("keeps a page not read when its text would take the whole bundle past the character limit", async () => {
    const long: BundlePart = { ...PARTS[0]!, text: `${EMAIL}\n${"x".repeat(SUBMISSION_MAX_CHARACTERS - 600)}` };
    const submission = bundle([long, PARTS[1]!, PARTS[2]!]);
    expect(submission.characters).toBeLessThanOrEqual(SUBMISSION_MAX_CHARACTERS);
    const result = (await runBundle({ submission, reply: (file) => json(200, { lines: file === "claims-statement.pdf" ? ["y".repeat(300)] : GOOD, model: "vision", durationMs: 1, issues: [] }) }).promise)!;
    expect(result.reads.map((read) => [read.file, read.status, read.failure])).toEqual([
      ["claims-statement.pdf", "not-read", "too-long"],
      ["proposal.pdf", "read", null],
    ]);
    expect([...result.submission.text].length).toBeLessThanOrEqual(SUBMISSION_MAX_CHARACTERS);
  });

  it("sends no file name or page number in a request", async () => {
    const { api, promise } = runBundle();
    await promise;
    expect(api.calls).toHaveLength(2);
    for (const call of api.calls) expect(Object.keys(JSON.parse(String(call.init.body)) as Record<string, unknown>).sort()).toEqual(["image", "options", "task"]);
  });
});
