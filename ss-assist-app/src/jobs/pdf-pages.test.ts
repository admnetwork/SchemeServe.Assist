import { beforeAll, describe, expect, it, vi } from "vitest";
import { E3_PROPOSAL, e3ProposalPdf, smallFormPdf } from "../../test/pdf-fixture";
import { BOX_PATHS, openPdfPages } from "./pdf-pages";

// The pages of a PDF for the viewer (slice 19 Task 26), with a double of pdf.js.

const canvas = () => ({ width: 0, height: 0 }) as HTMLCanvasElement;

function lib(promise: () => Promise<unknown>) {
  const destroy = vi.fn(async () => {});
  const getDocument = vi.fn((_given: { data: Uint8Array }) => ({ promise: promise(), destroy }));
  return { destroy, getDocument, load: async () => ({ getDocument }) };
}
const page = (render = async () => {}) => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 200 * scale }), render: () => ({ promise: render() }), cleanup: () => {}, getOperatorList: async () => ({ fnArray: [], argsArray: [] }), commonObjs: { has: () => false, get: () => undefined } });

describe("the pages of a PDF", () => {
  it("opens a copy of the bytes, draws a page, and closes the file", async () => {
    const pdf = lib(async () => ({ numPages: 3, getPage: async () => page() }));
    const bytes = new Uint8Array([1, 2]);
    const pages = await openPdfPages(bytes, pdf.load);
    const given = pdf.getDocument.mock.calls[0]![0];
    expect(given).toMatchObject({ data: bytes, isEvalSupported: false, enableXfa: false, disableFontFace: true });
    expect(given.data).not.toBe(bytes);
    expect(pages?.count).toBe(3);
    const target = canvas();
    expect(await pages?.draw(1, target)).toBe(true);
    expect([target.width, target.height]).toEqual([900, 1800]);
    pages?.close();
    expect(pdf.destroy).toHaveBeenCalledTimes(1);
  });

  it("gives null for a file that pdf.js cannot open, and frees it", async () => {
    const pdf = lib(() => Promise.reject(new Error("password")));
    expect(await openPdfPages(new Uint8Array(), pdf.load)).toBeNull();
    expect(pdf.destroy).toHaveBeenCalledTimes(1);
  });

  it("gives null when pdf.js does not load", async () => {
    expect(await openPdfPages(new Uint8Array(), () => Promise.reject(new Error("no")))).toBeNull();
  });

  it("gives false for a page that fails", async () => {
    const pdf = lib(async () => ({ numPages: 1, getPage: async () => page(() => Promise.reject(new Error("fault"))) }));
    expect(await (await openPdfPages(new Uint8Array(), pdf.load))?.draw(1, canvas())).toBe(false);
  });
});

