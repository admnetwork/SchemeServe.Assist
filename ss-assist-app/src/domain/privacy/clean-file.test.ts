import { describe, expect, it } from "vitest";
import { cleanBlocks, cleanDocx, cleanFileName } from "./clean-file";

const DATE = new Date(2031, 4, 6);

describe("the file of a clean copy", () => {
  it("reads headings, lists, tables, and paragraphs", () => {
    expect(cleanBlocks("# One\n\nA **bold** line\nnext \\& last\n\n- a\n- b\n\n1. c\n\n| H | I |\n| --- | --- |\n| x | y |\n")).toEqual([
      { kind: "heading", level: 1, text: "One" },
      { kind: "paragraph", text: "A bold line\nnext & last" },
      { kind: "list", ordered: false, items: ["a", "b"] },
      { kind: "list", ordered: true, items: ["c"] },
      { kind: "table", head: ["H", "I"], rows: [["x", "y"]] },
    ]);
  });

  it("writes a table that is too wide or has a long row as text, so that no cell goes away", () => {
    const wide = `|${" a |".repeat(30)}\n|${" --- |".repeat(30)}`;
    expect(cleanBlocks(wide)).toEqual([{ kind: "paragraph", text: wide }]);
    const long = "| a |\n| --- |\n| b | c |";
    expect(cleanBlocks(long)).toEqual([{ kind: "paragraph", text: long }]);
    expect(cleanDocx(wide, DATE).length).toBeGreaterThan(100);
  });

  it("names the file by the date only, and writes no person in the properties", () => {
    expect(cleanFileName(DATE, "docx")).toBe("clean-copy-2031-05-06.docx");
    const file = new TextDecoder("latin1").decode(cleanDocx("Text", DATE));
    expect(file).not.toMatch(/comments\.xml|media\//);
  });
});
