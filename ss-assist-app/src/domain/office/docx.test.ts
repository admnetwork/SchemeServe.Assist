// @vitest-environment jsdom
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { scanTemplateFile } from "../bundle/template-ids";
import { writeDocx, type DocxBlock, type DocxDocument } from "./docx";

// Each test unzips the file and reads its XML with a real XML parser. All text is made up.

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

function partsOf(document: DocxDocument): Record<string, Document> {
  const parts: Record<string, Document> = {};
  for (const [name, bytes] of Object.entries(unzipSync(writeDocx(document)))) {
    parts[name] = new DOMParser().parseFromString(strFromU8(bytes), "application/xml");
    if (parts[name].querySelector("parsererror")) throw new Error(`${name} is not XML.`);
  }
  return parts;
}

const write = (...blocks: DocxBlock[]) => partsOf({ title: "Synthetic shop", blocks });
const bodyOf = (parts: Record<string, Document>) => parts["word/document.xml"].getElementsByTagNameNS(W, "body")[0];
const all = (root: Element | Document, name: string) => [...root.getElementsByTagNameNS(W, name)];
const val = (root: Element | Document, name: string) => all(root, name)[0]?.getAttributeNS(W, "val") ?? undefined;

// The text as Word shows it: a tab and a line break are elements.
function textOf(root: Element): string {
  return [...root.getElementsByTagNameNS(W, "*")]
    .map((one) => (one.localName === "t" ? one.textContent : one.localName === "tab" ? "\t" : one.localName === "br" && !one.hasAttributeNS(W, "type") ? "\n" : ""))
    .join("");
}

const paragraph = (text: string): DocxBlock => ({ kind: "paragraph", text });
const roundTrip = (text: string) => textOf(all(bodyOf(write(paragraph(text))), "p")[0]);

const FULL: DocxDocument = {
  title: "Synthetic shop",
  blocks: [
    { kind: "heading", level: 1, text: "Synthetic shop" },
    { kind: "paragraph", text: ["The scheme covers ", { text: "small shops", bold: true }, "."] },
    { kind: "heading", level: 2, text: "Questions" },
    { kind: "list", ordered: true, items: ["Address", "Year built"] },
    { kind: "list", ordered: false, items: ["Buildings", ["Contents ", { text: "note", bold: true }]] },
    { kind: "pageBreak" },
    { kind: "heading", level: 3, text: "Options" },
    { kind: "table", head: ["Name", "Type"], rows: [["Roof", "List"], ["שלום", ""]], widths: [1, 2] },
    { kind: "table", head: ["Rule"], rows: [] },
    { kind: "heading", level: 4, text: "End" },
  ],
};

