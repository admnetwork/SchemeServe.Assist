import { describe, expect, it, vi } from "vitest";
import { CSV_ROW_CAP, gridAddColumn, gridAddRow, gridSetCell } from "./csv-grid";
import { bytesOf, fileDocument, markdownDocument, TEXT_LIMIT } from "./file-document";
import { isEdited, isPdf, JSON_PARSE_CAP, NOT_UTF8, jsonText, jsonView, openView, viewedFile, withGrid, withText } from "./file-view";

// A port of test/doc-viewer.test.ts and test/doc-viewer-kinds.test.ts of ss-intent-assistant. All values are made up.

const markdown = (text: string) => markdownDocument("spec.md", text, "submission");
const csv = (content: string) => fileDocument({ name: "rates.csv", type: "text/csv", content, place: "rating-files" });

describe("a Markdown file in the viewer", () => {
  const text = "# Spec\n\nLine one.\n";

  it("opens with no edit, and gives the same file", () => {
    const file = markdown(text);
    const state = openView(file, true);
    expect([state.shown, state.canEdit, isEdited(state)]).toEqual([text, true, false]);
    expect(viewedFile(state)).toBe(file);
  });

  it("gives the edited text, and does not change the file that opened", () => {
    const file = markdown(text);
    const state = withText(openView(file, true), "# New\n");
    expect(isEdited(state)).toBe(true);
    expect(viewedFile(state)).toEqual({ ...file, content: "# New\n" });
    expect(file.content).toBe(text);
  });

  it("has no edit after the person types the first text again", () => {
    expect(isEdited(withText(withText(openView(markdown(text), true), "x"), text))).toBe(false);
  });

  it("keeps the CRLF of a file, because a text box gives LF", () => {
    const state = openView(markdown("a\r\nb\r\n"), true);
    expect(isEdited(withText(state, "a\nb\n"))).toBe(false);
    expect(viewedFile(withText(state, "a\nc\n")).content).toBe("a\r\nc\r\n");
  });

  it("gives a file with mixed line ends back when no edit stays", () => {
    const state = openView(markdown("a\r\nb\nc"), true);
    expect(isEdited(withText(withText(state, "x"), "a\nb\nc"))).toBe(false);
  });

  it("shows the first part of a long text, with no edit. The file stays whole", () => {
    const long = "a".repeat(TEXT_LIMIT + 5);
    const state = openView(markdown(long), true);
    expect([state.canEdit, state.shown.length]).toEqual([false, TEXT_LIMIT]);
    expect(viewedFile(withText(state, "x")).content).toBe(long);
  });

  it("takes no edit from a person who cannot edit", () => {
    const state = openView(markdown(text), false);
    expect(withText(state, "x")).toBe(state);
  });
});

describe("a CSV file in the viewer", () => {
  it("opens as a grid, and gives the same file with no edit", () => {
    const file = csv("a,b\n1,2\n");
    const state = openView(file, true);
    expect(state.grid).toEqual({ header: ["a", "b"], rows: [["1", "2"]] });
    expect(viewedFile(state)).toBe(file);
  });

  it("gives the edited grid, and no edit after the person sets the first value again", () => {
    const state = withGrid(openView(csv("a,b\n1,2\n"), true), (grid) => gridSetCell(grid, 0, 1, "9"));
    expect(viewedFile(state).content).toBe("a,b\n1,9\n");
    expect(isEdited(withGrid(state, (grid) => gridSetCell(grid, 0, 1, "2")))).toBe(false);
  });

  it("keeps the byte order mark of an edited file", () => {
    const state = withGrid(openView(csv("\ufeffa\r\n£\r\n"), true), gridAddRow);
    expect(viewedFile(state).content).toBe('\ufeffa\r\n£\r\n""\r\n');
  });

  it("quotes a new header that needs it", () => {
    const state = withGrid(openView(csv("a\n1\n"), true), (grid) => gridAddColumn(grid, "b, c"));
    expect(viewedFile(state).content).toBe('a,"b, c"\n1,\n');
  });

  it("is read only above 5,000 rows, and its download is whole", () => {
    const big = `a\n${"1\n".repeat(CSV_ROW_CAP + 1)}`;
    const state = openView(csv(big), true);
    expect(state.canEdit).toBe(false);
    expect(state.readOnly).toMatch(/5,000/);
    expect(state.grid?.rows).toHaveLength(CSV_ROW_CAP + 1);
    expect(withGrid(state, gridAddRow)).toBe(state);
    expect(viewedFile(state).content).toBe(big);
  });

  it("shows as text, and read only, with a quote that has no end", () => {
    const state = openView(csv('a\n"open\n'), true);
    expect([state.grid, state.canEdit, state.shown]).toEqual([undefined, false, 'a\n"open\n']);
    expect(state.readOnly).toMatch(/quote/);
  });
});

