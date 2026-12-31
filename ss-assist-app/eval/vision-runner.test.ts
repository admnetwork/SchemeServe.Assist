import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeAi, choicesReply, platformError, withUsage, type FakeAiStep } from "../test/fake-ai";
import type { PdfJsLib } from "../src/jobs/submission/pdf-text";
import { VISION_MODEL } from "../src/worker/prompts/read-page";
import { parseVisionArgs, runVision, VISION_LINES_FILE, VISION_SUMMARY_FILE, type VisionDeps, type VisionLine, type VisionSummary } from "./vision-runner";
import { ACT_SILENCE_LIMIT_MS, ACT_STREAM_TYPE, ACT_WORKING_LINE, actResultLine } from "../src/domain/act-stream";
import worker from "./worker";
import { base64Of, bytesOfDataUri } from "../test/data-uri";
import pdfUri from "./e3/vision/vision-form.pdf?inline";

// Slice 5 Task 18c, review R2 of 2026-11-28: the vision runner reads a PDF with the browser layout code, sends each page
// not read to the eval Worker with its JPEG, runs the reply check of the browser, and writes one line for each page and
// a summary. The tests run offline: the eval Worker runs with the fake AI binding. The PDF is the synthetic vision page.

const legacy = () => import("pdfjs-dist/legacy/build/pdf.mjs") as Promise<PdfJsLib>;
const PDF_PATH = "/pdfs/vision-form.pdf";
const IMAGES = "/images";
const PDF = bytesOfDataUri(pdfUri);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]);
const GOOD = [
  "Section C: Risk features of the premises",
  "C1. Security features fitted",
  "[x] Window locks [ ] Intruder alarm [x] Smoke detectors [ ] None",
  "C2. Materials stored on the premises",
  "[ ] Paint [ ] Gas cylinders [x] None",
  "C3. Has any insurer declined or cancelled cover for this risk?",
  "[ ] Yes [x] No",
];

function setup(steps: FakeAiStep[], files: Record<string, Uint8Array> = { [PDF_PATH]: PDF, [`${IMAGES}/page-1.jpg`]: JPEG }) {
  const ai = new FakeAi(steps);
  const env = { AI: ai, AI_MODEL: "@cf/zai-org/glm-5.3" };
  const written = new Map<string, string>();
  const sent: Record<string, unknown>[] = [];
  const deps: VisionDeps = {
    fetch: async (url, init) => {
      sent.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return worker.fetch(new Request(url, init), env);
    },
    loadPdf: legacy,
    readBytes: (path) => files[path],
    list: (dir) => Object.keys(files).filter((path) => path.startsWith(`${dir}/`)).map((path) => path.slice(dir.length + 1)),
    write: (path, text) => void written.set(path, text),
    append: (path, text) => void written.set(path, (written.get(path) ?? "") + text),
    progress: () => {},
  };
  return { ai, deps, written, sent };
}

function lines(written: Map<string, string>): VisionLine[] {
  return (written.get(`/out/${VISION_LINES_FILE}`) ?? "")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as VisionLine);
}

const ARGS = parseVisionArgs(["--pdf", PDF_PATH, "--images", IMAGES]);

describe("parseVisionArgs", () => {
  it("takes the PDF, the image folder, the eval Worker on localhost, and the output folder", () => {
    expect(ARGS).toEqual({ pdf: PDF_PATH, images: IMAGES, baseUrl: "http://localhost:8790" });
    expect(parseVisionArgs(["--pdf", "a.pdf", "--images", "i", "--base", "http://127.0.0.1:9000/", "--out", "o"])).toEqual({ pdf: "a.pdf", images: "i", baseUrl: "http://127.0.0.1:9000", outDir: "o" });
  });

  it.each([
    [["--images", "i"]],
    [["--pdf", "a.pdf"]],
    [["--pdf", "a.pdf", "--images", "i", "--base", "https://api.example.com"]],
    [["--pdf", "a.pdf", "--images", "i", "--effort", "high"]],
  ])("refuses %j", (argv) => {
    expect(() => parseVisionArgs(argv)).toThrow();
  });
});

