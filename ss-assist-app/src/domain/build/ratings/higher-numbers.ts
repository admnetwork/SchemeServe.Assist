import type { QuestionSet } from "../../question-set/types";
import type { Cell, Match, RatingItem } from "./items";
import { sentencesOf } from "./left-over";
import { questionWords, ratedQuestions, stepOf } from "./questions";
import { numbersIn } from "./source-numbers";

// The numbers above the last band of a loading, such as four claims when the specification gives one and two (slice 12 Part B Task 24). The
// direction of the bands says what a higher number is:
// - The loading rises with the number: a higher number is a higher risk, so the case refers by default.
// - The loading falls, or the discount grows: the case gets no loading, and the person sees it.
//   This is not so when the last band is one number that stands for itself, such as "ten years: 10% off": eleven
//   years can have the discount too. So the case refers.
// - One band from the lowest number to a limit in the text, such as "less than three years" or "before 1950": a higher number has no loading, and nobody needs to see it.
//   This is not so when the number counts claims, losses, accidents, or convictions, or is their amount: four claims are a higher risk than three.
// - One other band, such as "one claim", "from 1950 to 1960", and "up to £5,000": the band stops, and the text says nothing about a higher
//   number. It can be a higher risk, so the case refers.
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
const LIMIT = /(?<!\b(?:no|not) )\b(?:(?:less|fewer|lower|younger) than|under|below|before)\b([^.;|\n]{0,12})/gi;
// For a discount, these words say the same: "up to 5 staff, 10% discount" gives no discount to a sixth.
const UP_TO = /\b(?:(?:no more|not more) than|up to|at most|(?:a )?maximum of)\b([^.;|\n]{0,12})/gi;
const hasLimit = (words: RegExp, { cell, to }: Band, { source }: RatingItem, step: number) =>
  [...[cell.source ?? source.text, ...(source.header ?? [])].join("\n").matchAll(words)].some(([, after = ""]) => { const [first] = numbersIn(after); return first !== undefined && [to, round(to + step), round(to + 1)].includes(first); });

// "Claims in the last five years" counts claims, and "Years since the last claim" counts years.
const PERIOD = /\b(?:last|past|previous)\s+(?:\w+\s+)?(?:years?|months?)\b/gi;
const EACH_YEAR = /\b(?:per|a|each|every|any|this|next)\s+(?:year|month|day)\b/gi;
// True for a number question with whole numbers in each band. An amount and a percentage have a type of their own. The text of the question does
// not decide it: "how many horses at any time of year" counts horses. A year and an age come with it, and their bands then stop too, which refers.
const isWhole = (end: string | undefined) => end === undefined || Number.isInteger(Number(end));
const countsThings = (controlType: string, { cells }: RatingItem, at: number) => controlType === "Number" && cells.every(({ when }) => { const match = when[at]; return match?.kind !== "range" || (isWhole(match.from) && isWhole(match.to)); });
// The question counts what it names first: "years since the last claim" counts years, and "claims in each year" counts claims.
const LOSS = /\b(?:claims?|loss(?:es)?|accidents?|convictions?)\b/i;
const SPAN = /\b(?:years?|months?|days?|ages?|experience|how long)\b/i;
function countsLosses(text: string): boolean {
  const plain = text.replace(PERIOD, " ").replace(EACH_YEAR, " ");
  const [loss, span] = [plain.search(LOSS), plain.search(SPAN)];
  return loss !== -1 && (span === -1 || loss < span);
}

// "Two claims, add 15%" says nothing about three claims, and the model can give this band no end. Without a word for an open end, the band has the
// count of the text only.
const OPEN_END = /\b(?:more|over|above|least|plus|minimum|exceed\w*|from|onwards?|upwards?|greater|higher|up|any|every|other|all|since|after|later|older|newer|beyond)\b|\+/i;
function closed(item: RatingItem, at: number): RatingItem {
  const ends = (cell: Cell): Cell => {
    const [match, text] = [cell.when[at], cell.source ?? item.source.text];
    if (match?.kind !== "range" || match.from === undefined || match.to !== undefined) return cell;
    const own = sentencesOf(text).filter((sentence) => numbersIn(sentence).has(Number(match.from)));
    if (own.length === 0 || own.some((sentence) => OPEN_END.test(sentence))) return cell;
    return { ...cell, when: cell.when.map((one, index) => (index === at ? { ...match, to: match.from } : one)) };
  };
  return { ...item, cells: item.cells.map(ends) };
}

