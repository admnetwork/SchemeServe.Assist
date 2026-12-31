import { foldWhiteSpace, type Destination, type Disposition, type Mapping } from "./facts";
import { upper } from "./rule-match";
import type { QuestionBehaviour, SetBehaviour } from "./set-behaviour";

// Long lists (slice 5 Task 9b). Nic decided on 2026-11-27, after the first real E3 run: a FileLookup or a
// choice list with more than MAX_LISTED_OPTIONS options goes into the curated context with no option list. The
// context marks it as a long list, and the prompt tells the model to give the value as the submission writes it.
// Code then matches the value against the full list, with no regard to case or white space. A match maps to that
// option. No match gives a misfit with no Clef call.
// Since slice 13 Task 49, the rows follow the data choice of the person. Only with "Use real data", such a value goes to the model
// with the full list (match-options.ts, src/jobs/submission/list-run.ts). Else the rows stay in the browser and the E3 runner. Code
// never filters a list.

// Clef takes at most 255 options in one call (src/worker/prompts/choose-option.ts). A list with more options cannot
// get a Clef proposal, and the context sends no option of it. The trade lookup of dev scheme 71616 has 2511 options,
// about 16,500 tokens of each map-submission call.
export const MAX_LISTED_OPTIONS = 255;

export function isLongList(options: readonly string[]): boolean {
  return options.length > MAX_LISTED_OPTIONS;
}

// The form of an option for a match: case and white space do not count. Core compares an option with no regard to
// case (RuleEvaluationService.cs:472-477). A match sends the option's own value, so the white space that Core gets
// is always the option's.
export function foldOption(value: string): string {
  return upper(foldWhiteSpace(value));
}

// The full options of a question, or undefined when it has no option list or its lookup was not read.
export function fullOptions(question: QuestionBehaviour, lookups: ReadonlyMap<string, readonly string[]>): readonly string[] | undefined {
  if (question.options.kind === "list") return question.options.values;
  if (question.options.kind === "lookup") return lookups.get(question.options.lookupId);
  return undefined;
}

// The full options of each long list of the set behaviour, by question name in upper case.
export function longListsOf(behaviour: SetBehaviour, lookups: ReadonlyMap<string, readonly string[]>): Map<string, string[]> {
  const lists = new Map<string, string[]>();
  for (const page of behaviour.pages) {
    for (const question of page.questions) {
      const options = fullOptions(question, lookups);
      if (options !== undefined && isLongList(options) && !lists.has(upper(question.name))) lists.set(upper(question.name), [...options]);
    }
  }
  return lists;
}

// The question name of a destination that takes one option, or null. A part of a composite question takes no option.
function choiceName(destination: Destination): string | null {
  if (destination.kind === "question") return destination.name;
  if (destination.kind === "cell" && destination.part === undefined) return `${destination.table}_${destination.column}`;
  return null;
}

// Fixed text for a long-list value that matches no option.
export const LONG_LIST_NO_MATCH = "The value matches no option of the long list. Choose the option.";

// Match each mapped value of a long list against its full list. A match maps to the option's own value. No match gives
// needs clarification with the destination, which checkMapping reads as a misfit. The E3 runner uses it on the model
// reply. checkMapping makes the same match for the review.
export function matchLongLists(mapping: Mapping, lists: ReadonlyMap<string, readonly string[]>): Mapping {
  if (lists.size === 0) return mapping;
  const dispositions = mapping.dispositions.map((disposition): Disposition => {
    if (disposition.state !== "mapped" || typeof disposition.value !== "string") return disposition;
    const name = choiceName(disposition.destination);
    const options = name === null ? undefined : lists.get(upper(name));
    if (options === undefined) return disposition;
    const value = foldOption(disposition.value);
    const match = options.find((option) => foldOption(option) === value);
    if (match !== undefined) return { ...disposition, value: match };
    return { factId: disposition.factId, state: "needs clarification", question: LONG_LIST_NO_MATCH, destination: disposition.destination };
  });
  return { facts: mapping.facts, dispositions };
}
