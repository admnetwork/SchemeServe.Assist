// The call that suggests questions after the build of E4, and its score against SUPPORTED_QUESTIONS (slice 11 Task 34).
// The line of the call goes in a file of its own, e4-suggest.jsonl, with a hash of its own. So e4.jsonl keeps its form, and
// an old folder can get the suggestions with one call.
//
// A suggestion is never in the build that the answer key scores, so it is never an invented question.

import { checkSuggestions, parseSuggestReply, suggestInput, type CheckedSuggestions, type DroppedSuggestion, type Suggestion, type SuggestInput, type SuggestionNote } from "../../src/domain/build/spec-suggest";
import type { QuestionSet } from "../../src/domain/question-set/types";
import { e4SuggestInputHash, e4SuggestPromptHash } from "../prompt";
import { readLines, type E1Line } from "../runner";
import { SUPPORTED_QUESTIONS } from "./answer-key";
import { correctionsOf, planOf, timeOf, type E4Input } from "./build";
import { hasWords, wordsOf } from "./score-key";

export const E4_SUGGEST_ID = "suggest";
export const suggestFileOf = (resultsFile: string): string => resultsFile.replace(/\.jsonl$/, "-suggest.jsonl");

// - found: each case of SUPPORTED_QUESTIONS that a suggestion asks for, with the first such suggestion.
// - inBuild: the cases that no suggestion has, because the build asks them already.
// - others: the suggestions for no case. A person judges them.
// A match needs only the words of the case, so a person must read each found question too.
export type SuggestScore = {
  found: { about: string; question: string; quote: string }[];
  missed: string[];
  inBuild: string[];
  others: Suggestion[];
  dropped: DroppedSuggestion[];
  notes: SuggestionNote[];
};

// - ok: the call gave a reply that code can read.
// - failed: it did not, or the saved reply is for another build.
// - not-run: the build is not complete, or the file has no line.
export type E4Suggestions = { state: "ok" | "failed" | "not-run"; error?: string; durationMs: number; promptTokens: number; completionTokens: number; score?: SuggestScore };

export function scoreSuggestions({ suggestions, dropped, notes }: CheckedSuggestions, set: QuestionSet): SuggestScore {
  const questions = set.questionPages.flatMap((page) => page.questions);
  const textOf = (table: string | null) => questions.find(({ formName }) => table !== null && formName === table)?.text ?? "";
  // The table says what the question is about, such as "Properties". The words of the rule do not count.
  const asks = suggestions.map((suggestion) => ({ suggestion, words: wordsOf(`${suggestion.text} ${textOf(suggestion.table)}`) }));
  const built = questions.flatMap((question) => [wordsOf(question.text), ...question.columns.map((column) => wordsOf(`${column.text ?? ""} ${question.text ?? ""}`))]);
  const cases = SUPPORTED_QUESTIONS.map((one) => ({ about: one.about, hits: asks.filter(({ words }) => hasWords(words, one)).map(({ suggestion }) => suggestion), isBuilt: built.some((words) => hasWords(words, one)) }));
  const used = new Set(cases.flatMap(({ hits }) => hits));
  return {
    found: cases.flatMap(({ about, hits: [first] }) => (first === undefined ? [] : [{ about, question: first.text, quote: first.quote }])),
    missed: cases.filter(({ hits, isBuilt }) => hits.length === 0 && !isBuilt).map(({ about }) => about),
    inBuild: cases.filter(({ hits, isBuilt }) => hits.length === 0 && isBuilt).map(({ about }) => about),
    others: suggestions.filter((suggestion) => !used.has(suggestion)),
    dropped,
    notes,
  };
}

const NOT_RUN: E4Suggestions = { state: "not-run", durationMs: 0, promptTokens: 0, completionTokens: 0 };

