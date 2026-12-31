// The calls that suggest questions after the build of E4, and their score against MISSING_QUESTIONS (slice 11 Task 34).
// There is one call for each part of the specification, with the parts and the calls in flight of the product
// (src/domain/build/spec-suggest-parts.ts). The lines go in a file of their own, e4-suggest.jsonl, with a hash of their own.
// So e4.jsonl keeps its form, and an old folder can get the suggestions with these calls only.
//
// A suggestion is never in the build that the answer key scores, so it is never an invented question.

import { checkReplies, parseSuggestReply, suggestInput, type CheckedSuggestions, type DroppedSuggestion, type PartReply, type Suggestion, type SuggestInput, type SuggestionNote } from "../../src/domain/build/spec-suggest";
import { CALLS_IN_FLIGHT } from "../../src/domain/build/spec-schedule";
import { runParts, specParts, type SuggestPart } from "../../src/domain/build/spec-suggest-parts";
import type { QuestionSet } from "../../src/domain/question-set/types";
import type { ReasoningEffort } from "../../src/worker/model";
import { e4SuggestInputHash, e4SuggestWorkerHash } from "../prompt";
import { readLines, type E1Line } from "../runner";
import { MISSING_QUESTIONS, type Words } from "./answer-key";
import { correctionsOf, planOf, timeOf, waitOf, type E4Input, type TimedLine } from "./build";
import { hasWords, wordsOf } from "./score-key";
import { HIDDEN_NEEDS } from "./second/answer-key";
import { isSecond } from "./second/name";
import { suggestIdOf } from "./suggest-id";

export const suggestFileOf = (resultsFile: string): string => resultsFile.replace(/\.jsonl$/, "-suggest.jsonl");

// The cases are MISSING_QUESTIONS, or the hidden needs of the second specification.
// - found: each case that a suggestion asks for, with the first such suggestion.
// - inBuild: the cases that no suggestion has, because the build asks them already.
// - others: the suggestions for no case. A person judges them.
// A match needs only the words of the case, so a person must read each found question too.
export type SuggestScore = {
  found: { about: string; question: string; quote: string; more?: string[]; unused?: string[] }[];
  missed: string[];
  inBuild: string[];
  others: Suggestion[];
  dropped: DroppedSuggestion[];
  notes: SuggestionNote[];
};

export type SuggestLine = TimedLine;

export type SuggestPartReport = { id: string; sections: string[]; characters: number; state: "ok" | "failed" | "not-run"; error?: string };
export type SuggestCallReport = { id: string; durationMs: number; promptTokens: number | null; completionTokens: number | null; error?: string };

// - ok: each part has a reply that code can read.
// - incomplete: only some parts have one. The score has only what arrived.
// - failed: no part has one, or the saved lines are for another build.
// - not-run: the build is not complete, or the file has no line.
// durationMs is the time that the person waits, with CALLS_IN_FLIGHT calls at one time. callsMs is the sum of the calls.
export type E4Suggestions = {
  state: "ok" | "incomplete" | "failed" | "not-run";
  error?: string;
  durationMs: number;
  callsMs: number;
  promptTokens: number;
  completionTokens: number;
  // The parts in the order of the specification.
  parts: SuggestPartReport[];
  calls: SuggestCallReport[];
  score?: SuggestScore;
};

type SuggestCase = Words & { about: string };
const casesOf = ({ spec }: E4Input): readonly SuggestCase[] => (isSecond(spec) ? HIDDEN_NEEDS : MISSING_QUESTIONS);

export function scoreSuggestions({ suggestions, dropped, notes }: CheckedSuggestions, set: QuestionSet, wanted: readonly SuggestCase[] = MISSING_QUESTIONS): SuggestScore {
  const questions = set.questionPages.flatMap((page) => page.questions);
  const textOf = (table: string | null) => questions.find(({ formName }) => table !== null && formName === table)?.text ?? "";
  // The table says what the question is about, such as "Properties". The words of the rule do not count.
  const asks = suggestions.map((suggestion) => ({ suggestion, words: wordsOf(`${suggestion.text} ${textOf(suggestion.table)}`) }));
  const built = questions.flatMap((question) => [wordsOf(question.text), ...question.columns.map((column) => wordsOf(`${column.text ?? ""} ${question.text ?? ""}`))]);
  const cases = wanted.map((one) => ({ about: one.about, hits: asks.filter(({ words }) => hasWords(words, one)).map(({ suggestion }) => suggestion), isBuilt: built.some((words) => hasWords(words, one)) }));
  const used = new Set(cases.flatMap(({ hits }) => hits));
  return {
    found: cases.flatMap(({ about, hits: [first] }) => (first === undefined ? [] : [{ about, question: first.text, quote: first.quote, ...(first.more === undefined ? {} : { more: first.more.map(({ quote }) => quote) }), ...(first.unused === undefined ? {} : { unused: first.unused }) }])),
    missed: cases.filter(({ hits, isBuilt }) => hits.length === 0 && !isBuilt).map(({ about }) => about),
    inBuild: cases.filter(({ hits, isBuilt }) => hits.length === 0 && isBuilt).map(({ about }) => about),
    others: suggestions.filter((suggestion) => !used.has(suggestion)),
    dropped,
    notes,
  };
}

