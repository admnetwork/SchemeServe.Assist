// Score a saved run of E4 again, with no model call. eval/score-e4.mjs gives it the text of e4.jsonl.

import { e4InputHash } from "../prompt";
import { isDone, readLines } from "../runner";
import { loadE4, summarizeE4 } from "./build";
import type { E4KeyScore, KeyMeasure } from "./score-key";

export type SavedScore = {
  // False when the prompts, the specification, or the base set changed after the run. The replies apply to the set of today.
  sameInputs: boolean;
  complete: boolean;
  failedSections: string[];
  keyScore: E4KeyScore;
};

export async function scoreSavedRun(text: string): Promise<SavedScore> {
  const input = loadE4();
  const lines = readLines(text);
  if (lines.length === 0) throw new Error("The file has no line of a run.");
  const hash = await e4InputHash(input);
  const { complete, failedSections, keyScore } = summarizeE4(lines, input, isDone, null);
  return { sameInputs: lines.every(({ promptHash }) => promptHash === hash), complete, failedSections: failedSections.map(({ id }) => id), keyScore };
}

const MEASURES = [
  ["Type", "type"],
  ["Options", "options"],
  ["Columns", "columns"],
  ["Required", "required"],
  ["Condition", "condition"],
  ["Always shown", "alwaysShown"],
  ["Place", "place"],
] as const satisfies readonly (readonly [string, keyof E4KeyScore])[];

// The score as text: one line for each measure, and under it one line for each item that fails it.
export function savedScoreText({ sameInputs, complete, failedSections, keyScore: score }: SavedScore): string {
  const section = (title: string, items: readonly string[]) => [title, ...items.map((item) => `  - ${item}`)];
  const ofMeasure = (name: string, { of, passed, failed, notJudged }: KeyMeasure) =>
    section(`${name}: ${passed} of ${of}`, [...failed.map(({ ref, built, why }) => `${ref} (${built}): ${why}`), ...notJudged.map(({ ref, why }) => `${ref}, not judged: ${why}`)]);
  const named = ({ name, text, copyOf }: { name: string; text: string; copyOf?: string }) => `${name}: ${text}${copyOf === undefined ? "" : ` (a second copy of ${copyOf})`}`;
  return [
    score.approved ? `Key: approved by ${score.approved.by} on ${score.approved.date}` : "Key: a draft that no expert approved",
    ...(sameInputs ? [] : ["The prompts or the inputs changed after this run."]),
    ...(complete ? [] : ["The run is not complete."]),
    ...(failedSections.length > 0 ? [`Failed sections: ${failedSections.join(", ")}`] : []),
    `Built: ${score.built.passed} of ${score.built.of}`,
    ...section(`To check: ${score.toCheck.length}`, score.toCheck.map(({ ref, expected, built, text, why }) => `${ref} (${built}): ${why} Expected "${expected}". Built "${text}".`)),
    ...section(`Missing, and the build says why: ${score.missingWithReason.length}`, score.missingWithReason.map(({ ref, question, statement }) => `${ref} ${question}: ${statement}`)),
    ...section(`Missing with no reason: ${score.missingWithoutReason.length}`, score.missingWithoutReason.map(({ ref, question }) => `${ref} ${question}`)),
    ...MEASURES.flatMap(([name, key]) => ofMeasure(name, score[key])),
    `Columns of the property claims table: ${score.propertyClaimsColumns.join(", ") || "none"}`,
    ...section(`Lists with a label that is not the answer: ${score.otherLabels.length}`, score.otherLabels.map(({ ref, built, labels }) => `${ref} (${built}): ${labels.join(", ")}`)),
    ...section(`Invented questions: ${score.invented.length}`, score.invented.map(named)),
    ...section(`Questions from other sections: ${score.supported.length}`, score.supported.map(named)),
    ...section("Left out by a rule of Assist", score.leftOutByRule.map(({ ref, question, state, statement }) => `${ref} ${question}: ${state}${statement === undefined ? "" : `. ${statement}`}`)),
  ].join("\n");
}
