import { LOOKUP_POST_MAX_BYTES } from "../../domain/bundle/large-lookups";
import { ZIP_READ_MAX_BYTES } from "../../domain/bundle/read";
import type { ExcludedItem } from "../../domain/bundle/scheme";
import { SUMMARY_FILE, type BatchCount } from "../../domain/bundle/shape";
import { plural } from "../text";
import type { ExportDone, ExportPlan, PlanBatch } from "./useExport";

// The words of the results, the warnings, and the reasons of the export (slice 19 Task 5). Each UI shows the same words. The
// labels of the layout are in the view. The words of a failed read are in EXPORT_TEXT (useExport.ts).

// Import creates a lookup above this size, in megabytes, empty. The person uploads its rows (slice 19 Task 28).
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
  // Slice 19, X4: the title above the reason. A read, a build of the cut, or a download can fail.
  failedTitle: "The export stopped.",
  // X7: beside the name of a cleared item (clearedText).
  cleared: "cleared",
  clearedListed: "cleared: the manifest lists it as not held",
  // X9: no export reads these, whatever the kinds.
  notRead: "Assist did not read cases, quotes, or clients. A bundle holds scheme configuration only.",
  overUnit: "It is over the size limit, because one unit alone is larger than the limit.",
  overSet: "It is over the size limit. The question set does not split, because SchemeServe saves the whole set at once.",
} as const;

// The words beside a cleared item. The manifest lists each cleared lookup as a reference, and each cleared template with the
// reason. It lists a cleared endorsement only when a held rule names it (buildSchemeBundle), so an endorsement gets no more.
export function clearedText(kind: ExcludedItem["kind"]): string {
  return kind === "endorsement" ? EXPORT_RESULT_TEXT.cleared : EXPORT_RESULT_TEXT.clearedListed;
}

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
  if (plan.recommended === "zip") return `${size} Assist recommends the zip, because the size is not more than ${sizeText(ZIP_READ_MAX_BYTES)}.`;
  return `${size} Assist recommends separate files, because the size is more than ${sizeText(ZIP_READ_MAX_BYTES)}. Assist cannot load a zip above that size.`;
}

// The progress of a download, before the browser gets the files.
export function makingText({ batch, total }: BatchCount): string {
  return `Assist is making the files. Batch ${batch} of ${total}.`;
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

// The parts of split lookups in a batch. The first part says that the parts go together.
export function partsText(batch: PlanBatch): string | undefined {
  if (batch.parts.length === 0) return undefined;
  return batch.parts
    .map(({ sourceId, part, of }) => `Lookup ${sourceId}, part ${part} of ${of}.${part === 1 ? ` Load all ${of} parts in the same import.` : ""}`)
    .join(" ");
}

export function batchText(batch: PlanBatch): string {
  const depends = batch.dependsOn.length === 0 ? "It depends on no other batch." : `It depends on ${batch.dependsOn.join(", ")}.`;
  const over = batch.overLimit ? ` ${overText(batch)}` : "";
  const parts = partsText(batch);
  return `${batch.file}: ${plural(batch.unitCount, "unit", "units")}, ${sizeText(batch.bytes)}. ${depends}${over}${parts === undefined ? "" : ` ${parts}`}`;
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

// The cut in one line, for the closed Cut card. `insurers` is false when a choice of insurers changes nothing.
export function cutText(plan: ExportPlan, insurers: boolean): string {
  const parts: string[] = [];
  if (plan.kinds.includes("question-set") && plan.choices.length > 0) {
    parts.push(plan.chosen.length === 0 ? "every risk group" : `Main and ${plan.chosen.length} of ${plural(plan.choices.length, "risk group", "risk groups")}`);
  }
  if (insurers) parts.push(plan.chosenInsurers.length === 0 ? "every insurer" : `${plan.chosenInsurers.length} of ${plural(plan.insurerChoices.length, "insurer", "insurers")}`);
  const cleared = plan.exclusions.filter((item) => item.excluded).length;
  if (cleared > 0) parts.push(`${plural(cleared, "item", "items")} cleared`);
  const historic = plan.historic.filter((item) => item.leftOut).length;
  if (historic > 0) parts.push(`${plural(historic, "historic item", "historic items")} left out`);
  const text = parts.length === 0 ? "no item cleared" : parts.join(", ");
  return `${text[0]!.toUpperCase()}${text.slice(1)}.`;
}

// The short line beside a download message, which has the full text.
export function unmovedCountText(count: number): string {
  return `${plural(count, "item", "items")} of the cut did not go in the bundle.`;
}

export function unmovedText(count: number, summary: boolean): string {
  const lists = summary ? `The manifest and ${SUMMARY_FILE} list each one with the reason.` : "The manifest lists each one with the reason.";
  return `${unmovedCountText(count)} ${lists}`;
}
