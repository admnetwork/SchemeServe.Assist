import type { QuestionSet } from "../../question-set/types";
import { conflict, holes } from "./coverage";
import type { Cover, Match, RatingItem, RatingSpec } from "./items";
import { ratedQuestions, stepOf, type RatedQuestion } from "./questions";
import { numbersIn, PLAIN_NUMBER } from "./source-numbers";

// The checks of the rating items, slice 12 Part B Task 15. Spec: "The steps", steps 3 and 4. A fault stops the build, and
// it goes back to the reader. An open decision goes to the person. No answer gets a price of zero with no word about it.

export type FaultKind =
  | "same-id"
  | "unknown-cover"
  | "unknown-question"
  | "unknown-answer"
  | "zero-answer"
  | "bad-sum-insured"
  | "wrong-factor"
  | "wrong-cell"
  | "bad-number"
  | "not-in-source"
  | "overlap"
  | "no-cell";

// item: the id of the rating item, or the name of the cover.
export type ItemFault = { item: string; kind: FaultKind; message: string };
export type OpenDecision = { item: string; label: string; reason: string };
export type ItemCheck = { faults: ItemFault[]; decisions: OpenDecision[] };

type Questions = ReadonlyMap<string, RatedQuestion>;

function coverFaults(cover: Cover, questions: Questions): ItemFault[] {
  const fault = (kind: FaultKind, message: string): ItemFault[] => [{ item: cover.name, kind, message }];
  const sum = questions.get(cover.sumInsured);
  if (sum?.table === undefined || sum.controlType !== "Money") return fault("bad-sum-insured", `${cover.sumInsured} is not a money column of the properties.`);
  if (cover.selectedBy === undefined) return [];
  const { question, answer } = cover.selectedBy;
  const chosen = questions.get(question);
  if (chosen === undefined) return fault("unknown-question", `The question set has no question ${question}.`);
  return chosen.answers.includes(answer) ? [] : fault("unknown-answer", `${question} has no answer ${answer}.`);
}

// The faults of the numbers of one match. "over 50" gives 50.01, and "under 10,000" gives 9,999.99, so the number one
// step away can be the number of the text.
function rangeFaults(match: Extract<Match, { kind: "range" }>, step: number, source: ReadonlySet<number>): { kind: FaultKind; message: string }[] {
  const near = (value: number, other: number) => source.has(value) || source.has(Math.round(other * 10_000) / 10_000);
  return ([["from", -step], ["to", step]] as const).flatMap(([end, shift]): { kind: FaultKind; message: string }[] => {
    const text = match[end];
    if (text === undefined) return [];
    if (!PLAIN_NUMBER.test(text)) return [{ kind: "bad-number", message: `${text} is not a plain number.` }];
    const value = Number(text);
    return value === 0 || near(value, value + shift) ? [] : [{ kind: "not-in-source", message: `The source text does not give ${text}.` }];
  });
}

function cellFaults(item: RatingItem, asked: readonly RatedQuestion[]): { kind: FaultKind; message: string }[] {
  const source = numbersIn(item.source.text);
  return item.cells.flatMap((cell) => {
    if (cell.when.length !== item.factors.length || cell.when.some((match, index) => match.kind !== "any" && match.kind !== item.factors[index].kind)) {
      return [{ kind: "wrong-cell" as const, message: `The cell ${cell.label} does not have one match for each factor.` }];
    }
    const faults = cell.when.flatMap((match, index): { kind: FaultKind; message: string }[] => {
      if (match.kind === "any") return [];
      if (match.kind === "range") return rangeFaults(match, stepOf(asked[index]) ?? 1, source);
      return match.answers.filter((answer) => !asked[index].answers.includes(answer)).map((answer) => ({ kind: "unknown-answer", message: `${asked[index].name} has no answer ${answer}.` }));
    });
    if (cell.state !== "built") return faults;
    if (!PLAIN_NUMBER.test(cell.value)) return [...faults, { kind: "bad-number" as const, message: `${cell.value} is not a plain number.` }];
    return source.has(Number(cell.value)) ? faults : [...faults, { kind: "not-in-source" as const, message: `The source text does not give ${cell.value}.` }];
  });
}

function itemCheck(item: RatingItem, covers: ReadonlySet<string>, questions: Questions): ItemCheck {
  const stop = (...faults: { kind: FaultKind; message: string }[]): ItemCheck => ({ faults: faults.map((fault) => ({ item: item.id, ...fault })), decisions: [] });
  const named = [...(item.target.kind === "cover" ? [item.target.cover] : []), ...(item.covers ?? [])];
  const unknown = named.find((name) => !covers.has(name));
  if (unknown !== undefined) return stop({ kind: "unknown-cover", message: `No cover has the name ${unknown}.` });

  const asked: RatedQuestion[] = [];
  for (const { question, kind } of item.factors) {
    const found = questions.get(question);
    if (found === undefined) return stop({ kind: "unknown-question", message: `The question set has no question ${question}.` });
    if (kind === "range" ? stepOf(found) === undefined : found.answers.length === 0) return stop({ kind: "wrong-factor", message: `${question} does not have ${kind === "range" ? "a number" : "a list of answers"}.` });
    // RateTable.CheckConditionMatch: a condition with no range is stored with the range 0 to 0 (engine-facts.ts).
    if (found.answers.some((answer) => Number(answer) === 0)) return stop({ kind: "zero-answer", message: `${question} has the answer 0, and SchemeServe matches it to each condition.` });
    asked.push(found);
  }

  const faults = cellFaults(item, asked);
  if (faults.length > 0) return stop(...faults);
  const pair = conflict(item, asked);
  if (pair) return stop({ kind: "overlap", message: `${pair[0].label} and ${pair[1].label} match the same answers, but they give different results.` });

  const { missing, gaps } = holes(item, asked);
  return {
    faults: missing.map((text) => ({ item: item.id, kind: "no-cell", message: `No cell covers ${text}.` })),
    decisions: [
      ...item.cells.flatMap((cell) => (cell.state === "decision" ? [{ item: item.id, label: cell.label, reason: cell.reason }] : [])),
      ...gaps.map((text) => ({ item: item.id, label: item.label, reason: `No cell covers ${text}.` })),
    ],
  };
}

export function checkItems(spec: RatingSpec, set: QuestionSet): ItemCheck {
  const questions = ratedQuestions(set);
  const covers = new Set(spec.covers.map(({ name }) => name));
  const checks = spec.items.map((item) => itemCheck(item, covers, questions));
  const ids = spec.items.map(({ id }) => id);
  const same = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
  return {
    faults: [
      ...spec.covers.flatMap((cover) => coverFaults(cover, questions)),
      ...same.map((id): ItemFault => ({ item: id, kind: "same-id", message: `Two rating items have the id ${id}.` })),
      ...checks.flatMap(({ faults }) => faults),
    ],
    decisions: checks.flatMap(({ decisions }) => decisions),
  };
}
