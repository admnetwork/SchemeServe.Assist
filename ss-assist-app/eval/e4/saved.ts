// Score a saved run of E4 again, with no model call. eval/score-e4.mjs gives it the text of e4.jsonl.

import { e4InputHash } from "../prompt";
import { isDone, readLines } from "../runner";
import { dividedInput, loadE4, summarizeE4, waitOf, type E4Correction } from "./build";
import { judgePassMarks, type PassMarkResult } from "./pass-marks";
import type { E4KeyScore, KeyMeasure } from "./score-key";
import { savedSuggestions, suggestionsProblem, suggestionsText, type E4Suggestions } from "./suggest";

export type SavedScore = {
  // False when the prompts, the specification, or the base set changed after the run. The replies apply to the set of today.
  sameInputs: boolean;
  complete: boolean;
  failedSections: string[];
  // The time that the person waits: the calls that run one after the other, the sections that run at the same time, and the time of the suggestions. Null when the file does not have it for a call.
  durationMs: number | null;
  // The score of the last build, and of the first replies.
  keyScore: E4KeyScore;
  firstKeyScore: E4KeyScore;
  correction: E4Correction;
  // One text for each section that named a need. Absent when there is none.
  again?: string[];
  passMarks: PassMarkResult[];
  // Absent for a folder with no file of the suggestions, such as each run before Task 34.
  suggestions?: E4Suggestions;
};

// suggestText is the text of e4-suggest.jsonl. The person waits for the suggestions too, so durationMs has the
// time from the first start to the last end of these calls. They run at the same time, so it is not their sum.
export async function scoreSavedRun(text: string, suggestText?: string): Promise<SavedScore> {
  const loaded = loadE4();
  const lines = readLines(text);
  if (lines.length === 0) throw new Error("The file has no line of a run.");
  const input = dividedInput(loaded, lines);
  const hash = await e4InputHash(loaded);
  const { complete, failedSections, keyScore, firstKeyScore, correction, again } = summarizeE4(lines, input, isDone, null);
  const titleOf = (sectionId: string) => input.sections.find(({ id }) => id === sectionId)?.title ?? sectionId;
  const againTexts = (again ?? []).map(({ sectionId, needs, result }) => `${titleOf(sectionId)}: it needs ${needs.map(titleOf).join(" and ")}. ${AGAIN_TEXT[result]}`);
  // The sections run at the same time, so their time is not their sum (waitOf). A call that another one replaced counts too.
  const buildMs = lines.some(({ attemptDurationsMs, durationMs }) => attemptDurationsMs.length === 0 && durationMs === null) ? null : waitOf(lines);
  const suggestions = suggestText === undefined ? undefined : await savedSuggestions(complete, lines, input, suggestText);
  const durationMs = buildMs === null ? null : buildMs + (suggestions?.durationMs ?? 0);
  const run = { complete, failedSections: failedSections.map(({ id }) => id), durationMs };
  return { sameInputs: lines.every(({ promptHash }) => promptHash === hash), ...run, keyScore, firstKeyScore, correction, ...(againTexts.length === 0 ? {} : { again: againTexts }), passMarks: judgePassMarks(keyScore, { ...run, suggestionsProblem: suggestions === undefined ? null : suggestionsProblem(suggestions) }), ...(suggestions === undefined ? {} : { suggestions }) };
}

const AGAIN_TEXT = { used: "The build has the second reply.", failed: "The second call gave no usable reply, so the build has the first one.", "not-started": "The second call did not start, so the build has the first reply." } as const;

const STATES = { pass: "PASS", fail: "FAIL", "to-check": "TO CHECK" } as const;
const markText = ({ name, state, found, most, about }: PassMarkResult) =>
  `${STATES[state]}. ${name}: ${found === null ? "not known" : Math.ceil(found * 10) / 10}. The mark is ${most === 0 ? "0" : `at most ${most}`}.${about.length === 0 || state === "pass" ? "" : ` ${about.join(", ")}`}`;

const MEASURES = [
  ["Type", "type"],
  ["Options", "options"],
  ["Columns", "columns"],
  ["Required", "required"],
  ["Condition", "condition"],
  ["Always shown", "alwaysShown"],
  ["Place", "place"],
] as const satisfies readonly (readonly [string, keyof E4KeyScore])[];

