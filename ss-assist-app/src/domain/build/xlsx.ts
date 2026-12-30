import { unzipSync } from "fflate";

// The sheet reader of an xlsx workbook. Plan: docs/specs/doing/slice-11-build-from-specification-plan.md, Task 5.
// No one XML parser runs in all three places: the browser, the Worker, and vitest. So this file reads the few parts
// that it needs with its own small scan: the workbook part for the sheet names, the shared string table, and
// the rows and cells of each sheet. It keeps every character of a cell, so the leading spaces that give the nesting of
// an Acturis workbook stay. It makes no network call and never throws on bad bytes. A bad file gives a refusal.

// One row of a sheet. number is the row number of the sheet, from 1. cells holds the text of each cell by column,
// from column A. A missing cell between two cells is an empty string. A number keeps the text that the sheet stores.
export type SheetRow = { number: number; cells: string[] };

export type Sheet = { name: string; rows: SheetRow[] };

// The sheets in the order of the workbook.
export type Workbook = { sheets: Sheet[] };

// Why the read refused the file:
// - not-a-zip: the bytes are not a zip that fflate can open.
// - not-a-workbook: the zip has no workbook part.
// - no-risk-capture: the workbook has no "Risk capture" sheet.
// - broken: a part that the workbook names is missing, or a cell names a shared string that the table does not hold.
// - too-large: the parts that the read needs are larger than the limit when unzipped.
export type XlsxRefusal = "not-a-zip" | "not-a-workbook" | "no-risk-capture" | "broken" | "too-large";

export type XlsxRead = { ok: true; workbook: Workbook } | { ok: false; refusal: XlsxRefusal; reason: string };

// The sheet that every Acturis data-capture workbook has. It gives the order of the questions.
export const RISK_CAPTURE_SHEET = "Risk capture";

// The most bytes that the XML parts of one workbook may hold when unzipped. Commercial Combined, the larger fixture,
// holds about 20 MB. The limit stops a zip that unzips to more than the browser can hold.
export const XLSX_READ_MAX_BYTES = 256 * 1024 * 1024;

export type XlsxOptions = { maxBytes?: number };

const WORKBOOK_DEFAULT = "xl/workbook.xml";

// A refusal for a part that the read cannot use. The read catches it and gives the refusal as the result.
class Refusal extends Error {
  constructor(
    readonly refusal: XlsxRefusal,
    readonly reason: string,
  ) {
    super(reason);
  }
}

// The sheet of the given name. Case is ignored, because a workbook may write "Risk Capture".
export function sheetByName(workbook: Workbook, name: string): Sheet | undefined {
  const wanted = name.trim().toLowerCase();
  return workbook.sheets.find((sheet) => sheet.name.trim().toLowerCase() === wanted);
}

// The text of the cell at a column index from 0. A missing cell gives an empty string.
export function cellAt(row: SheetRow, index: number): string {
  return row.cells[index] ?? "";
}

export function readWorkbook(bytes: Uint8Array, options: XlsxOptions = {}): XlsxRead {
  try {
    return { ok: true, workbook: read(bytes, options.maxBytes ?? XLSX_READ_MAX_BYTES) };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, refusal: error.refusal, reason: error.reason };
    return { ok: false, refusal: "broken", reason: "The workbook could not be read." };
  }
}

