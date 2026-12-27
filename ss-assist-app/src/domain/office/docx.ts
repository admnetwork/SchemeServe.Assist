import { officePackage } from "./package";
import { xmlText } from "./xml";

// The writer of a Word file (slice 13 Task 31). Input is a tree of blocks, and output is the bytes of the .docx.
// The text of the caller goes only into w:t elements and the title property, and always through xmlText. So a text can
// never add an element, a field, a link, or a macro.
//
// Sources:
// - The order of the elements: the schema wml.xsd of ISO/IEC 29500-4:2016 (Transitional), the ISO form of ECMA-376. Word
//   can refuse a file with another order. The types are CT_PPrBase, EG_RPrBase, CT_TblPrBase, CT_TcPrBase,
//   EG_SectPrContents, CT_Style, CT_Lvl, and CT_Numbering.
// - A table cell holds at least one block: ISO/IEC 29500-1, tc (Table Cell). "If a table cell does not include at least
//   one block-level element, then this document shall be considered corrupt."
//   https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.tablecell
// - Right-to-left text: ISO/IEC 29500-1, 17.3.2.30, rtl.
//   https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.righttolefttext
// - The core properties: ECMA-376 Part 2, Core Properties.

// isRaw marks a value in the form of SchemeServe, beside its words. A page can show it smaller. The Word file does not use it.
export type DocxRun = string | { text: string; bold?: boolean; isRaw?: boolean };

// One text, or the runs of one text. A line end in a text is a line break, and a tab is a tab.
export type DocxText = string | readonly DocxRun[];

export type DocxHeadingLevel = 1 | 2 | 3 | 4;

export type DocxTable = {
  kind: "table";
  // The head row. Word shows it again on each page of the table. Its text is bold.
  head: readonly DocxText[];
  // A row with fewer cells than the head gets empty cells. A row with more cells is an error.
  rows: readonly (readonly DocxText[])[];
  // The share of each column in the page width, such as [1, 1, 2]. With no widths, the columns are equal.
  widths?: readonly number[];
};

// With keepNext, the end of the block stays on the page of the next block. A heading always does.
type KeepNext = { keepNext?: boolean };

export type DocxBlock =
  | { kind: "heading"; level: DocxHeadingLevel; text: DocxText }
  | ({ kind: "paragraph"; text: DocxText } & KeepNext)
  // Each ordered list starts at 1.
  | ({ kind: "list"; ordered: boolean; items: readonly DocxText[] } & KeepNext)
  | (DocxTable & KeepNext)
  | { kind: "pageBreak" };

export type DocxDocument = {
  // The title property of the file. It is not in the text.
  title: string;
  // The created and modified time of the file. With no date, it is FIXED_DATE.
  date?: Date;
  // The text at the top of each page.
  header?: DocxText;
  // "Page 1" at the end of each page.
  pageNumbers?: boolean;
  // Keeps each row of a table on one page, when it is short enough.
  keepRows?: boolean;
  // Turns each page, so that a table with many columns has more width.
  landscape?: boolean;
  blocks: readonly DocxBlock[];
};

export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// The author property. It never names a person or a computer.
const AUTHOR = "SchemeServe Assist";
// The id of the header part. officePackage gives the ids in the order of the parts of the document.
// The footer comes after it, or takes its id.
const HEADER_ID = "rId4";
const footerId = (hasHeader: boolean) => (hasHeader ? "rId5" : HEADER_ID);
const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const FIXED_DATE = new Date(Date.UTC(2000, 0, 1));

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

// The page is A4 with margins of one inch. The unit is one twentieth of a point.
const PAGE = { width: 11906, height: 16838, margin: 1440, edge: 708 };
const sizeOf = (landscape: boolean) => (landscape ? { width: PAGE.height, height: PAGE.width } : { width: PAGE.width, height: PAGE.height });
const textWidthOf = (landscape: boolean) => sizeOf(landscape).width - 2 * PAGE.margin;

// The cell margins at the left and the right of a text.
const CELL_MARGIN = 108;

// The smallest column: the two cell margins, and one character of 11 points, the size of the text. So the widest
// character, such as an emoji, has a place on the line. A page then holds at most 20 columns, so a table never reaches the
// 63 columns that Word permits.
const MIN_COLUMN_WIDTH = 2 * CELL_MARGIN + 11 * 20;

// A row that stays on one page must fit on it. The text height of a page holds about 50 lines of 11 points. A line of a cell holds
// more characters than this, because CHARACTER_WIDTH is that of a wide letter. A row at the limit fills about half a page.
const MAX_KEPT_LINES = 25;
const CHARACTER_WIDTH = 130;

