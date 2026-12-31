import { describe, expect, it, vi } from "vitest";
import { openPdfPages } from "./pdf-pages";

// The pages of a PDF for the viewer (slice 19 Task 26), with a double of pdf.js.

const canvas = () => ({ width: 0, height: 0 }) as HTMLCanvasElement;

function lib(promise: () => Promise<unknown>) {
  const destroy = vi.fn(async () => {});
  const getDocument = vi.fn((_given: { data: Uint8Array }) => ({ promise: promise(), destroy }));
  return { destroy, getDocument, load: async () => ({ getDocument }) };
}
const page = (render = async () => {}) => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 200 * scale }), render: () => ({ promise: render() }), cleanup: () => {} });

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
