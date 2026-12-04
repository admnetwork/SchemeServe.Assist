import { unzipSync, zipSync, type Zippable } from "fflate";
import { mappingKey, type ReviewedMapping } from "./mapping";
import { tokenSlots } from "./question-set";
import { tokenWithTarget, type Resolve } from "./remap";
import { templateFileOf } from "./templates";
import { withFileType } from "./template-type";
import type { BundleRecord, IdKind, Manifest, SourceId, UnitKey } from "./types";

// The source ids in the files of held templates, slice 10 Task 14. Plan: docs/specs/doing/slice-10-copy-gaps-plan.md,
// Task 14. Spec: docs/specs/doing/slice-10-copy-gaps.md, Part C, item 4.
//
// Import copies the bytes of a template file. A file can name a risk group, a lookup, or a template by its source id.
// Code finds the tokens with the token rules of the records (tokenSlots in question-set.ts): DOCUMENTTEMPLATE_ID_<n>,
// DATALOOKUP_ID_<n>, RISKGROUP_ID_<n>, and Commission_<n> or CommissionFromInsurer_<n> of a source risk group. It changes
// the digits as remap.ts changes a record (tokenWithTarget), so a file and a record get the same text.
// - DOCX: code reads each XML part of the zip (.xml and .rels). The text of a paragraph is the text of its w:t and
//   w:instrText nodes. A token that is whole in one text node can change. Word can split a token across text runs, and
//   a token can be outside a text node, such as in a field attribute. Code warns about these and changes nothing.
// - QSD: the file is UTF-8 text. Core transforms it to HTML (DocumentsApi/MessageHandlers/
//   CreateDocumentMessageHandler.cs:68-81). Each token in the text can change.
// - DOC and PDF: code does not read them. The proposal lists each one as not checked.
// A token changes only when the import has a target id for it. Never the source id, and never a guess. Any other token
// gets a warning that names the template, the token, and the reason, and the file keeps the source id.
// The changed file keeps every part of the zip in the same order, and the content of each unchanged part is the same.
// The zip is written again: each part gets a fixed time, and a part under word/media/ is stored with no compression,
// because an image does not compress again. fflate does not give the time of a source part.

// Where the target of a token comes from:
// - id: the target id, from the import map or the mapping review.
// - later: a step before the template step creates the item. The text names it for the proposal.
// - reason: no target id when the file is uploaded. Fixed text from code.
export type TokenTarget = { id: number } | { later: string } | { reason: string };

// One change of a token. from is the source id, to is the target id or the text of a later id. count is the number
// of times the token is in the file.
export type TemplateIdChange = { template: string; token: string; from: string; to: string; count: number };
export type TemplateIdWarning = { template: string; token: string; reason: string };
// The tokens of one template file. notChecked holds why code did not read the file.
export type TemplateIdResult = { template: string; changes: TemplateIdChange[]; warnings: TemplateIdWarning[]; notChecked?: string };

const KIND_LABEL: Partial<Record<IdKind, string>> = { "risk-group": "risk group", lookup: "lookup", template: "template" };
const kindLabel = (idKind: IdKind) => KIND_LABEL[idKind] ?? idKind.replace(/-/g, " ");

// The token with its target: the target id, or the text of a later id.
const changedToken = (token: string, to: string) => (/^[0-9]+$/.test(to) ? tokenWithTarget(token, to) : `${tokenWithTarget(token, "")}<${to}>`);
const times = (count: number) => (count > 1 ? ` (${count} times)` : "");