// The list id of all bullet lists. Each ordered list has its own id after it.
const BULLET_LIST = 1;

// Word permits 2,047 lists in a document:
// https://learn.microsoft.com/en-us/office/troubleshoot/word/operating-parameter-limitation
const MAX_ORDERED_LISTS = 2047 - BULLET_LIST;

// The blocks of the scripts from right to left, such as Hebrew and Arabic.
const RTL = "\\u0590-\\u08FF\\uFB1D-\\uFDFF\\uFE70-\\uFEFC\\u{10800}-\\u{10FFF}\\u{1E800}-\\u{1EFFF}";
// A text from right to left, with the spaces, digits, and signs between its words.
const RTL_PART = new RegExp(`([${RTL}]+(?:[^\\p{L}${RTL}]+[${RTL}]+)*)`, "u");
const HAS_RTL = new RegExp(`[${RTL}]`, "u");
// The first letter of the text is from right to left.
const RTL_FIRST = new RegExp(`^[^\\p{L}${RTL}]*[${RTL}]`, "u");

const LINE_END = "\\r\\n|[\\r\\n\\u2028\\u2029]";
const TAB_OR_LINE_END = new RegExp(`(\\t|${LINE_END})`);

function run(text: string, bold: boolean, rtl: boolean): string {
  if (text === "") return "";
  const properties = `${bold ? "<w:b/><w:bCs/>" : ""}${rtl ? "<w:rtl/>" : ""}`;
  // The split keeps each separator, at the odd positions.
  const content = text
    .split(TAB_OR_LINE_END)
    .map((part, index) => (index % 2 === 1 ? (part === "\t" ? "<w:tab/>" : "<w:br/>") : part === "" ? "" : `<w:t xml:space="preserve">${xmlText(part)}</w:t>`))
    .join("");
  return `<w:r>${properties === "" ? "" : `<w:rPr>${properties}</w:rPr>`}${content}</w:r>`;
}

const runsOf = (text: DocxText) => (typeof text === "string" ? [text] : text).map((part) => (typeof part === "string" ? { text: part } : part));
const plainText = (text: DocxText) => runsOf(text).map((part) => part.text).join("");

// properties are the first elements of w:pPr: w:pStyle, w:keepNext, and w:numPr, in this order.
function paragraph(text: DocxText, properties = "", allBold = false): string {
  const parts = runsOf(text);
  const runs = parts.map((part) => {
    const bold = allBold || part.bold === true;
    if (!HAS_RTL.test(part.text)) return run(part.text, bold, false);
    return part.text.split(RTL_PART).map((piece, index) => run(piece, bold, index % 2 === 1)).join("");
  });
  const all = properties + (RTL_FIRST.test(plainText(text)) ? "<w:bidi/>" : "");
  return `<w:p>${all === "" ? "" : `<w:pPr>${all}</w:pPr>`}${runs.join("")}</w:p>`;
}

// The width of each column. The sum is always the text width.
function columnWidths(shares: readonly number[], textWidth: number): number[] {
  const total = shares.reduce((sum, share) => sum + share, 0);
  let share = 0;
  let edge = 0;
  return shares.map((one) => {
    share += one;
    const next = Math.round((textWidth * share) / total);
    const width = next - edge;
    edge = next;
    return width;
  });
}

const KEEP_NEXT = "<w:keepNext/>";

const linesOf = (text: string, width: number): number =>
  text.split(new RegExp(LINE_END)).reduce((sum, line) => sum + Math.max(1, Math.ceil((line.length * CHARACTER_WIDTH) / (width - 2 * CELL_MARGIN))), 0);