describe("writeDocx: the parts", () => {
  it("turns the page for a wide table, and the table then has the wide text width", () => {
    const table: DocxBlock = { kind: "table", head: ["Name", "Type"], rows: [], widths: [1, 1] };
    const sizes = (landscape?: boolean) => {
      const body = bodyOf(partsOf({ title: "Synthetic shop", ...(landscape ? { landscape } : {}), blocks: [table] }));
      const size = all(body, "pgSz")[0]!;
      return { page: ["w", "h", "orient"].map((name) => size.getAttributeNS(W, name)), columns: all(body, "gridCol").reduce((sum, one) => sum + Number(one.getAttributeNS(W, "w")), 0) };
    };
    expect(sizes()).toEqual({ page: ["11906", "16838", null], columns: 9026 });
    expect(sizes(true)).toEqual({ page: ["16838", "11906", "landscape"], columns: 13958 });
  });

  it("shows the header text on each page", () => {
    const parts = partsOf({ ...FULL, header: "Synthetic & made up" });
    expect(textOf(parts["word/header1.xml"].documentElement)).toBe("Synthetic & made up");
    const section = all(parts["word/document.xml"], "sectPr")[0];
    const reference = section.firstElementChild!;
    expect(reference.localName).toBe("headerReference");
    const id = reference.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    const target = [...parts["word/_rels/document.xml.rels"].documentElement.children].find((one) => one.getAttribute("Id") === id);
    expect(target?.getAttribute("Target")).toBe("header1.xml");
  });

  it.each([["with a header", { header: "Synthetic" }], ["with no header", {}]] as const)("puts the number of the page at the end of each page, %s", (_label, over) => {
    const parts = partsOf({ ...FULL, ...over, pageNumbers: true });
    expect(textOf(parts["word/footer1.xml"].documentElement)).toMatch(/^Page \d+$/);
    expect(all(parts["word/footer1.xml"], "fldSimple")[0].getAttributeNS(W, "instr")).toBe(" PAGE ");
    const section = all(parts["word/document.xml"], "sectPr")[0];
    expect([...section.children].map(({ localName }) => localName)).toEqual([...("header" in over ? ["headerReference"] : []), "footerReference", "pgSz", "pgMar"]);
    const id = all(section, "footerReference")[0].getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    const target = [...parts["word/_rels/document.xml.rels"].documentElement.children].find((one) => one.getAttribute("Id") === id);
    expect(target?.getAttribute("Target")).toBe("footer1.xml");
  });

  it("holds only the parts that the document needs", () => {
    expect(Object.keys(unzipSync(writeDocx(FULL))).sort()).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "docProps/core.xml",
      "word/_rels/document.xml.rels",
      "word/document.xml",
      "word/numbering.xml",
      "word/settings.xml",
      "word/styles.xml",
    ]);
  });

  // Without this setting, Word opens the file in Compatibility Mode and shows that in the title bar.
  it("sets the compatibility mode of current Word", () => {
    const parts = partsOf(FULL);
    const settings = all(parts["word/settings.xml"], "compatSetting").map((one) => ["name", "uri", "val"].map((name) => one.getAttributeNS(W, name)));
    expect(settings).toEqual([["compatibilityMode", "http://schemas.microsoft.com/office/word", "15"]]);
    const relations = [...parts["word/_rels/document.xml.rels"].documentElement.children];
    expect(relations.map((one) => [one.getAttribute("Type")?.split("/").pop(), one.getAttribute("Target")])).toContainEqual(["settings", "settings.xml"]);
    const types = [...parts["[Content_Types].xml"].documentElement.children].find((one) => one.getAttribute("PartName") === "/word/settings.xml");
    expect(types?.getAttribute("ContentType")).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml");
  });

  it("gives the title, a fixed date, and an author that is not a person", () => {
    const core = partsOf({ title: "Shop & <Co>", blocks: [] })["docProps/core.xml"].documentElement;
    expect([...core.children].map((one) => [one.localName, one.textContent])).toEqual([
      ["title", "Shop & <Co>"],
      ["creator", "SchemeServe Assist"],
      ["created", "2000-01-01T00:00:00Z"],
      ["modified", "2000-01-01T00:00:00Z"],
    ]);
  });

  it("gives the date of the caller", () => {
    const parts = partsOf({ title: "t", date: new Date("2026-12-24T09:30:15.250Z"), blocks: [] });
    expect(parts["docProps/core.xml"].documentElement.textContent).toContain("2026-12-24T09:30:15Z");
  });

  it("gives the same bytes for the same input", () => {
    expect(writeDocx(FULL)).toEqual(writeDocx(structuredClone(FULL)));
  });

  // The order of the children in the schema wml.xsd of ISO/IEC 29500-4, for the elements that the writer uses.
  it("keeps the order of the schema in each properties element", () => {
    const order: Record<string, string[]> = {
      pPr: ["pStyle", "keepNext", "keepLines", "numPr", "bidi", "spacing", "ind", "contextualSpacing", "outlineLvl"],
      rPr: ["rFonts", "b", "bCs", "color", "sz", "szCs", "rtl", "lang"],
      tblPr: ["tblStyle", "tblW", "tblInd", "tblBorders", "tblLayout", "tblCellMar", "tblLook"],
      tcPr: ["tcW", "shd"],
      trPr: ["cantSplit", "tblHeader"],
      sectPr: ["pgSz", "pgMar"],
      style: ["name", "basedOn", "next", "uiPriority", "qFormat", "pPr", "rPr", "tblPr"],
      lvl: ["start", "numFmt", "lvlText", "lvlJc", "pPr"],
      tbl: ["tblPr", "tblGrid", "tr"],
      tc: ["tcPr", "p"],
      numbering: ["abstractNum", "num"],
    };
    const parts = partsOf(FULL);
    for (const name of ["word/document.xml", "word/styles.xml", "word/numbering.xml"]) {
      for (const [parent, children] of Object.entries(order)) {
        for (const element of all(parts[name], parent)) {
          const at = [...element.children].map((child) => children.indexOf(child.localName));
          expect(at, `${name} ${element.outerHTML}`).toEqual([...at].sort((a, b) => a - b));
          expect(at, `${name} ${element.outerHTML}`).not.toContain(-1);
        }
      }
    }
  });
});