// Fixed text from code, with names of the bundle only.
export const TEMPLATE_IDS_TEXT = {
  notRead: (extension: string) => `Assist does not read ${extension.toUpperCase()} files.`,
  notZip: "The DOCX file is not a zip that Assist can open.",
  notText: "The file is not UTF-8 text.",
  partNotText: (part: string) => `The part ${part} of the DOCX file is not UTF-8 text.`,
  notChecked: (template: string, reason: string) => `Template ${template} is not checked for source ids. ${reason} The file goes as it is.`,
  split: "Word split the token across text runs, so Assist cannot change it safely.",
  outside: "The token is not in a text node of the file, so Assist cannot change it safely.",
  noTarget: (idKind: IdKind, sourceId: SourceId) => `The import has no target id for ${kindLabel(idKind)} ${String(sourceId)}.`,
  riskGroupLater: "Publish creates this risk group after the template step, so Assist has no target id when it uploads the file.",
  ownId: "The token names this template, which gets its id only after the upload of its file.",
  templateAfter: (name: string) => `Assist creates template ${name} after this template, so it has no target id when it uploads the file.`,
  leftOut: (idKind: IdKind, name: string) => `The ${kindLabel(idKind)} ${name} is left out of this import, so it has no target id.`,
  newItem: (idKind: IdKind, name: string) => `the id of the new ${kindLabel(idKind)} ${name}`,
  change: (when: "plan" | "result", { template, token, to, count }: TemplateIdChange) =>
    when === "plan"
      ? `Template ${template}: Assist changes ${token} to ${changedToken(token, to)} in the file${times(count)}.`
      : `Template ${template}: Assist changed ${token} to ${changedToken(token, to)} in the uploaded file${times(count)}.`,
  warning: ({ template, token, reason }: TemplateIdWarning) => `Template ${template}: Assist does not change ${token}. ${reason} The file keeps the source id.`,
} as const;

// One token in the file. part is the name of the zip part, or "" for a QSD file. at is the offset in the text of the
// part. whole is true when the token is in one text node. outside is true when it is in no text node.
type Found = { token: string; idKind: IdKind; sourceId: SourceId; part: string; at: number; whole: boolean; outside: boolean };

// The scan of one file. texts holds the decoded text of each part that code read, and entries the parts of the zip.
export type TemplateScan =
  | { ok: true; found: Found[]; texts: Map<string, string>; entries?: Record<string, Uint8Array> }
  | { ok: false; reason: string };

const DECODER = () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function decode(bytes: Uint8Array): string | undefined {
  try {
    return DECODER().decode(bytes);
  } catch {
    return undefined;
  }
}

// The text nodes and the limits of a text in WordprocessingML. A self-closed paragraph, an open tag, a close tag, a tab,
// and a line break each end the text before, so that text on the two sides of a tab does not join into one token.
const WORD_TEXT = /<w:p(?:\s[^>]*)?\/>|<w:p(?:\s[^>]*)?>|<\/w:p>|<w:(?:tab|br|cr)(?:\s[^>]*)?\/>|<(w:t|w:instrText)(?:\s[^>]*)?>([^<]*)<\/\1>/g;

type TextNode = { start: number; text: string };

// The tokens of one XML part of a DOCX file.
function scanPart(part: string, text: string, riskGroupIds: ReadonlySet<SourceId>): Found[] {
  const found: Found[] = [];
  const nodes: TextNode[] = [];
  let group: TextNode[] = [];
  const flush = () => {
    if (group.length === 0) return;
    const joined = group.map((node) => node.text).join("");
    const starts: number[] = [];
    let offset = 0;
    for (const node of group) {
      starts.push(offset);
      offset += node.text.length;
    }
    for (const slot of tokenSlots("", joined, riskGroupIds)) {
      const at = slot.at ?? 0;
      const token = slot.match ?? "";
      const index = starts.findIndex((start, n) => at >= start && at < start + group[n].text.length);
      const node = group[index];
      const whole = at + token.length <= starts[index] + node.text.length;
      found.push({ token, idKind: slot.idKind, sourceId: slot.sourceId, part, at: node.start + at - starts[index], whole, outside: false });
    }
    group = [];
  };
  for (const match of text.matchAll(WORD_TEXT)) {
    if (match[1] === undefined) {
      flush();
      continue;
    }
    const content = match[2];
    const node = { start: (match.index ?? 0) + match[0].length - `</${match[1]}>`.length - content.length, text: content };
    nodes.push(node);
    group.push(node);
  }
  flush();
  // A token that no text node holds, such as one in an attribute.
  for (const slot of tokenSlots("", text, riskGroupIds)) {
    const at = slot.at ?? 0;
    if (nodes.some((node) => at >= node.start && at < node.start + node.text.length)) continue;
    found.push({ token: slot.match ?? "", idKind: slot.idKind, sourceId: slot.sourceId, part, at, whole: false, outside: true });
  }
  return found.sort((a, b) => a.at - b.at);
}