function table({ head, rows, widths, keepNext = false }: DocxTable & KeepNext, keepRows: boolean, textWidth: number): string {
  const count = head.length;
  if (count === 0) throw new Error("A table needs at least one column.");
  const shares = widths ?? head.map(() => 1);
  if (shares.length !== count || !shares.every((share) => Number.isFinite(share) && share > 0)) {
    throw new Error("A table needs one width above 0 for each column.");
  }
  const columns = columnWidths(shares, textWidth);
  // A sum of shares over the largest number gives NaN, which is also not wide enough.
  const narrow = columns.findIndex((width) => !(width >= MIN_COLUMN_WIDTH));
  if (narrow >= 0) {
    throw new Error(
      `Column ${narrow + 1} of a table ("${plainText(head[narrow])}") is too narrow for text. ` +
        `Its width is ${columns[narrow]} of ${textWidth}, and it needs ${MIN_COLUMN_WIDTH}.`,
    );
  }
  const isShort = (cells: readonly DocxText[]) => cells.every((cell, index) => linesOf(plainText(cell), columns[index]) <= MAX_KEPT_LINES);
  const row = (cells: readonly DocxText[], isHead: boolean, isKept = false) => {
    const rowProperties = isHead ? "<w:cantSplit/><w:tblHeader/>" : keepRows && isShort(cells) ? "<w:cantSplit/>" : "";
    const content = columns.map((width, index) => {
      const shade = isHead ? '<w:shd w:val="clear" w:color="auto" w:fill="E7ECF3"/>' : "";
      return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${shade}</w:tcPr>${paragraph(cells[index] ?? "", isKept ? KEEP_NEXT : "", isHead)}</w:tc>`;
    });
    return `<w:tr>${rowProperties === "" ? "" : `<w:trPr>${rowProperties}</w:trPr>`}${content.join("")}</w:tr>`;
  };
  const body = rows.map((cells, index) => {
    if (cells.length > count) throw new Error(`Row ${index + 1} of a table has ${cells.length} cells for ${count} columns.`);
    return row(cells, false, keepNext && index === rows.length - 1);
  });
  // The empty paragraph keeps this table apart from the next one. Word shows two tables with nothing between as one.
  return (
    `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${textWidth}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr>` +
    `<w:tblGrid>${columns.map((width) => `<w:gridCol w:w="${width}"/>`).join("")}</w:tblGrid>${row(head, true, keepRows && rows.length > 0)}${body.join("")}</w:tbl>${keepNext ? `<w:p><w:pPr>${KEEP_NEXT}</w:pPr></w:p>` : "<w:p/>"}`
  );
}

const styled = (id: string) => `<w:pStyle w:val="${id}"/>`;

// The document part, and the number of ordered lists in it. Ordered list n has the list id BULLET_LIST + n.
function documentXml({ blocks, header, pageNumbers = false, keepRows = false, landscape = false }: DocxDocument): { xml: string; orderedLists: number } {
  let orderedLists = 0;
  const body = blocks.map((block) => {
    switch (block.kind) {
      case "heading":
        return paragraph(block.text, styled(`Heading${block.level}`));
      case "paragraph":
        return paragraph(block.text, block.keepNext ? KEEP_NEXT : "");
      case "list": {
        if (block.items.length === 0) return "";
        if (block.ordered) orderedLists += 1;
        const list = block.ordered ? BULLET_LIST + orderedLists : BULLET_LIST;
        const properties = (isKept: boolean) => `${styled("ListParagraph")}${isKept ? KEEP_NEXT : ""}<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${list}"/></w:numPr>`;
        return block.items.map((item, index) => paragraph(item, properties(block.keepNext === true && index === block.items.length - 1))).join("");
      }
      case "table":
        return table(block, keepRows, textWidthOf(landscape));
      case "pageBreak":
        return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
    }
  });
  if (orderedLists > MAX_ORDERED_LISTS) throw new Error(`A document can have at most ${MAX_ORDERED_LISTS} ordered lists. This one has ${orderedLists}.`);
  const { margin, edge } = PAGE;
  const { width, height } = sizeOf(landscape);
  const hasHeader = header !== undefined;
  const references =
    (hasHeader ? `<w:headerReference ${R} w:type="default" r:id="${HEADER_ID}"/>` : "") + (pageNumbers ? `<w:footerReference ${R} w:type="default" r:id="${footerId(hasHeader)}"/>` : "");
  const section =
    `<w:sectPr>${references}<w:pgSz w:w="${width}" w:h="${height}"${landscape ? ' w:orient="landscape"' : ""}/><w:pgMar w:top="${margin}" w:right="${margin}" w:bottom="${margin}" w:left="${margin}"` +
    ` w:header="${edge}" w:footer="${edge}" w:gutter="0"/></w:sectPr>`;
  return { xml: `<w:document ${W}><w:body>${body.join("")}${section}</w:body></w:document>`, orderedLists };
}

// One definition for bullets and one for numbers. Each ordered list has its own w:num, which starts at 1.
function numberingXml(orderedLists: number): string {
  const definition = (id: number, format: string, mark: string) =>
    `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${format}"/>` +
    `<w:lvlText w:val="${mark}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="567" w:hanging="425"/></w:pPr></w:lvl></w:abstractNum>`;
  const ordered = Array.from(
    { length: orderedLists },
    (_, index) =>
      `<w:num w:numId="${BULLET_LIST + 1 + index}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`,
  );
  return (
    `<w:numbering ${W}>${definition(0, "bullet", "\u2022")}${definition(1, "decimal", "%1.")}` +
    `<w:num w:numId="${BULLET_LIST}"><w:abstractNumId w:val="0"/></w:num>${ordered.join("")}</w:numbering>`
  );
}