const NOT_RUN: E4Suggestions = { state: "not-run", durationMs: 0, callsMs: 0, promptTokens: 0, completionTokens: 0, parts: [], calls: [] };

const sum = (values: readonly (number | null | undefined)[]) => values.reduce<number>((total, value) => total + (value ?? 0), 0);

// The error of a line, or null for a reply that code can read.
function errorOf(line: E1Line): string | null {
  if (line.refusal !== undefined) return line.refusal;
  return line.error ?? (parseSuggestReply(line.value).ok ? null : "unreadable");
}

const goodLine = (lines: readonly E1Line[], part: SuggestPart) => lines.find((line) => line.caseId === suggestIdOf(part) && errorOf(line) === null);

function report(lines: readonly SuggestLine[], hash: string, set: QuestionSet, input: E4Input, stop?: string): E4Suggestions {
  if (lines.length === 0) return stop === undefined ? NOT_RUN : { ...NOT_RUN, state: "failed", error: stop };
  const calls = lines.map((line): SuggestCallReport => {
    const error = errorOf(line);
    return { id: line.caseId, durationMs: timeOf(line), promptTokens: line.promptTokens ?? null, completionTokens: line.completionTokens ?? null, ...(error === null ? {} : { error }) };
  });
  const cost = { durationMs: waitOf(lines), callsMs: sum(calls.map(({ durationMs }) => durationMs)), promptTokens: sum(calls.map(({ promptTokens }) => promptTokens)), completionTokens: sum(calls.map(({ completionTokens }) => completionTokens)), calls };
  if (lines.some(({ promptHash }) => promptHash !== hash)) return { state: "failed", error: "other-build", ...cost, parts: [] };
  const parts = specParts(input.sections);
  const replies = parts.flatMap((part): PartReply[] => {
    const parsed = parseSuggestReply(goodLine(lines, part)?.value);
    return parsed.ok ? [{ reply: parsed.reply, part }] : [];
  });
  const reports = parts.map((part): SuggestPartReport => {
    const last = lines.filter(({ caseId }) => caseId === suggestIdOf(part)).at(-1);
    const about = { id: part.id, sections: part.pieces.map(({ title }) => title), characters: part.end - part.start };
    if (goodLine(lines, part) !== undefined) return { ...about, state: "ok" };
    return last === undefined ? { ...about, state: "not-run" } : { ...about, state: "failed", error: errorOf(last)! };
  });
  const state = replies.length === parts.length ? "ok" : replies.length === 0 ? "failed" : "incomplete";
  const error = stop ?? reports.find((part) => part.error !== undefined)?.error;
  return { state, ...(state === "ok" || error === undefined ? {} : { error }), ...cost, parts: reports, ...(replies.length === 0 ? {} : { score: scoreSuggestions(checkReplies(replies, set, input.sections), set, casesOf(input)) }) };
}

// The effort that a run set for these calls, or undefined.
export const effortOf = (lines: readonly E1Line[]): ReasoningEffort | undefined => lines.find(({ effort }) => effort != null)?.effort ?? undefined;

// The finished build of the lines, and the hash of its calls.
async function finished(lines: readonly E1Line[], input: E4Input, effort: ReasoningEffort | undefined): Promise<{ set: QuestionSet; hash: string } | null> {
  const read = planOf(lines, input);
  if (!read.ok) return null;
  const { set } = correctionsOf(read.plan, lines, input).build;
  const inputs = specParts(input.sections).map((part) => suggestInput(set, input.sections, part, input.changes));
  return { set, hash: await e4SuggestInputHash({ sections: inputs.flatMap(({ sections }) => sections), pages: inputs[0]?.pages ?? [], shownWhen: inputs[0]?.shownWhen, changes: input.changes?.map(({ text }) => text) }, effort) };
}

// Makes one call, writes its line, and gives it. hash is for the line, and promptHash is the one that the eval Worker gives.
export type SuggestRun = (caseId: string, body: SuggestInput & { effort?: ReasoningEffort }, hash: string, promptHash: string, runAt: number) => Promise<SuggestLine>;