describe("writeDocx: the blocks", () => {
  it("gives each heading a real heading style with its outline level", () => {
    const levels = [1, 2, 3, 4] as const;
    const parts = write(...levels.map((level): DocxBlock => ({ kind: "heading", level, text: `Level ${level}` })));
    expect(all(bodyOf(parts), "p").map((one) => [val(one, "pStyle"), textOf(one)])).toEqual(levels.map((level) => [`Heading${level}`, `Level ${level}`]));
    for (const level of levels) {
      const style = all(parts["word/styles.xml"], "style").find((one) => one.getAttributeNS(W, "styleId") === `Heading${level}`)!;
      expect([val(style, "name"), val(style, "outlineLvl")]).toEqual([`heading ${level}`, String(level - 1)]);
    }
  });

  it("defines each style and each list that the document names", () => {
    const parts = partsOf(FULL);
    const styles = all(parts["word/styles.xml"], "style").map((one) => one.getAttributeNS(W, "styleId"));
    for (const name of ["pStyle", "tblStyle"]) for (const one of all(bodyOf(parts), name)) expect(styles).toContain(one.getAttributeNS(W, "val"));
    const nums = all(parts["word/numbering.xml"], "num").map((one) => one.getAttributeNS(W, "numId"));
    for (const one of all(bodyOf(parts), "numId")) expect(nums).toContain(one.getAttributeNS(W, "val"));
  });

  it("makes bold only the text that is marked bold", () => {
    const runs = all(bodyOf(write({ kind: "paragraph", text: ["a ", { text: "b", bold: true }, { text: " c" }] })), "r");
    expect(runs.map((run) => [textOf(run), all(run, "b").length])).toEqual([["a ", 0], ["b", 1], [" c", 0]]);
  });

  it("makes a list with numbering, and types no mark in the text", () => {
    const parts = write({ kind: "list", ordered: false, items: ["One", "Two"] }, { kind: "list", ordered: true, items: ["Three"] });
    const items = all(bodyOf(parts), "p");
    expect(items.map(textOf)).toEqual(["One", "Two", "Three"]);
    const formatOf = (item: Element) => {
      const num = all(parts["word/numbering.xml"], "num").find((one) => one.getAttributeNS(W, "numId") === val(item, "numId"))!;
      const abstract = all(parts["word/numbering.xml"], "abstractNum").find((one) => one.getAttributeNS(W, "abstractNumId") === val(num, "abstractNumId"))!;
      return val(abstract, "numFmt");
    };
    expect(items.map(formatOf)).toEqual(["bullet", "bullet", "decimal"]);
  });

  it("starts each numbered list at 1 again", () => {
    const parts = write({ kind: "list", ordered: true, items: ["a", "b"] }, { kind: "list", ordered: true, items: ["c"] });
    const [a, b, c] = all(bodyOf(parts), "p").map((one) => val(one, "numId"));
    expect(a).toBe(b);
    expect(c).not.toBe(a);
    for (const id of [a, c]) {
      const num = all(parts["word/numbering.xml"], "num").find((one) => one.getAttributeNS(W, "numId") === id)!;
      expect(val(num, "startOverride")).toBe("1");
    }
  });

  it("refuses more ordered lists than Word permits", () => {
    const lists = (count: number) => Array.from({ length: count }, (): DocxBlock => ({ kind: "list", ordered: true, items: ["a"] }));
    expect(() => writeDocx({ title: "t", blocks: lists(2046) })).not.toThrow();
    expect(() => writeDocx({ title: "t", blocks: lists(2047) })).toThrow("A document can have at most 2046 ordered lists.");
  });

  it("makes a table with a repeated bold head row, column widths, and borders", () => {
    const parts = write({ kind: "table", head: ["Name", "Type", "Note"], rows: [["Roof", "List", "x"]], widths: [1, 1, 2] });
    const [table] = all(bodyOf(parts), "tbl");
    const rows = all(table, "tr");
    expect(rows.map((row) => all(row, "tc").map(textOf))).toEqual([["Name", "Type", "Note"], ["Roof", "List", "x"]]);
    expect(rows.map((row) => all(row, "tblHeader").length)).toEqual([1, 0]);
    expect(rows.map((row) => all(row, "b").length)).toEqual([3, 0]);
    const grid = all(table, "gridCol").map((one) => Number(one.getAttributeNS(W, "w")));
    // A4 is 11906 wide, less two margins of 1440.
    expect(grid.reduce((sum, width) => sum + width, 0)).toBe(9026);
    expect(grid[2]).toBe(4513);
    for (const row of rows) expect(all(row, "tcW").map((one) => Number(one.getAttributeNS(W, "w")))).toEqual(grid);
    const style = all(parts["word/styles.xml"], "style").find((one) => one.getAttributeNS(W, "styleId") === val(table, "tblStyle"))!;
    expect([...all(style, "tblBorders")[0].children].map((one) => one.localName)).toEqual(["top", "left", "bottom", "right", "insideH", "insideV"]);
  });

  it("ends each cell with a paragraph, also an empty cell and a cell that a short row does not give", () => {
    const [table] = all(bodyOf(write({ kind: "table", head: ["A", "B"], rows: [["", "x"], ["y"], []] })), "tbl");
    expect(all(table, "tr").map((row) => all(row, "tc").map(textOf))).toEqual([["A", "B"], ["", "x"], ["y", ""], ["", ""]]);
    for (const cell of all(table, "tc")) expect(cell.lastElementChild?.localName).toBe("p");
  });

  it("puts a paragraph after each table, so that two tables stay apart", () => {
    const table: DocxBlock = { kind: "table", head: ["A"], rows: [["x"]] };
    expect([...bodyOf(write(table, table)).children].map((one) => one.localName)).toEqual(["tbl", "p", "tbl", "p", "sectPr"]);
  });

  it("refuses a table that it cannot write in full", () => {
    const table = (head: string[], rows: string[][], widths?: number[]) => () => writeDocx({ title: "t", blocks: [{ kind: "table", head, rows, widths }] });
    expect(table([], [])).toThrow("A table needs at least one column.");
    expect(table(["A"], [["x", "lost"]])).toThrow("Row 1 of a table has 2 cells for 1 columns.");
    for (const widths of [[1], [1, 0], [1, -1], [1, Number.NaN], [1, Number.POSITIVE_INFINITY]]) {
      expect(table(["A", "B"], [], widths)).toThrow("A table needs one width above 0 for each column.");
    }
  });

  // The text width is 9026. A column needs 436: the cell margins of 216, and one character of 11 points.
  it("refuses a column that is too narrow for text, and names it", () => {
    const table = (head: string[], widths?: number[]) => () => writeDocx({ title: "t", blocks: [{ kind: "table", head, rows: [], widths }] });
    expect(table(["A", "B"], [8590, 436])).not.toThrow();
    expect(table(["A", "B"], [8591, 435])).toThrow('Column 2 of a table ("B") is too narrow for text. Its width is 435 of 9026, and it needs 436.');
    expect(table(["A", "B", "C"], [1, 1e-300, 1])).toThrow('Column 2 of a table ("B") is too narrow for text. Its width is 0 ');
    // The sum of these widths is over the largest number.
    expect(table(["A", "B"], [1e308, 1e308])).toThrow('Column 1 of a table ("A") is too narrow for text.');
  });

  it("writes at most 20 equal columns", () => {
    const table = (count: number) => () => writeDocx({ title: "t", blocks: [{ kind: "table", head: Array.from({ length: count }, () => "x"), rows: [] }] });
    expect(table(20)).not.toThrow();
    expect(table(21)).toThrow("is too narrow for text.");
  });

  it("keeps a short row in one piece, and lets a row split that can be longer than a page", () => {
    const rows = [["Short", "1"], ["word ".repeat(3_000), "2"], [Array.from({ length: 70 }, () => "line").join("\n"), "3"], ["Short", "word ".repeat(700)]];
    const cantSplit = (keepRows: boolean) => all(bodyOf(partsOf({ title: "Synthetic shop", keepRows, blocks: [{ kind: "table", head: ["Name", "Number"], rows }] })), "tr").map((row) => all(row, "cantSplit").length);
    expect(cantSplit(true)).toEqual([1, 1, 0, 0, 0]);
    // The other documents keep their form.
    expect(cantSplit(false)).toEqual([1, 0, 0, 0, 0]);
  });

  it("keeps the end of a block with the next block", () => {
    const kept = (block: DocxBlock) => all(bodyOf(write(block, paragraph("Next"))), "p").map((one) => all(one, "keepNext").length);
    expect(kept({ kind: "paragraph", text: "One", keepNext: true })).toEqual([1, 0]);
    expect(kept({ kind: "list", ordered: false, items: ["One", "Two"], keepNext: true })).toEqual([0, 1, 0]);
    // The head, a row, the last row, and the empty paragraph after the table.
    expect(kept({ kind: "table", head: ["A"], rows: [["1"], ["2"]], keepNext: true })).toEqual([0, 0, 1, 1, 0]);
    expect(kept({ kind: "list", ordered: false, items: ["One", "Two"] })).toEqual([0, 0, 0]);
    const [last] = all(bodyOf(write({ kind: "list", ordered: false, items: ["One"], keepNext: true })), "pPr");
    expect([...last.children].map(({ localName }) => localName)).toEqual(["pStyle", "keepNext", "numPr"]);
  });

  it("makes a page break", () => {
    const breaks = all(bodyOf(write(paragraph("a"), { kind: "pageBreak" }, paragraph("b"))), "br");
    expect(breaks.map((one) => one.getAttributeNS(W, "type"))).toEqual(["page"]);
  });

  it("writes an empty document and an empty list", () => {
    expect([...bodyOf(write({ kind: "list", ordered: true, items: [] })).children].map((one) => one.localName)).toEqual(["sectPr"]);
  });
});