type Above = "refer" | "no-loading" | "nothing";
function aboveOf(bands: readonly Band[], item: RatingItem, step: number, isLosses: boolean): Above {
  const sizes = bands.map(({ size }) => size);
  const noLoading = (last: Band): Above => (last.size !== 0 && last.from === last.to ? "refer" : "no-loading");
  const [first, last] = [bands[0], bands.at(-1)];
  if (first === undefined || last === undefined || sizes.every((size) => size === 0)) return "nothing";
  if (sizes.every((size) => size === first.size)) {
    // Nothing at all, such as "no claims", is the whole of what a discount for none is for.
    if (first.size < 0) return last.to === 0 || hasLimit(LIMIT, last, item, step) || hasLimit(UP_TO, last, item, step) ? "nothing" : noLoading(last);
    if (!isLosses && first.from === 0 && hasLimit(LIMIT, last, item, step)) return "nothing";
    return "refer";
  }
  return sizes.every((size, index) => index === 0 || size >= sizes[index - 1]!) ? "refer" : noLoading(last);
}

function forFactor(given: RatingItem, at: number, set: QuestionSet): RatingItem {
  const factor = given.factors[at];
  const asked = ratedQuestions(set).get(factor?.question ?? "");
  const step = asked === undefined ? undefined : stepOf(asked);
  if (factor?.kind !== "range" || asked === undefined || step === undefined) return given;
  const text = questionWords(set).textOf(asked.rowsOf ?? asked.name);
  const isLosses = ["Number", "Money"].includes(asked.controlType) && countsLosses(text);
  const isCount = asked.rowsOf !== undefined || countsThings(asked.controlType, given, at);
  const item = isCount ? closed(given, at) : given;
  const others = (when: readonly Match[]) => when.filter((_, index) => index !== at);
  const lines = new Map(item.cells.filter(({ when }) => when[at]?.kind === "range").flatMap(({ when }) => single(others(when))).map((when) => [JSON.stringify(when), when]));
  const open = [...lines.values()].flatMap((line) => {
    const cells = item.cells.filter(({ when }) => others(when).every((wide, index) => isWithin(line[index] ?? { kind: "any" }, wide)));
    const ranges = cells.flatMap((cell) => { const match = cell.when[at]; return match?.kind === "range" ? [{ cell, match }] : []; });
    // A cell for each number, or a last band with no end, leaves no number open.
    if (ranges.length < cells.length || ranges.some(({ match }) => match.to === undefined)) return [];
    const bands = ranges.map(({ cell, match }: { cell: Cell; match: Range }): Band => ({ cell, from: Number(match.from ?? 0), to: Number(match.to), size: sizeOf(cell) })).sort((a, b) => a.from - b.from);
    const end = Math.max(...bands.map(({ to }) => to));
    const from = round(end + step);
    const above = asked.controlType === "Percentage" && from > 100 ? "nothing" : aboveOf(bands, item, step, isLosses);
    return above === "nothing" ? [] : [{ line, end: String(end), from: String(from), above }];
  });
  const { textOf } = questionWords(set);
  const added = open.map(({ line, end, from, above }): Cell => {
    const own = lines.size > 1 ? nameOf(line) : "";
    const noRate = `The specification gives no loading for ${from} or more ${asked.rowsOf === undefined ? `in "${textOf(asked.name)}"` : `rows of "${textOf(asked.rowsOf)}"`}${own === "" ? "" : ` with ${own}`}.`;
    const base = { label: `${own === "" ? "" : `${own}, `}${from} or more`, when: [...line.slice(0, at), { kind: "range" as const, from }, ...line.slice(at)], noRate, above: end };
    return above === "refer" ? { ...base, state: "refer" } : { ...base, state: "not-built", reason: noRate };
  });
  return added.length === 0 ? item : { ...item, cells: [...item.cells, ...added] };
}

export const referHigherNumbers = (item: RatingItem, set: QuestionSet): RatingItem => (item.basis !== "loading" ? item : item.factors.reduce((all, _, at) => forFactor(all, at, set), item));
