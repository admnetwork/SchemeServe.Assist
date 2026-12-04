import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { Resolve } from "./remap";
import { checkTemplateIds, mapTemplateFile, scanTemplateFile, TEMPLATE_IDS_TEXT, templateIdNotes, type TokenTarget } from "./template-ids";
import type { IdKind, SourceId } from "./types";

// Slice 10 Task 14: the source ids in the files of held templates. Every DOCX file here is built in code with fflate.
// No file comes from inputs/. Every target id differs from its source id by OFFSET, so a leaked source id fails a test.

const OFFSET = 1000;
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`;
const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`;

// A paragraph with one run for each text.
const p = (...texts: string[]) => `<w:p><w:pPr><w:jc w:val="left"/></w:pPr>${texts.map((text) => `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`).join("")}</w:p>`;
const documentXml = (body: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W}"><w:body>${body}<w:sectPr/></w:body></w:document>`;

// A synthetic DOCX file: the content types, the relationships, the document, and a footer.
function docx(body: string, footer = p("Synthetic footer")): Uint8Array {
  return zipSync({
    "[Content_Types].xml": strToU8(CONTENT_TYPES),
    "_rels/.rels": strToU8(RELS),
    "word/document.xml": strToU8(documentXml(body)),
    "word/footer1.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="${W}">${footer}</w:ftr>`),
    "word/media/logo.png": new Uint8Array([137, 80, 78, 71, 1, 2, 3]),
  });
}

// The target of each source id: risk groups 11 and 12, lookup 3, and template 31 have one. Others have none.
const TARGETS = new Map<string, number>([
  ["risk-group:11", 11 + OFFSET],
  ["risk-group:12", 12 + OFFSET],
  ["lookup:3", 3 + OFFSET],
  ["template:31", 31 + OFFSET],
]);
const resolve: Resolve = (idKind: IdKind, sourceId: SourceId) => TARGETS.get(`${idKind}:${String(sourceId)}`);
const target = (idKind: IdKind, sourceId: SourceId): TokenTarget => {
  const id = resolve(idKind, sourceId);
  return id === undefined ? { reason: TEMPLATE_IDS_TEXT.noTarget(idKind, sourceId) } : { id };
};
const RISK_GROUPS = new Set<SourceId>([11, 12]);

