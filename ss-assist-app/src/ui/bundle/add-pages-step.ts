import type { ApiClient } from "../../client/api";
import { getQuestionSet } from "../../client/schemes";
import { ADD_PAGES_TEXT, addedPageKey, addPagesSaveBody, checkAddedPages, pageIdOfRecord, publishedPageKey, sameSaveFields, unpublishedParts } from "../../domain/bundle/add-pages";
import { entryOf, type ImportMap, type ImportMapEntry } from "../../domain/bundle/import-map";
import { planUnitKey, type ImportPlan } from "../../domain/bundle/import-plan";
import type { SaveBodyResult, SetBlock } from "../../domain/bundle/import-set";
import type { Resolve } from "../../domain/bundle/remap";
import type { BundleRecord } from "../../domain/bundle/types";
import type { StepOutcome } from "../../jobs/useConfirm";
import { failureText } from "../../jobs/step-failure";

// The steps that add pages to an existing scheme, slice 10 Task 18. Plan: docs/specs/doing/slice-10-copy-gaps-plan.md,
// Task 18. Spec: docs/specs/doing/slice-10-copy-gaps.md, "Add pages to an existing scheme".
// The save (runAddPages):
// 1. Read the saved set of the target again. When its save fields differ from the set of the proposal, stop and write
//    nothing. Someone changed the set after the proposal.
// 2. Build the body from that read: each page and page trigger of the target with no change, the new pages and their
//    page triggers remapped and renamed, and the risk groups of the target (add-pages.ts). The write check runs on each
//    new part before the send (sendSave in import-steps.ts).
// 3. Save. Core replaces the whole saved set (QSA/Controllers/QuestionSetsController.cs:164-184). The import map records
//    each added page at once, so that a run again does not add it again.
// 4. Read back: each page of the target has no change, each new page is present, and each risk group is present.
// Publish (runAddPagesPublish):
// 1. Read the saved and the published set. The only difference must be the pages that this import added. Otherwise a
//    Publish would release the edits of another person, so Assist does not publish.
// 2. Publish with no body (QuestionSetsController.cs:192-221). The map records the publish of each page.
// 3. Read both sets again. The published set must equal the saved set.

type Stop = { state: StepOutcome["state"]; reason: string };

