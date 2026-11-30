import type { ApiClient, ApiFailureKind } from "../../client/api";
import { createDataLookup, findDataLookups, readDataLookupSummary, type DataLookupCreateBody } from "../../client/data-lookups";
import { createInsurer, getInsurer, type InsurerCreateBody } from "../../client/insurers";
import { createEndorsement, getEndorsement, getEndorsementRecords, type EndorsementCreateBody } from "../../client/library";
import { createScheme, findSchemes, getScheme } from "../../client/schemes";
import type { CreateResult, SaveIssue } from "../../client/write-issues";
import { IMPORT_OPERATION, planUnitKey, type ImportPlan, type ImportStep } from "../../domain/bundle/import-plan";
import { addEntry, entryOf, type ImportMap, type ImportMapEntry } from "../../domain/bundle/import-map";
import { mappingKey, type MappingReview, type ReviewedMapping } from "../../domain/bundle/mapping";
import type { BundleRecord, Manifest, SourceId } from "../../domain/bundle/types";
import { checkWriteBody, sourceIdIndex, type SourceIdIndex, type WriteRefusal } from "../../domain/bundle/write-check";
import type { ReadBackRow } from "../../domain/proposal";
import type { StepFn, StepOutcome } from "../useConfirm";

// The import steps for insurers, the scheme, lookups, and endorsements, slice 7 Task 10. Plan:
// docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 10, "Id switching, for every task", and Task 9's facts.
// Spec: Nic's answers of 2026-11-29 and 2026-11-30.
//
// The person's Confirm runs the steps of the proposal in order, through runSteps (useConfirm.ts). importRuns gives one
// StepFn for each step of the plan. The question set, Publish, and the rules come in a later task (Tasks 11 and 14):
// their functions write nothing.
//
// The rules of each step:
// - Each target id comes from the import map. Before step 1, the matched insurers and lookups of the mapping review join
//   the map. Each create adds its new id to the map at once, before the next write, and the map is saved each time.
// - An item that the map has already is not created again. A read confirms that it is still on the target. If it is
//   not, the step stops: Assist never creates it again by itself.
// - checkWriteBody checks each body before it goes (rule 4). A refusal stops the step, and the body is not sent.
// - Each create reads back its record and compares it with the bundle. The before and after values come from the
//   bundle and the record, never from model text.
// - A write is never sent again. A failure stops the step. runSteps then runs no step that depends on it.
// - After a failed create of a scheme or a lookup, Assist reads the items of that name, because the create may have
//   left the item on the target (Task 9's facts). It does the same for an endorsement, by identifier and insurer
//   within the new scheme. An item that it finds joins the map, so that a second run does not create it again.

export const STEP_TEXT = {
  laterTask: "This step comes in a later task. Assist did not run it.",
  splitLookup: (name: string, parts: number) =>
    `Lookup ${name} is in ${parts} parts. SchemeServe has no route that adds rows to a lookup, so Assist wrote nothing in this step.`,
  refused: (label: string, refusals: readonly WriteRefusal[]) =>
    `Assist did not send ${label}. Its body holds a source id that the import map does not map: ${refusals
      .map(({ idKind, value, path }) => (value === "" ? `the field ${path}, which Core sets` : `${idKind} ${value} at ${path}`))
      .join(", ")}.`,
  notOnTarget: (label: string, id: number) =>
    `The import map names ${label} as id ${id}, and SchemeServe did not find it. Assist did not create it again. Check the target, or start again with a new import map.`,
  sameName: (name: string, ids: readonly number[]) =>
    `A scheme named ${name} is already on the target (id ${ids.join(", ")}), and the import map has no scheme. Assist did not create the scheme. Rename the new scheme, or load the import map of the earlier run.`,
  tooMany: (name: string) => `More than 100 schemes match the name ${name}, so Assist cannot check that the name is new. Assist did not create the scheme.`,
  matchedChanged: (label: string) => `The import map names another target for ${label} than the mapping review. Assist did not start. Use the mapping of the earlier run, or start again with a new import map.`,
  otherMap: "The import map is for another bundle or environment. Assist did not start.",
} as const;

export type ImportProgress = { n: number; title: string; done: number; total: number; detail?: string };