const XML_PART = /\.(?:xml|rels)$/i;

// The time of each part of a changed zip, fixed so that the same file gives the same bytes.
const ZIP_TIME = new Date(2000, 0, 1);

// The scan of a template file by its file extension. riskGroupIds holds the risk-group ids of the source, for the
// commission names (bundleRiskGroupIds).
export function scanTemplateFile(extension: string, bytes: Uint8Array, riskGroupIds: ReadonlySet<SourceId>): TemplateScan {
  if (extension === "qsd") {
    const text = decode(bytes);
    if (text === undefined) return { ok: false, reason: TEMPLATE_IDS_TEXT.notText };
    const found = tokenSlots("", text, riskGroupIds).map((slot): Found => ({ token: slot.match ?? "", idKind: slot.idKind, sourceId: slot.sourceId, part: "", at: slot.at ?? 0, whole: true, outside: false }));
    return { ok: true, found, texts: new Map([["", text]]) };
  }
  if (extension !== "docx") return { ok: false, reason: TEMPLATE_IDS_TEXT.notRead(extension) };
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    return { ok: false, reason: TEMPLATE_IDS_TEXT.notZip };
  }
  const found: Found[] = [];
  const texts = new Map<string, string>();
  for (const [part, data] of Object.entries(entries)) {
    if (!XML_PART.test(part)) continue;
    const text = decode(data);
    if (text === undefined) return { ok: false, reason: TEMPLATE_IDS_TEXT.partNotText(part) };
    texts.set(part, text);
    found.push(...scanPart(part, text, riskGroupIds));
  }
  return { ok: true, found, texts, entries };
}

// The changes and the warnings of a scan, with the target of each token.
export function checkTemplateIds(template: string, scan: TemplateScan, target: (idKind: IdKind, sourceId: SourceId) => TokenTarget): TemplateIdResult {
  if (!scan.ok) return { template, changes: [], warnings: [], notChecked: scan.reason };
  const changes = new Map<string, TemplateIdChange>();
  const warnings = new Map<string, TemplateIdWarning>();
  const warn = (token: string, reason: string) => {
    const key = JSON.stringify([token, reason]);
    if (!warnings.has(key)) warnings.set(key, { template, token, reason });
  };
  for (const item of scan.found) {
    if (item.outside) warn(item.token, TEMPLATE_IDS_TEXT.outside);
    else if (!item.whole) warn(item.token, TEMPLATE_IDS_TEXT.split);
    else {
      const found = target(item.idKind, item.sourceId);
      if ("reason" in found) {
        warn(item.token, found.reason);
        continue;
      }
      const to = "id" in found ? String(found.id) : found.later;
      const key = JSON.stringify([item.token, to]);
      const known = changes.get(key);
      if (known) known.count += 1;
      else changes.set(key, { template, token: item.token, from: String(item.sourceId), to, count: 1 });
    }
  }
  return { template, changes: [...changes.values()], warnings: [...warnings.values()] };
}

