import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// jsdom does not apply the stylesheets, so a test of a toggle cannot see a class rule that shows a hidden element.
// This test keeps the global rule that makes the hidden attribute always hide (Nic, 2026-12-01).
describe("the hidden attribute", () => {
  it("always hides, whatever display a class rule sets", () => {
    const css = readFileSync(new URL("./shell.css", import.meta.url), "utf8");
    expect(css).toMatch(/\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
  });
});
