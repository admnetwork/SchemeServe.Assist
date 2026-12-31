import type { ImportMap } from "../../domain/bundle/import-map";
import type { ManualLookup } from "../../domain/bundle/large-lookups";
import type { ImportPlan } from "../../domain/bundle/import-plan";
import type { ConfirmRun } from "../useConfirm";
import { plural } from "../text";
import { manualLookupLines } from "./lookup-files";
import { resultStep, type RunStep } from "./run-progress";
import { runStateText } from "./words";

// The result of an import run as a markdown file, slice 7 Task 10 (review R2). The person can keep it with the import
// map. It holds the step titles, the states, the fixed messages of the steps, the read-back counts, and the ids and
// names of the import map. The messages name each lookup created empty and each unit that uses it. No record body
// goes in it: a differing read-back value shows by its field name only (re-review 1).

function cell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

export function importResultMarkdown(plan: ImportPlan, run: ConfirmRun, map: ImportMap | undefined, steps?: readonly RunStep[], manualLookups: readonly ManualLookup[] = []): string {
  const lines: string[] = [`# Import result: ${plan.schemeName} to ${plan.environment}`, "", `Bundle ${plan.bundleId}.`, "", "## Steps", "", "| Step | Title | State | Message |", "|---|---|---|---|"];
  for (const step of run.result.steps) {
    const title = plan.steps.find((item) => item.n === step.n)?.title ?? `Step ${step.n}`;
    const { state, count } = resultStep(step, steps);
    lines.push(`| ${step.n} | ${cell(title)} | ${runStateText(state)}${count === undefined ? "" : ` (${count} posted)`} | ${cell(step.message ?? "")} |`);
  }
  const differ = run.result.readBack.filter(({ matches }) => !matches);
  lines.push("", "## Read-back", "", `${plural(run.result.readBack.length, "value", "values")} read back, ${differ.length} differ from the bundle.`);
  // The field name only. A value can be record text, such as the body of an endorsement, so it stays out of the file.
  for (const row of differ) lines.push(`- ${row.field}: differs.`);
  if (manualLookups.length > 0) lines.push("", ...manualLookupLines(manualLookups, plan.environment));
  if (map && map.entries.length > 0) {
    lines.push("", "## Import map", "", "| Kind | Source id | Name | Target id | How |", "|---|---|---|---|---|");
    for (const entry of map.entries) lines.push(`| ${entry.idKind} | ${entry.sourceId === null ? "" : cell(String(entry.sourceId))} | ${cell(entry.name)} | ${entry.targetId} | ${entry.how} |`);
  }
  return `${lines.join("\n")}\n`;
}
