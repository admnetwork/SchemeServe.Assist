import { describe, expect, it } from "vitest";
import { FIGURE_MARKS, type FigureName } from "../../domain/usage/report";
import { countText, FIGURE_LABELS, markText, NOT_KNOWN, usdText } from "./usage-figures";

describe("the words of the figures", () => {
  it("names the class and the source of each figure, and never the wrong class", () => {
    for (const name of Object.keys(FIGURE_MARKS) as FigureName[]) {
      const mark = FIGURE_MARKS[name];
      const text = markText(name, "2026-12-04");
      expect(FIGURE_LABELS[name]).not.toBe("");
      expect(text.includes("Cloudflare cost")).toBe(mark.class === "cloudflare-ai");
      expect(text.includes("load on Core")).toBe(mark.class === "core-load");
      expect(text.includes("reported by the browser")).toBe(mark.source === "browser");
      expect(/\bmeasured\b/.test(text)).toBe(mark.source === "measured");
      expect(text.includes("estimate, rate table of 2026-12-04")).toBe("value" in mark && mark.value === "estimate");
    }
  });

  it("shows a null figure as not known, and a zero as 0", () => {
    expect(countText(null)).toBe(NOT_KNOWN);
    expect(usdText(null)).toBe(NOT_KNOWN);
    expect(countText(0)).toBe("0");
    expect(usdText(0)).toBe("$0.00");
  });

  it("keeps a small cost apart from zero", () => {
    expect(usdText(0.0000123)).toBe("$0.0000123");
    expect(usdText(1.1)).toBe("$1.10");
    expect(usdText(1234.56789)).toBe("$1,234.5679");
    expect(countText(4643.64)).toBe("4,643.6");
  });

  it("keeps a small count of neurons apart from zero", () => {
    expect(countText(0.04)).toBe("0.04");
    expect(countText(0.0000123)).toBe("0.0000123");
    expect(countText(0.1)).toBe("0.1");
  });
});