// The size of each heading level in half points.
const HEADING_SIZES = [32, 28, 24, 22];

function stylesXml(): string {
  const headings = HEADING_SIZES.map(
    (size, index) =>
      `<w:style w:type="paragraph" w:styleId="Heading${index + 1}"><w:name w:val="heading ${index + 1}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>` +
      `<w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${index}"/></w:pPr>` +
      `<w:rPr><w:b/><w:bCs/><w:color w:val="1F3864"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`,
  );
  const borders = ["top", "left", "bottom", "right", "insideH", "insideV"].map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="A6A6A6"/>`);
  const cellMargins =
    `<w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="${CELL_MARGIN}" w:type="dxa"/>` +
    `<w:bottom w:w="40" w:type="dxa"/><w:right w:w="${CELL_MARGIN}" w:type="dxa"/></w:tblCellMar>`;
  return (
    `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>` +
    '<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${headings.join("")}` +
    '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="34"/><w:qFormat/>' +
    "<w:pPr><w:contextualSpacing/></w:pPr></w:style>" +
    '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/></w:style>' +
    '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="39"/>' +
    `<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblBorders>${borders.join("")}</w:tblBorders>${cellMargins}</w:tblPr></w:style></w:styles>`
  );
}

// Compatibility mode 15 is the mode of Word 2013 and later. The default is 12, and Word then shows "Compatibility Mode" in
// the title bar. Source: [MS-DOCX] 2.3.5, compatibilityMode.
// https://learn.microsoft.com/en-us/openspecs/office_standards/ms-docx/90138c4d-eb18-4edc-aa6c-dfb799cb1d0d
const SETTINGS_XML =
  `<w:settings ${W}><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/>` +
  "</w:compat></w:settings>";

function corePropertiesXml(title: string, date: Date): string {
  const time = `${date.toISOString().slice(0, -5)}Z`;
  const stamp = (name: string) => `<dcterms:${name} xsi:type="dcterms:W3CDTF">${time}</dcterms:${name}>`;
  return (
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"' +
    ' xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${xmlText(title)}</dc:title><dc:creator>${AUTHOR}</dc:creator>${stamp("created")}${stamp("modified")}</cp:coreProperties>`
  );
}

// PAGE is a field that Word and LibreOffice fill in: ISO/IEC 29500-1, 17.16.5.44. No text of the caller is in it.
const FOOTER_XML = `<w:ftr ${W}><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t xml:space="preserve">Page </w:t></w:r><w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>`;

// The bytes of the .docx. The same input gives the same bytes. It throws on a table that it cannot write in full, on a
// column that is too narrow for text, and on more ordered lists than Word permits.
export function writeDocx(document: DocxDocument): Uint8Array<ArrayBuffer> {
  const { title, date = FIXED_DATE, header, pageNumbers } = document;
  const { xml, orderedLists } = documentXml(document);
  const main = "word/document.xml";
  const type = (name: string) => `application/vnd.openxmlformats-officedocument.wordprocessingml.${name}+xml`;
  const relation = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  return officePackage([
    { path: main, contentType: type("document.main"), xml, relationship: { from: "", type: `${relation}/officeDocument` } },
    {
      path: "docProps/core.xml",
      contentType: "application/vnd.openxmlformats-package.core-properties+xml",
      xml: corePropertiesXml(title, date),
      relationship: { from: "", type: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" },
    },
    { path: "word/styles.xml", contentType: type("styles"), xml: stylesXml(), relationship: { from: main, type: `${relation}/styles` } },
    { path: "word/settings.xml", contentType: type("settings"), xml: SETTINGS_XML, relationship: { from: main, type: `${relation}/settings` } },
    { path: "word/numbering.xml", contentType: type("numbering"), xml: numberingXml(orderedLists), relationship: { from: main, type: `${relation}/numbering` } },
    ...(header === undefined ? [] : [{ path: "word/header1.xml", contentType: type("header"), xml: `<w:hdr ${W}>${paragraph(header)}</w:hdr>`, relationship: { from: main, type: `${relation}/header` } }]),
    ...(pageNumbers ? [{ path: "word/footer1.xml", contentType: type("footer"), xml: FOOTER_XML, relationship: { from: main, type: `${relation}/footer` } }] : []),
  ]);
}