function correctionText({ state, rounds, calls, replayed, durationMs, promptTokens, completionTokens, moves, notMoved, requiredChanges, corrected, open, notKept }: E4Correction): string[] {
  const list = (title: string, items: readonly string[]) => [`${title}: ${items.length}`, ...items.map((item) => `  - ${item}`)];
  return [
    calls === 0 ? (state === "not-run" ? "The run has no correction call. The final score has the changes of code only." : "Correction: no call was necessary.") : `Correction: ${calls} calls in ${rounds} rounds, ${Math.ceil(durationMs / 6000) / 10} minutes, ${promptTokens} prompt tokens, ${completionTokens} completion tokens`,
    ...(replayed < calls ? [`Only ${replayed} of the correction replies apply, because the code changed after the run.`] : []),
    ...list("Covers that code moved to each item", moves),
    ...list("Doubts about the place of a question", notMoved),
    ...list("Required settings that code changed", requiredChanges),
    ...list("Corrected faults", corrected),
    ...list("Faults that stay", open.map(({ text, reason, cause }) => `${text} ${reason === null ? "No reason." : `The model says${cause == null ? "" : " (from before a change of the questions)"}: ${reason}`}`)),
    ...list("Corrections that code did not use", notKept.map(({ sectionId, round, why }) => `${sectionId}, round ${round}: ${why}`)),
  ];
}

// The score as text: one line for each measure, and under it one line for each item that fails it.
export function savedScoreText({ sameInputs, complete, failedSections, keyScore: score, firstKeyScore: first, correction, again, passMarks, suggestions }: SavedScore): string {
  const section = (title: string, items: readonly string[]) => [title, ...items.map((item) => `  - ${item}`)];
  const ofMeasure = (name: string, { of, passed, failed, notJudged }: KeyMeasure, before: KeyMeasure) =>
    section(`${name}: ${passed} of ${of} (first replies: ${before.passed})`, [...failed.map(({ ref, built, why }) => `${ref} (${built}): ${why}`), ...notJudged.map(({ ref, why }) => `${ref}, not judged: ${why}`)]);
  const named = ({ name, text, copyOf }: { name: string; text: string; copyOf?: string }) => `${name}: ${text}${copyOf === undefined ? "" : ` (a second copy of ${copyOf})`}`;
  return [
    score.approved ? `Key: approved by ${score.approved.by} on ${score.approved.date}` : "Key: a draft that no expert approved",
    ...(sameInputs ? [] : ["The prompts or the inputs changed after this run."]),
    ...(complete ? [] : ["The run is not complete."]),
    ...(suggestions === undefined ? [] : [suggestionsProblem(suggestions) ?? []].flat()),
    ...(failedSections.length > 0 ? [`Failed sections: ${failedSections.join(", ")}`] : []),
    ...(again === undefined ? [] : section(`Sections that named a need that the plan missed: ${again.length}`, again)),
    ...section("Pass marks", passMarks.map(markText)),
    ...correctionText(correction),
    `Built: ${score.built.passed} of ${score.built.of} (first replies: ${first.built.passed})`,
    ...section(`To check: ${score.toCheck.length}`, score.toCheck.map(({ ref, expected, built, text, why }) => `${ref} (${built}): ${why} Expected "${expected}". Built "${text}".`)),
    ...section(`Missing, and the build says why: ${score.missingWithReason.length}`, score.missingWithReason.map(({ ref, question, statement }) => `${ref} ${question}: ${statement}`)),
    ...section(`Missing with no reason: ${score.missingWithoutReason.length}`, score.missingWithoutReason.map(({ ref, question }) => `${ref} ${question}`)),
    ...MEASURES.flatMap(([name, key]) => ofMeasure(name, score[key], first[key])),
    ...section(`Wrongly hidden: ${score.wronglyHidden.length}`, score.wronglyHidden.map(({ ref, built, why }) => `${ref} (${built}): ${why}`)),
    `Columns of the property claims table: ${score.propertyClaimsColumns.join(", ") || "none"}`,
    ...section(`Lists with a label that is not the answer: ${score.otherLabels.length}`, score.otherLabels.map(({ ref, built, labels }) => `${ref} (${built}): ${labels.join(", ")}`)),
    ...section(`Invented questions: ${score.invented.length}`, score.invented.map(named)),
    ...section(`Questions from other sections: ${score.supported.length}`, score.supported.map(named)),
    ...(suggestions === undefined ? [] : suggestionsText(suggestions)),
  ].join("\n");
}
