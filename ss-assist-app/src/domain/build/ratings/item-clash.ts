import type { Cell, Match, RatingItem } from "./items";
import { numbersIn } from "./source-numbers";

// Two rating items that can change the same case, for slice 12 Part B. In a rating the last rate, minimum, or fee wins with no word, and
// two copies of a loading both count. So the checks refuse such a pair.

const inOrder = (a: string | undefined, b: string | undefined) => a === undefined || b === undefined || Number(a) <= Number(b);

function canBoth(a: Match, b: Match): boolean {
  if (a.kind === "any" || b.kind === "any") return true;
  if (a.kind === "answers" && b.kind === "answers") return a.answers.some((answer) => b.answers.includes(answer));
  return a.kind === "range" && b.kind === "range" && inOrder(a.from, b.to) && inOrder(b.from, a.to);
}

// Two questions have no link, so two cells match the same case when their matches of each shared question can.
const meet = (a: RatingItem, one: Cell, b: RatingItem, other: Cell) =>
  a.factors.every(({ question }, index) => {
    const at = b.factors.findIndex((factor) => factor.question === question);
    return at === -1 || canBoth(one.when[index], other.when[at]);
  });

// True when two cells of one item can match the same case.
export const cellsMeet = (one: Cell, other: Cell) => one.when.every((match, index) => canBoth(match, other.when[index]!));

// The lines of the specification that give the number of a cell.
const linesOf = (cell: Cell) => (cell.state === "built" ? (cell.source ?? "").split("\n").filter((line) => numbersIn(line).has(Number(cell.value))) : []);

const isRate = ({ basis }: RatingItem) => basis === "per-1000" || basis === "percent" || basis === "fixed";
const coverOf = ({ target }: RatingItem) => (target.kind === "cover" ? target.cover : undefined);

// same: only one of the two can stay. ask: two loadings that share one of their questions, or that come from one line of the text. "Two
// claims or a total above 10,000" is one loading, and as two items it counts two times. Both can be right, so the person decides.
export function clashOf(a: RatingItem, b: RatingItem): "same" | "ask" | undefined {
  if (isRate(a) && isRate(b) ? coverOf(a) === undefined || coverOf(a) !== coverOf(b) : a.basis !== b.basis) return undefined;
  const built = (item: RatingItem) => item.cells.filter(({ state, when }) => state === "built" && when.length === item.factors.length);
  if (!built(a).some((one) => built(b).some((other) => meet(a, one, b, other)))) return undefined;
  if (a.basis !== "loading") return "same";
  if (a.covers !== undefined && b.covers !== undefined && !a.covers.some((name) => b.covers?.includes(name))) return undefined;
  const names = (item: RatingItem) => new Set(item.factors.map(({ question }) => question));
  const [left, right] = [names(a), names(b)];
  const shared = [...left].filter((name) => right.has(name)).length;
  if (shared === left.size && shared === right.size) return "same";
  const isOneLine = built(a).some((one) => built(b).some((other) => meet(a, one, b, other) && linesOf(one).some((line) => linesOf(other).includes(line))));
  return shared > 0 || isOneLine ? "ask" : undefined;
}