function read(bytes: Uint8Array, maxBytes: number): Workbook {
  const parts = unzipParts(bytes, maxBytes);
  const workbookPath = officeDocumentPath(parts) ?? WORKBOOK_DEFAULT;
  const workbookXml = parts.get(workbookPath);
  if (workbookXml === undefined) throw new Refusal("not-a-workbook", "The file is a zip, but not an Excel workbook.");

  const rels = relationships(parts, workbookPath);
  const entries = sheetEntries(workbookXml);
  if (!entries.some((entry) => entry.name.trim().toLowerCase() === RISK_CAPTURE_SHEET.toLowerCase())) {
    throw new Refusal("no-risk-capture", `The workbook has no "${RISK_CAPTURE_SHEET}" sheet.`);
  }

  const sharedRel = [...rels.values()].find((rel) => rel.type.endsWith("/sharedStrings"));
  let shared: string[] = [];
  if (sharedRel) {
    const xml = parts.get(sharedRel.target);
    if (xml === undefined) throw new Refusal("broken", "The workbook names a shared string table that it does not hold.");
    shared = sharedStrings(xml);
  }

  const sheets = entries.map((entry) => {
    const target = rels.get(entry.relId)?.target;
    const xml = target === undefined ? undefined : parts.get(target);
    if (xml === undefined) throw new Refusal("broken", `The workbook does not hold the sheet "${entry.name}".`);
    return { name: entry.name, rows: sheetRows(xml, shared, entry.name) };
  });
  return { sheets };
}

// The XML and relationship parts of the zip, decoded as text. Images and binary parts are left out.
function unzipParts(bytes: Uint8Array, maxBytes: number): Map<string, string> {
  let total = 0;
  let tooLarge = false;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter: ({ name, originalSize }) => {
        if (!/\.(xml|rels)$/i.test(name)) return false;
        total += originalSize;
        if (total > maxBytes) tooLarge = true;
        return !tooLarge;
      },
    });
  } catch {
    throw new Refusal("not-a-zip", "The file is not an Excel workbook (.xlsx).");
  }
  if (tooLarge) throw new Refusal("too-large", "The workbook is too large to read in the browser.");
  const decoder = new TextDecoder();
  const parts = new Map<string, string>();
  for (const [name, data] of Object.entries(entries)) parts.set(name, decoder.decode(data));
  return parts;
}

type Relationship = { type: string; target: string };

// The path of the main part, from the package relationships.
function officeDocumentPath(parts: Map<string, string>): string | undefined {
  const rels = relationships(parts, "");
  return [...rels.values()].find((rel) => rel.type.endsWith("/officeDocument"))?.target;
}

// The relationships of a part by id. Each target is a path in the zip.
function relationships(parts: Map<string, string>, partPath: string): Map<string, Relationship> {
  const slash = partPath.lastIndexOf("/");
  const folder = slash < 0 ? "" : partPath.slice(0, slash + 1);
  const file = partPath.slice(slash + 1);
  const xml = parts.get(`${folder}_rels/${file}.rels`);
  const result = new Map<string, Relationship>();
  if (xml === undefined) return result;
  for (const element of elements(xml, "Relationship")) {
    const id = attribute(element.attributes, "Id");
    const target = attribute(element.attributes, "Target");
    if (id === undefined || target === undefined) continue;
    if (attribute(element.attributes, "TargetMode") === "External") continue;
    result.set(id, { type: attribute(element.attributes, "Type") ?? "", target: resolvePath(folder, target) });
  }
  return result;
}

// A target relative to the folder of its part, or absolute from the zip root.
function resolvePath(folder: string, target: string): string {
  const path = target.startsWith("/") ? target.slice(1) : folder + target;
  const out: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "..") out.pop();
    else if (segment !== "." && segment !== "") out.push(segment);
  }
  return out.join("/");
}

// The sheets that the workbook part lists, in order, with the relationship id of each.
function sheetEntries(xml: string): { name: string; relId: string }[] {
  const sheets = elements(xml, "sheet").map((element) => ({
    name: decodeText(attribute(element.attributes, "name") ?? ""),
    relId: attribute(element.attributes, "id") ?? "",
  }));
  if (sheets.length === 0) throw new Refusal("not-a-workbook", "The workbook lists no sheets.");
  return sheets;
}

// The text of each item of the shared string table, by index.
function sharedStrings(xml: string): string[] {
  return elements(xml, "si").map((element) => runText(element.content));
}

// The text of a string item: the one <t>, or the <t> of each rich text run, joined. Phonetic text (<rPh>) is left out.
function runText(content: string): string {
  const visible = content.replace(/<(?:[\w.-]+:)?rPh\b[\s\S]*?<\/(?:[\w.-]+:)?rPh>/g, "");
  return elements(visible, "t")
    .map((element) => decodeText(element.content))
    .join("");
}

