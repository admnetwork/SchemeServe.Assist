import { strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { describe, expect, it } from "vitest";
import { cellAt, readWorkbook, sheetByName } from "./xlsx";

// The workbooks are synthetic. Each test builds a small xlsx zip in memory with fflate. No value comes from inputs/.

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG = "http://schemas.openxmlformats.org/package/2006/relationships";

type SheetSpec = { name: string; data: string };

// A sheet part with the given sheetData content.
function sheetXml(data: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${MAIN}"><sheetData>${data}</sheetData></worksheet>`;
}

// A shared string table from raw <si> items.
function sharedXml(items: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="${MAIN}" count="${items.length}" uniqueCount="${items.length}">${items.join("")}</sst>`;
}

// A workbook zip. The sheets keep their order. shared is the raw <si> items, or undefined for no shared string part.
function makeXlsx(sheets: SheetSpec[], shared?: string[]): Uint8Array {
  const sheetEntries = sheets
    .map((sheet, i) => `<sheet name="${sheet.name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join("");
  const rels = sheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join("");
  const sharedRel = shared
    ? `<Relationship Id="rId${sheets.length + 1}" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/>`
    : "";
  const files: Zippable = {
    "[Content_Types].xml": strToU8("<Types/>"),
    "_rels/.rels": strToU8(
      `<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    "xl/workbook.xml": strToU8(
      `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${sheetEntries}</sheets></workbook>`,
    ),
    "xl/_rels/workbook.xml.rels": strToU8(`<Relationships xmlns="${PKG}">${rels}${sharedRel}</Relationships>`),
  };
  sheets.forEach((sheet, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(sheet.data));
  });
  if (shared) files["xl/sharedStrings.xml"] = strToU8(sharedXml(shared));
  return zipSync(files);
}

// A "Risk capture" sheet, so that the read accepts the workbook.
const RISK: SheetSpec = { name: "Risk capture", data: "" };

function read(sheets: SheetSpec[], shared?: string[]) {
  const result = readWorkbook(makeXlsx(sheets, shared));
  if (!result.ok) throw new Error(`refused: ${result.refusal} ${result.reason}`);
  return result.workbook;
}

describe("readWorkbook", () => {
  it("gives the sheet names in workbook order", () => {
    const workbook = read([{ name: "Cover", data: "" }, RISK, { name: "Risk capture with answers", data: "" }]);
    expect(workbook.sheets.map((sheet) => sheet.name)).toEqual(["Cover", "Risk capture", "Risk capture with answers"]);
  });

  it("reads shared strings, inline strings, numbers, and formula strings", () => {
    const workbook = read(
      [
        {
          name: "Risk capture",
          data:
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>inline</t></is></c>' +
            '<c r="C1"><v>280</v></c><c r="D1" t="n"><v>2.5</v></c><c r="E1" t="str"><f>A1</f><v>calc</v></c>' +
            '<c r="F1" t="b"><v>1</v></c></row>',
        },
      ],
      ["<si><t>shared</t></si>"],
    );
    expect(workbook.sheets[0].rows).toEqual([{ number: 1, cells: ["shared", "inline", "280", "2.5", "calc", "1"] }]);
  });

  it("keeps the leading spaces of a cell, with and without xml:space", () => {
    const workbook = read(
      [
        {
          name: "Risk capture",
          data:
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c>' +
            '<c r="C1" t="inlineStr"><is><t xml:space="preserve">            Deep</t></is></c></row>',
        },
      ],
      ['<si><t xml:space="preserve">      Occupancy Details</t></si>', "<si><t>      Plain  </t></si>"],
    );
    expect(workbook.sheets[0].rows[0].cells).toEqual(["      Occupancy Details", "      Plain  ", "            Deep"]);
  });

  it("decodes XML entities in strings and sheet names", () => {
    const workbook = read(
      [
        { name: "Cover &amp; key", data: "" },
        { name: "Risk capture", data: '<row r="1"><c r="A1" t="s"><v>0</v></c></row>' },
      ],
      ["<si><t>Status &amp; type &lt;a&gt; &quot;q&quot; &apos;s&apos; &#163; &#x41;</t></si>"],
    );
    expect(workbook.sheets[0].name).toBe("Cover & key");
    expect(workbook.sheets[1].rows[0].cells).toEqual([`Status & type <a> "q" 's' £ A`]);
  });

  it("decodes the _xHHHH_ escape of a control character", () => {
    const workbook = read([{ name: "Risk capture", data: '<row r="1"><c r="A1" t="s"><v>0</v></c></row>' }], [
      "<si><t>line_x000D_\nnext _x005F_x0041_</t></si>",
    ]);
    expect(workbook.sheets[0].rows[0].cells).toEqual(["line\r\nnext _x0041_"]);
  });

  it("joins the runs of a rich text string and leaves out phonetic text", () => {
    const workbook = read(
      [{ name: "Risk capture", data: '<row r="1"><c r="A1" t="s"><v>0</v></c></row>' }],
      [
        '<si><r><rPr><b/></rPr><t xml:space="preserve">  Bold </t></r><r><t>plain</t></r>' +
          "<rPh sb=\"0\" eb=\"1\"><t>phonetic</t></rPh><phoneticPr fontId=\"1\"/></si>",
      ],
    );
    expect(workbook.sheets[0].rows[0].cells).toEqual(["  Bold plain"]);
  });

  it("fills a missing cell with an empty string and keeps the row numbers", () => {
    const workbook = read([
      {
        name: "Risk capture",
        data:
          '<row r="1"><c r="A1" t="inlineStr"><is><t>a</t></is></c><c r="D1" t="inlineStr"><is><t>d</t></is></c></row>' +
          '<row r="3"><c r="B3"><v>7</v></c></row>',
      },
    ]);
    expect(workbook.sheets[0].rows).toEqual([
      { number: 1, cells: ["a", "", "", "d"] },
      { number: 3, cells: ["", "7"] },
    ]);
  });

  it("reads self-closing rows, cells, and strings as empty", () => {
    const workbook = read(
      [
        {
          name: "Risk capture",
          data:
            '<row r="1" spans="1:3"/>' +
            '<row r="2"><c r="A2" s="1"/><c r="B2" t="s"><v>0</v></c><c r="C2" t="inlineStr"><is><t/></is></c>' +
            '<c r="D2"><v/></c></row>',
        },
      ],
      ["<si><t/></si>"],
    );
    expect(workbook.sheets[0].rows).toEqual([
      { number: 1, cells: [] },
      { number: 2, cells: ["", "", "", ""] },
    ]);
  });

  it("places a cell with no reference after the cell before it", () => {
    const workbook = read([
      {
        name: "Risk capture",
        data: '<row><c t="inlineStr"><is><t>a</t></is></c><c><v>2</v></c></row><row><c r="C2"><v>3</v></c><c><v>4</v></c></row>',
      },
    ]);
    expect(workbook.sheets[0].rows).toEqual([
      { number: 1, cells: ["a", "2"] },
      { number: 2, cells: ["", "", "3", "4"] },
    ]);
  });

  it("reads column references past Z", () => {
    const workbook = read([{ name: "Risk capture", data: '<row r="1"><c r="AB1"><v>1</v></c></row>' }]);
    expect(workbook.sheets[0].rows[0].cells).toHaveLength(28);
    expect(workbook.sheets[0].rows[0].cells[27]).toBe("1");
  });

  it("reads a sheet whose elements carry a namespace prefix", () => {
    const data = `<x:worksheet xmlns:x="${MAIN}"><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c></x:row></x:sheetData></x:worksheet>`;
    const files = unzipAll(makeXlsx([RISK], ["<si><t>prefixed</t></si>"]));
    files["xl/worksheets/sheet1.xml"] = strToU8(data);
    const result = readWorkbook(zipSync(files));
    expect(result.ok && result.workbook.sheets[0].rows).toEqual([{ number: 1, cells: ["prefixed"] }]);
  });

  it("reads a raw > inside a quoted attribute value", () => {
    const workbook = read([{ name: "A>B", data: "" }, RISK]);
    expect(workbook.sheets.map((sheet) => sheet.name)).toEqual(["A>B", "Risk capture"]);
  });

  it("gives an empty string for a cell past the end of a row", () => {
    const row = { number: 1, cells: ["a"] };
    expect(cellAt(row, 0)).toBe("a");
    expect(cellAt(row, 5)).toBe("");
  });

  it("finds a sheet by name without regard to case", () => {
    const workbook = read([RISK, { name: "Risk Capture with ABI", data: "" }]);
    expect(sheetByName(workbook, "risk capture with abi")?.name).toBe("Risk Capture with ABI");
    expect(sheetByName(workbook, "Missing")).toBeUndefined();
  });
});

describe("readWorkbook refusals", () => {
  it("refuses bytes that are not a zip", () => {
    const result = readWorkbook(strToU8("PART,QUESTION\nA,B\n"));
    expect(result).toMatchObject({ ok: false, refusal: "not-a-zip" });
    expect(!result.ok && result.reason).toBeTruthy();
  });

  it("refuses a zip that is not a workbook", () => {
    const result = readWorkbook(zipSync({ "manifest.json": strToU8("{}") }));
    expect(result).toMatchObject({ ok: false, refusal: "not-a-workbook" });
    expect(!result.ok && result.reason).toBeTruthy();
  });

  it("refuses a workbook with no Risk capture sheet", () => {
    const result = readWorkbook(makeXlsx([{ name: "Cover", data: "" }, { name: "Risk capture with answers", data: "" }]));
    expect(result).toMatchObject({ ok: false, refusal: "no-risk-capture" });
    expect(!result.ok && result.reason).toContain("Risk capture");
  });

  it("refuses a workbook whose sheet part is missing", () => {
    const files = unzipAll(makeXlsx([RISK]));
    delete files["xl/worksheets/sheet1.xml"];
    const result = readWorkbook(zipSync(files));
    expect(result).toMatchObject({ ok: false, refusal: "broken" });
    expect(!result.ok && result.reason).toContain("Risk capture");
  });

  it("refuses a shared string index that the table does not hold", () => {
    const result = readWorkbook(
      makeXlsx([{ name: "Risk capture", data: '<row r="1"><c r="A1" t="s"><v>3</v></c></row>' }], ["<si><t>a</t></si>"]),
    );
    expect(result).toMatchObject({ ok: false, refusal: "broken" });
    expect(!result.ok && result.reason).toContain("A1");
  });

  it("refuses a workbook that unzips past the limit", () => {
    const result = readWorkbook(makeXlsx([RISK]), { maxBytes: 100 });
    expect(result).toMatchObject({ ok: false, refusal: "too-large" });
  });

  it("never throws on random bytes", () => {
    const bytes = new Uint8Array(512);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 73 + 11) % 256;
    bytes[0] = 0x50;
    bytes[1] = 0x4b;
    expect(() => readWorkbook(bytes)).not.toThrow();
    expect(readWorkbook(bytes).ok).toBe(false);
  });
});

function unzipAll(bytes: Uint8Array): Zippable {
  return { ...unzipSync(bytes) };
}
