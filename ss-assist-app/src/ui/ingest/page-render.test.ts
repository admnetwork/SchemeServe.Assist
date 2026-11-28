import { describe, expect, it } from "vitest";
import { presentationPdf } from "../../../test/pdf-fixture";
import { openPageImages, RENDER_LONG_SIDE, type DrawPage } from "./page-render";
import type { PdfJsLib } from "./pdf-text";

// Slice 5 Task 18c: the browser renders each page that the transcript marks "not read" to an image, and reads the
// option words of its text layer. The tests run the legacy build of pdf.js in Node, with a fake draw, because Node has
// no canvas. The PDF is the synthetic presentation of Task 18b.

const legacy = () => import("pdfjs-dist/legacy/build/pdf.mjs") as Promise<PdfJsLib>;
const IMAGE = "data:image/jpeg;base64,/9j/4AAQ";

function drawing(): { draw: DrawPage; scales: number[] } {
  const scales: number[] = [];
  return {
    scales,
    draw: async (_page, scale) => {
      scales.push(scale);
      return IMAGE;
    },
  };
}

describe("openPageImages", () => {
  it("gives the image of a page and the option words of its text layer", async () => {
    const { draw, scales } = drawing();
    const images = await openPageImages(new Blob([presentationPdf()]), legacy, draw);
    expect(images).not.toBeNull();
    // Page 5 has an unknown box beside the option "Yes", far right of it, in a Yes column. Code does not know its state,
    // so the page is not complete.
    expect(await images!.read(5)).toEqual({ image: IMAGE, options: [{ word: "Yes", state: null }], complete: false });
    // Page 4 has no text layer, so no option word.
    expect(await images!.read(4)).toEqual({ image: IMAGE, options: [], complete: false });
    // Page 2 has known boxes, each with its option word and state.
    const two = await images!.read(2);
    expect(two?.options.length).toBeGreaterThan(0);
    expect(two?.options.every((option) => option.state !== null)).toBe(true);
    // The long side of an A4 page (842 points) gets 1600 pixels.
    expect(scales).toEqual([RENDER_LONG_SIDE / 842, RENDER_LONG_SIDE / 842, RENDER_LONG_SIDE / 842]);
    await images!.close();
  });

  it("gives null for a page that is not in the file, and for a page that the draw cannot make", async () => {
    const images = await openPageImages(new Blob([presentationPdf()]), legacy, async () => null);
    expect(await images!.read(99)).toBeNull();
    expect(await images!.read(5)).toBeNull();
    await images!.close();
  });

  it("gives null when pdf.js does not load or cannot open the file", async () => {
    expect(await openPageImages(new Blob([presentationPdf()]), () => Promise.reject(new Error("no chunk")), drawing().draw)).toBeNull();
    expect(await openPageImages(new Blob([new Uint8Array([1, 2, 3])]), legacy, drawing().draw)).toBeNull();
  });
});