function report(lines: readonly E1Line[], hash: string, set: QuestionSet, input: E4Input): E4Suggestions {
  const line = lines.at(-1);
  if (line === undefined) return NOT_RUN;
  // A call that a later one replaced counts too, as for the build.
  const sum = (read: (line: E1Line) => number | undefined) => lines.reduce((total, one) => total + (read(one) ?? 0), 0);
  const cost = { durationMs: sum(timeOf), promptTokens: sum(({ promptTokens }) => promptTokens), completionTokens: sum(({ completionTokens }) => completionTokens) };
  const failed = (error: string): E4Suggestions => ({ state: "failed", error, ...cost });
  if (line.promptHash !== hash) return failed("other-build");
  if (line.refusal !== undefined) return failed(line.refusal);
  if (line.error !== undefined) return failed(line.error);
  const parsed = parseSuggestReply(line.value);
  return parsed.ok ? { state: "ok", ...cost, score: scoreSuggestions(checkSuggestions(parsed.reply, set, input.sections), set) } : failed("unreadable");
}

// The finished build of the lines, and the input of the call.
async function finished(lines: readonly E1Line[], input: E4Input): Promise<{ set: QuestionSet; body: SuggestInput; hash: string } | null> {
  const read = planOf(lines, input);
  if (!read.ok) return null;
  const { set } = correctionsOf(read.plan, lines, input).build;
  const body = suggestInput(set, input.sections);
  return { set, body, hash: await e4SuggestInputHash(body) };
}

// Makes the call. hash is for the line, and promptHash is the one that the eval Worker gives.
export type SuggestRun = (body: SuggestInput, hash: string, promptHash: string, existing: readonly E1Line[]) => Promise<E1Line[]>;

// The call for a complete build. A failure never throws, so the report of the build stays as it is. A second run makes a call
// that failed again.
export async function runSuggestions(isComplete: boolean, lines: readonly E1Line[], input: E4Input, saved: string | undefined, call: SuggestRun): Promise<E4Suggestions> {
  const build = isComplete ? await finished(lines, input) : null;
  if (build === null) return NOT_RUN;
  try {
    return report(await call(build.body, build.hash, await e4SuggestPromptHash(), readLines(saved ?? "")), build.hash, build.set, input);
  } catch (error) {
    return { ...NOT_RUN, state: "failed", error: error instanceof Error ? error.message : "The call failed." };
  }
}

// The same report for the saved file, with no call.
export async function savedSuggestions(isComplete: boolean, lines: readonly E1Line[], input: E4Input, saved: string): Promise<E4Suggestions> {
  const build = isComplete ? await finished(lines, input) : null;
  return build === null ? NOT_RUN : report(readLines(saved), build.hash, build.set, input);
}

export function suggestionsText({ state, error, durationMs, promptTokens, completionTokens, score }: E4Suggestions): string[] {
  const list = (title: string, items: readonly string[]) => [`${title}: ${items.length}`, ...items.map((item) => `  - ${item}`)];
  const cost = `${Math.ceil(durationMs / 6000) / 10} minutes, ${promptTokens} prompt tokens, ${completionTokens} completion tokens`;
  if (score === undefined) return [state === "failed" ? `Suggestions: the call failed (${error ?? "no reason"}). ${cost}` : "Suggestions: no call."];
  return [
    `Suggestions: found ${score.found.length} of ${SUPPORTED_QUESTIONS.length} cases. ${cost}`,
    ...list("Found cases", score.found.map(({ about, question, quote }) => `${about}: "${question}" The rule: "${quote}"`)),
    ...list("Missed cases", score.missed),
    ...list("Cases that the build asks already", score.inBuild),
    ...list("Other suggestions, for a person to judge", score.others.map(({ text, quote, reason }) => `"${text}" The rule: "${quote}" The model says: ${reason}`)),
    ...list("Suggestions that code dropped", score.dropped.map(({ text, why, same, quote }) => `"${text}": ${why}${same === undefined ? "" : `: "${same}"`}${quote === undefined ? "" : `. Not in the specification: "${quote}"`}`)),
    ...list("Notes about questions of the build", score.notes.map(({ text, note }) => `"${text}": ${note}`)),
  ];
}