// The notes of a result for the proposal ("plan") or the result of the step ("result"). The result of the step does
// not repeat a file that is not checked: the proposal listed it.
export function templateIdNotes(result: TemplateIdResult, when: "plan" | "result"): string[] {
  if (result.notChecked !== undefined) return when === "plan" ? [TEMPLATE_IDS_TEXT.notChecked(result.template, result.notChecked)] : [];
  return [...result.changes.map((change) => TEMPLATE_IDS_TEXT.change(when, change)), ...result.warnings.map(TEMPLATE_IDS_TEXT.warning)];
}

// The file to upload: the held bytes when no token changes, else a copy with each whole token that has a target id
// changed. resolve gives target ids only, from the import map at the time of the upload.
export function mapTemplateFile(
  template: string,
  extension: string,
  bytes: Uint8Array,
  riskGroupIds: ReadonlySet<SourceId>,
  resolve: Resolve,
): { bytes: Uint8Array; changed: boolean; result: TemplateIdResult } {
  const scan = scanTemplateFile(extension, bytes, riskGroupIds);
  const target = (idKind: IdKind, sourceId: SourceId): TokenTarget => {
    const id = resolve(idKind, sourceId);
    return id === undefined ? { reason: TEMPLATE_IDS_TEXT.noTarget(idKind, sourceId) } : { id };
  };
  const result = checkTemplateIds(template, scan, target);
  if (!scan.ok || result.changes.length === 0) return { bytes, changed: false, result };
  // The edits of each part, from the last offset to the first, so that a longer id does not move an earlier offset.
  const edits = new Map<string, { at: number; token: string; id: number }[]>();
  for (const item of scan.found) {
    if (item.outside || !item.whole) continue;
    const id = resolve(item.idKind, item.sourceId);
    if (id === undefined) continue;
    const list = edits.get(item.part) ?? [];
    list.push({ at: item.at, token: item.token, id });
    edits.set(item.part, list);
  }
  const changedText = (part: string): string => {
    let text = scan.texts.get(part) ?? "";
    for (const edit of (edits.get(part) ?? []).sort((a, b) => b.at - a.at)) text = `${text.slice(0, edit.at)}${tokenWithTarget(edit.token, edit.id)}${text.slice(edit.at + edit.token.length)}`;
    return text;
  };
  const encoder = new TextEncoder();
  if (!scan.entries) return { bytes: encoder.encode(changedText("")), changed: true, result };
  const entries: Zippable = {};
  for (const [part, data] of Object.entries(scan.entries)) {
    entries[part] = [edits.has(part) ? encoder.encode(changedText(part)) : data, { mtime: ZIP_TIME, level: part.startsWith("word/media/") ? 0 : 6 }];
  }
  return { bytes: zipSync(entries), changed: true, result };
}

// The risk-group ids of the source that the bundle names: each risk-group reference with an id, and each risk-group
// slot of a record. Only these ids make a commission name a token, as in the export of the records.
export function bundleRiskGroupIds(manifest: Pick<Manifest, "references">, records: readonly BundleRecord[]): Set<SourceId> {
  const ids = new Set<SourceId>();
  for (const reference of manifest.references) if (reference.kind === "risk-group" && reference.sourceId !== null) ids.add(reference.sourceId);
  for (const record of records) for (const slot of record.sourceIds) if (slot.idKind === "risk-group") ids.add(slot.sourceId);
  return ids;
}

// The scan of each held file, once for each record body and set of risk groups. A change of the proposal builds the
// plan again from the same records.
const scans = new WeakMap<object, { key: string; scan: TemplateScan }>();
function cachedScan(body: object, extension: string, bytes: Uint8Array, riskGroupIds: ReadonlySet<SourceId>): TemplateScan {
  const key = JSON.stringify([extension, [...riskGroupIds].map(String).sort()]);
  const known = scans.get(body);
  if (known?.key === key) return known.scan;
  const scan = scanTemplateFile(extension, bytes, riskGroupIds);
  scans.set(body, { key, scan });
  return scan;
}