describe("a document template in the viewer", () => {
  const template = (name: string, content: string | Uint8Array) => fileDocument({ name, type: "", content, place: "document-template" });

  it("takes an edit of a QSD file, and does not change the file that opened", () => {
    const file = template("schedule.qsd", "<p>One</p>\r\n");
    const state = withText(openView(file, true), "<p>Two</p>\n");
    expect(viewedFile(state)).toEqual({ ...file, content: "<p>Two</p>\r\n" });
    expect(file.content).toBe("<p>One</p>\r\n");
  });

  it("takes no edit of an HTML file", () => {
    const state = openView(template("schedule.html", "<p>One</p>"), true);
    expect([state.canEdit, state.shown]).toEqual([false, "<p>One</p>"]);
    expect(withText(state, "x")).toBe(state);
  });

  it("keeps the whole text for the page when Source shows the first part", () => {
    const long = "a".repeat(TEXT_LIMIT + 5);
    const state = openView(template("schedule.qsd", long), true);
    expect([state.text.length, state.shown.length, state.canEdit]).toEqual([TEXT_LIMIT + 5, TEXT_LIMIT, false]);
  });

  it.each([
    ["Windows-1252", [0x3c, 0x70, 0x3e, 0xa3, 0x31], "<p>£1"],
    ["UTF-16", [0xff, 0xfe, 0x3c, 0x00, 0xa3, 0x00], "<£"],
  ])("shows a file in %s read only, and gives its exact bytes", (_name, given, text) => {
    const bytes = new Uint8Array(given);
    const state = openView(template("schedule.qsd", bytes), true);
    expect([state.text, state.shown, state.canEdit, state.readOnly]).toEqual([text, text, false, NOT_UTF8]);
    expect(bytesOf(viewedFile(withText(state, "x")))).toEqual(bytes);
  });
});

describe("the files that have no edit", () => {
  it.each(["set.json", "file.pdf", "wording.docx"])("does not edit %s, and gives its exact bytes", (name) => {
    const bytes = new Uint8Array([0x7b, 0x7d]);
    const file = fileDocument({ name, type: "", content: bytes, place: "submission" });
    const state = openView(file, true);
    expect(state.canEdit).toBe(false);
    expect(bytesOf(viewedFile(withText(state, "x")))).toEqual(bytes);
  });
});

describe("jsonView", () => {
  it.each([
    ["an object", '{"a":1,"b":{"c":[1,2]}}', "object", ["a", "b"]],
    ["an array", '[true,"x"]', "array", ["0", "1"]],
    ["a value", " 42 ", "value", []],
    ["a text with a byte order mark", "\ufeff{}", "object", []],
  ])("gives the parts of %s", (_name, text, shape, keys) => {
    const view = jsonView(text);
    expect(view.ok && [view.shape, view.entries.map(({ key }) => key)]).toEqual([shape, keys]);
  });

  it("formats a part", () => {
    const view = jsonView('{"b":{"c":[1]}}');
    expect(view.ok && jsonText(view.entries[0]!.value)).toBe('{\n  "c": [\n    1\n  ]\n}');
  });

  it("refuses a text that is not JSON", () => {
    expect(jsonView("{nope")).toEqual({ ok: false });
  });
});

describe("isPdf", () => {
  it.each([
    ["%PDF-1.4\n...", true],
    ["\n\n%PDF-1.4", true],
    ["<html><script>alert(1)</script>", false],
    [`${"x".repeat(1100)}%PDF-1.4`, false],
    ["", false],
  ])("reads the header of %j", (text, answer) => {
    expect(isPdf(new TextEncoder().encode(text))).toBe(answer);
  });
});

describe("a very long JSON text", () => {
  it("shows as text, with no parse", () => {
    const parse = vi.spyOn(JSON, "parse");
    expect(jsonView(" ".repeat(JSON_PARSE_CAP + 1))).toEqual({ ok: false, isLarge: true });
    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
  });
});
