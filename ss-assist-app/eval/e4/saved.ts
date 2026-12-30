// Score a saved run of E4 again, with no model call. eval/score-e4.mjs gives it the text of e4.jsonl.

import { e4InputHash, type E4Efforts } from "../prompt";
import { REASONING_EFFORTS } from "../../src/worker/model";
import { isDone, readLines, readSpec, type E1Line } from "../runner";
import { E4_PLAN_ID, E4_SPECS, dividedInput, isFixLine, loadE4, summarizeE4, waitOf, type E4Correction, type E4SpecName } from "./build";
import { judgePassMarks, type PassMarkResult } from "./pass-marks";
import { judgePlainMarks, PLAIN_SUBJECT, plainReport, type PlainMarkResult, type PlainReport } from "./plain-marks";
import type { E4KeyScore, KeyMeasure } from "./score-key";
import { listedSection } from "./list-id";
import { isSecond } from "./second/name";
import { SECOND_SUBJECT } from "./second/subject";
import { isSectionsId } from "./sections-id";
import { effortOf, savedSuggestions, suggestFileOf, suggestionsProblem, suggestionsText, type E4Suggestions } from "./suggest";

export type SavedScore = {
  // Absent for the default specification.
  spec?: E4SpecName;
  // The effort of each kind of call, from the lines. A kind is absent when its calls sent no effort, or when it has no call.
  efforts?: E4Efforts;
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
  passMarks: (PassMarkResult | PlainMarkResult)[];
  // What a person reads beside the marks of the plain specification. Absent for the default one.
  plain?: PlainReport;
  // Absent for a folder with no file of the suggestions, such as each run before Task 34.
  suggestions?: E4Suggestions;
};

const subjectOf = (spec: E4SpecName | undefined) => (isSecond(spec) ? SECOND_SUBJECT : PLAIN_SUBJECT);
const fileOf = (spec: E4SpecName) => (spec === "tables" ? "e4.jsonl" : `e4-${spec}.jsonl`);

// The files of the saved run in a folder. The name of the file says which specification the run had. So a run keeps its
// specification after a change of the prompts, when its hash is no longer known.
export function specFile(has: (name: string) => boolean, wanted?: string): { spec: E4SpecName; file: string; suggestFile: string } {
  const found = (Object.keys(E4_SPECS) as E4SpecName[]).filter((spec) => has(fileOf(spec)));
  const spec = wanted === undefined ? found[0] : readSpec(wanted);
  if (spec === undefined) throw new Error("The folder has no saved run of E4.");
  if (!found.includes(spec)) throw new Error(`The folder has no ${fileOf(spec)}.`);
  if (wanted === undefined && found.length > 1) throw new Error(`The folder has more than one run: ${found.join(", ")}. Give --spec.`);
  return { spec, file: fileOf(spec), suggestFile: suggestFileOf(fileOf(spec)) };
}

const BUILD_KINDS = ["sections", "list", "plan", "page", "correct"] as const satisfies readonly (keyof E4Efforts)[];
type BuildKind = (typeof BUILD_KINDS)[number];
const kindOf = (id: E1Line["caseId"]): BuildKind => (isSectionsId(id) ? "sections" : listedSection(id) !== null ? "list" : id === E4_PLAN_ID ? "plan" : isFixLine({ caseId: id }) ? "correct" : "page");

// Each line has the hash of the prompts, the inputs, and the efforts of the run. A kind with no line, such as the correction of a build with no
// fault, does not say its effort. So the check tries each effort for it. A
// specification with no heading always has a line for its sections.
async function isSameInputs(loaded: ReturnType<typeof loadE4>, lines: readonly E1Line[], efforts: E4Efforts, unknown: readonly BuildKind[]): Promise<boolean> {
  const wanted = lines[0]!.promptHash;
  if (lines.some(({ promptHash }) => promptHash !== wanted)) return false;
  let tries: E4Efforts[] = [efforts];
  for (const kind of unknown) tries = tries.flatMap((one) => [one, ...REASONING_EFFORTS.map((effort) => ({ ...one, [kind]: effort }))]);
  for (const one of tries) if ((await e4InputHash(loaded, one)) === wanted) return true;
  return false;
}

