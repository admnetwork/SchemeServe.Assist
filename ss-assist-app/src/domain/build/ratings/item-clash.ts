import type { Cell, Match, RatingItem } from "./items";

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

const isRate = ({ basis }: RatingItem) => basis === "per-1000" || basis === "percent" || basis === "fixed";
const coverOf = ({ target }: RatingItem) => (target.kind === "cover" ? target.cover : undefined);

// same: only one of the two can stay. ask: two loadings that share one of their questions. Both can be right, so the person decides.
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
  return shared > 0 ? "ask" : undefined;
}