export type AddPagesRun = {
  plan: ImportPlan;
  records: readonly BundleRecord[];
  leftOut: ReadonlySet<string>;
  reads: ApiClient;
  map: () => ImportMap;
  keep: (entry: ImportMapEntry) => boolean;
  resolve: () => Resolve;
  // The save with the write check of each part (sendSave in import-steps.ts).
  sendSave: (schemeId: number, built: Extract<SaveBodyResult, { ok: true }>) => Promise<{ stop: Stop } | { data: unknown }>;
  // The publish of the saved set, with the id that Core gives.
  publish: (schemeId: number) => Promise<{ stop: Stop } | { id: number }>;
  row: (field: string, intended: unknown, readBack: unknown, matches: boolean) => void;
  kept: (text: string) => void;
  exists: (text: string) => void;
  blockedText: (blocked: readonly SetBlock[]) => string;
  progress: (done: number, total: number) => void;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pageIdsOf(set: unknown): Set<string> {
  const pages = isObject(set) && Array.isArray(set.questionPages) ? set.questionPages : [];
  return new Set(pages.flatMap((page) => (isObject(page) && typeof page.questionPageId === "string" ? [page.questionPageId] : [])));
}

async function readSet(reads: ApiClient, schemeId: number, version: "saved" | "published"): Promise<{ stop: Stop } | { data: unknown }> {
  const read = await getQuestionSet(reads, schemeId, version);
  if (read.ok) return { data: read.data };
  return { stop: { state: "failed", reason: `${ADD_PAGES_TEXT.unread(version, schemeId)} ${failureText(read.kind, "status" in read ? read.status : undefined)}` } };
}

export async function runAddPages(run: AddPagesRun): Promise<Stop | undefined> {
  const added = run.plan.addedPages;
  if (!added) return { state: "failed", reason: ADD_PAGES_TEXT.noPlan };
  const { schemeId } = added;
  const keys = new Set(added.pages.map(({ key }) => key));
  const pages = run.records.filter((record) => record.unit.kind === "page" && keys.has(planUnitKey(record.unit)) && !run.leftOut.has(planUnitKey(record.unit)));
  run.progress(0, 1);
  const read = await readSet(run.reads, schemeId, "saved");
  if ("stop" in read) return read.stop;

  // A run again after the save: the map has each page. Check that the saved set still has them, and save nothing.
  if (pages.length > 0 && pages.every((record) => entryOf(run.map(), addedPageKey(record.unit.sourceId)) !== undefined)) {
    const ids = pageIdsOf(read.data);
    const lost = pages.map(pageIdOfRecord).filter((id) => !ids.has(id));
    for (const id of pages.map(pageIdOfRecord)) run.row(`Question set: new page ${id}`, "present", ids.has(id) ? "present" : undefined, ids.has(id));
    if (lost.length > 0) return { state: "failed", reason: lost.map((id) => ADD_PAGES_TEXT.lostPage(id, schemeId)).join(" ") };
    run.kept(`the new pages ${pages.map(pageIdOfRecord).join(", ")} of scheme ${schemeId}`);
    run.progress(1, 1);
    return undefined;
  }

  if (!sameSaveFields(read.data, added.basis)) return { state: "failed", reason: ADD_PAGES_TEXT.changed(schemeId) };
  const built = addPagesSaveBody({
    basis: read.data,
    order: run.records.filter(({ unit }) => unit.kind === "page").map(pageIdOfRecord),
    pages,
    settings: run.records.find(({ unit }) => unit.kind === "question-set"),
    resolve: run.resolve(),
    renames: added.renameTargets,
  });
  if (!built.ok) return { state: "failed", reason: run.blockedText(built.blocked) };
  // Assist never saves a set that would remove a risk group (add-pages.ts, targetProblem).
  if (built.body.riskGroups.length === 0) return { state: "failed", reason: ADD_PAGES_TEXT.riskGroupsUnread(schemeId) };
  const sent = await run.sendSave(schemeId, built);
  if ("stop" in sent) return sent.stop;
  for (const record of pages) {
    const label = added.pages.find(({ key }) => key === planUnitKey(record.unit))?.label ?? pageIdOfRecord(record);
    run.keep({ key: addedPageKey(record.unit.sourceId), idKind: "page", sourceId: record.unit.sourceId, name: label, targetId: schemeId, how: "created" });
  }
  const checked = checkAddedPages(read.data, built.body, sent.data);
  for (const row of checked.rows) run.row(row.field, row.intended, row.readBack, row.matches);
  run.progress(1, 1);
  return checked.missing.length > 0 ? { state: "failed", reason: ADD_PAGES_TEXT.missing("saved set", checked.missing) } : undefined;
}

export async function runAddPagesPublish(run: AddPagesRun): Promise<Stop | undefined> {
  const added = run.plan.addedPages;
  if (!added) return { state: "failed", reason: ADD_PAGES_TEXT.noPlan };
  const { schemeId } = added;
  const pages = [...added.pages.filter(({ key }) => !run.leftOut.has(key)), ...added.pending].filter(({ sourceId }) => entryOf(run.map(), addedPageKey(sourceId)) !== undefined);
  if (pages.length === 0) return { state: "failed", reason: ADD_PAGES_TEXT.notSaved(schemeId) };
  run.progress(0, 1);
  const done = pages.every(({ sourceId }) => entryOf(run.map(), publishedPageKey(sourceId)) !== undefined);
  if (done) run.kept(`the publish of the new pages of scheme ${schemeId}`);
  else {
    const saved = await readSet(run.reads, schemeId, "saved");
    if ("stop" in saved) return saved.stop;
    const published = await readSet(run.reads, schemeId, "published");
    if ("stop" in published) return published.stop;
    const ids = pageIdsOf(saved.data);
    const lost = pages.filter(({ sourceId }) => !ids.has(String(sourceId)));
    if (lost.length > 0) return { state: "failed", reason: lost.map(({ sourceId }) => ADD_PAGES_TEXT.lostPage(String(sourceId), schemeId)).join(" ") };
    const parts = unpublishedParts(saved.data, published.data, new Set(pages.map(({ sourceId }) => String(sourceId))));
    if (parts.length > 0) return { state: "failed", reason: ADD_PAGES_TEXT.unpublished(schemeId, parts) };
    const result = await run.publish(schemeId);
    if ("stop" in result) return result.stop;
    for (const page of pages) run.keep({ key: publishedPageKey(page.sourceId), idKind: "question-set", sourceId: null, name: `Publish of page ${page.label}`, targetId: result.id, how: "created" });
    run.exists(`the published question set ${result.id} of scheme ${schemeId}`);
  }
  const savedAfter = await readSet(run.reads, schemeId, "saved");
  if ("stop" in savedAfter) return { state: "outcome unknown", reason: savedAfter.stop.reason };
  const publishedAfter = await readSet(run.reads, schemeId, "published");
  if ("stop" in publishedAfter) return { state: "outcome unknown", reason: publishedAfter.stop.reason };
  const same = sameSaveFields(savedAfter.data, publishedAfter.data);
  run.row("Published set: equals the saved set", "equal", same ? "equal" : "different", same);
  run.progress(1, 1);
  return same ? undefined : { state: "failed", reason: ADD_PAGES_TEXT.notEqual(schemeId) };
}
