import { describe, expect, it } from "vitest";
import { cpuTimer } from "../../../test/cpu-time";
import { readFileInline } from "./markdown-inline";

// The marks in a line of a Markdown file (slice 19 Task 25). All texts are made up.

describe("the marks of a file", () => {
  it.each([
    ["an escaped name", "Synth\\_Lookup \\[A\\] \\| 3 \\# \\<b\\>", ["Synth_Lookup [A] | 3 # <b>"]],
    ["a backslash before a letter", "C:\\temp", ["C:\\temp"]],
    ["a break at the end of a line", "one\\\ntwo", ["one\ntwo"]],
    ["bold text in the two forms", "a **b** and __c__", ["a ", { bold: ["b"] }, " and ", { bold: ["c"] }]],
    ["italic text in the two forms", "*a* _b_", [{ italic: ["a"] }, " ", { italic: ["b"] }]],
    ["one inside the other", "**a _b_ c**", [{ bold: ["a ", { italic: ["b"] }, " c"] }]],
    ["three marks", "***a***", [{ italic: [{ bold: ["a"] }] }]],
    ["a system id", "Property_Sum_Insured and 2 * 3 * 4", ["Property_Sum_Insured and 2 * 3 * 4"]],
    ["a mark with no end", "**a and _b", ["**a and _b"]],
    ["escaped marks", "\\*a\\* \\_b\\_", ["*a* _b_"]],
    ["code", "a `b_c_ \\* *d*` e", ["a ", { code: "b_c_ \\* *d*" }, " e"]],
    ["an escaped backtick", "\\`a\\`", ["`a`"]],
    ["the signs of HTML", "Terms &amp; &pound;5 &#8364;6 &lt;b&gt; &made-up;", ["Terms & £5 €6 <b> &made-up;"]],
    ["raw HTML, an image, and a link", '<img src="x"> ![a](b) [c](d)', ['<img src="x"> ![a](b) [c](d)']],
  ])("reads %s", (_name, text, parts) => {
    expect(readFileInline(text)).toEqual(parts);
  });

  it.each(["*a ", "a* ", "*a _b ", "**", "`a ``b ", "_a* ", "\\", "&amp"])("reads a long text of %j in a short time", (part) => {
    const time = cpuTimer();
    readFileInline(part.repeat(200_000 / part.length));
    expect(time()).toBeLessThan(1_000);
  });

  it("does not nest marks without a limit", () => {
    const depthOf = (parts: ReturnType<typeof readFileInline>): number => Math.max(0, ...parts.map((part) => (typeof part === "string" || "code" in part ? 0 : 1 + depthOf("bold" in part ? part.bold : part.italic))));
    expect(depthOf(readFileInline(`${"*a ".repeat(5_000)}${"b* ".repeat(5_000)}`))).toBeLessThan(20);
  });
});
