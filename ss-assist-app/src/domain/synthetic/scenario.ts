import type { EnvironmentName } from "../environments";
import type { QuoteType } from "../ingest/set-behaviour";

// The scenario of a synthetic submission: what the person asks for, and all that code needs to give the same answers
// again. Spec: docs/specs/doing/slice-13-chat-and-generation.md, "Synthetic submissions".
// It is plain JSON data, because the QA scenario file (Task 41) holds it.

export type ScenarioOutcome = { kind: "clean" } | { kind: "refer" } | { kind: "decline" } | { kind: "rule"; ruleId: number };

export type Scenario = {
  // The name and the purpose, such as "Refer: claims above the limit".
  name: string;
  purpose: string;
  schemeId: number;
  environment: EnvironmentName;
  // The version of the question set, or null when the set gives no id.
  questionSetId: number | null;
  quoteType: QuoteType;
  outcome: ScenarioOutcome;
  // The person's own words, such as "a listed building with a past claim". Code does not read them.
  instructions: string;
  // The same seed, date, and question set give the same answers.
  seed: string;
  // The date of the scenario as yyyy-MM-dd. Each made-up date counts from it.
  today: string;
  // The answers that the caller chose, by answer name. An empty text means no answer.
  fixed?: Record<string, string>;
  // The count of rows of a table or a multi-page, by its form name. The seed gives the other counts.
  rows?: Record<string, number>;
};

// A source of numbers from 0 up to 1, not including 1. The same seed gives the same numbers in the same order.
export type Random = () => number;

// FNV-1a makes a 32-bit number from the seed, and mulberry32 makes the numbers from it. Neither is safe for a secret.
export function seededRandom(seed: string): Random {
  let state = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) state = Math.imul(state ^ seed.charCodeAt(index), 0x01000193);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

// A whole number from min to max, both included.
export function between(random: Random, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

export function pick<T>(random: Random, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)]!;
}

// A copy of the items in a random order (Fisher and Yates).
export function shuffled<T>(random: Random, items: readonly T[]): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = between(random, 0, index);
    [result[index], result[other]] = [result[other]!, result[index]!];
  }
  return result;
}
