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
  const ofMeasure = (name: string, { of, passed, failed }: KeyMeasure) => section(`${name}: ${passed} of ${of}`, failed.map(({ ref, built, why }) => `${ref} (${built}): ${why}`));
  const named = ({ name, text }: { name: string; text: string }) => `${name}: ${text}`;
  return [
    score.approved ? `Key: approved by ${score.approved.by} on ${score.approved.date}` : "Key: a draft that no expert approved",
    ...(sameInputs ? [] : ["The prompts or the inputs changed after this run."]),
    ...(complete ? [] : ["The run is not complete."]),
    ...(failedSections.length > 0 ? [`Failed sections: ${failedSections.join(", ")}`] : []),
    `Built: ${score.built.passed} of ${score.built.of}`,
    ...section(`Missing with a reason: ${score.missingWithReason.length}`, score.missingWithReason.map(({ ref, question, reason }) => `${ref} ${question}: ${reason}`)),
    ...section(`Missing with no reason: ${score.missingWithoutReason.length}`, score.missingWithoutReason.map(({ ref, question }) => `${ref} ${question}`)),
    ...MEASURES.flatMap(([name, key]) => ofMeasure(name, score[key])),
    `Required not judged, because the condition is wrong: ${score.requiredNotJudged.join(", ") || "none"}`,
    ...section(`Invented questions: ${score.invented.length}`, score.invented.map(named)),
    ...section(`Questions from other sections: ${score.supported.length}`, score.supported.map(named)),
    ...section("Left out by a rule of Assist", score.leftOutByRule.map(({ ref, question, state, reason }) => `${ref} ${question}: ${state}${reason === undefined ? "" : `. ${reason}`}`)),
    ...section("Matched by words, not by the same text", score.matches.filter(({ by }) => by === "words").map(({ ref, built, text }) => `${ref} (${built}): ${text}`)),
  ].join("\n");
}
