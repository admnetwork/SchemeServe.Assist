import { LOOKUP_POST_MAX_BYTES } from "../../client/data-lookups";
import { SUMMARY_FILE, ZIP_MAX_BYTES } from "../../domain/bundle/shape";
import { plural } from "../text";
import type { ExportDone, ExportPlan, PlanBatch } from "./useExport";

// The words of the results, the warnings, and the reasons of the export (slice 19 Task 5). Each UI shows the same words. The
// labels of the layout are in the view. The words of a failed read are in EXPORT_TEXT (useExport.ts).

// Import creates a lookup above this size, in megabytes, from an uploaded file.
export const LOOKUP_FILE_MEGABYTES = LOOKUP_POST_MAX_BYTES / (1024 * 1024);

export const EXPORT_RESULT_TEXT = {
  readOff: "You cannot change the version or the kinds until the read is complete.",
  // Task 10a (Nic, 2026-11-30). SchemeServe gives every scheme setting except AddressLookup only to AdmSuperUsers.
  settingsLimited:
    "You are not signed in as an AdmSuperUser. SchemeServe gives every scheme setting except AddressLookup only to AdmSuperUsers, so the bundle holds at most one scheme setting, AddressLookup.",
  noChoices: "The question set has no risk group apart from Main, so the cut holds the whole set.",
  ratingsInCut: (count: number) => `The cut holds ${plural(count, "rating", "ratings")}.`,
  manyBatches: "That is a large count of files to download and to load. Raise the limits to make fewer batches.",
  badLimits: "Enter a whole number of rules from 1, and a size from 0.001 MB.",
  overUnit: "It is over the size limit, because one unit alone is larger than the limit.",
  overSet: "It is over the size limit. The question set does not split, because SchemeServe saves the whole set at once.",
} as const;

// A size in bytes, KB, or MB, with one decimal place above 1 KB.
export function sizeText(bytes: number): string {
  if (bytes < 1024) return plural(bytes, "byte", "bytes");
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function planText(plan: ExportPlan): string {
  return `The cut holds ${plural(plan.units, "unit", "units")} in ${plural(plan.batches, "batch", "batches")}.`;
}

export function recommendText(plan: ExportPlan): string {
  const size = `The manifest and the batch files have a total size of ${sizeText(plan.bytes)}.`;
  if (plan.recommended === "zip") return `${size} Assist recommends the zip, because the size is not more than ${sizeText(ZIP_MAX_BYTES)}.`;
  return `${size} Assist recommends separate files, because the size is more than ${sizeText(ZIP_MAX_BYTES)}. The browser builds a zip in memory.`;
}

export function doneText(done: ExportDone, plan: ExportPlan): string {
  if (done.shape === "zip") {
    const holds = done.summary ? `the manifest, ${SUMMARY_FILE}, and` : "the manifest and";
    return `Assist made ${done.files[0]}. It holds ${holds} ${plural(plan.batches, "batch", "batches")} with ${plural(plan.units, "unit", "units")}.`;
  }
  return `Assist gave ${plural(done.files.length, "file", "files")}: ${done.files.join(", ")}.`;
}

// Above this count of batches, the panel warns.
export const MANY_BATCHES = 200;

// The warning of a plan with many batches. Undefined when the plan needs no warning.
export function manyBatchesText(plan: ExportPlan): string | undefined {
  return plan.batches > MANY_BATCHES ? `The plan gives ${plan.batches} batch files. ${EXPORT_RESULT_TEXT.manyBatches}` : undefined;
}

// Why a batch is over the size limit.
export function overText(batch: PlanBatch): string {
  return batch.kinds.includes("question-set") ? EXPORT_RESULT_TEXT.overSet : EXPORT_RESULT_TEXT.overUnit;
}

export function batchText(batch: PlanBatch): string {
  const depends = batch.dependsOn.length === 0 ? "It depends on no other batch." : `It depends on ${batch.dependsOn.join(", ")}.`;
  const over = batch.overLimit ? ` ${overText(batch)}` : "";
  return `${batch.file}: ${plural(batch.unitCount, "unit", "units")}, ${sizeText(batch.bytes)}. ${depends}${over}`;
}

export function referencesText(plan: ExportPlan): string {
  const { total, held } = plan.references;
  return `The cut refers to ${plural(total, "item", "items")}. The bundle holds ${held} of them. The manifest lists each reference.`;
}

// The counts of the read, from the sources of the plan.
export function readCompleteText(plan: ExportPlan): string {
  const sizeOf = (id: string, key: string): number | undefined => {
    const value = plan.sources.find((source) => source.id === id)?.size[key];
    return typeof value === "number" ? value : undefined;
  };
  const parts: string[] = [];
  const rules = sizeOf("export-rules", "rules");
  const lookups = sizeOf("export-lookups", "lookups");
  const endorsements = sizeOf("export-endorsements", "endorsements");
  const templates = sizeOf("export-template-files", "templates");
  if (rules !== undefined) parts.push(plural(rules, "rule", "rules"));
  if (lookups !== undefined) parts.push(plural(lookups, "lookup", "lookups"));
  if (endorsements !== undefined) parts.push(plural(endorsements, "endorsement", "endorsements"));
  if (templates !== undefined) parts.push(plural(templates, "template", "templates"));
  if (plan.kinds.includes("question-set")) parts.push("1 question set");
  return parts.length === 0 ? "Read complete." : `Read complete: ${parts.join(", ")}.`;
}

export function unmovedText(count: number, summary: boolean): string {
  const lists = summary ? `The manifest and ${SUMMARY_FILE} list each one with the reason.` : "The manifest lists each one with the reason.";
  return `${plural(count, "item", "items")} of the cut did not go in the bundle. ${lists}`;
}
