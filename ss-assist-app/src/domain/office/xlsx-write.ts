import { officePackage, type OfficePart } from "./package";
import { xmlText } from "./xml";

// The writer of an Excel file (slice 13 Task 45). Input is a list of sheets, and output is the bytes of the .xlsx.
// The text of the caller goes only into the t element of an inline string, the name of a sheet, and the range of its
// filter, and always through xmlText. The writer has no code for a formula, a link, or a macro, so no text can add one.
//
// Sources:
// - The order of the elements: the schema sml.xsd of ISO/IEC 29500-4:2016 (Transitional). The types are CT_Workbook,
//   CT_Worksheet, CT_SheetView, CT_Stylesheet, and CT_Cell.
// - The limits of a sheet and a cell: "1,048,576 rows by 16,384 columns", "32,767 characters", 253 line feeds in a cell,
//   and 15 digits in a number.
//   https://support.microsoft.com/en-us/office/excel-specifications-and-limits-1672b34d-7043-467e-8e27-269d656771c3
// - The names of the sheets: https://support.microsoft.com/en-us/office/rename-a-worksheet-3f1f7148-ee83-404d-8ef0-9ff99fbad1f9
// - quotePrefix: ISO/IEC 29500-1, xf (Format).
//   https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.spreadsheet.cellformat

// A text stays text, also "007" and "=1+1". An empty text is an empty cell. An id with more than 15 digits must be a text.
export type XlsxCell = string | number;

export type XlsxSheet = {
  // 1 to 31 characters. The writer refuses a name that Excel or XML does not permit. It never changes a name.
  name: string;
  // The text of the head row, one for each column. The row has a filter and stays in view.
  head: readonly string[];
  // A row with fewer cells than the head gets empty cells. A row with more cells is an error.
  rows: readonly (readonly XlsxCell[])[];
};

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const MAX_ROWS = 1_048_576;
const MAX_COLUMNS = 16_384;
const MAX_TEXT = 32_767;
const MAX_LINE_FEEDS = 253;
const MAX_NAME = 31;

// The limit of this writer for a number, above and below 0. Excel keeps 15 digits, so it can change a digit of a longer
// whole number, such as a long id.
const NUMBER_LIMIT = 1e15;

// The text in one part of a long text. The rest of the cell is for the two marks and their two line feeds.
const PART_TEXT = MAX_TEXT - 100;
const PART_LINE_FEEDS = MAX_LINE_FEEDS - 2;

// The width of a column in characters. A longer text wraps.
const MIN_WIDTH = 10;
const MAX_WIDTH = 60;
// The space for the filter button in the head, and for the cell margins.
const FILTER_BUTTON = 4;
// The height of a row for a long text, in points. A line of the font has 15. Without a limit, one wording makes a row of some screens. The cell
// still has the whole text.
const MAX_LINES = 8;
const LINE_HEIGHT = 15;
const MARGIN = 2;

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELATION = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

// The index of each cell format in cellXfs of the styles part.
const FORMAT = { head: 1, number: 2, text: 3 };

// Excel reads _x0041_ in a text as the character with that code. So the writer escapes the underscore that starts such a
// form. The type of the text is ST_Xstring in sml.xsd.
const excelText = (text: string) => xmlText(text.replace(/_(?=x[0-9A-Fa-f]{4}_)/g, "_x005F_"));

function columnName(index: number): string {
  const letter = String.fromCharCode(65 + (index % 26));
  return index < 26 ? letter : columnName(Math.floor(index / 26) - 1) + letter;
}

// The position after the last line feed that a part can hold, or the end of the text.
function lineFeedEnd(text: string, start: number, count: number): number {
  let end = start;
  for (let feed = 0; feed < count; feed += 1) {
    const next = text.indexOf("\n", end);
    if (next < 0) return text.length;
    end = next + 1;
  }
  return end;
}

const PART_START = /^\[Part \d+ of \d+\]\n/;
const PART_END = /\n\[Part \d+ of \d+\. The text continues in the next row\.\]$/;
// A cell of a finished file with no marks. The two flags say if the text comes from the row before, and if it goes on in the next one.
export const withoutMarks = (cell: string) => ({ text: cell.replace(PART_START, "").replace(PART_END, ""), isNext: PART_START.test(cell), goesOn: PART_END.test(cell) });