export type PlanTemplateIdsInput = {
  // The records that the plan imports, in the order of the steps.
  records: readonly BundleRecord[];
  // The key of a unit (planUnitKey of import-plan.ts, which imports this module).
  unitKey: (unit: Pick<UnitKey, "kind" | "sourceId">) => string;
  // True when the unit (unitKey, or "empty-lookup:<mapping key>") is left out.
  isLeft: (unitKey: string) => boolean;
  riskGroupIds: ReadonlySet<SourceId>;
  // The template units whose type the person set to that of the file (Task 13).
  typeSet: ReadonlySet<string>;
  mappingOf: (key: string) => ReviewedMapping | undefined;
  // The target id of the import map of an earlier run.
  inMap: (key: string) => number | undefined;
};

// The result of each kept held template whose file the template step can upload, by its unit key, for the proposal. A target comes from
// the import map or a match of the mapping review. An item that a step before the template step creates shows as a
// later id. The template step finds each target id again in the import map before the upload.
export function planTemplateIds({ records, unitKey: planUnitKey, isLeft, riskGroupIds, typeSet, mappingOf, inMap }: PlanTemplateIdsInput): { key: string; result: TemplateIdResult }[] {
  const kept = records.filter((record) => record.unit.kind === "template" && !isLeft(planUnitKey(record.unit)));
  const order = kept.map((record) => record.unit.sourceId);
  const results: { key: string; result: TemplateIdResult }[] = [];
  for (const [index, record] of kept.entries()) {
    const body = typeof record.body === "object" && record.body !== null && !Array.isArray(record.body) ? (record.body as Record<string, unknown>) : {};
    const name = typeof body.name === "string" ? body.name : String(record.unit.sourceId);
    const file = templateFileOf(typeSet.has(planUnitKey(record.unit)) ? withFileType(body) : body, `template ${name}`);
    // The plan blocks a template whose file the step would refuse (import-plan.ts, badFiles).
    if (!file.ok) continue;
    const target = (idKind: IdKind, sourceId: SourceId): TokenTarget => {
      const key = mappingKey(idKind, sourceId);
      const mapped = inMap(key);
      if (mapped !== undefined) return { id: mapped };
      const mapping = mappingOf(key);
      if (mapping?.state === "matched" && mapping.target) return { id: mapping.target.id };
      if (mapping?.state !== "create") return { reason: TEMPLATE_IDS_TEXT.noTarget(idKind, sourceId) };
      const itemName = mapping.name || String(sourceId);
      if (idKind === "risk-group") return { reason: TEMPLATE_IDS_TEXT.riskGroupLater };
      if (idKind === "lookup") {
        const creator = mapping.create?.kind === "empty-lookup" ? `empty-lookup:${key}` : planUnitKey({ kind: "lookup", sourceId });
        return isLeft(creator) ? { reason: TEMPLATE_IDS_TEXT.leftOut(idKind, itemName) } : { later: TEMPLATE_IDS_TEXT.newItem(idKind, itemName) };
      }
      if (idKind === "template") {
        const held = mapping.create?.kind === "held-template" ? mapping.create : { sourceId, name: itemName };
        if (held.sourceId === record.unit.sourceId) return { reason: TEMPLATE_IDS_TEXT.ownId };
        const at = order.indexOf(held.sourceId);
        if (at < 0) return { reason: TEMPLATE_IDS_TEXT.leftOut(idKind, held.name || String(held.sourceId)) };
        return at < index ? { later: TEMPLATE_IDS_TEXT.newItem(idKind, held.name || String(held.sourceId)) } : { reason: TEMPLATE_IDS_TEXT.templateAfter(held.name || String(held.sourceId)) };
      }
      return { reason: TEMPLATE_IDS_TEXT.noTarget(idKind, sourceId) };
    };
    results.push({ key: planUnitKey(record.unit), result: checkTemplateIds(name, cachedScan(body, file.extension, file.bytes, riskGroupIds), target) });
  }
  return results;
}