// suggestText is the text of e4-suggest.jsonl. The person waits for the suggestions too, so durationMs has the
// time from the first start to the last end of these calls. They run at the same time, so it is not their sum.
export async function scoreSavedRun(text: string, suggestText?: string, spec?: E4SpecName): Promise<SavedScore> {
  const loaded = loadE4(spec);
  const lines = readLines(text);
  if (lines.length === 0) throw new Error("The file has no line of a run.");
  const input = dividedInput(loaded, lines);
  // Each line has the effort that the run set for its call.
  const linesOf = Object.fromEntries(BUILD_KINDS.map((kind) => [kind, lines.filter(({ caseId }) => kindOf(caseId) === kind)])) as Record<BuildKind, E1Line[]>;
  const suggestEffort = suggestText === undefined ? undefined : effortOf(readLines(suggestText));
  const efforts: E4Efforts = Object.fromEntries([...BUILD_KINDS.map((kind) => [kind, effortOf(linesOf[kind])]), ["suggest", suggestEffort]].filter(([, effort]) => effort !== undefined));
  const hasEffort = Object.keys(efforts).length > 0;
  const sameInputs = await isSameInputs(loaded, lines, efforts, BUILD_KINDS.filter((kind) => kind !== "sections" && linesOf[kind].length === 0));
  const { complete, failedSections, keyScore, firstKeyScore, correction, again, sections } = summarizeE4(lines, input, isDone, null);
  const titleOf = (sectionId: string) => input.sections.find(({ id }) => id === sectionId)?.title ?? sectionId;
  const againTexts = (again ?? []).map(({ sectionId, needs, result }) => `${titleOf(sectionId)}: it needs ${needs.map(titleOf).join(" and ")}. ${AGAIN_TEXT[result]}`);
  // The sections run at the same time, so their time is not their sum (waitOf). A call that another one replaced counts too.
  const buildMs = lines.some(({ attemptDurationsMs, durationMs }) => attemptDurationsMs.length === 0 && durationMs === null) ? null : waitOf(lines);
  const suggestions = suggestText === undefined ? undefined : await savedSuggestions(complete, lines, input, suggestText);
  const durationMs = buildMs === null ? null : buildMs + (suggestions?.durationMs ?? 0);
  const run = { complete, failedSections: failedSections.map(({ id }) => id), durationMs };
  const facts = { ...run, suggestionsProblem: suggestions === undefined ? null : suggestionsProblem(suggestions) };
  const subject = subjectOf(input.spec);
  const passMarks = input.spec === undefined ? judgePassMarks(keyScore, facts) : judgePlainMarks(keyScore, facts, sections.items, subject);
  return { ...(input.spec === undefined ? {} : { spec: input.spec }), ...(hasEffort ? { efforts } : {}), sameInputs, ...run, keyScore, firstKeyScore, correction, ...(againTexts.length === 0 ? {} : { again: againTexts }), passMarks, ...(input.spec === undefined ? {} : { plain: plainReport(keyScore, subject) }), ...(suggestions === undefined ? {} : { suggestions }) };
}

const AGAIN_TEXT = { used: "The build has the second reply.", failed: "The second call gave no usable reply, so the build has the first one.", "not-started": "The second call did not start, so the build has the first reply." } as const;

const STATES = { pass: "PASS", fail: "FAIL", "to-check": "TO CHECK" } as const;
const markText = (result: PassMarkResult | PlainMarkResult): string => {
  const { name, state, found, about } = result;
  const start = `${STATES[state]}. ${name}: ${found === null ? "not known" : Math.ceil(found * 10) / 10}.`;
  if (!("most" in result)) return [`${start}${result.toCheck > 0 ? ` To check: ${result.toCheck}.` : ""}`, ...(state === "pass" ? [] : about.map((item) => `    - ${item}`))].join("\n");
  return `${start} The mark is ${result.most === 0 ? "0" : `at most ${result.most}`}.${about.length === 0 || state === "pass" ? "" : ` ${about.join(", ")}`}`;
};

const MEASURES = [
  ["Type", "type"],
  ["Options", "options"],
  ["Columns", "columns"],
  ["Required", "required"],
  ["Condition", "condition"],
  ["Always shown", "alwaysShown"],
  ["Place", "place"],
] as const satisfies readonly (readonly [string, keyof E4KeyScore])[];