describe("runVision", () => {
  afterEach(() => void vi.useRealTimers());

  it("sends each page not read with its JPEG and its option words, checks the reply, and writes a line and a summary", async () => {
    const { deps, written, sent, ai } = setup([{ reply: withUsage(choicesReply(JSON.stringify({ lines: GOOD })), 2900, 120) }]);
    const summary = await runVision(ARGS, "/out", deps);
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0]!.model).toBe(VISION_MODEL);
    expect(sent).toEqual([
      {
        caseId: "vision~page-1",
        image: `data:image/jpeg;base64,${base64Of(JPEG)}`,
        options: ["Window", "Intruder", "Smoke", "None", "Paint", "Gas", "None", "Yes", "No"],
      },
    ]);
    const [line] = lines(written);
    expect(line).toMatchObject({
      caseId: "vision~page-1",
      page: 1,
      reason: "box-own-line",
      options: 9,
      complete: true,
      status: "read",
      model: VISION_MODEL,
      promptTokens: 2900,
      completionTokens: 120,
      lines: GOOD,
    });
    expect(typeof line!.durationMs).toBe("number");
    expect(summary).toMatchObject({ pages: 1, notReadByLayout: 1, read: 1, unchecked: 0, notRead: 0, errors: {}, promptTokens: 2900, completionTokens: 120 });
    expect(JSON.parse(written.get(`/out/${VISION_SUMMARY_FILE}`) ?? "{}")).toEqual(summary);
  });

  it("records a flipped tick as not read, with the counts of the check", async () => {
    const flipped = GOOD.map((text) => (text === "[ ] Yes [x] No" ? "[x] Yes [ ] No" : text));
    const { deps, written } = setup([{ reply: choicesReply(JSON.stringify({ lines: flipped })) }]);
    const summary: VisionSummary = await runVision(ARGS, "/out", deps);
    expect(lines(written)[0]).toMatchObject({ status: "not-read", missing: 0, wrong: 2 });
    expect(summary.notRead).toBe(1);
  });

  it("records a model error, and a reply that does not parse", async () => {
    const error = setup([{ error: platformError(429) }]);
    await runVision(ARGS, "/out", error.deps);
    expect(lines(error.written)[0]).toMatchObject({ status: "error", error: "rate-limited" });
    const unparsed = setup([{ reply: choicesReply(JSON.stringify({ text: "x" })) }]);
    await runVision(ARGS, "/out", unparsed.deps);
    expect(lines(unparsed.written)[0]).toMatchObject({ status: "error", error: "unreadable" });
  });

  it("records a page with no JPEG, and calls no model for it", async () => {
    const { deps, written, ai } = setup([], { [PDF_PATH]: PDF });
    const summary = await runVision(ARGS, "/out", deps);
    expect(ai.calls).toEqual([]);
    expect(lines(written)[0]).toMatchObject({ page: 1, status: "error", error: "no-image" });
    expect(summary.errors).toEqual({ "no-image": 1 });
  });

  it("takes the JPEG of a page with a zero-padded number, as pdftoppm names it for a file of 10 pages or more", async () => {
    const { deps, written } = setup([{ reply: choicesReply(JSON.stringify({ lines: GOOD })) }], { [PDF_PATH]: PDF, [`${IMAGES}/page-01.jpg`]: JPEG });
    await runVision(ARGS, "/out", deps);
    expect(lines(written)[0]).toMatchObject({ status: "read" });
  });

  it("stops with a fixed text when the PDF cannot be read", async () => {
    const { deps } = setup([], {});
    await expect(runVision(ARGS, "/out", deps)).rejects.toThrow("Assist could not read the PDF file.");
  });

  // Nic, 2026-12-24: no page call has a time limit, as in the browser. Only a connection with no byte stops (slice 11 Task 39).
  it("waits for a slow page that still gives lines", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const { deps, written } = setup([]);
    const encoder = new TextEncoder();
    deps.fetch = async (_url, init) =>
      new Response(
        new ReadableStream({
          async start(controller) {
            for (let line = 0; line < 40; line += 1) {
              controller.enqueue(encoder.encode(ACT_WORKING_LINE));
              await vi.advanceTimersByTimeAsync(15_000);
              if (init.signal?.aborted) return controller.error(init.signal.reason);
            }
            controller.enqueue(encoder.encode(actResultLine({ status: 200, body: { model: VISION_MODEL, value: { lines: GOOD } } })));
            controller.close();
          },
        }),
        { headers: { "content-type": ACT_STREAM_TYPE } },
      );
    await runVision(ARGS, "/out", deps);
    expect(lines(written)[0]).toMatchObject({ status: "read" });
  });

  it("marks a page with no byte as no-answer, and a call that breaks as failed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const silent = setup([]);
    silent.deps.fetch = () => {
      void vi.advanceTimersByTimeAsync(ACT_SILENCE_LIMIT_MS + 1_000);
      return new Promise(() => undefined);
    };
    expect((await runVision(ARGS, "/out", silent.deps)).errors).toEqual({ "no-answer": 1 });
    const broken = setup([]);
    broken.deps.fetch = async () => {
      throw new Error("lost");
    };
    expect((await runVision(ARGS, "/out", broken.deps)).errors).toEqual({ failed: 1 });
    expect(lines(broken.written)[0]).toMatchObject({ status: "error", error: "failed" });
  });

  it("gives the cost, and the time that a person waits with 2 pages at one time", async () => {
    const { deps } = setup([{ reply: choicesReply(JSON.stringify({ lines: GOOD })) }]);
    const summary = await runVision(ARGS, "/out", deps);
    expect(summary.measures).toMatchObject({ calls: 1, estimatedWaitSeconds: expect.any(Number) });
  });
});