describe("writeDocx: the text", () => {
  it.each([
    ["XML", `</w:t></w:r></w:p><w:p/> & "x" ]]> &lt;`],
    ["a field, a link, and a macro", `{ HYPERLINK "https://example.com" } <w:fldSimple w:instr="AUTOOPEN"/> =cmd|x`],
    ["tabs and line ends", "\ta\t\tb\nc\n\nd\n"],
    ["leading and trailing spaces", "  a  b  "],
    ["right-to-left text", "שלום, עולם 12! mixed مرحبا (بك) end"],
    ["emoji", "ok \u{1F468}‍\u{1F469} \u{1F1EC}\u{1F1E7}"],
  ])("keeps %s", (_, text) => {
    expect(roundTrip(text)).toBe(text);
  });

  it("reads each form of a line end as one line break", () => {
    expect(roundTrip("a\r\nb\rc\u2028d\u2029e")).toBe("a\nb\nc\nd\ne");
  });

  it("replaces control characters and lone surrogates in each kind of block and in the title", () => {
    const bad = "a\u0000\u000B\uD800b\uFFFF";
    const good = "a\uFFFD\uFFFD\uFFFDb\uFFFD";
    const parts = partsOf({
      title: bad,
      blocks: [{ kind: "heading", level: 1, text: bad }, paragraph(bad), { kind: "list", ordered: true, items: [bad] }, { kind: "table", head: [bad], rows: [[bad]] }],
    });
    expect(all(bodyOf(parts), "p").map(textOf)).toEqual([good, good, good, good, good, ""]);
    expect(parts["docProps/core.xml"].documentElement.children[0].textContent).toBe(good);
  });

  it("adds no element from the text", () => {
    const names = (text: string) => all(bodyOf(write(paragraph(text))), "*").map((one) => one.localName);
    expect(names(`<w:hyperlink r:id="rId9"/><w:instrText>AUTOOPEN</w:instrText>`)).toEqual(["p", "r", "t", "sectPr", "pgSz", "pgMar"]);
  });

  it("keeps the spaces of each text node", () => {
    for (const one of all(bodyOf(partsOf(FULL)), "t")) expect(one.getAttribute("xml:space")).toBe("preserve");
  });

  // ISO/IEC 29500-1, 17.3.2.30: w:rtl must be on for strong right-to-left text, and off for strong left-to-right text.
  it("marks right-to-left text, and only that text", () => {
    const runs = (text: string) => all(bodyOf(write(paragraph(text))), "r").map((run) => [textOf(run), all(run, "rtl").length]);
    expect(runs("Name: שלום עולם 12 end")).toEqual([["Name: ", 0], ["שלום עולם", 1], [" 12 end", 0]]);
    expect(runs("plain 12")).toEqual([["plain 12", 0]]);
  });

  it("sets the direction of a paragraph from its first letter", () => {
    const bidi = (text: string) => all(bodyOf(write(paragraph(text))), "bidi").length;
    expect([bidi("12 שלום end"), bidi("end שלום"), bidi("12")]).toEqual([1, 0, 0]);
  });
});