export type ImportRunInput = {
  // The client for the creates. It never sends a write again.
  writes: ApiClient;
  // The client for the reads. It can wait and retry a read (retry.ts).
  reads: ApiClient;
  plan: ImportPlan;
  manifest: Manifest;
  records: readonly BundleRecord[];
  review: MappingReview;
  // The import map from an earlier run, or an empty map.
  map: ImportMap;
  // Called with the map after each change. The caller saves it to browser storage.
  onMap: (map: ImportMap) => void;
  onProgress?: (progress: ImportProgress) => void;
  // The wait between two creates of one step. The default waits no time.
  pause?: () => Promise<void>;
};

export type ImportRuns = { ok: true; runs: StepFn[]; map: () => ImportMap } | { ok: false; reason: string };

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function and(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

// A text field: null, undefined, and "" are the same value for the compare.
function same(a: unknown, b: unknown): boolean {
  const empty = (value: unknown) => value === null || value === undefined || value === "";
  if (empty(a) && empty(b)) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}

function failureText(kind: ApiFailureKind | "invalid" | "bad-id", status: number | undefined, issues?: readonly SaveIssue[]): string {
  if (kind === "invalid") return `SchemeServe refused it: ${(issues ?? []).map(({ name, message }) => (name ? `${name}: ${message}` : message)).join(" ")}`;
  if (kind === "http" && status !== undefined) return `SchemeServe returned status ${status}.`;
  if (kind === "network") return "Assist could not connect to SchemeServe.";
  if (kind === "timeout") return "SchemeServe did not answer in time.";
  if (kind === "bad-json") return "The answer is not JSON that Assist can read.";
  if (kind === "session-ended" || kind === "signed-out") return "The session ended.";
  return `The call failed (${kind}).`;
}

function createFailure(result: Exclude<CreateResult, { ok: true }>): string {
  return result.kind === "invalid" ? failureText("invalid", 400, result.issues) : failureText(result.kind, result.status);
}

// A create that Core refused before the write, or that the client did not send: the item is not on the target.
function notSent(result: Exclude<CreateResult, { ok: true }>): boolean {
  return result.kind === "bad-path" || result.kind === "read-only" || result.kind === "unknown-base" || result.kind === "signed-out" || result.kind === "no-token";
}

// Core's 400 after the create of a lookup of more than 250,000 rows (DataLookupsApi/BLL/DataLookupService.cs:145-149).
const ROWS_MESSAGE = "More than 250000 rows";

// What one step did, for its message.
class Tally {
  readonly exists: string[] = [];
  readonly kept: string[] = [];
  readonly rows: ReadBackRow[] = [];
  differs = false;

  compare(label: string, intended: Json, record: Json) {
    for (const [field, value] of Object.entries(intended)) {
      const back = record[field];
      const matches = Array.isArray(value) && Array.isArray(back) ? JSON.stringify([...value].sort()) === JSON.stringify([...back].sort()) : same(value, back);
      if (!matches) this.differs = true;
      this.rows.push({ field: `${label}: ${field}`, intended: value, readBack: back, matches });
    }
  }

  summary(): string {
    const parts: string[] = [];
    if (this.exists.length > 0) parts.push(`Created: ${and(this.exists)}.`);
    if (this.kept.length > 0) parts.push(`Already on the target from the import map: ${and(this.kept)}.`);
    return parts.join(" ");
  }

  outcome(stop?: { state: StepOutcome["state"]; reason: string }): StepOutcome {
    const summary = this.summary();
    if (stop) return { state: stop.state, message: [stop.reason, summary].filter(Boolean).join(" "), readBack: this.rows, ...(this.differs ? { check: "differs" as const } : {}) };
    if (this.differs) return { state: "failed", message: ["The read-back differs from the bundle.", summary].filter(Boolean).join(" "), readBack: this.rows, check: "differs" };
    return { state: "done", ...(summary ? { message: summary } : {}), readBack: this.rows, check: "matches" };
  }
}

export function importRuns(input: ImportRunInput): ImportRuns {
  const { writes, reads, plan, manifest, records, review, onMap, onProgress } = input;
  const pause = input.pause ?? (() => Promise.resolve());
  if (input.map.bundleId !== manifest.bundleId || input.map.environment !== plan.environment) return { ok: false, reason: STEP_TEXT.otherMap };
  let map = input.map;
  const byKey = new Map(review.mappings.map((mapping) => [mapping.key, mapping]));
  const leftOut = new Set(plan.leftOut.map(({ key }) => key));
  const index: SourceIdIndex = sourceIdIndex(manifest, records);

  // The matched insurers and lookups join the map before step 1. Another target in the map for one of them stops.
  let prepared = map;
  for (const mapping of review.mappings) {
    if (mapping.state !== "matched" || !mapping.target || (mapping.idKind !== "insurer" && mapping.idKind !== "lookup")) continue;
    if (mapping.idKind === "insurer" && mapping.sourceId === 0) continue;
    const found = entryOf(prepared, mapping.key);
    if (found && found.targetId !== mapping.target.id) return { ok: false, reason: STEP_TEXT.matchedChanged(`${mapping.idKind} ${mapping.name || String(mapping.sourceId)}`) };
    prepared = addEntry(prepared, { key: mapping.key, idKind: mapping.idKind, sourceId: mapping.sourceId, name: mapping.name, targetId: mapping.target.id, how: "matched" });
  }
  let preparedSaved = prepared === map;
  map = prepared;

  const keep = (entry: ImportMapEntry) => {
    map = addEntry(map, entry);
    onMap(map);
  };
  const save = () => {
    if (!preparedSaved) {
      preparedSaved = true;
      onMap(map);
    }
  };
  const progress = (step: ImportStep, done: number, total: number, detail?: string) => onProgress?.({ n: step.n, title: step.title, done, total, ...(detail ? { detail } : {}) });
  const refusedBody = (label: string, body: unknown, record?: BundleRecord, forbidden?: readonly string[]) => {
    const refusals = checkWriteBody(body, { index, map, ...(record ? { record } : {}), ...(forbidden ? { forbidden } : {}) });
    return refusals.length > 0 ? STEP_TEXT.refused(label, refusals) : undefined;
  };

  // The records of a step: the units of its batch and kind that the plan keeps.
  const stepRecords = (step: ImportStep, kind: "lookup" | "endorsement") => {
    const units = new Set(manifest.units.filter((unit) => unit.batch === step.batch && unit.kind === kind).map(planUnitKey));
    return records.filter((record) => record.unit.kind === kind && units.has(planUnitKey(record.unit)) && !leftOut.has(planUnitKey(record.unit)));
  };

  const insurersStep = (step: ImportStep) => async (): Promise<StepOutcome> => {
    save();
    const tally = new Tally();
    const creates = plan.insurers.filter((insurer) => insurer.create && !leftOut.has(`insurer:${insurer.key}`));
    progress(step, 0, creates.length);
    for (const [at, insurer] of creates.entries()) {
      const mapping = byKey.get(insurer.key);
      if (mapping?.create?.kind !== "insurer") return tally.outcome({ state: "failed", reason: `Insurer ${insurer.name} has no create in the mapping review.` });
      const fields = mapping.create.fields;
      const body: InsurerCreateBody = {
        name: fields.name,
        prefix: fields.prefix,
        policyRefPrefix: fields.policyRefPrefix,
        fullname: fields.fullname,
        regulator: fields.regulator,
        tradeDeclaration: fields.tradeDeclaration,
      };
      const label = `insurer ${fields.name}`;
      const known = entryOf(map, insurer.key);
      if (known) {
        const read = await getInsurer(reads, known.targetId);
        if (!read.ok) return tally.outcome({ state: "failed", reason: read.kind === "http" && read.status === 404 ? STEP_TEXT.notOnTarget(label, known.targetId) : `Assist could not read ${label} (id ${known.targetId}). ${failureText(read.kind, read.status)}` });
        tally.compare(`Insurer ${fields.name}`, body, read.data);
        tally.kept.push(`${fields.name} (id ${known.targetId})`);
        progress(step, at + 1, creates.length);
        continue;
      }
      const refused = refusedBody(label, body);
      if (refused) return tally.outcome({ state: "failed", reason: refused });
      if (at > 0) await pause();
      const result = await createInsurer(writes, body);
      if (!result.ok) {
        const state = result.kind === "invalid" || notSent(result) ? "failed" : "outcome unknown";
        return tally.outcome({ state, reason: `Assist did not create ${label}. ${createFailure(result)}${state === "outcome unknown" ? " The insurer may exist on the target. Check the insurers of the account." : ""}` });
      }
      keep({ key: insurer.key, idKind: "insurer", sourceId: mapping.sourceId, name: fields.name, targetId: result.data.id, how: "created" });
      tally.exists.push(`${fields.name} (id ${result.data.id})`);
      tally.compare(`Insurer ${fields.name}`, body, result.data.record);
      progress(step, at + 1, creates.length);
    }
    return tally.outcome();
  };

  const schemeKey = mappingKey("scheme", manifest.source.schemeId);

  // The schemes of the target with this exact name, apart from case. Undefined with the reason when the read fails.
  const schemesNamed = async (name: string): Promise<{ ok: true; ids: number[] } | { ok: false; reason: string }> => {
    // findSchemes reads a scheme by id for a text of digits only, so such a name cannot be checked by name.
    if (/^\s*[0-9]+\s*$/.test(name)) return { ok: false, reason: `Assist cannot read the schemes of the target by the name ${name}, because it is digits only. Rename the new scheme.` };
    const search = name.split("[")[0];
    const found = await findSchemes(reads, search === "" ? name : search);
    if (!found.ok) return { ok: false, reason: `Assist could not read the schemes of the target by name. ${failureText(found.kind, found.status)}` };
    if (found.data.full) return { ok: false, reason: STEP_TEXT.tooMany(name) };
    const wanted = name.trim().toLowerCase();
    return { ok: true, ids: found.data.items.filter((item) => item.name.trim().toLowerCase() === wanted).map((item) => item.schemeId) };
  };

  const schemeStep = (step: ImportStep) => async (): Promise<StepOutcome> => {
    save();
    const tally = new Tally();
    progress(step, 0, 1);
    const insurers: number[] = [];
    for (const insurer of plan.insurers) {
      const id = insurer.target?.id ?? entryOf(map, insurer.key)?.targetId;
      if (id === undefined) return tally.outcome({ state: "failed", reason: `Insurer ${insurer.name} has no target id in the import map.` });
      insurers.push(id);
    }
    if (!plan.primaryCategory) return tally.outcome({ state: "failed", reason: "The scheme has no primary category." });
    // colourRef must be sent: without it the insert fails on a NULL ColourRef, and "" is accepted (the experiment's
    // probe on dev, ss-intent-assistant/docs/api-shape.md:415). SchemeBase.ColourRef has no default
    // (SchemesApi/Models/Schemes/Scheme.cs:30-31). The bundle holds no other scheme settings (BundleScheme in types.ts).
    const body = { name: plan.schemeName, primaryCategoryId: plan.primaryCategory.id, insurers, colourRef: "" };
    const intended = { name: body.name, primaryCategoryId: body.primaryCategoryId, insurers: body.insurers };
    const label = `the scheme ${plan.schemeName}`;
    const known = entryOf(map, schemeKey);
    if (known) {
      const read = await getScheme(reads, known.targetId);
      if (!read.ok) return tally.outcome({ state: "failed", reason: read.kind === "http" && read.status === 404 ? STEP_TEXT.notOnTarget(label, known.targetId) : `Assist could not read ${label} (id ${known.targetId}). ${failureText(read.kind, read.status)}` });
      tally.compare("Scheme", intended, read.data);
      tally.kept.push(`${plan.schemeName} (id ${known.targetId})`);
      progress(step, 1, 1);
      return tally.outcome();
    }
    const refused = refusedBody(label, body, undefined, ["schemeId", "accountId", "masterAccountId"]);
    if (refused) return tally.outcome({ state: "failed", reason: refused });
    const before = await schemesNamed(plan.schemeName);
    if (!before.ok) return tally.outcome({ state: "failed", reason: before.reason });
    if (before.ids.length > 0) return tally.outcome({ state: "failed", reason: STEP_TEXT.sameName(plan.schemeName, before.ids) });
    const result = await createScheme(writes, body);
    if (!result.ok) {
      // The create is not one transaction (SchemesApi/BLL/SchemesService.cs:41-51). Read by name before anything else.
      const reason = `SchemeServe did not confirm the create of ${label}. ${createFailure(result)}`;
      if (notSent(result)) return tally.outcome({ state: "failed", reason });
      const after = await schemesNamed(plan.schemeName);
      if (!after.ok) return tally.outcome({ state: "outcome unknown", reason: `${reason} ${after.reason} The scheme may exist on the target.` });
      if (after.ids.length === 1) {
        const [id] = after.ids;
        keep({ key: schemeKey, idKind: "scheme", sourceId: manifest.source.schemeId, name: plan.schemeName, targetId: id, how: "created" });
        tally.exists.push(`${plan.schemeName} (id ${id})`);
        return tally.outcome({
          state: "failed",
          reason: `${reason} A scheme of this name is now on the target, id ${id}. Assist added it to the import map and did not create it again. Check its insurers on the target, then run the import again.`,
        });
      }
      if (after.ids.length > 1) return tally.outcome({ state: "outcome unknown", reason: `${reason} The target now has ${after.ids.length} schemes of this name (id ${after.ids.join(", ")}).` });
      return tally.outcome({ state: "failed", reason: `${reason} Assist found no scheme of this name on the target.` });
    }
    keep({ key: schemeKey, idKind: "scheme", sourceId: manifest.source.schemeId, name: plan.schemeName, targetId: result.data.id, how: "created" });
    tally.exists.push(`${plan.schemeName} (id ${result.data.id})`);
    const read = await getScheme(reads, result.data.id);
    if (!read.ok) return tally.outcome({ state: "outcome unknown", reason: `Assist created ${label} and could not read it back. ${failureText(read.kind, read.status)}` });
    tally.compare("Scheme", intended, read.data);
    progress(step, 1, 1);
    return tally.outcome();
  };

  // The lookups of the target with this exact name.
  const lookupsNamed = async (name: string): Promise<{ ok: true; ids: number[] } | { ok: false; reason: string }> => {
    const found = await findDataLookups(reads, name);
    if (!found.ok) {
      const detail = found.kind === "incomplete" ? "SchemeServe sent the list in parts that do not agree." : found.kind === "stopped" ? "" : failureText(found.kind, found.status);
      return { ok: false, reason: `Assist could not read the lookups of the target by name. ${detail}`.trim() };
    }
    return { ok: true, ids: found.data.filter((item) => item.displayName === name).map((item) => item.dataLookupId) };
  };

  type LookupItem = { key: string; sourceId: SourceId | null; name: string; body: DataLookupCreateBody };

  const writeLookup = async (item: LookupItem, tally: Tally): Promise<{ state: StepOutcome["state"]; reason: string } | undefined> => {
    const label = `lookup ${item.name}`;
    const intended = { displayName: item.body.displayName, rowCount: item.body.rows.length, columns: item.body.columns.map((column) => (isObject(column) ? column.name : column)) };
    const readBack = async (id: number) => {
      const read = await readDataLookupSummary(reads, id);
      if (!read.ok) return read;
      tally.compare(`Lookup ${item.name}`, intended, { displayName: read.data.displayName, rowCount: read.data.rowCount, columns: read.data.columns.map((column) => (isObject(column) ? column.name : column)) });
      return read;
    };
    const known = entryOf(map, item.key);
    if (known) {
      const read = await readBack(known.targetId);
      if (!read.ok) return { state: "failed", reason: read.kind === "http" && read.status === 404 ? STEP_TEXT.notOnTarget(label, known.targetId) : `Assist could not read ${label} (id ${known.targetId}). ${failureText(read.kind, "status" in read ? read.status : undefined)}` };
      tally.kept.push(`${item.name} (id ${known.targetId})`);
      return undefined;
    }
    const refused = refusedBody(label, item.body);
    if (refused) return { state: "failed", reason: refused };
    const before = await lookupsNamed(item.name);
    if (!before.ok) return { state: "failed", reason: before.reason };
    const result = await createDataLookup(writes, item.body);
    if (result.ok) {
      keep({ key: item.key, idKind: "lookup", sourceId: item.sourceId, name: item.name, targetId: result.data.id, how: "created" });
      tally.exists.push(`${item.name} (id ${result.data.id})`);
      const read = await readBack(result.data.id);
      if (!read.ok) return { state: "outcome unknown", reason: `Assist created ${label} and could not read it back.` };
      return undefined;
    }
    const reason = `SchemeServe did not confirm the create of ${label}. ${createFailure(result)}`;
    if (notSent(result)) return { state: "failed", reason };
    // The create may have left the lookup on the target (DataLookupService.cs:109-111, :145-149). Read by name.
    const after = await lookupsNamed(item.name);
    if (!after.ok) return { state: "outcome unknown", reason: `${reason} ${after.reason} The lookup may exist on the target.` };
    const added = after.ids.filter((id) => !before.ids.includes(id));
    if (added.length === 1) {
      const [id] = added;
      keep({ key: item.key, idKind: "lookup", sourceId: item.sourceId, name: item.name, targetId: id, how: "created" });
      tally.exists.push(`${item.name} (id ${id})`);
      const read = await readBack(id);
      const rowsOnly = result.kind === "invalid" && result.issues.some(({ message }) => message.includes(ROWS_MESSAGE));
      if (read.ok && rowsOnly && read.data.rowCount === item.body.rows.length) return undefined;
      return { state: "failed", reason: `${reason} A lookup of this name is now on the target, id ${id}. Assist added it to the import map and did not create it again. Check its rows on the target, then run the import again.` };
    }
    if (added.length > 1) return { state: "outcome unknown", reason: `${reason} The target now has ${added.length} new lookups of this name (id ${added.join(", ")}).` };
    return { state: "failed", reason: `${reason} Assist found no new lookup of this name on the target.` };
  };

  const lookupItems = (step: ImportStep): LookupItem[] | { split: string; parts: number } => {
    if (step.kind === "empty-lookups") {
      return review.mappings
        .filter((mapping): mapping is ReviewedMapping & { create: { kind: "empty-lookup"; columns: unknown[] } } => mapping.state === "create" && mapping.create?.kind === "empty-lookup")
        .filter((mapping) => !leftOut.has(`empty-lookup:${mapping.key}`))
        .map((mapping) => ({ key: mapping.key, sourceId: mapping.sourceId, name: mapping.name, body: { displayName: mapping.name, organiseDirectory: null, columns: mapping.create.columns, rows: [] } }));
    }
    const items: LookupItem[] = [];
    for (const record of stepRecords(step, "lookup")) {
      const key = mappingKey("lookup", record.unit.sourceId);
      if (byKey.get(key)?.state === "matched") continue;
      const body = isObject(record.body) ? record.body : {};
      const name = typeof body.displayName === "string" ? body.displayName : String(record.unit.sourceId);
      if (record.unit.parts !== undefined && record.unit.parts > 1) return { split: name, parts: record.unit.parts };
      items.push({
        key,
        sourceId: record.unit.sourceId,
        name,
        body: {
          displayName: name,
          organiseDirectory: typeof body.organiseDirectory === "string" ? body.organiseDirectory : null,
          columns: Array.isArray(body.columns) ? body.columns : [],
          rows: Array.isArray(body.rows) ? body.rows : [],
        },
      });
    }
    return items;
  };

  const lookupsStep = (step: ImportStep) => async (): Promise<StepOutcome> => {
    save();
    const tally = new Tally();
    const items = lookupItems(step);
    if (!Array.isArray(items)) return tally.outcome({ state: "failed", reason: STEP_TEXT.splitLookup(items.split, items.parts) });
    progress(step, 0, items.length);
    for (const [at, item] of items.entries()) {
      if (at > 0) await pause();
      const stop = await writeLookup(item, tally);
      if (stop) return tally.outcome(stop);
      progress(step, at + 1, items.length, `${item.name}: ${item.body.rows.length} rows, part 1 of 1`);
    }
    return tally.outcome();
  };

  const ENDORSEMENT_TEXT = ["title", "body", "type", "identifier"] as const;

  const endorsementsStep = (step: ImportStep) => async (): Promise<StepOutcome> => {
    save();
    const tally = new Tally();
    const list = stepRecords(step, "endorsement");
    progress(step, 0, list.length);
    const scheme = entryOf(map, schemeKey);
    if (!scheme) return tally.outcome({ state: "failed", reason: "The import map has no scheme, so Assist created no endorsement." });
    const mapped = new Set(map.entries.filter(({ idKind }) => idKind === "endorsement").map(({ targetId }) => targetId));
    for (const [at, record] of list.entries()) {
      const source = isObject(record.body) ? record.body : {};
      const identifier = typeof source.identifier === "string" ? source.identifier : String(record.unit.sourceId);
      const label = `endorsement ${identifier}`;
      const key = mappingKey("endorsement", record.unit.sourceId);
      const sourceInsurer = source.insurerId;
      let insurerId = 0;
      if (sourceInsurer !== 0 && sourceInsurer !== undefined && sourceInsurer !== null) {
        const target = entryOf(map, mappingKey("insurer", sourceInsurer as SourceId))?.targetId;
        if (target === undefined) return tally.outcome({ state: "failed", reason: `The import map has no target for insurer ${String(sourceInsurer)} of ${label}.` });
        insurerId = target;
      }
      const body: Json = { schemeId: scheme.targetId, insurerId };
      for (const field of ENDORSEMENT_TEXT) if (Object.hasOwn(source, field)) body[field] = source[field];
      const known = entryOf(map, key);
      if (known) {
        const read = await getEndorsement(reads, known.targetId);
        if (!read.ok) return tally.outcome({ state: "failed", reason: read.kind === "http" && read.status === 404 ? STEP_TEXT.notOnTarget(label, known.targetId) : `Assist could not read ${label} (id ${known.targetId}). ${failureText(read.kind, read.status)}` });
        tally.compare(`Endorsement ${identifier}`, body, read.data);
        tally.kept.push(`${identifier} (id ${known.targetId})`);
        progress(step, at + 1, list.length);
        continue;
      }
      const refused = refusedBody(label, body, record);
      if (refused) return tally.outcome({ state: "failed", reason: refused });
      if (at > 0) await pause();
      const result = await createEndorsement(writes, body as EndorsementCreateBody);
      if (!result.ok) {
        const reason = `SchemeServe did not confirm the create of ${label}. ${createFailure(result)}`;
        if (result.kind === "invalid" || notSent(result)) return tally.outcome({ state: "failed", reason });
        // Core does not keep identifiers unique, so read the endorsements of the new scheme for this identifier and
        // insurer that the map does not have.
        const found = await getEndorsementRecords(reads, scheme.targetId);
        if (!found.ok) return tally.outcome({ state: "outcome unknown", reason: `${reason} Assist could not read the endorsements of the new scheme. The endorsement may exist on the target.` });
        const added = found.data.items.filter((item) => item.identifier === identifier && item.insurerId === insurerId && !mapped.has(item.endorsementLibId as number));
        if (added.length === 1) {
          const id = added[0].endorsementLibId as number;
          keep({ key, idKind: "endorsement", sourceId: record.unit.sourceId, name: identifier, targetId: id, how: "created" });
          tally.exists.push(`${identifier} (id ${id})`);
          return tally.outcome({ state: "outcome unknown", reason: `${reason} An endorsement ${identifier} is now on the new scheme, id ${id}. Assist added it to the import map and did not create it again.` });
        }
        return tally.outcome({
          state: "outcome unknown",
          reason: `${reason} ${added.length === 0 ? `Assist found no endorsement ${identifier} on the new scheme that the map does not have.` : `The new scheme has ${added.length} such endorsements.`} Assist did not create ${identifier} or any later endorsement of this step.`,
        });
      }
      keep({ key, idKind: "endorsement", sourceId: record.unit.sourceId, name: identifier, targetId: result.data.id, how: "created" });
      mapped.add(result.data.id);
      tally.exists.push(`${identifier} (id ${result.data.id})`);
      tally.compare(`Endorsement ${identifier}`, body, result.data.record);
      progress(step, at + 1, list.length);
    }
    return tally.outcome();
  };

  const laterTask = async (): Promise<StepOutcome> => ({ state: "not run", message: STEP_TEXT.laterTask });

  const runs: StepFn[] = plan.steps.map((step) => {
    const operation = IMPORT_OPERATION[step.kind];
    switch (step.kind) {
      case "insurers":
        return { operation, run: insurersStep(step) };
      case "scheme":
        return { operation, run: schemeStep(step) };
      case "empty-lookups":
      case "lookups":
        return { operation, run: lookupsStep(step) };
      case "endorsements":
        return { operation, run: endorsementsStep(step) };
      default:
        return { operation, run: laterTask };
    }
  });
  return { ok: true, runs, map: () => map };
}
