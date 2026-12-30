import { findPersonal, type ModelItem, type PersonalKind } from "../../src/domain/privacy/find";
import type { EvalDocument, KeyValue } from "./documents";

// The score of one run of the personal data evaluation (slice 13 Task 42), by kind.
// found: each place of the value in the document is covered by the list. Another kind in the list does not matter, because
//   Assist replaces the text in each case.
// missed: a place of the value, or a part of it, stays. part says that the list covers some of it.
// wrong: a value of the list that touches no value of the key. Its kind is the kind in the list.

export type Count = { found: number; missed: number; wrong: number };
export type Counts = Partial<Record<PersonalKind, Count>>;
export type Score = { byKind: Counts; missed: (KeyValue & { part: boolean })[]; wrong: KeyValue[]; refused: number; notChecked: number };

const add = (counts: Counts, kind: PersonalKind, name: keyof Count, by = 1) => {
  counts[kind] = { found: 0, missed: 0, wrong: 0, ...counts[kind] };
  counts[kind][name] += by;
};

const WORD = /[\p{L}\d]/u;
function placesIn(text: string, value: string): { start: number; end: number }[] {
  const places: { start: number; end: number }[] = [];
  for (let start = text.indexOf(value); start !== -1; start = text.indexOf(value, start + 1)) {
    const end = start + value.length;
    if (!WORD.test(text[start - 1] ?? " ") && !WORD.test(text[end] ?? " ")) places.push({ start, end });
  }
  return places;
}

export function scoreDocument({ text, key }: EvalDocument, items: readonly ModelItem[], state: { refused: number; notChecked: number }): Score {
  const { values } = findPersonal(text, items);
  const listed = new Uint8Array(text.length);
  const inKey = new Uint8Array(text.length);
  for (const { places } of values) for (const { start, end } of places) listed.fill(1, start, end);
  const score: Score = { byKind: {}, missed: [], wrong: [], ...state };
  for (const { kind, value } of key) {
    const covered = placesIn(text, value).flatMap(({ start, end }) => {
      inKey.fill(1, start, end);
      // A space or a mark between two values that cover the text identifies nobody.
      return [...text.slice(start, end)].flatMap((char, index) => (WORD.test(char) ? [listed[start + index] === 1] : []));
    });
    if (covered.length > 0 && covered.every(Boolean)) add(score.byKind, kind, "found");
    else {
      add(score.byKind, kind, "missed");
      score.missed.push({ kind, value, part: covered.some(Boolean) });
    }
  }
  for (const { kind, text: value, places } of values) {
    if (places.some(({ start, end }) => inKey.subarray(start, end).includes(1))) continue;
    add(score.byKind, kind, "wrong");
    score.wrong.push({ kind, value });
  }
  return score;
}

export function totalOf(scores: readonly Score[]): Counts {
  const total: Counts = {};
  for (const { byKind } of scores) for (const [kind, count] of Object.entries(byKind)) for (const name of ["found", "missed", "wrong"] as const) add(total, kind as PersonalKind, name, count[name]);
  return total;
}