describe("writeDocx: the DOCX reader of Assist", () => {
  // scanTemplateFile is the only reader of a DOCX in this repo. It joins the text runs of a paragraph.
  it("reads the text back, and finds a token that is whole", () => {
    const bytes = writeDocx({
      title: "t",
      blocks: [
        { kind: "heading", level: 1, text: "Lookup DATALOOKUP_ID_3" },
        { kind: "list", ordered: true, items: ["DATALOOKUP_ID_4"] },
        { kind: "table", head: ["DATALOOKUP_ID_5"], rows: [["DATALOOKUP_ID_6\tDATALOOKUP_ID_7"]] },
      ],
    });
    const scan = scanTemplateFile("docx", bytes, new Set());
    if (!scan.ok) throw new Error(scan.reason);
    expect(scan.found.map((one) => [one.token, one.whole, one.outside])).toEqual([3, 4, 5, 6, 7].map((id) => [`DATALOOKUP_ID_${id}`, true, false]));
  });
});

describe("writeDocx: a large document", () => {
  it("writes 300 tables with 5,000 rows in total", () => {
    const blocks: DocxBlock[] = [];
    let row = 0;
    for (let table = 0; table < 300; table += 1) {
      const rows = Array.from({ length: table < 200 ? 17 : 16 }, () => [`Question ${(row += 1)}`, "List", "A made-up note & more"]);
      blocks.push({ kind: "heading", level: 2, text: `Page ${table + 1}` }, { kind: "table", head: ["Name", "Type", "Note"], rows });
    }
    const xml = strFromU8(unzipSync(writeDocx({ title: "Large", blocks }))["word/document.xml"]);
    expect(xml.match(/<w:tbl>/g)).toHaveLength(300);
    expect(xml.match(/<w:tr>/g)).toHaveLength(5000 + 300);
    expect(xml).toContain("Question 5000<");
  });
});
