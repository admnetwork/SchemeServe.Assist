import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { OFFSET, TARGET, TEMPLATE_31_BODY } from "../../../test/import-plan";
import { createApiClient } from "../../client/api";
import { openCookieSession } from "../../client/cookie-session";
import { addDoneBatch, addEntry, emptyImportMap, type ImportMap } from "../../domain/bundle/import-map";
import { buildImportPlan, importProposal, NO_EDITS } from "../../domain/bundle/import-plan";
import { buildMappings, mappingKey, reviewMappings } from "../../domain/bundle/mapping";
import { TEMPLATE_IDS_TEXT } from "../../domain/bundle/template-ids";
import { bytesToBase64 } from "../../domain/bundle/templates";
import type { BundleRecord, Manifest } from "../../domain/bundle/types";
import { runSteps } from "../../jobs/useConfirm";
import { importRuns } from "./import-steps";

// Slice 10 Task 14: the template step uploads the changed file only when it mapped a token. A later batch of a new
// scheme has the risk group and the lookup in the import map from an earlier run, as slice 7 records them. A fake Core
// on dev gives each new record an id far from every source id. Every DOCX file is built in code. Every value is
// synthetic.

type Row = Record<string, unknown>;

const NEW_SCHEME_ID = 70001;
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const p = (...texts: string[]) => `<w:p>${texts.map((text) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`).join("")}</w:p>`;

function docx(body: string): Uint8Array {
  return zipSync({
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`),
    "word/document.xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`),
  });
}

const templateRecord = (bytes: Uint8Array): BundleRecord => ({
  unit: { kind: "template", sourceId: 31 },
  sourceIds: [
    { path: "documentTemplateId", idKind: "template", sourceId: 31 },
    { path: "schemeId", idKind: "scheme", sourceId: 501 },
    { path: "insurerId", idKind: "insurer", sourceId: 7 },
  ],
  body: { ...TEMPLATE_31_BODY, type: "DOCX", file: { fileExtension: "docx", size: bytes.byteLength, base64: bytesToBase64(bytes) } },
});

const MANIFEST_T: Manifest = {
  format: { name: "schemeserve-assist-bundle", version: 1 },
  bundleId: "b-template-ids-1",
  source: { environment: "labs", schemeId: 501, schemeName: "Synth Home", questionSetVersion: "saved", readAt: "2026-12-04T10:00:00Z" },
  scheme: {
    primaryCategory: { sourceId: 4, name: "Synth Category" },
    insurers: [{ sourceId: 7, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null }],
  },
  cut: { kinds: ["templates"], riskGroups: [], insurers: [] },
  units: [
    { kind: "template", sourceId: 30, batch: "templates-1.json" },
    { kind: "template", sourceId: 31, batch: "templates-2.json" },
  ],
  batches: [
    { file: "templates-1.json", kinds: [], unitCount: 1, bytes: 1, sha256: "b".repeat(64), dependsOn: [] },
    { file: "templates-2.json", kinds: [], unitCount: 1, bytes: 1, sha256: "a".repeat(64), dependsOn: [] },
  ],
  references: [
    { kind: "insurer", sourceId: 7, name: "Synth Insurer", held: true },
    { kind: "template", sourceId: 30, name: "Cover", held: true },
    { kind: "template", sourceId: 31, name: "Schedule", held: true },
  ],
  unmoved: [],
};

// The map of the earlier run: the new scheme, template 30 in the done batch templates-1.json, insurer 7, lookup 3, and
// risk group 11.
function earlierMap(): ImportMap {
  let map = emptyImportMap(MANIFEST_T.bundleId, "dev");
  map = addEntry(map, { key: mappingKey("scheme", 501), idKind: "scheme", sourceId: 501, name: "Synth Home", targetId: NEW_SCHEME_ID, how: "created" });
  map = addEntry(map, { key: mappingKey("insurer", 7), idKind: "insurer", sourceId: 7, name: "Synth Insurer", targetId: 7 + OFFSET, how: "matched" });
  map = addEntry(map, { key: mappingKey("lookup", 3), idKind: "lookup", sourceId: 3, name: "Synth Postcodes", targetId: 3 + OFFSET, how: "matched" });
  map = addEntry(map, { key: mappingKey("template", 30), idKind: "template", sourceId: 30, name: "Cover", targetId: 30 + OFFSET, how: "created" });
  map = addEntry(map, { key: mappingKey("risk-group", 11), idKind: "risk-group", sourceId: 11, name: "Buildings", targetId: 11 + OFFSET, how: "created" });
  return addDoneBatch(map, { file: "templates-1.json", sha256: "b".repeat(64) });
}