function correctionText({ state, rounds, calls, replayed, durationMs, promptTokens, completionTokens, texts, moves, notMoved, requiredChanges, corrected, open, notKept }: E4Correction): string[] {
  const list = (title: string, items: readonly string[]) => [`${title}: ${items.length}`, ...items.map((item) => `  - ${item}`)];
  return [
    calls === 0 ? (state === "not-run" ? "The run has no correction call. The final score has the changes of code only." : "Correction: no call was necessary.") : `Correction: ${calls} calls in ${rounds} rounds, ${Math.ceil(durationMs / 6000) / 10} minutes, ${promptTokens} prompt tokens, ${completionTokens} completion tokens`,
    ...(replayed < calls ? [`Only ${replayed} of the correction replies apply, because the code changed after the run.`] : []),
    ...list("Texts of the specification that code put back", texts),
    ...list("Covers that code moved to each item", moves),
    ...list("Doubts about the place of a question", notMoved),
    ...list("Required settings that code changed", requiredChanges),
    ...list("Corrected faults", corrected),
    ...list("Faults that stay", open.map(({ text, reason, cause }) => `${text} ${reason === null ? "No reason." : `The model says${cause == null ? "" : " (from before a change of the questions)"}: ${reason}`}`)),
    ...list("Corrections that code did not use", notKept.map(({ sectionId, round, why }) => `${sectionId}, round ${round}: ${why}`)),
  ];
}

const cell = (text: string) => text.replace(/\s+/g, " ").replace(/\|/g, "\\|").trim();

// Each missing question beside the reason of the build, so that a person can judge the reason fast. The basic ones have a table of their own.
function plainText({ built, basicFailures, faults, misses }: PlainReport, approval: string): string[] {
  const others = misses.filter(({ basic }) => !basic);
  return [
    `Basic questions: ${approval}`,
    `Built: ${built.passed} of ${built.of}, for information. ${built.withNoFault} of them have no fault.`,
    `Basic questions that are missing or cannot do their job: ${basicFailures.length}${basicFailures.length === 0 ? "" : ". Is each one right to stop the build?"}`,
    ...(basicFailures.length === 0 ? [] : ["| Question | The specification says | The build | The effect on a case |", "|---|---|---|---|", ...basicFailures.map(({ ref, question, asked, build, effect }) => `| ${ref} ${cell(question)} | ${cell(asked)} | ${cell(build)} | ${cell(effect)} |`)]),
    `Other missing questions: ${others.length}${others.length === 0 ? "" : ". Does each reason help the underwriter?"}`,
    ...(others.length === 0 ? [] : ["| Question | The specification says | The build says |", "|---|---|---|", ...others.map(({ ref, question, asked, says }) => `| ${ref} ${cell(question)} | ${cell(asked)} | ${says === null ? "Nothing" : cell(says)} |`)]),
    `Faults of the built questions, to read. They fail no mark: ${faults.length}`,
    ...faults.map(({ ref, question, basic, what, text }) => `  - ${ref} ${question}${basic ? " (basic)" : ""}, ${what}: ${text}`),
  ];
}

// The score as text: one line for each measure, and under it one line for each item that fails it.
export function savedScoreText({ spec, efforts, sameInputs, complete, failedSections, keyScore: score, firstKeyScore: first, correction, again, passMarks, plain, suggestions }: SavedScore): string {
  const section = (title: string, items: readonly string[]) => [title, ...items.map((item) => `  - ${item}`)];
  const ofMeasure = (name: string, { of, passed, failed, notJudged }: KeyMeasure, before: KeyMeasure) =>
    section(`${name}: ${passed} of ${of} (first replies: ${before.passed})`, [...failed.map(({ ref, built, why }) => `${ref} (${built}): ${why}`), ...notJudged.map(({ ref, why }) => `${ref}, not judged: ${why}`)]);
  const named = ({ name, text, copyOf }: { name: string; text: string; copyOf?: string }) => `${name}: ${text}${copyOf === undefined ? "" : ` (a second copy of ${copyOf})`}`;
  return [
    ...(spec === undefined ? [] : [`Specification: ${spec}`]),
    ...(efforts === undefined ? [] : [`Efforts of the run: ${Object.entries(efforts).flatMap(([kind, effort]) => (effort === undefined ? [] : [`${kind} ${effort}`])).join(", ")}`]),
    score.approved ? `Key: approved by ${score.approved.by} on ${score.approved.date}` : "Key: a draft that no expert approved",
    ...(sameInputs ? [] : ["The prompts or the inputs changed after this run."]),
    ...(complete ? [] : ["The run is not complete."]),
    ...(suggestions === undefined ? [] : [suggestionsProblem(suggestions) ?? []].flat()),
    ...(failedSections.length > 0 ? [`Failed sections: ${failedSections.join(", ")}`] : []),
    ...(again === undefined ? [] : section(`Sections that named a need that the plan missed: ${again.length}`, again)),
    ...section("Pass marks", passMarks.map(markText)),
    ...(plain === undefined ? [] : plainText(plain, subjectOf(spec).approval)),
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
