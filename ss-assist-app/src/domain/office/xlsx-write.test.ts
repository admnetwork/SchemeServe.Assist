// @vitest-environment jsdom
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { cellAt, readWorkbook, RISK_CAPTURE_SHEET, sheetByName } from "../build/xlsx";
import { writeXlsx, type XlsxCell, type XlsxSheet } from "./xlsx-write";

// How these tests read a file. The reader of slice 11 refuses a workbook with no "Risk capture" sheet, and it needs only
// the name of that sheet. So each round trip writes a sheet with that name, and the real reader gives back the cells. The
// reader does not give the type of a cell, the filter, the pane, or the styles. For those, a test unzips the file and
// reads its XML with a real XML parser. All text is made up.

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const MAX_TEXT = 32_767;

const RISK: XlsxSheet = { name: RISK_CAPTURE_SHEET, head: ["Question"], rows: [] };

function readBack(sheets: XlsxSheet[]) {
  const result = readWorkbook(writeXlsx(sheets));
  if (!result.ok) throw new Error(`refused: ${result.refusal} ${result.reason}`);
  return result.workbook;
}

// The rows after the head, as the reader gives them. Each row has all its columns.
function rowsBack(head: string[], rows: XlsxCell[][]): string[][] {
  const [headBack, ...rest] = readBack([{ name: RISK_CAPTURE_SHEET, head, rows }]).sheets[0].rows;
  expect(headBack.cells).toEqual(head);
  return rest.map((row) => head.map((_, index) => cellAt(row, index)));
}

function partsOf(sheets: XlsxSheet[]): Record<string, Document> {
  const parts: Record<string, Document> = {};
  for (const [name, bytes] of Object.entries(unzipSync(writeXlsx(sheets)))) {
    parts[name] = new DOMParser().parseFromString(strFromU8(bytes), "application/xml");
    if (parts[name].querySelector("parsererror")) throw new Error(`${name} is not XML.`);
  }
  return parts;
}

const all = (root: Element | Document, name: string) => [...root.getElementsByTagNameNS(MAIN, name)];
const sheetOf = (rows: XlsxCell[][], head = ["A", "B", "C"]) => partsOf([{ name: "Rules", head, rows }])["xl/worksheets/sheet1.xml"];
const cellOf = (sheet: Document, reference: string) => all(sheet, "c").find((cell) => cell.getAttribute("r") === reference);

const FULL: XlsxSheet[] = [
  { name: "About", head: ["Fact", "Value"], rows: [["Scheme", "Synthetic shop"], ["Rules", 2]] },
  { name: "Broker's rules", head: ["Rule id", "Name", "Order"], rows: [["007", "=Refer", 1], ["008", "", 2.5]] },
  { name: "Notes", head: ["Note"], rows: [] },
];

describe("writeXlsx: the round trip through the reader of slice 11", () => {
  it.each([
    ["the XML characters", `Tom & Co <b>"bold"</b> 'x' ]]> &amp; &#65;`],
    ["tabs and line ends", "a\tb\nc\rd\r\ne"],
    ["leading and trailing spaces", "  two spaces  "],
    ["a text of spaces", "   "],
    ["right-to-left text and emoji", "שלום عربي \u{1F468}\u200D\u{1F469} \u{1F600}"],
    ["a text in the escape form of Excel", "_x0041_ _x000D_ _x005F_ _x0041_x0042_ __x00e9__"],
    ["a text that looks like a formula", "=1+1"],
    ["an id with a zero at the start", "007"],
  ])("gives back %s without change", (_, text) => {
    expect(rowsBack([text], [[text]])).toEqual([[text]]);
  });

  it("gives back each cell of each sheet, with the empty cells in place", () => {
    const rows = [["1", "", "three"], ["", "two", 3], ["", "", ""], ["only one"]];
    const workbook = readBack([RISK, { name: "Rule parts", head: ["A", "B", "C"], rows }, ...FULL]);
    expect(workbook.sheets.map((sheet) => sheet.name)).toEqual([RISK_CAPTURE_SHEET, "Rule parts", "About", "Broker's rules", "Notes"]);
    const back = sheetByName(workbook, "Rule parts")!.rows;
    expect(back.map((row) => row.number)).toEqual([1, 2, 3, 4, 5]);
    expect(back.map((row) => [0, 1, 2].map((index) => cellAt(row, index)))).toEqual([
      ["A", "B", "C"], ["1", "", "three"], ["", "two", "3"], ["", "", ""], ["only one", "", ""],
    ]);
    expect(sheetByName(workbook, "Broker's rules")!.rows[1].cells).toEqual(["007", "=Refer", "1"]);
  });

  it("puts U+FFFD in place of a character that XML does not permit", () => {
    expect(rowsBack(["A"], [["a\u0001b\uD83Dc"]])).toEqual([["a\uFFFDb\uFFFDc"]]);
  });

  it("names the columns after Z correctly", () => {
    const head = Array.from({ length: 16_384 }, (_, index) => `c${index}`);
    expect(rowsBack(head, [])).toEqual([]);
    const references = all(sheetOf([], head), "c").map((cell) => cell.getAttribute("r"));
    expect([0, 25, 26, 701, 702, 16_383].map((index) => references[index])).toEqual(["A1", "Z1", "AA1", "ZZ1", "AAA1", "XFD1"]);
  });
});

