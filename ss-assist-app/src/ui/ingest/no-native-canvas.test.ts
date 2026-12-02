import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { canvasPath } from "../../../test/no-native-canvas";

// The setup file test/no-native-canvas.ts keeps the native canvas package of pdf.js out of the tests. If a change of
// pdf.js loads the package by another path, this test fails, and the first pdf.js test of a file gets slow again.

it("loads the legacy build of pdf.js with no file of the real @napi-rs/canvas package", async () => {
  await import("pdfjs-dist/legacy/build/pdf.mjs");
  const cache = createRequire(import.meta.url).cache;
  const canvasFiles = Object.keys(cache).filter((path) => /@napi-rs[/+]canvas/.test(path));
  if (canvasPath === undefined) {
    expect(canvasFiles).toEqual([]);
    return;
  }
  // Only the stub is in the cache, and it is still the empty module.
  expect(canvasFiles).toEqual([canvasPath]);
  expect(cache[canvasPath]!.exports).toEqual({});
});
