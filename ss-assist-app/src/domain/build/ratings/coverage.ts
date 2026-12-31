import type { Cell, Match, RatingItem } from "./items";
import { stepOf, type RatedQuestion } from "./questions";

// Which answers the cells of a rating item cover (slice 12 Task 15). Code tries each answer of a choice, and each number
// where a band can start or end. A cell cannot change its match between two of these numbers, so the check is complete.

const round = (value: number) => Math.round(value * 10_000) / 10_000;

export function matches(match: Match, answer: string | number): boolean {
  if (match.kind === "any") return true;
  if (match.kind === "answers") return match.answers.some((text) => text === answer);
  return typeof answer === "number" && answer >= Number(match.from ?? 0) && (match.to === undefined || answer <= Number(match.to));
}

type Axis = { values: (string | number)[]; range: boolean; min: number; max: number };

function axisOf(item: RatingItem, index: number, question: RatedQuestion): Axis {
  if (item.factors[index].kind === "answers") return { values: question.answers, range: false, min: 0, max: 0 };
  const step = stepOf(question) ?? 1;
  const bands = item.cells.flatMap(({ when }) => (when[index].kind === "range" ? [when[index]] : []));
  const points = new Set([0]);
  for (const { from, to } of bands) {
    if (from !== undefined) for (const point of [Number(from) - step, Number(from)]) points.add(round(point));
    if (to !== undefined) for (const point of [Number(to), Number(to) + step]) points.add(round(point));
  }
  return {
    values: [...points].filter((point) => point >= 0).sort((a, b) => a - b),
    range: true,
    min: bands.length === 0 ? 0 : Math.min(...bands.map(({ from }) => Number(from ?? 0))),
    max: bands.length === 0 ? Infinity : Math.max(...bands.map(({ to }) => (to === undefined ? Infinity : Number(to)))),
  };
}

const combinations = (axes: readonly Axis[]): (string | number)[][] => axes.reduce<(string | number)[][]>((all, { values }) => all.flatMap((one) => values.map((value) => [...one, value])), [[]]);

const covers = (cell: Cell, answers: readonly (string | number)[]) => cell.when.every((match, index) => matches(match, answers[index]));

// The first pair of cells that match the same answers and give different results. A refer cell has no row in the rating,
// so it can overlap. Two built cells with the same number can overlap: an "or" of the specification makes them.
export function conflict(item: RatingItem, questions: readonly RatedQuestion[]): [Cell, Cell] | undefined {
  // The rating uses one of the cells only (choice.ts).
  if (item.choice !== undefined) return undefined;
  const result = (cell: Cell) => (cell.state === "built" ? `${cell.discount === true ? "-" : ""}${Number(cell.value)}` : cell.state);
  for (const answers of combinations(questions.map((question, index) => axisOf(item, index, question)))) {
    const [first, ...others] = item.cells.filter((cell) => cell.state !== "refer" && covers(cell, answers));
    const other = others.find((cell) => result(cell) !== result(first));
    if (other) return [first, other];
  }
  return undefined;
}

export type Holes = {
  // The answers with no cell at all.
  missing: string[];
  // The number ranges with no cell, between two bands, or below or above them for a rate.
  gaps: string[];
};

export function holes(item: RatingItem, questions: readonly RatedQuestion[]): Holes {
  const axes = questions.map((question, index) => axisOf(item, index, question));
  const last = axes.map(({ range }) => range).lastIndexOf(true);
  const found: Holes = { missing: [], gaps: [] };
  const open = (answers: readonly (string | number)[]) => !item.cells.some((cell) => covers(cell, answers));
  if (last === -1) return { missing: combinations(axes).filter(open).map((answers) => answers.join(", ")), gaps: [] };

  const choices = combinations(axes.map((axis) => (axis.range ? { ...axis, values: [""] } : axis)));
  for (const choice of choices) {
    const numbers = combinations(axes.map((axis, index) => (axis.range ? axis : { ...axis, values: [choice[index]] })));
    if (numbers.every(open)) {
      found.missing.push(choice.filter((_, index) => !axes[index].range).join(", ") || "any answer");
      continue;
    }
    const lines = combinations(axes.map((axis, index) => (index === last ? { ...axis, values: [0] } : axis.range ? axis : { ...axis, values: [choice[index]] })));
    for (const line of lines) found.gaps.push(...gapOf(item, axes, last, line, open));
  }
  return found;
}

// The gap of one line of numbers, as text. A loading has no gap outside its bands: the premium then does not change.
function gapOf(item: RatingItem, axes: readonly Axis[], last: number, line: readonly (string | number)[], open: (answers: (string | number)[]) => boolean): string[] {
  const axis = axes[last];
  const inside = (value: string | number, { range, min, max }: Axis) => !range || (Number(value) >= min && Number(value) <= max);
  if (item.basis === "loading" && !line.every((value, index) => index === last || inside(value, axes[index]))) return [];
  const runs: number[][] = [];
  let before = false;
  for (const value of axis.values as number[]) {
    const isOpen = open(line.map((other, index) => (index === last ? value : other)));
    if (isOpen && before) runs[runs.length - 1].push(value);
    else if (isOpen) runs.push([value]);
    before = isOpen;
  }
  const texts = runs.flatMap((run) => {
    const start = run[0];
    const end = run[run.length - 1];
    if (end < axis.min) return item.basis === "loading" ? [] : [`less than ${axis.min}`];
    if (start > axis.max) return item.basis === "loading" ? [] : [`more than ${axis.max}`];
    return [start === end ? String(start) : `${start} to ${end}`];
  });
  if (texts.length === 0) return [];
  return [[...line.filter((_, index) => index !== last).map(String), texts.join(" and ")].join(", ")];
}