// A long wording made a row of some screens. The cell still has the whole text.
describe("writeXlsx: the height of a row", () => {
  const heights = (rows: XlsxCell[][]) => all(partsOf([{ name: "Rules", head: rows[0]!.map((_, index) => `C${index}`), rows }])["xl/worksheets/sheet1.xml"], "row").slice(1).map((row) => [row.getAttribute("ht"), row.getAttribute("customHeight")]);

  it("has a limit for a long text and for many lines, and none for a short text", () => {
    expect(heights([["id", "word ".repeat(2_000)], ["id", "line\n".repeat(30)], ["id", "short"], [1, "two\nlines"]])).toEqual([["120", "1"], ["120", "1"], [null, null], [null, null]]);
  });
});

describe("writeXlsx: text and numbers", () => {
  it.each(["=1+1", "+44 1", "-5", "@SUM(A1)", '=HYPERLINK("http://example.test","x")', "=cmd|' /C calc'!A0"])("keeps %s as text", (text) => {
    const parts = partsOf([{ name: "Rules", head: [text], rows: [[text]] }]);
    const sheet = parts["xl/worksheets/sheet1.xml"];
    for (const reference of ["A1", "A2"]) {
      const cell = cellOf(sheet, reference)!;
      expect(cell.getAttribute("t")).toBe("inlineStr");
      expect(cell.textContent).toBe(text);
    }
    expect(all(sheet, "f")).toEqual([]);
    expect(all(sheet, "hyperlink")).toEqual([]);
  });

  // Without quotePrefix, Excel reads the text again when a person edits the cell. Then "=1+1" becomes a formula, "007"
  // becomes 7, and "1/2" becomes a date.
  it("sets quotePrefix on each text cell of the body, and not on a number", () => {
    const parts = partsOf([{ name: "Rules", head: ["A", "B", "C", "D", "E"], rows: [["=1", "007", "1/2", "plain", -1]] }]);
    const formats = all(all(parts["xl/styles.xml"], "cellXfs")[0], "xf");
    const quoted = all(parts["xl/worksheets/sheet1.xml"], "c")
      .slice(5)
      .map((cell) => formats[Number(cell.getAttribute("s"))].getAttribute("quotePrefix"));
    expect(quoted).toEqual(["1", "1", "1", "1", null]);
  });

  it("writes a number as a number, and a text that looks like a number as text", () => {
    const sheet = sheetOf([[42, "42", -0.5], [1e-7, 999_999_999_999_999, 0]]);
    expect(["A2", "B2", "C2", "A3", "B3", "C3"].map((reference) => [cellOf(sheet, reference)!.getAttribute("t"), cellOf(sheet, reference)!.textContent])).toEqual([
      [null, "42"], ["inlineStr", "42"], [null, "-0.5"], [null, "1e-7"], [null, "999999999999999"], [null, "0"],
    ]);
  });

  it.each([NaN, Infinity, -Infinity, 1e15, -1e15, Number.MAX_VALUE])("refuses the number %s", (value) => {
    expect(() => writeXlsx([{ name: "Rules", head: ["Id", "Order"], rows: [["1", 1], ["2", value]] }])).toThrow(
      `The sheet "Rules", row 2, column "Order": the number ${value} is not between -1e15 and 1e15. Pass such a value as text.`,
    );
  });
});

// The marks of a text that continues.
const START = /^\[Part (\d+) of (\d+)\]\n/;
const END = /\n\[Part (\d+) of (\d+)\. The text continues in the next row\.\]$/;
const joined = (parts: string[]) => parts.map((part) => part.replace(START, "").replace(END, "")).join("");

