import { describe, expect, it } from "vitest";
import { MAX_PART_CHARS, specParts, type SuggestPart } from "../../src/domain/build/spec-suggest-parts";
import { loadE4 } from "./build";

// The parts of the suggestion calls, with the specification of E4. src/ must not import from eval/, so this test is here.

const textOf = (parts: readonly SuggestPart[]) => parts.flatMap(({ pieces }) => pieces).map(({ text }) => text).join("");
const sizeOf = ({ pieces }: SuggestPart) => pieces.reduce((sum, { text }) => sum + text.length, 0);

describe("specParts", () => {
  it("puts whole sections in order in parts up to the limit, and has each character one time", () => {
    const { sections } = loadE4();
    const all = sections.map(({ text }) => text).join("");
    const parts = specParts(sections);
    expect(textOf(parts)).toBe(all);
    expect(parts.length).toBeGreaterThan(4);
    for (const part of parts) {
      expect(sizeOf(part)).toBeLessThanOrEqual(MAX_PART_CHARS);
      expect(all.slice(part.start, part.end)).toBe(textOf([part]));
      expect(part.pieces.every(({ lead }) => lead === "")).toBe(true);
    }
    expect(new Set(parts.map(({ id }) => id)).size).toBe(parts.length);
  });
});
