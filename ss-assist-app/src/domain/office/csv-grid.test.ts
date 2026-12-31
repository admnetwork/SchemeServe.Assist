import { describe, expect, it } from "vitest";
import { CSV_ROW_CAP, formatCsv, gridAddColumn, gridAddRow, gridRemoveColumn, gridRemoveRow, gridRenameHeader, gridSetCell, gridUneven, parseCsv } from "./csv-grid";

// A port of test/doc.test.ts and test/doc-viewer.test.ts of ss-intent-assistant. All values are made up.

const rowsOf = (count: number) => `a\n${Array.from({ length: count }, (_, index) => String(index)).join("\n")}`;

describe("parseCsv", () => {
  it("reads a header and rows", () => {
    expect(parseCsv("a,b\n1,2\n3,4\n")).toEqual({ header: ["a", "b"], rows: [["1", "2"], ["3", "4"]] });
  });

  it("reads quoted cells with commas, doubled quotes, and line ends", () => {
    expect(parseCsv('name,note\n"Smith, J","said ""hi""\nthen left"\n').rows).toEqual([["Smith, J", 'said "hi"\nthen left']]);
  });

  it("reads a byte order mark and CRLF as plain LF", () => {
    expect(parseCsv('\ufeffa,b\r\n"x\ny",2\r\n3,4\r\n')).toEqual(parseCsv('a,b\n"x\ny",2\n3,4\n'));
  });

  it.each([
    ["a quote inside a cell with no quotes", 'a,b\n5" pipe,2\n3,4\n', [['5" pipe', "2"], ["3", "4"]]],
    ["a CR as the end of a row", "a,b\r1,2\r", [["1", "2"]]],
    ["a CRLF inside a quoted cell", 'a,b\r\n"x\r\ny",2\r\n', [["x\r\ny", "2"]]],
    ["empty last cells", "a,b,c\n1,,\n", [["1", "", ""]]],
    ["a last row with no line end", "a,b\n1,2", [["1", "2"]]],
    ["an empty quoted cell", 'a\n""\n', [[""]]],
  ])("reads %s", (_name, text, rows) => {
    expect(parseCsv(text).rows).toEqual(rows);
  });

  it("keeps an uneven row as it is", () => {
    const parsed = parseCsv("a,b,c\n1,2\n1,2,3\n1,2,3,4\n");
    expect(parsed.rows).toEqual([["1", "2"], ["1", "2", "3"], ["1", "2", "3", "4"]]);
    expect(gridUneven(parsed)).toEqual([0, 2]);
  });

  it("gives an empty file no header and no rows", () => {
    expect(parseCsv("")).toEqual({ header: [], rows: [] });
  });

  it("makes a quote with no end read only, and not a grid", () => {
    const parsed = parseCsv('a,b\n"open,2\n');
    expect(parsed.readOnly).toMatch(/quote/);
    expect(parsed.isBroken).toBe(true);
  });

  it("makes a file above 5,000 rows read only, and keeps each row", () => {
    expect(CSV_ROW_CAP).toBe(5000);
    expect(parseCsv(rowsOf(5000)).readOnly).toBeUndefined();
    const over = parseCsv(rowsOf(5001));
    expect(over.rows).toHaveLength(5001);
    expect(over.readOnly).toMatch(/5,001 rows.*5,000 rows/);
  });
});

describe("formatCsv", () => {
  it("quotes only where needed, and ends each row with CRLF", () => {
    expect(formatCsv({ header: ["a", "b"], rows: [["plain", "x,y"], ['say "hi"', "two\nlines"], [" pad", ""]] })).toBe('a,b\r\nplain,"x,y"\r\n"say ""hi""","two\nlines"\r\n" pad",\r\n');
  });

  it.each(['name,note\r\n"Smith, J","said ""hi""\nthen left"\r\nplain,\r\n', 'a\r\n""\r\n1\r\n', ""])("gives %j back", (text) => {
    expect(formatCsv(parseCsv(text))).toBe(text);
  });
});