// The cells for one text. A text that Excel cannot hold in one cell gets more than one, and each has a mark. With the marks
// removed, the parts give the same text. A cut is never inside a surrogate pair or inside a CR LF pair.
function textParts(text: string): string[] {
  if (text.length <= MAX_TEXT && text.split("\n").length - 1 <= MAX_LINE_FEEDS) return [text];
  const parts: string[] = [];
  for (let start = 0; start < text.length; ) {
    let end = Math.min(start + PART_TEXT, lineFeedEnd(text, start, PART_LINE_FEEDS));
    if (/^(?:[\uD800-\uDBFF][\uDC00-\uDFFF]|\r\n)$/.test(text.slice(end - 1, end + 1))) end -= 1;
    parts.push(text.slice(start, end));
    start = end;
  }
  const total = parts.length;
  return parts.map((part, index) => {
    const before = index === 0 ? "" : `[Part ${index + 1} of ${total}]\n`;
    const after = index === total - 1 ? "" : `\n[Part ${index + 1} of ${total}. The text continues in the next row.]`;
    return before + part + after;
  });
}

// The rows of the sheet for one row of the caller. Only a long text gives more than one. Each of those rows repeats the
// other cells, so the ids still join the sheets, and a filter on any column finds each part. A long text with fewer parts
// than another gives an empty cell after its last part.
function continuedRows(row: readonly XlsxCell[]): (readonly XlsxCell[])[] {
  const cells = row.map((cell) => (typeof cell === "string" ? textParts(cell) : [cell]));
  const count = cells.reduce((most, parts) => Math.max(most, parts.length), 1);
  if (count === 1) return [row];
  return Array.from({ length: count }, (_, index) => cells.map((parts) => (parts.length === 1 ? parts[0] : (parts[index] ?? ""))));
}

// The number of the rows that the sheet gets below its head. It is more than the rows of the caller when a text continues.
export const xlsxRowCount = ({ rows }: Pick<XlsxSheet, "rows">): number => rows.reduce((sum, row) => sum + continuedRows(row).length, 0);

// A cell of the type inlineStr is always text, and never a formula. But when a person edits the cell, Excel reads the text
// again. Then "=1+1" becomes a formula, "007" becomes 7, and "1/2" becomes a date. So each text of the body has quotePrefix,
// the apostrophe that a person types to prevent that. It is not part of the text.
// xml:space keeps the spaces at the ends of a text. Excel writes it also, but sml.xsd does not list it.
function cellXml(cell: XlsxCell, reference: string, format = FORMAT.text): string {
  if (cell === "") return "";
  if (typeof cell === "number") return `<c r="${reference}" s="${FORMAT.number}"><v>${cell}</v></c>`;
  return `<c r="${reference}" s="${format}" t="inlineStr"><is><t xml:space="preserve">${excelText(cell)}</t></is></c>`;
}

// The lines of a cell in a column of this width. It is an estimate, because a wrap at a word gives some more.
const linesIn = (cell: XlsxCell, width: number) => (typeof cell === "number" ? 1 : cell.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / width)), 0));

const lineWidth = (cell: XlsxCell) => String(cell).split("\n").reduce((most, line) => Math.max(most, line.length), 0);

