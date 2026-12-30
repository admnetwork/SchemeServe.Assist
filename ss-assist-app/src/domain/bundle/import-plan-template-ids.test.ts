import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { BLOCKED_UNITS, MANIFEST, OFFSET, RECORDS, RESOLVING, TARGET, TEMPLATE_31_BODY, variantPlan } from "../../../test/import-plan";
import { TARGET_SCHEME } from "../../../test/target-scheme";
import { buildImportPlan, NO_EDITS, planUnitKey } from "./import-plan";
import { buildMappings, reviewMappings, type MappingChoice } from "./mapping";
import { riskGroupItems } from "./risk-group-map";
import { bytesToBase64 } from "./templates";
import { TEMPLATE_IDS_TEXT, templateIdNotes } from "./template-ids";
import type { BundleRecord, SourceId } from "./types";

// Slice 10 Task 14: the proposal lists each source id token in the file of a held template, with the change or the
// warning, and each DOC or PDF template as not checked. Every DOCX file is built in code. Every value is synthetic.

const TEMPLATE_KEY = planUnitKey({ kind: "template", sourceId: 31 });
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

function docx(...texts: string[]): Uint8Array {
  const body = texts.map((text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`).join("");
  return zipSync({ "word/document.xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`) });
}

// Template 31 as a DOCX file with these paragraphs.
const asDocx =
  (...texts: string[]) =>
  (records: BundleRecord[]): BundleRecord[] =>
    records.map((record) => {
      if (record.unit.kind !== "template") return record;
      const bytes = docx(...texts);
      return { ...record, body: { ...TEMPLATE_31_BODY, type: "DOCX", file: { fileExtension: "docx", size: bytes.byteLength, base64: bytesToBase64(bytes) } } };
    });

describe("buildImportPlan: source ids in the files of held templates (slice 10 Task 14)", () => {
  it("lists the change of a token with a target id and a warning for each other token, in the plan and the template step", () => {
    // Lookup 3 matches a target lookup. Lookup 14 is created empty before the template step. Risk group 11 is created
    // by Publish after the template step. Lookup 77 has no mapping. Template 31 is the template itself.
    const built = variantPlan(
      { records: asDocx("DATALOOKUP_ID_3 and DATALOOKUP_ID_14", "RISKGROUP_ID_11 and Commission_11", "DATALOOKUP_ID_77", "DOCUMENTTEMPLATE_ID_31") },
      () => RESOLVING,
      () => ({ leftOutUnits: BLOCKED_UNITS }),
    );
    expect(built.ready).toBe(true);
    expect(built.templateIds).toEqual([
      {
        template: "Schedule",
        changes: [
          { template: "Schedule", token: "DATALOOKUP_ID_3", from: "3", to: String(3 + OFFSET), count: 1 },
          { template: "Schedule", token: "DATALOOKUP_ID_14", from: "14", to: TEMPLATE_IDS_TEXT.newItem("lookup", "Synth Flood"), count: 1 },
        ],
        warnings: [
          { template: "Schedule", token: "RISKGROUP_ID_11", reason: TEMPLATE_IDS_TEXT.riskGroupLater },
          { template: "Schedule", token: "Commission_11", reason: TEMPLATE_IDS_TEXT.riskGroupLater },
          { template: "Schedule", token: "DATALOOKUP_ID_77", reason: TEMPLATE_IDS_TEXT.noTarget("lookup", 77) },
          { template: "Schedule", token: "DOCUMENTTEMPLATE_ID_31", reason: TEMPLATE_IDS_TEXT.ownId },
        ],
      },
    ]);
    const step = built.steps.find(({ kind }) => kind === "templates");
    expect(step?.notes).toEqual(templateIdNotes(built.templateIds?.[0] ?? { template: "", changes: [], warnings: [] }, "plan"));
  });

  it("lists a PDF template as not checked", () => {
    const built = variantPlan({}, () => RESOLVING, () => ({ leftOutUnits: BLOCKED_UNITS }));
    expect(built.templateIds).toEqual([{ template: "Schedule", changes: [], warnings: [], notChecked: TEMPLATE_IDS_TEXT.notRead("pdf") }]);
    expect(built.steps.find(({ kind }) => kind === "templates")?.notes).toEqual([TEMPLATE_IDS_TEXT.notChecked("Schedule", TEMPLATE_IDS_TEXT.notRead("pdf"))]);
  });

  it("does not list a template that the person left out", () => {
    const built = variantPlan({ records: asDocx("DATALOOKUP_ID_3") }, () => RESOLVING, () => ({ leftOutUnits: [...BLOCKED_UNITS, TEMPLATE_KEY] }));
    expect(built.templateIds).toEqual([]);
  });

  it("in existing mode, maps a risk group token to the risk group of the target scheme", () => {
    const records = asDocx("RISKGROUP_ID_11")(RECORDS);
    const target = { ...TARGET, riskGroups: riskGroupItems(TARGET_SCHEME) };
    const mappings = buildMappings(MANIFEST, records, target);
    const key = (idKind: string, sourceId: SourceId | null) => mappings.find((item) => item.idKind === idKind && item.sourceId === sourceId)?.key ?? "";
    const choices: [string, MappingChoice][] = [
      [key("insurer", 9), { kind: "use", target: { id: 7 + OFFSET, name: "Synth Insurer" } }],
      [key("lookup", 14), { kind: "create" }],
    ];
    const built = buildImportPlan({
      manifest: MANIFEST,
      records,
      review: reviewMappings(mappings, new Map(choices), target),
      environment: "dev",
      targetInsurers: TARGET.insurers,
      settingsReadable: true,
      edits: { ...NO_EDITS, leftOutUnits: BLOCKED_UNITS },
      targetScheme: TARGET_SCHEME,
    });
    expect(built.templateIds?.[0]?.changes).toEqual([{ template: "Schedule", token: "RISKGROUP_ID_11", from: "11", to: String(11 + OFFSET), count: 1 }]);
    expect(built.templateIds?.[0]?.warnings).toEqual([]);
  });
});
