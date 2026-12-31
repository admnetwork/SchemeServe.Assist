import type { QuestionSet } from "../../question-set/types";
import type { Cell, Match, RatingItem } from "./items";
import { questionWords, ratedQuestions, stepOf } from "./questions";
import { numbersIn } from "./source-numbers";

// The numbers above the last band of a loading, such as four claims when the specification gives one and two (slice 12 Part B Task 24). The
// direction of the bands says what a higher number is:
// - The loading rises with the number: a higher number is a higher risk, so the case refers by default.
// - The loading falls, or the discount grows: the case gets no loading, and the person sees it.
// - One band with a limit in the text, such as "less than three years": a higher number has no loading, and nobody needs to see it.
//   This is not so when the number counts claims, losses, accidents, or convictions: four claims are a higher risk than three.
// - One other band of a loading, such as "one claim", "1 to 3 claims", and "up to three claims": a higher number refers. The text gives no
//   loading for it, and it is a higher risk.
// The person can type a loading in each such cell. Only a loading has them: a rate with no band for a number has a check of its own.

type Range = Extract<Match, { kind: "range" }>;
type Band = { cell: Cell; from: number; to: number; size: number };

const isWithin = (match: Match, wide: Match) =>
  wide.kind === "any" || JSON.stringify(match) === JSON.stringify(wide) || (match.kind === "answers" && wide.kind === "answers" && match.answers.every((answer) => wide.answers.includes(answer))) ||
  (match.kind === "range" && wide.kind === "range" && Number(match.from ?? 0) >= Number(wide.from ?? 0) && Number(match.to ?? Infinity) <= Number(wide.to ?? Infinity));

// One entry for each answer of the lists, because two answers can have different bands.
const single = (when: readonly Match[]): Match[][] =>
  when.reduce<Match[][]>((all, match) => all.flatMap((own) => (match.kind === "answers" ? match.answers.map((answer): Match[] => [...own, { kind: "answers", answers: [answer] }]) : [[...own, match]])), [[]]);

const nameOf = (when: readonly Match[]) => when.flatMap((match) => (match.kind === "answers" ? match.answers : match.kind === "range" ? [match.to === undefined ? `${match.from ?? 0} or more` : `${match.from ?? 0} to ${match.to}`] : [])).join(", ");

const round = (value: number) => Math.round(value * 100) / 100;

// What a cell does to the premium. A referral is more than each loading. NaN: the person must decide the cell.
function sizeOf(cell: Cell): number {
  if (cell.state === "built") return cell.discount ? -Number(cell.value) : Number(cell.value);
  return cell.state === "refer" ? Infinity : cell.state === "not-built" ? 0 : NaN;
}

// Words that say directly before the number of a band that a higher number is another case: "less than three".
const LIMIT = /(?<!\b(?:no|not) )\b(?:(?:less|fewer|lower|younger) than|under|below)\b([^.;|\n]{0,12})/gi;
// For a discount, these words say the same: "up to 5 staff, 10% discount" gives no discount to a sixth.
const UP_TO = /\b(?:(?:no more|not more) than|up to|at most|(?:a )?maximum of)\b([^.;|\n]{0,12})/gi;
const hasLimit = (words: RegExp, { cell, to }: Band, { source }: RatingItem, step: number) =>
  [...[cell.source ?? source.text, ...(source.header ?? [])].join("\n").matchAll(words)].some(([, after = ""]) => { const [first] = numbersIn(after); return first !== undefined && [to, round(to + step), round(to + 1)].includes(first); });

// "Claims in the last five years" counts claims, and "Years since the last claim" counts years.
const PERIOD = /\b(?:last|past|previous)\s+(?:\w+\s+)?(?:years?|months?)\b/gi;
const countsLosses = (text: string) => /\b(?:claims?|loss(?:es)?|accidents?|convictions?)\b/i.test(text) && !/\b(?:years?|months?|days?|ages?|experience|how long)\b/i.test(text.replace(PERIOD, " "));

type Above = "refer" | "no-loading" | "nothing";
function aboveOf(bands: readonly Band[], item: RatingItem, step: number, isLosses: boolean): Above {
  const sizes = bands.map(({ size }) => size);
  const [first, last] = [bands[0], bands.at(-1)];
  if (first === undefined || last === undefined || sizes.every((size) => size === 0)) return "nothing";
  if (sizes.every((size) => size === first.size)) {
    // Nothing at all, such as "no claims", is the whole of what a discount for none is for.
    if (first.size < 0) return last.to === 0 || hasLimit(LIMIT, last, item, step) || hasLimit(UP_TO, last, item, step) ? "nothing" : "no-loading";
    return !isLosses && hasLimit(LIMIT, last, item, step) ? "nothing" : "refer";
  }
  return sizes.every((size, index) => index === 0 || size >= sizes[index - 1]!) ? "refer" : "no-loading";
}

function forFactor(item: RatingItem, at: number, set: QuestionSet): RatingItem {
  const factor = item.factors[at];
  const asked = ratedQuestions(set).get(factor?.question ?? "");
  const step = asked === undefined ? undefined : stepOf(asked);
  if (factor?.kind !== "range" || asked === undefined || step === undefined) return item;
  const isLosses = asked.controlType === "Number" && countsLosses(questionWords(set).textOf(asked.rowsOf ?? asked.name));
  const others = (when: readonly Match[]) => when.filter((_, index) => index !== at);
  const lines = new Map(item.cells.filter(({ when }) => when[at]?.kind === "range").flatMap(({ when }) => single(others(when))).map((when) => [JSON.stringify(when), when]));
  const open = [...lines.values()].flatMap((line) => {
    const cells = item.cells.filter(({ when }) => others(when).every((wide, index) => isWithin(line[index] ?? { kind: "any" }, wide)));
    const ranges = cells.flatMap((cell) => { const match = cell.when[at]; return match?.kind === "range" ? [{ cell, match }] : []; });
    // A cell for each number, or a last band with no end, leaves no number open.
    if (ranges.length < cells.length || ranges.some(({ match }) => match.to === undefined)) return [];
    const bands = ranges.map(({ cell, match }: { cell: Cell; match: Range }): Band => ({ cell, from: Number(match.from ?? 0), to: Number(match.to), size: sizeOf(cell) })).sort((a, b) => a.from - b.from);
    const from = round(Math.max(...bands.map(({ to }) => to)) + step);
    const above = asked.controlType === "Percentage" && from > 100 ? "nothing" : aboveOf(bands, item, step, isLosses);
    return above === "nothing" ? [] : [{ line, from: String(from), above }];
  });
  const { textOf } = questionWords(set);
  const added = open.map(({ line, from, above }): Cell => {
    const own = lines.size > 1 ? nameOf(line) : "";
    const noRate = `The specification gives no loading for ${from} or more ${asked.rowsOf === undefined ? `in "${textOf(asked.name)}"` : `rows of "${textOf(asked.rowsOf)}"`}${own === "" ? "" : ` with ${own}`}.`;
    const base = { label: `${own === "" ? "" : `${own}, `}${from} or more`, when: [...line.slice(0, at), { kind: "range" as const, from }, ...line.slice(at)], noRate };
    return above === "refer" ? { ...base, state: "refer" } : { ...base, state: "not-built", reason: noRate };
  });
  return added.length === 0 ? item : { ...item, cells: [...item.cells, ...added] };
}

export const referHigherNumbers = (item: RatingItem, set: QuestionSet): RatingItem => (item.basis !== "loading" ? item : item.factors.reduce((all, _, at) => forFactor(all, at, set), item));