function sheetPart({ name, head, rows }: XlsxSheet, isFirst: boolean): { xml: string; range: [string, string] } {
  if (head.length === 0 || head.length > MAX_COLUMNS) {
    throw new Error(`The sheet "${name}" has ${head.length} columns. Excel permits 1 to ${MAX_COLUMNS}.`);
  }
  head.forEach((text, index) => {
    if (textParts(text).length > 1) throw new Error(`The sheet "${name}", head of column ${index + 1}: the text is too long for one cell.`);
  });
  rows.forEach((row, index) => {
    if (row.length > head.length) throw new Error(`The sheet "${name}", row ${index + 1}: ${row.length} cells for ${head.length} columns.`);
    row.forEach((cell, column) => {
      // The comparison is also false for NaN.
      if (typeof cell === "number" && !(Math.abs(cell) < NUMBER_LIMIT)) {
        throw new Error(`The sheet "${name}", row ${index + 1}, column "${head[column]}": the number ${cell} is not between -1e15 and 1e15. Pass such a value as text.`);
      }
    });
  });
  const body = rows.flatMap(continuedRows);
  const count = body.length + 1;
  if (count > MAX_ROWS) throw new Error(`The sheet "${name}" needs ${count} rows. Excel permits ${MAX_ROWS}.`);

  const columns = head.map((_, index) => columnName(index));
  const widths = head.map((text) => lineWidth(text) + FILTER_BUTTON);
  for (const row of body) row.forEach((cell, column) => (widths[column] = Math.max(widths[column], lineWidth(cell) + MARGIN)));
  const fitted = widths.map((width) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)));
  const rowsXml = body.map((row, index) => {
    const number = index + 2;
    const cells = row.map((cell, column) => cellXml(cell, `${columns[column]}${number}`));
    const isHigh = row.some((cell, column) => linesIn(cell, fitted[column]) > MAX_LINES);
    return `<row r="${number}"${isHigh ? ` ht="${MAX_LINES * LINE_HEIGHT}" customHeight="1"` : ""}>${cells.join("")}</row>`;
  });
  const cols = fitted.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`);
  const range: [string, string] = [columns[0], columns[columns.length - 1]];
  const xml =
    `<worksheet xmlns="${MAIN}"><sheetViews><sheetView${isFirst ? ' tabSelected="1"' : ""} workbookViewId="0">` +
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>' +
    `</sheetView></sheetViews><cols>${cols.join("")}</cols>` +
    `<sheetData><row r="1">${head.map((text, index) => cellXml(text, `${columns[index]}1`, FORMAT.head)).join("")}</row>${rowsXml.join("")}</sheetData>` +
    `<autoFilter ref="${range[0]}1:${range[1]}${count}"/></worksheet>`;
  return { xml, range: [`$${range[0]}$1`, `$${range[1]}$${count}`] };
}

function checkNames(sheets: readonly XlsxSheet[]): void {
  if (sheets.length === 0) throw new Error("A workbook needs at least one sheet.");
  const seen = new Set<string>();
  for (const { name } of sheets) {
    const key = name.toLowerCase();
    // "History" is a name that Excel keeps for itself. \p{Cs} is a lone surrogate, which XML does not permit.
    if (name.trim() === "" || name.length > MAX_NAME || /[\\/?*:[\]\u0000-\u001F\uFFFE\uFFFF]|\p{Cs}|^'|'$/u.test(name) || key === "history") {
      throw new Error(
        `Excel does not permit the sheet name "${name}". A name has 1 to ${MAX_NAME} characters, and none of \\ / ? * : [ ]. ` +
          `It has no apostrophe at its start or its end, no control character or broken character, and it is not "History".`,
      );
    }
    if (seen.has(key)) throw new Error(`Two sheets have the name "${name}".`);
    seen.add(key);
  }
}

// Excel needs only the autoFilter element of the sheet, and it also writes the hidden name _xlnm._FilterDatabase. LibreOffice
// can need that name to show the filter: https://bugs.documentfoundation.org/show_bug.cgi?id=118592
function workbookXml(sheets: readonly XlsxSheet[], ranges: readonly [string, string][]): string {
  const entries = sheets.map(({ name }, index) => `<sheet name="${excelText(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`);
  const filters = sheets.map(({ name }, index) => {
    const range = `'${name.replaceAll("'", "''")}'!${ranges[index].join(":")}`;
    return `<definedName name="_xlnm._FilterDatabase" localSheetId="${index}" hidden="1">${excelText(range)}</definedName>`;
  });
  return (
    `<workbook xmlns="${MAIN}" xmlns:r="${RELATION}"><bookViews><workbookView/></bookViews>` +
    `<sheets>${entries.join("")}</sheets><definedNames>${filters.join("")}</definedNames></workbook>`
  );
}

// The first two fills are always none and gray125, because Excel keeps these two places for them.
const STYLES_XML = (() => {
  const font = '<sz val="11"/><name val="Calibri"/><family val="2"/>';
  const format = (attributes: string, alignment = "") => `<xf numFmtId="0" borderId="0" xfId="0" ${attributes} applyAlignment="1"><alignment vertical="top"${alignment}/></xf>`;
  const wrap = ' wrapText="1"';
  return (
    `<styleSheet xmlns="${MAIN}"><fonts count="2"><font>${font}</font><font><b/>${font}</font></fonts>` +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFE7ECF3"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    format('fontId="1" fillId="2" applyFont="1" applyFill="1"', wrap) +
    format('fontId="0" fillId="0"') +
    format('fontId="0" fillId="0" quotePrefix="1"', wrap) +
    '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
  );
})();

// The bytes of the .xlsx. The same input gives the same bytes. The file has no properties part, so it names no person and
// no computer. The writer throws on a sheet that it cannot write in full. In an error, row 1 is the first row after the head.
export function writeXlsx(sheets: readonly XlsxSheet[]): Uint8Array<ArrayBuffer> {
  checkNames(sheets);
  const contents = sheets.map((sheet, index) => sheetPart(sheet, index === 0));
  const main = "xl/workbook.xml";
  const type = (name: string) => `application/vnd.openxmlformats-officedocument.spreadsheetml.${name}+xml`;
  // The sheets come first, so that the relation of sheet n is rIdn.
  const sheetParts = contents.map(
    ({ xml }, index): OfficePart => ({
      path: `xl/worksheets/sheet${index + 1}.xml`,
      contentType: type("worksheet"),
      xml,
      relationship: { from: main, type: `${RELATION}/worksheet` },
    }),
  );
  return officePackage([
    {
      path: main,
      contentType: type("sheet.main"),
      xml: workbookXml(sheets, contents.map(({ range }) => range)),
      relationship: { from: "", type: `${RELATION}/officeDocument` },
    },
    ...sheetParts,
    { path: "xl/styles.xml", contentType: type("styles"), xml: STYLES_XML, relationship: { from: main, type: `${RELATION}/styles` } },
  ]);
}