function sheetRows(xml: string, shared: string[], sheetName: string): SheetRow[] {
  const rows: SheetRow[] = [];
  let previous = 0;
  for (const row of elements(xml, "row")) {
    const stated = Number.parseInt(attribute(row.attributes, "r") ?? "", 10);
    const number = Number.isInteger(stated) && stated > 0 ? stated : previous + 1;
    previous = number;
    const cells: string[] = [];
    let column = -1;
    for (const cell of elements(row.content, "c")) {
      const reference = attribute(cell.attributes, "r");
      const stated = reference === undefined ? undefined : columnIndex(reference);
      column = stated ?? column + 1;
      while (cells.length < column) cells.push("");
      cells[column] = cellText(cell, shared, sheetName, reference ?? `row ${number}`);
    }
    rows.push({ number, cells });
  }
  return rows;
}

function cellText(cell: Element, shared: string[], sheetName: string, reference: string): string {
  const type = attribute(cell.attributes, "t");
  if (type === "inlineStr") {
    const inline = elements(cell.content, "is")[0];
    return inline === undefined ? "" : runText(inline.content);
  }
  const value = elements(cell.content, "v")[0];
  const raw = value === undefined ? "" : decodeText(value.content);
  if (type !== "s") return raw;
  if (raw === "") return "";
  const index = Number(raw);
  const text = Number.isInteger(index) ? shared[index] : undefined;
  if (text === undefined) {
    throw new Refusal("broken", `Cell ${reference} of the sheet "${sheetName}" names a shared string that the table does not hold.`);
  }
  return text;
}

// The column of a cell reference such as AB12, from 0. Undefined for a reference that is not a cell.
function columnIndex(reference: string): number | undefined {
  const match = /^\$?([A-Za-z]{1,3})\$?\d*$/.exec(reference);
  if (!match) return undefined;
  let index = 0;
  for (const letter of match[1].toUpperCase()) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
}

type Element = { attributes: string; content: string };

// Each element of the local name in the XML, with or without a namespace prefix. A self-closing element has empty
// content. The scan does not nest: the elements that this file reads do not hold an element of their own name.
// The attributes may hold a raw ">" inside a quoted value. Each pattern is compiled once for each name.
const elementPatterns = new Map<string, RegExp>();

function elements(xml: string, name: string): Element[] {
  let pattern = elementPatterns.get(name);
  if (pattern === undefined) {
    pattern = new RegExp(
      `<(?:[\\w.-]+:)?${name}(?=[\\s/>])((?:[^>"']|"[^"]*"|'[^']*')*?)(?:/>|>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}\\s*>)`,
      "g",
    );
    elementPatterns.set(name, pattern);
  }
  // matchAll works on a copy of the pattern, so the shared pattern keeps no state between calls.
  const result: Element[] = [];
  for (const match of xml.matchAll(pattern)) result.push({ attributes: match[1], content: match[2] ?? "" });
  return result;
}

// The value of an attribute by its local name, with or without a namespace prefix. Entities stay encoded.
const attributePatterns = new Map<string, RegExp>();

function attribute(attributes: string, name: string): string | undefined {
  let pattern = attributePatterns.get(name);
  if (pattern === undefined) {
    pattern = new RegExp(`(?:^|\\s)(?:[\\w.-]+:)?${name}\\s*=\\s*(["'])([\\s\\S]*?)\\1`);
    attributePatterns.set(name, pattern);
  }
  const match = pattern.exec(attributes);
  return match?.[2];
}

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

// The text of XML character data: the XML entities first, then the _xHHHH_ escape that Excel writes for a
// character that XML cannot hold. _x005F_ is an escaped underscore.
function decodeText(text: string): string {
  const xml = text.replace(/&(#x[0-9A-Fa-f]+|#\d+|[A-Za-z]+);/g, (whole, entity: string) => {
    if (entity.startsWith("#")) {
      const code = entity[1] === "x" ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10);
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[entity] ?? whole;
  });
  return xml.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
}