describe("scanTemplateFile and checkTemplateIds: a DOCX file", () => {
  it("maps a token that is whole in one text node", () => {
    const scan = scanTemplateFile("docx", docx(p("Group RISKGROUP_ID_11 applies.")), RISK_GROUPS);
    const result = checkTemplateIds("Schedule", scan, target);
    expect(result.changes).toEqual([{ template: "Schedule", token: "RISKGROUP_ID_11", from: "11", to: String(11 + OFFSET), count: 1 }]);
    expect(result.warnings).toEqual([]);
    expect(result.notChecked).toBeUndefined();
  });

  it("warns, with no change, about a token split across runs", () => {
    const scan = scanTemplateFile("docx", docx(p("Group RISKGROUP_ID_1", "1 applies.")), RISK_GROUPS);
    const result = checkTemplateIds("Schedule", scan, target);
    expect(result.changes).toEqual([]);
    expect(result.warnings).toEqual([{ template: "Schedule", token: "RISKGROUP_ID_11", reason: TEMPLATE_IDS_TEXT.split }]);
  });

  it("warns, with no change, about a token whose id has no target id", () => {
    const scan = scanTemplateFile("docx", docx(p("Rates DATALOOKUP_ID_77 here.")), RISK_GROUPS);
    const result = checkTemplateIds("Schedule", scan, target);
    expect(result.changes).toEqual([]);
    expect(result.warnings).toEqual([{ template: "Schedule", token: "DATALOOKUP_ID_77", reason: TEMPLATE_IDS_TEXT.noTarget("lookup", 77) }]);
  });

  it("warns about a token outside a text node, such as in a field attribute", () => {
    const field = `<w:p><w:fldSimple w:instr=" MERGEFIELD RISKGROUP_ID_12 "><w:r><w:t>x</w:t></w:r></w:fldSimple></w:p>`;
    const result = checkTemplateIds("Schedule", scanTemplateFile("docx", docx(field), RISK_GROUPS), target);
    expect(result.changes).toEqual([]);
    expect(result.warnings).toEqual([{ template: "Schedule", token: "RISKGROUP_ID_12", reason: TEMPLATE_IDS_TEXT.outside }]);
  });

  it("uses the token rules of the records: a commission name of a source risk group, and no other number", () => {
    const body = p("Commission_11 and CommissionFromInsurer_12_Rate.") + p("TotalCommission_11, Commission_99, and 13,3 stay.");
    const result = checkTemplateIds("Schedule", scanTemplateFile("docx", docx(body), RISK_GROUPS), target);
    expect(result.changes.map(({ token, to }) => [token, to])).toEqual([
      ["Commission_11", String(11 + OFFSET)],
      ["CommissionFromInsurer_12", String(12 + OFFSET)],
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("reads the text of each XML part, such as a footer, and counts each token once with its count", () => {
    const result = checkTemplateIds("Schedule", scanTemplateFile("docx", docx(p("DATALOOKUP_ID_3"), p("See DATALOOKUP_ID_3.")), RISK_GROUPS), target);
    expect(result.changes).toEqual([{ template: "Schedule", token: "DATALOOKUP_ID_3", from: "3", to: String(3 + OFFSET), count: 2 }]);
  });

  it("does not check a DOCX file that is not a zip", () => {
    const result = checkTemplateIds("Schedule", scanTemplateFile("docx", strToU8("not a zip"), RISK_GROUPS), target);
    expect(result).toEqual({ template: "Schedule", changes: [], warnings: [], notChecked: TEMPLATE_IDS_TEXT.notZip });
  });

  it("shows a target that a step before the template step gives, as a later id", () => {
    const later: TokenTarget = { later: "the id of the new lookup Synth Rates" };
    const result = checkTemplateIds("Schedule", scanTemplateFile("docx", docx(p("DATALOOKUP_ID_6")), RISK_GROUPS), () => later);
    expect(result.changes).toEqual([{ template: "Schedule", token: "DATALOOKUP_ID_6", from: "6", to: "the id of the new lookup Synth Rates", count: 1 }]);
  });
});

describe("mapTemplateFile: the changed DOCX file", () => {
  it("opens as a zip with the same parts in the same order, and only the mapped text differs", () => {
    const held = docx(p("Group RISKGROUP_ID_11 applies.") + p("Split RISKGROUP_ID_1", "2 stays.") + p("DATALOOKUP_ID_77 stays."), p("Footer DOCUMENTTEMPLATE_ID_31"));
    const mapped = mapTemplateFile("Schedule", "docx", held, RISK_GROUPS, resolve);
    expect(mapped.changed).toBe(true);
    const before = unzipSync(held);
    const after = unzipSync(mapped.bytes);
    expect(Object.keys(after)).toEqual(Object.keys(before));
    for (const name of ["[Content_Types].xml", "_rels/.rels", "word/media/logo.png"]) expect(after[name]).toEqual(before[name]);
    expect(strFromU8(after["word/document.xml"])).toBe(strFromU8(before["word/document.xml"]).replace("RISKGROUP_ID_11 applies", `RISKGROUP_ID_${11 + OFFSET} applies`));
    expect(strFromU8(after["word/footer1.xml"])).toBe(strFromU8(before["word/footer1.xml"]).replace("DOCUMENTTEMPLATE_ID_31", `DOCUMENTTEMPLATE_ID_${31 + OFFSET}`));
    expect(mapped.result.changes.map(({ token }) => token)).toEqual(["RISKGROUP_ID_11", "DOCUMENTTEMPLATE_ID_31"]);
    expect(mapped.result.warnings.map(({ token, reason }) => [token, reason])).toEqual([
      ["RISKGROUP_ID_12", TEMPLATE_IDS_TEXT.split],
      ["DATALOOKUP_ID_77", TEMPLATE_IDS_TEXT.noTarget("lookup", 77)],
    ]);
  });

  it("gives the held bytes when no token is mapped", () => {
    const held = docx(p("Split RISKGROUP_ID_1", "1 stays.") + p("DATALOOKUP_ID_77 stays."));
    const mapped = mapTemplateFile("Schedule", "docx", held, RISK_GROUPS, resolve);
    expect(mapped.changed).toBe(false);
    expect(mapped.bytes).toBe(held);
    expect(mapped.result.warnings).toHaveLength(2);
  });

  it("keeps a byte order mark and the text around the token", () => {
    const held = zipSync({ "word/document.xml": new Uint8Array([0xef, 0xbb, 0xbf, ...strToU8(documentXml(p("Café RISKGROUP_ID_11")))]) });
    const mapped = mapTemplateFile("Schedule", "docx", held, RISK_GROUPS, resolve);
    const part = unzipSync(mapped.bytes)["word/document.xml"];
    expect([...part.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(part)).toContain(`Café RISKGROUP_ID_${11 + OFFSET}`);
  });
});

// The compression method of a part in the local file header of a zip: 0 is stored, 8 is deflated.
function methodOf(zip: Uint8Array, part: string): number | undefined {
  const name = strToU8(part);
  for (let at = 0; at + 30 < zip.length; at += 1) {
    if (zip[at] !== 0x50 || zip[at + 1] !== 0x4b || zip[at + 2] !== 3 || zip[at + 3] !== 4) continue;
    const length = zip[at + 26] | (zip[at + 27] << 8);
    if (length === name.length && name.every((byte, n) => zip[at + 30 + n] === byte)) return zip[at + 8] | (zip[at + 9] << 8);
  }
  return undefined;
}

describe("mapTemplateFile: review fixes", () => {
  it("writes the same zip for the same file, and does not compress a media part again", () => {
    const held = docx(p("Group RISKGROUP_ID_11 applies."));
    const first = mapTemplateFile("Schedule", "docx", held, RISK_GROUPS, resolve);
    const second = mapTemplateFile("Schedule", "docx", held, RISK_GROUPS, resolve);
    expect(first.changed).toBe(true);
    expect(second.bytes).toEqual(first.bytes);
    expect(methodOf(first.bytes, "word/media/logo.png")).toBe(0);
    expect(methodOf(first.bytes, "word/document.xml")).toBe(8);
  });

  it("does not map a longer id that only starts with a mapped id (O1)", () => {
    const only12: Resolve = (idKind, sourceId) => (idKind === "risk-group" && sourceId === 12 ? 12 + OFFSET : undefined);
    const held = docx(p("Group RISKGROUP_ID_123 applies."));
    const mapped = mapTemplateFile("Schedule", "docx", held, new Set<SourceId>([12]), only12);
    expect(mapped.changed).toBe(false);
    expect(mapped.bytes).toBe(held);
    expect(mapped.result.warnings).toEqual([{ template: "Schedule", token: "RISKGROUP_ID_123", reason: TEMPLATE_IDS_TEXT.noTarget("risk-group", 123) }]);
  });

  it.each(["<w:tab/>", "<w:br/>"])("does not join text across %s into one token (O2)", (mark) => {
    const body = `<w:p><w:r><w:t>RISKGROUP_ID_11</w:t>${mark}<w:t>2024</w:t></w:r></w:p>`;
    const result = checkTemplateIds("Schedule", scanTemplateFile("docx", docx(body), RISK_GROUPS), target);
    expect(result.warnings).toEqual([]);
    expect(result.changes).toEqual([{ template: "Schedule", token: "RISKGROUP_ID_11", from: "11", to: String(11 + OFFSET), count: 1 }]);
  });

  it("reads no text node from a self-closed w:t, and makes no edit (N1)", () => {
    const held = docx(`<w:p><w:r><w:t xml:space="preserve"/></w:r></w:p>`);
    const mapped = mapTemplateFile("Schedule", "docx", held, RISK_GROUPS, resolve);
    expect(mapped.result).toEqual({ template: "Schedule", changes: [], warnings: [] });
    expect(mapped.changed).toBe(false);
    expect(mapped.bytes).toBe(held);
  });
});

describe("a QSD file", () => {
  it("maps each token in the text of the file", () => {
    const held = strToU8(`<div>RISKGROUP_ID_11 and DATALOOKUP_ID_3, then DATALOOKUP_ID_77</div>`);
    const mapped = mapTemplateFile("Quote", "qsd", held, RISK_GROUPS, resolve);
    expect(mapped.changed).toBe(true);
    expect(strFromU8(mapped.bytes)).toBe(`<div>RISKGROUP_ID_${11 + OFFSET} and DATALOOKUP_ID_${3 + OFFSET}, then DATALOOKUP_ID_77</div>`);
    expect(mapped.result.warnings).toEqual([{ template: "Quote", token: "DATALOOKUP_ID_77", reason: TEMPLATE_IDS_TEXT.noTarget("lookup", 77) }]);
  });

  it("does not check a QSD file that is not UTF-8 text", () => {
    const result = checkTemplateIds("Quote", scanTemplateFile("qsd", new Uint8Array([0xff, 0xfe, 0x00, 0xd8]), RISK_GROUPS), target);
    expect(result.notChecked).toBe(TEMPLATE_IDS_TEXT.notText);
  });
});

describe("a DOC or a PDF file", () => {
  it.each(["doc", "pdf"])("is not read, and the result says so: %s", (extension) => {
    const held = strToU8("RISKGROUP_ID_11");
    const mapped = mapTemplateFile("Wording", extension, held, RISK_GROUPS, resolve);
    expect(mapped.changed).toBe(false);
    expect(mapped.bytes).toBe(held);
    expect(mapped.result).toEqual({ template: "Wording", changes: [], warnings: [], notChecked: TEMPLATE_IDS_TEXT.notRead(extension) });
  });
});

describe("templateIdNotes", () => {
  it("names the template, the token, the source id, and the target id or the reason", () => {
    const scan = scanTemplateFile("docx", docx(p("RISKGROUP_ID_11") + p("DATALOOKUP_ID_77")), RISK_GROUPS);
    const notes = templateIdNotes(checkTemplateIds("Schedule", scan, target), "plan");
    expect(notes).toEqual([
      TEMPLATE_IDS_TEXT.change("plan", { template: "Schedule", token: "RISKGROUP_ID_11", from: "11", to: String(11 + OFFSET), count: 1 }),
      TEMPLATE_IDS_TEXT.warning({ template: "Schedule", token: "DATALOOKUP_ID_77", reason: TEMPLATE_IDS_TEXT.noTarget("lookup", 77) }),
    ]);
    expect(notes[0]).toContain("Schedule");
    expect(notes[0]).toContain(`RISKGROUP_ID_${11 + OFFSET}`);
    expect(notes[1]).toContain("DATALOOKUP_ID_77");
  });

  it("lists a template that is not checked", () => {
    expect(templateIdNotes({ template: "Wording", changes: [], warnings: [], notChecked: TEMPLATE_IDS_TEXT.notRead("pdf") }, "plan")).toEqual([TEMPLATE_IDS_TEXT.notChecked("Wording", TEMPLATE_IDS_TEXT.notRead("pdf"))]);
  });
});