describe("writeXlsx: a text over the limit of Excel", () => {
  it("keeps a text at the limit in one cell", () => {
    const text = "a".repeat(MAX_TEXT);
    expect(rowsBack(["A"], [[text]])).toEqual([[text]]);
  });

  it("continues one character over the limit in the next row, with a mark on each part", () => {
    const text = `=${"a".repeat(MAX_TEXT)}`;
    const back = rowsBack(["A"], [[text]]).map(([cell]) => cell);
    expect(back).toHaveLength(2);
    expect(END.exec(back[0])?.slice(1)).toEqual(["1", "2"]);
    expect(START.exec(back[1])?.slice(1)).toEqual(["2", "2"]);
    expect(START.test(back[0]) || END.test(back[1])).toBe(false);
    for (const part of back) expect(part.length).toBeLessThanOrEqual(MAX_TEXT);
    expect(joined(back)).toBe(text);
  });

  it("repeats the other cells on each continued row, so an id and a filter find each part", () => {
    const wording = "b".repeat(2 * MAX_TEXT);
    const note = "c".repeat(MAX_TEXT + 1);
    const back = rowsBack(["Id", "Wording", "Note", "Order"], [["E1", wording, note, 7], ["E2", "short", "", 8]]);
    expect(back.map(([id, , , order]) => [id, order])).toEqual([["E1", "7"], ["E1", "7"], ["E1", "7"], ["E2", "8"]]);
    expect(joined(back.slice(0, 3).map((row) => row[1]))).toBe(wording);
    expect(joined(back.slice(0, 2).map((row) => row[2]))).toBe(note);
    // The second text has two parts only, so its cell on the third row is empty.
    expect(back[2][2]).toBe("");
    expect(back[3]).toEqual(["E2", "short", "", "8"]);
  });

  it.each([["a surrogate pair", "\u{1F600}"], ["a carriage return and its line feed", "\r\n"]])("does not cut inside %s", (_, pair) => {
    for (const before of ["", "a"]) {
      const text = before + "x".repeat(32_600) + pair.repeat(100) + "y".repeat(100);
      const back = rowsBack(["A"], [[text]]).map(([cell]) => cell);
      expect(back).toHaveLength(2);
      expect(joined(back)).toBe(text);
      expect(back[0].replace(END, "").endsWith(pair)).toBe(true);
    }
  });

  // Excel permits 253 line feeds in a cell.
  it("continues a text with too many line feeds", () => {
    expect(rowsBack(["A"], [["a\n".repeat(253)]])).toHaveLength(1);
    const text = "line\n".repeat(600);
    const back = rowsBack(["A"], [[text]]).map(([cell]) => cell);
    expect(back.map((part) => part.split("\n").length - 1).every((feeds) => feeds <= 253)).toBe(true);
    expect(back).toHaveLength(3);
    expect(joined(back)).toBe(text);
  });

  it("refuses a head cell that needs a second row", () => {
    expect(() => writeXlsx([{ name: "Rules", head: ["a".repeat(MAX_TEXT + 1)], rows: [] }])).toThrow(/head/);
  });
});

describe("writeXlsx: the limits of a sheet", () => {
  const none: XlsxCell[] = [];

  it("refuses more rows than Excel permits", () => {
    const rows = Array.from({ length: 1_048_576 }, () => none);
    expect(() => writeXlsx([{ name: "Rules", head: ["A"], rows }])).toThrow('The sheet "Rules" needs 1048577 rows. Excel permits 1048576.');
  });

  it("counts a continued row in the limit", () => {
    const rows: XlsxCell[][] = Array.from({ length: 1_048_575 }, () => none);
    rows[5] = ["a".repeat(MAX_TEXT + 1)];
    expect(() => writeXlsx([{ name: "Rules", head: ["A"], rows }])).toThrow("1048577 rows");
  });

  it("refuses more columns than Excel permits, no column, and a row with more cells than the head", () => {
    expect(() => writeXlsx([{ name: "Rules", head: Array(16_385).fill("a"), rows: [] }])).toThrow('The sheet "Rules" has 16385 columns. Excel permits 1 to 16384.');
    expect(() => writeXlsx([{ name: "Rules", head: [], rows: [] }])).toThrow("0 columns");
    expect(() => writeXlsx([{ name: "Rules", head: ["A"], rows: [["1"], ["1", "2"]] }])).toThrow('"Rules", row 2: 2 cells for 1 columns');
  });
});