function fakeCore() {
  const templates = new Map<number, Row>();
  const uploads = new Map<string, Uint8Array>();
  const sent: Uint8Array[] = [];
  let next = 80001;
  const fake = fakeFetch(async (url, init) => {
    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? "GET";
    let found: RegExpExecArray | null;
    if (method === "POST" && pathname === "/fileuploads/upload" && init.body instanceof Blob) {
      const bytes = new Uint8Array(await init.body.arrayBuffer());
      const messageId = `00000000-0000-4000-8000-${String(next++).padStart(12, "0")}`;
      uploads.set(messageId, bytes);
      sent.push(bytes);
      return json(202, { correlationId: messageId, messageId, correlationUri: "https://api.dev.schemeserve.com/logs/status/x", messageUri: "https://api.dev.schemeserve.com/logs/status/x/y" });
    }
    if (method === "POST" && pathname === "/documenttemplates/") {
      const body = JSON.parse(String(init.body)) as Row;
      const id = next++;
      templates.set(id, { ...body, documentTemplateId: id, fileExtension: "docx", history: 0, masterAccountId: 4471 });
      return json(200, templates.get(id));
    }
    if (method === "POST" && (found = /^\/documenttemplates\/(\d+):uploaddocument$/.exec(pathname))) {
      const template = templates.get(Number(found[1]));
      const body = JSON.parse(String(init.body)) as Row;
      if (!template || !uploads.has(String(body.fileUploadMessageId))) return json(404, {});
      templates.set(Number(found[1]), { ...template, history: 1, stored: true });
      return json(202, { status: "Complete" });
    }
    if (method !== "GET") return json(404, {});
    if ((found = /^\/schemes\/(\d+)$/.exec(pathname))) return Number(found[1]) === NEW_SCHEME_ID ? json(200, { schemeId: NEW_SCHEME_ID, name: "Synth Home", insurers: [7 + OFFSET] }) : json(404, {});
    if ((found = /^\/documenttemplates\/(\d+)$/.exec(pathname))) {
      const record = templates.get(Number(found[1]));
      if (!record) return json(404, {});
      const { stored, ...rest } = record;
      return json(200, { ...rest, ...(stored ? { fileUrl: "https://schemeservedevuk.blob.core.windows.net/archive/t_1.docx?sig=synthetic" } : {}) });
    }
    if (pathname === "/documenttemplates/") {
      const scheme = Number(searchParams.get("Schemes"));
      const items = [...templates.values()].filter((item) => item.schemeId === scheme).map(({ documentTemplateId, name, insurerId, type }) => ({ documentTemplateId, name, insurerId, type }));
      return json(200, { skip: 0, size: 100, totalItemCount: items.length, items });
    }
    return json(404, {});
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  return { api: createApiClient(opened.session, { fetch: fake.fetch }), sent };
}

async function run(bytes: Uint8Array) {
  const core = fakeCore();
  const records = [templateRecord(bytes)];
  const map = earlierMap();
  const review = reviewMappings(buildMappings(MANIFEST_T, records, TARGET), new Map(), TARGET);
  const plan = buildImportPlan({ manifest: MANIFEST_T, records, review, environment: "dev", targetInsurers: TARGET.insurers, settingsReadable: false, edits: { ...NO_EDITS, onlyLoaded: true }, map, schemeInsurers: [7 + OFFSET] });
  expect(plan.ready).toBe(true);
  const proposal = importProposal(plan, { manifest: MANIFEST_T, accountId: 4471, sources: [], notRead: [] });
  const runs = importRuns({ readOnly: false, writes: core.api, reads: core.api, plan, manifest: MANIFEST_T, records, review, target: { insurers: TARGET.insurers, lookups: TARGET.lookups }, map, onMap: () => true, settingsReadable: false });
  if (!runs.ok) throw new Error(runs.reason);
  const { result } = await runSteps(proposal.change.steps, runs.runs, (step) => step.included);
  return { core, plan, result };
}

describe("importRuns: source ids in a template file (slice 10 Task 14)", () => {
  it("uploads the changed file when it mapped a token, and names each change and each warning in the result", async () => {
    const held = docx(p("Group RISKGROUP_ID_11 and rates DATALOOKUP_ID_3.") + p("Split RISKGROUP_ID_1", "1 stays.") + p("DATALOOKUP_ID_77 stays."));
    const { core, plan, result } = await run(held);
    expect(plan.templateIds?.[0]?.changes.map(({ token, to }) => [token, to])).toEqual([
      ["RISKGROUP_ID_11", String(11 + OFFSET)],
      ["DATALOOKUP_ID_3", String(3 + OFFSET)],
    ]);
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect(core.sent).toHaveLength(1);
    const document = strFromU8(unzipSync(core.sent[0])["word/document.xml"]);
    expect(document).toContain(`Group RISKGROUP_ID_${11 + OFFSET} and rates DATALOOKUP_ID_${3 + OFFSET}.`);
    // The split token and the token with no target go as they are.
    expect(document).toContain("Split RISKGROUP_ID_1</w:t>");
    expect(document).toContain("DATALOOKUP_ID_77 stays.");
    const message = result.steps[0].message ?? "";
    expect(message).toContain(TEMPLATE_IDS_TEXT.change("result", { template: "Schedule", token: "RISKGROUP_ID_11", from: "11", to: String(11 + OFFSET), count: 1 }));
    expect(message).toContain(TEMPLATE_IDS_TEXT.warning({ template: "Schedule", token: "RISKGROUP_ID_11", reason: TEMPLATE_IDS_TEXT.split }));
    expect(message).toContain(TEMPLATE_IDS_TEXT.warning({ template: "Schedule", token: "DATALOOKUP_ID_77", reason: TEMPLATE_IDS_TEXT.noTarget("lookup", 77) }));
  });

  it("uploads the held bytes as they are when no token is mapped", async () => {
    const held = docx(p("Split RISKGROUP_ID_1", "1 stays.") + p("No token here."));
    const { core, result } = await run(held);
    expect(result.steps.map(({ state }) => state)).toEqual(["done"]);
    expect(core.sent).toHaveLength(1);
    expect(core.sent[0]).toEqual(held);
  });
});