// Node has no canvas. This one keeps the transform, as a browser does, and records each filled path and each drawn text.
type Matrix = [number, number, number, number, number, number];
const times = ([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix => [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
type Mark = { drawn: string; at: Matrix };

function recordingCanvas() {
  const marks: Mark[] = [];
  let now: Matrix = [1, 0, 0, 1, 0, 0];
  const saved: Matrix[] = [];
  const own: Record<string, unknown> = {
    save: () => saved.push(now),
    restore: () => (now = saved.pop() ?? now),
    transform: (...by: Matrix) => (now = times(now, by)),
    setTransform: (...to: Matrix) => (now = to),
    translate: (x: number, y: number) => (now = times(now, [1, 0, 0, 1, x, y])),
    scale: (x: number, y: number) => (now = times(now, [x, 0, 0, y, 0, 0])),
    getTransform: () => Object.fromEntries(["a", "b", "c", "d", "e", "f"].map((key, index) => [key, now[index]])),
    // No width: pdf.js then needs no second canvas to make a letter narrow.
    measureText: () => ({ width: 0 }),
    fill: (path?: { drawn?: string }) => marks.push({ drawn: path?.drawn ?? "", at: now }),
    fillText: (text: string, x: number, y: number) => marks.push({ drawn: text, at: times(now, [1, 0, 0, 1, x, y]) }),
  };
  const context = new Proxy(own, { get: (target, key) => target[key as string] ?? (() => undefined), set: (target, key, value) => ((target[key as string] = value), true) });
  const target = { width: 0, height: 0, getContext: () => context } as unknown as HTMLCanvasElement;
  own.canvas = target;
  return { target, marks };
}

const legacy = () => import("pdfjs-dist/legacy/build/pdf.mjs");

async function drawn(bytes: Uint8Array) {
  const { target, marks } = recordingCanvas();
  const pages = await openPdfPages(bytes, legacy);
  expect(await pages!.draw(1, target)).toBe(true);
  pages!.close();
  const state = new Map([[BOX_PATHS.ticked, "ticked"], [BOX_PATHS.empty, "empty"]]);
  // The place of each box in points from the top left of the shown page.
  const points = 1800 / 842;
  const boxes = marks.flatMap(({ drawn: path, at }) => (state.has(path) ? [{ state: state.get(path), x: at[4] / points, y: at[5] / points, at }] : []));
  return { boxes, texts: marks.filter(({ drawn: text }) => text !== "" && !state.has(text)) };
}

describe("the tick boxes of a symbol font that the PDF does not hold", () => {
  beforeAll(() => {
    vi.stubGlobal("Path2D", class { constructor(readonly drawn = "") {} });
    return () => vi.unstubAllGlobals();
  });

  it.each([
    ["a Unicode map", "ToUnicode"],
    ["no Unicode map", "NoUnicode"],
  ])("draws each box at its place and in its state, and no letter there, with %s", async (_, key) => {
    const { boxes, texts } = await drawn(Uint8Array.from(Buffer.from(Buffer.from(e3ProposalPdf()).toString("latin1").replaceAll("/ToUnicode", `/${key}`), "latin1")));
    const pair = (answer: string, y: number, yes: number, no: number) => [
      { state: answer === "Yes" ? "ticked" : "empty", x: yes, y: 842 - y + 0.3 },
      { state: answer === "No" ? "ticked" : "empty", x: no, y: 842 - y + 0.3 },
    ];
    const expected = [
      ...pair(E3_PROPOSAL.inline[0][1], 699, 198.9, 240.9),
      ...E3_PROPOSAL.columns.flatMap(([, answer], index) => pair(answer, 632 - index * 18, 482.2, 522.2)),
      ...E3_PROPOSAL.inline.slice(1).flatMap(([, answer], index) => pair(answer, 520 - index * 18, 198.9, 240.9)),
    ];
    expect(boxes.map(({ state }) => state)).toEqual(expected.map(({ state }) => state));
    boxes.forEach(({ x, y, at }, index) => {
      expect(x).toBeCloseTo(expected[index]!.x, 1);
      expect(y).toBeCloseTo(expected[index]!.y, 1);
      // Upright, at the size of the text (12 points).
      expect(at[0] / (1800 / 842)).toBeCloseTo(12, 3);
      expect(-at[3] / (1800 / 842)).toBeCloseTo(12, 3);
    });
    // Calibri is not in the file either, so its letters are text. None is at a box.
    expect(texts.length).toBeGreaterThan(100);
    expect(texts.filter(({ at }) => boxes.some((box) => Math.hypot(box.at[4] - at[4], box.at[5] - at[5]) < 4))).toEqual([]);
  });

  it.each([
    ["a rotated page", { rotate: 90 }, [700 - 0.3, 198.9]],
    ["turned text", { turned: true }, [198.9, 842 - 700 + 0.3]],
  ] as const)("draws the box at its place on %s", async (_, options, [x, y]) => {
    const { boxes } = await drawn(smallFormPdf(options));
    expect(boxes.map(({ state }) => state)).toEqual(["ticked"]);
    expect(boxes[0]!.x).toBeCloseTo(x, 1);
    expect(boxes[0]!.y).toBeCloseTo(y, 1);
    expect(Math.abs(boxes[0]!.at[1])).toBeGreaterThan(20);
  });
});