describe("the edits of a grid", () => {
  const grid = () => ({ header: ["a", "b"], rows: [["1", "2"], ["3", "4"]] });

  it("sets one cell, and does not change its input", () => {
    const before = grid();
    const after = gridSetCell(before, 1, 0, "x");
    expect(after.rows).toEqual([["1", "2"], ["x", "4"]]);
    expect(before.rows[1]![0]).toBe("3");
    expect(after.rows[0]).toBe(before.rows[0]);
  });

  it("pads only the row whose new cell is after its end", () => {
    expect(gridSetCell({ header: ["a", "b", "c"], rows: [["1"], ["2"]] }, 0, 2, "z").rows).toEqual([["1", "", "z"], ["2"]]);
  });

  it("renames a header, adds a row, and removes a row", () => {
    expect(gridRenameHeader(grid(), 1, "rate").header).toEqual(["a", "rate"]);
    expect(gridAddRow(grid()).rows).toEqual([["1", "2"], ["3", "4"], ["", ""]]);
    expect(gridRemoveRow(grid(), 0).rows).toEqual([["3", "4"]]);
  });

  it("adds a last column, and leaves a short row short", () => {
    expect(gridAddColumn({ header: ["a", "b"], rows: [["1", "2"], ["3"]] }, "c")).toEqual({ header: ["a", "b", "c"], rows: [["1", "2", ""], ["3"]] });
  });

  it("removes a column from the header and from each row that has it", () => {
    expect(gridRemoveColumn({ header: ["a", "b", "c"], rows: [["1", "2", "3"], ["4"]] }, 1)).toEqual({ header: ["a", "c"], rows: [["1", "3"], ["4"]] });
  });

  it("finds the uneven rows of the grid as it is now", () => {
    const uneven = { header: ["a", "b"], rows: [["1"], ["2", "3"], ["4", "5", "6"]] };
    expect(gridUneven(uneven)).toEqual([0, 2]);
    expect(gridUneven(gridSetCell(uneven, 0, 1, "x"))).toEqual([2]);
    expect(gridUneven(gridRemoveRow(uneven, 0))).toEqual([1]);
  });
});

// An edit changes the bytes of its cell only.
describe("the text of an edited file", () => {
  const FILE = 'id,"f",n\n007,="001","x\r\ny"\n\n1, 2 ,3\r\n4,5"6,7';

  it("is the same as before with no edit", () => {
    expect(formatCsv(parseCsv(FILE))).toBe(FILE);
  });

  it("differs only in the edited cell", () => {
    const grid = parseCsv(FILE);
    expect(formatCsv(gridSetCell(grid, 2, 1, "a,b"))).toBe(FILE.replace(" 2 ", '"a,b"'));
    expect(formatCsv(gridSetCell(grid, 0, 0, "8"))).toBe(FILE.replace("007", "8"));
    expect(formatCsv(gridRenameHeader(grid, 1, "g"))).toBe(FILE.replace('"f"', "g"));
  });

  it("is the first text again when the person types the first value again", () => {
    expect(formatCsv(gridSetCell(gridSetCell(parseCsv(FILE), 0, 2, "z"), 0, 2, "x\r\ny"))).toBe(FILE);
  });

  it("gives a new row the line end of the file, and keeps the other rows", () => {
    expect(formatCsv(gridAddRow(parseCsv(FILE)))).toBe(`${FILE}\n,,\n`);
    expect(formatCsv(gridAddRow(parseCsv("a\r\n1\r\n")))).toBe('a\r\n1\r\n""\r\n');
    expect(formatCsv(gridRemoveRow(parseCsv(FILE), 1))).toBe(FILE.replace("\n\n", "\n"));
  });

  it("keeps the other cells when a column goes or comes", () => {
    const grid = parseCsv(FILE);
    expect(formatCsv(gridRemoveColumn(grid, 0))).toBe('"f",n\n="001","x\r\ny"\n\n 2 ,3\r\n5"6,7');
    expect(formatCsv(gridAddColumn(grid, "new"))).toBe('id,"f",n,new\n007,="001","x\r\ny",\n\n1, 2 ,3,\r\n4,5"6,7,');
  });

  it.each([
    ["a,b\n,2", 'a\n""'],
    ["a,b\n1,2\n,3", 'a\n1\n""'],
    ["a,b\n,2\n", "a\n\n"],
  ])("keeps a last row of one empty cell after a column goes (%#)", (text, expected) => {
    const grid = gridRemoveColumn(parseCsv(text), 1);
    expect(formatCsv(grid)).toBe(expected);
    expect(parseCsv(formatCsv(grid)).rows).toEqual(grid.rows);
  });
});
