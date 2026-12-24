import { describe, expect, it } from "vitest";
import { cleanDocument, cleanDocx, cleanFileName } from "./clean-file";

const blocksOf = (text: string) => cleanDocument(text).blocks;
const DATE = new Date(2031, 4, 6);

describe("the file of a clean copy", () => {
  it("reads headings, lists, tables, and paragraphs", () => {
    expect(blocksOf("# One\n\nA **bold** line\nnext \\& last\n\n- a\n- b\n\n1. c\n\n| H | I |\n| --- | --- |\n| x | y |\n")).toEqual([
      { kind: "heading", level: 1, text: "One" },
      { kind: "paragraph", text: "A bold line\nnext & last" },
      { kind: "list", ordered: false, items: ["a", "b"] },
      { kind: "list", ordered: true, items: ["c"] },
      { kind: "table", head: ["H", "I"], rows: [["x", "y"]] },
    ]);
  });

  it("writes a table that is too wide or has a long row as text, so that no cell goes away", () => {
    const wide = `|${" a |".repeat(30)}\n|${" --- |".repeat(30)}`;
    expect(blocksOf(wide)).toEqual([{ kind: "paragraph", text: wide }]);
    const long = "| a |\n| --- |\n| b | c |";
    expect(blocksOf(long)).toEqual([{ kind: "paragraph", text: long }]);
    expect(cleanDocx(cleanDocument(wide), DATE).length).toBeGreaterThan(100);
  });

  it("names the file by the date only, and writes no person in the properties", () => {
    expect(cleanFileName(DATE, "docx")).toBe("clean-copy-2031-05-06.docx");
    const file = new TextDecoder("latin1").decode(cleanDocx(cleanDocument("Text"), DATE));
    expect(file).not.toMatch(/comments\.xml|media\//);
  });

  it("gives the text of each block with its places in the copy", () => {
    const text = "# O**n**e\n\n| H | I |\n| --- | --- |\n| x | J**ane** |\n\n- a";
    const { shown } = cleanDocument(text);
    expect(shown.map((one) => one.text)).toEqual(["One", "H", "I", "x", "Jane", "a"]);
    for (const one of shown) expect(one.at.map((place) => text[place]).join("")).toBe(one.text);
  });
});