describe("writeXlsx: the names of the sheets", () => {
  const write = (...names: string[]) => () => writeXlsx(names.map((name) => ({ name, head: ["A"], rows: [] })));

  it("accepts 31 characters, an apostrophe inside the name, and an emoji", () => {
    expect(write("a".repeat(31), "Broker's rules", "Rules & parts", "Shop \u{1F600}")).not.toThrow();
  });

  it.each(["", "  ", "a".repeat(32), "a:b", "a\\b", "a/b", "a?b", "a*b", "a[b", "a]b", "'a", "a'", "History", "history", "a\nb", "a\u0001b", "a\uD83Db", "a\uFFFEb", "a\uFFFFb"])("refuses the name %j", (name) => {
    expect(write(name)).toThrow(/sheet name/);
  });

  it("refuses the same name twice with no regard to case, and a workbook with no sheet", () => {
    expect(write("Rules", "RULES")).toThrow('Two sheets have the name "RULES".');
    expect(write()).toThrow("at least one sheet");
  });
});

describe("writeXlsx: the parts", () => {
  it("holds only the parts that the workbook needs, and no property that names a person", () => {
    expect(Object.keys(unzipSync(writeXlsx(FULL))).sort()).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/_rels/workbook.xml.rels",
      "xl/styles.xml",
      "xl/workbook.xml",
      "xl/worksheets/sheet1.xml",
      "xl/worksheets/sheet2.xml",
      "xl/worksheets/sheet3.xml",
    ]);
  });

  it("gives the same bytes for the same input", () => {
    expect(writeXlsx(FULL)).toEqual(writeXlsx(structuredClone(FULL)));
  });

  it("filters the full range of each sheet, with the hidden name that Excel writes for a filter", () => {
    const parts = partsOf([...FULL, { name: "Long", head: ["A", "B"], rows: [["a".repeat(MAX_TEXT + 1), 1]] }]);
    const filters = [1, 2, 3, 4].map((index) => all(parts[`xl/worksheets/sheet${index}.xml`], "autoFilter")[0]?.getAttribute("ref"));
    expect(filters).toEqual(["A1:B3", "A1:C3", "A1:A1", "A1:B3"]);
    const names = all(parts["xl/workbook.xml"], "definedName");
    expect(names.map((name) => [name.getAttribute("name"), name.getAttribute("localSheetId"), name.getAttribute("hidden"), name.textContent])).toEqual([
      ["_xlnm._FilterDatabase", "0", "1", "'About'!$A$1:$B$3"],
      ["_xlnm._FilterDatabase", "1", "1", "'Broker''s rules'!$A$1:$C$3"],
      ["_xlnm._FilterDatabase", "2", "1", "'Notes'!$A$1:$A$1"],
      ["_xlnm._FilterDatabase", "3", "1", "'Long'!$A$1:$B$3"],
    ]);
  });

  it("freezes the head row of each sheet, and selects the first sheet only", () => {
    const parts = partsOf(FULL);
    const sheets = [1, 2, 3].map((index) => parts[`xl/worksheets/sheet${index}.xml`]);
    for (const sheet of sheets) {
      const pane = all(sheet, "pane")[0];
      expect(["ySplit", "xSplit", "topLeftCell", "state"].map((name) => pane.getAttribute(name))).toEqual(["1", null, "A2", "frozen"]);
    }
    expect(sheets.map((sheet) => all(sheet, "sheetView")[0].getAttribute("tabSelected"))).toEqual(["1", null, null]);
  });

  it("fits each column to its longest line, from 10 to 60 characters", () => {
    const sheet = sheetOf([["x", `${"y".repeat(20)}\nshort`, "z".repeat(5000)]]);
    const widths = all(sheet, "col").map((column) => Number(column.getAttribute("width")));
    expect(widths[0]).toBe(10);
    expect(widths[1]).toBeGreaterThanOrEqual(20);
    expect(widths[1]).toBeLessThan(30);
    expect(widths[2]).toBe(60);
  });

  // The order of the children in the schema sml.xsd of ISO/IEC 29500-4, for the elements that the writer uses.
  it("keeps the order of the schema in each part", () => {
    const names = (root: Element) => [...root.children].map((child) => child.localName);
    const parts = partsOf(FULL);
    expect(names(parts["xl/workbook.xml"].documentElement)).toEqual(["bookViews", "sheets", "definedNames"]);
    expect(names(parts["xl/worksheets/sheet1.xml"].documentElement)).toEqual(["sheetViews", "cols", "sheetData", "autoFilter"]);
    expect(names(parts["xl/styles.xml"].documentElement)).toEqual(["fonts", "fills", "borders", "cellStyleXfs", "cellXfs", "cellStyles"]);
  });
});