// The calls for a complete build. A failure never throws, so the report of the build stays as it is. A second run makes only
// the calls of the parts with no good reply.
export async function runSuggestions(isComplete: boolean, lines: readonly E1Line[], input: E4Input, saved: string | undefined, now: () => number, call: SuggestRun, effort?: ReasoningEffort): Promise<E4Suggestions> {
  const build = isComplete ? await finished(lines, input, effort) : null;
  if (build === null) return NOT_RUN;
  const { set, hash } = build;
  const all: SuggestLine[] = [];
  let stop: string | undefined;
  try {
    all.push(...readLines(saved ?? ""));
    if (all.some(({ promptHash }) => promptHash !== hash)) return report(all, hash, set, input);
    const promptHash = await e4SuggestWorkerHash();
    const runAt = now();
    await runParts(specParts(input.sections).filter((part) => goodLine(all, part) === undefined), async (part) => {
      try {
        const line = await call(suggestIdOf(part), { ...suggestInput(set, input.sections, part, input.changes), ...(effort === undefined ? {} : { effort }) }, hash, promptHash, runAt);
        all.push(line);
        return line.error !== undefined || line.refusal !== undefined ? "failed" : "next";
      } catch (error) {
        // The eval Worker does not answer, or it has another prompt. No other call can help.
        stop ??= error instanceof Error ? error.message : "The call failed.";
        return "stop";
      }
    });
  } catch (error) {
    stop = error instanceof Error ? error.message : "The calls failed.";
  }
  return report(all, hash, set, input, stop);
}

// The same report for the saved file, with no call.
export async function savedSuggestions(isComplete: boolean, lines: readonly E1Line[], input: E4Input, saved: string): Promise<E4Suggestions> {
  const own = readLines(saved);
  const build = isComplete ? await finished(lines, input, effortOf(own)) : null;
  return build === null ? NOT_RUN : report(own, build.hash, build.set, input);
}

// The sentence for a run with no full list of suggestions, or null.
export function suggestionsProblem({ state, error, parts }: Pick<E4Suggestions, "state" | "error" | "parts">): string | null {
  const why = error === undefined ? "" : ` (${error})`;
  if (state === "failed") return `The suggestions failed${why}. The time is not the time of a full run.`;
  if (state !== "incomplete") return null;
  return `The suggestions are incomplete${why}. ${parts.filter((part) => part.state === "ok").length} of ${parts.length} parts gave a reply, and the cases count only these. The time is not the time of a full run.`;
}

// The text of each rule of a suggestion, and the words of the model that name no rule.
const rulesText = (quotes: readonly string[], unused: readonly string[] = []) =>
  `From the specification: ${quotes.map((quote) => `"${quote}"`).join(" And: ")}${unused.length === 0 ? "" : ` Not used: ${unused.map((quote) => `"${quote}"`).join(", ")}.`}`;

const minutesOf = (ms: number) => Math.ceil(ms / 6000) / 10;

export function suggestionsText({ state, error, durationMs, callsMs, promptTokens, completionTokens, parts, calls, score }: E4Suggestions): string[] {
  const list = (title: string, items: readonly string[]) => [`${title}: ${items.length}`, ...items.map((item) => `  - ${item}`)];
  const problem = suggestionsProblem({ state, error, parts });
  if (state === "not-run") return ["Suggestions: no call."];
  return [
    ...(problem === null ? [] : [problem]),
    ...(score === undefined ? [] : [`Suggestions: found ${score.found.length} of ${score.found.length + score.missed.length + score.inBuild.length} cases. The build asks ${score.inBuild.length} of the other cases already.`]),
    `Time that the person waits, with ${CALLS_IN_FLIGHT} calls at one time: ${minutesOf(durationMs)} minutes. Sum of the calls: ${minutesOf(callsMs)} minutes, ${promptTokens} prompt tokens, ${completionTokens} completion tokens`,
    ...list("Calls", calls.map((call) => `${call.id}: ${minutesOf(call.durationMs)} minutes, ${call.completionTokens ?? "no"} completion tokens${call.error === undefined ? "" : `, failed (${call.error})`}`)),
    ...list("Parts with no reply", parts.filter((part) => part.state !== "ok").map((part) => part.sections.join(", "))),
    ...(score === undefined
      ? []
      : [
          ...list("Found cases", score.found.map(({ about, question, quote, more = [], unused }) => `${about}: "${question}" ${rulesText([quote, ...more], unused)}`)),
          ...list("Missed cases", score.missed),
          ...list("Cases that the build asks already", score.inBuild),
          ...list("Other suggestions, for a person to judge", score.others.map(({ text, quote, more = [], unused, reason, near }) => `"${text}" ${rulesText([quote, ...more.map((place) => place.quote)], unused)} The model says: ${reason}${near.length === 0 ? "" : ` It can be the same as ${near.map((other) => `"${other}"`).join(", ")}.`}`)),
          ...list("Suggestions that code dropped", score.dropped.map(({ text, why, same, quote }) => `"${text}": ${why}${same === undefined ? "" : `: "${same}"`}${quote === undefined ? "" : `. Not in the specification: "${quote}"`}`)),
          ...list("Notes about questions of the build", score.notes.map(({ text, note }) => `"${text}": ${note}`)),
        ]),
  ];
}
