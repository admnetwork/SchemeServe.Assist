import { describe, expect, it } from "vitest";
import { readTagAt, tagsOf, UNCLOSED } from "./tag";

// The tag reader. Plan: docs/specs/doing/slice-11-build-from-specification-plan.md, Task 1, review finding R4.

describe("readTagAt", () => {
  it("reads a start tag with quoted, unquoted, and empty attributes", () => {
    expect(readTagAt(`<ol type="a" start='2' value=3 hidden>`, 0)).toEqual({
      start: 0,
      end: 38,
      kind: "start",
      name: "ol",
      selfClosing: false,
      attributes: [
        { name: "type", value: "a" },
        { name: "start", value: "2" },
        { name: "value", value: "3" },
        { name: "hidden", value: "" },
      ],
    });
  });

  it("ends the tag at the first > outside quotes", () => {
    const tag = readTagAt('<img title="a>b" onerror=x>', 0);
    expect(tag).toMatchObject({ end: 27, attributes: [{ name: "title", value: "a>b" }, { name: "onerror", value: "x" }] });
  });

  it("reads an attribute right after a closing quote", () => {
    expect(readTagAt('<img src="x"onerror=y>', 0)).toMatchObject({ attributes: [{ name: "src" }, { name: "onerror", value: "y" }] });
  });

  it("reads end tags, self-closing tags, and comments", () => {
    expect(readTagAt("</Strong>", 0)).toMatchObject({ kind: "end", name: "strong" });
    expect(readTagAt("<br />", 0)).toMatchObject({ kind: "start", name: "br", selfClosing: true });
    expect(readTagAt("<!-->x-->", 0)).toMatchObject({ kind: "comment", end: 5 });
    expect(readTagAt("<!-- a > b -->", 0)).toMatchObject({ kind: "comment", end: 14 });
    expect(readTagAt("<!DOCTYPE html>", 0)).toMatchObject({ kind: "comment", end: 15 });
  });

  it("gives UNCLOSED for a tag with no end, and undefined for a < that is text", () => {
    expect(readTagAt("<img src=x onerror=y ", 0)).toBe(UNCLOSED);
    expect(readTagAt('<img title="a>b', 0)).toBe(UNCLOSED);
    expect(readTagAt("<!-- open", 0)).toBe(UNCLOSED);
    expect(readTagAt("< b", 0)).toBeUndefined();
    expect(readTagAt("<3", 0)).toBeUndefined();
  });
});

describe("tagsOf", () => {
  it("gives the tags in order and skips a < that is text", () => {
    expect([...tagsOf("a < b <em>c</em> <x")].map((tag) => [tag.kind, tag.name])).toEqual([
      ["start", "em"],
      ["end", "em"],
    ]);
  });
});
