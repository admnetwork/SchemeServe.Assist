import type { QuestionSet } from "../../question-set/types";
import type { Cell, Match, RatingItem } from "./items";
import { questionWords, ratedQuestions } from "./questions";

// A count above the last band of a loading, such as four claims when the specification gives one and two (slice 12 Part B Task 24). The
// specification gives no loading for it, and more rows are a higher risk. So the case refers by default, as an option that no row of the
// table names (no-rate.ts). The person can type a loading or take the rule out.

const isWithin = (match: Match, wide: Match) =>
  wide.kind === "any" || JSON.stringify(match) === JSON.stringify(wide) || (match.kind === "answers" && wide.kind === "answers" && match.answers.every((answer) => wide.answers.includes(answer)));

// One entry for each answer of the lists, because two answers can have different bands.
const single = (when: readonly Match[]): Match[][] =>
  when.reduce<Match[][]>((all, match) => all.flatMap((own) => (match.kind === "answers" ? match.answers.map((answer): Match[] => [...own, { kind: "answers", answers: [answer] }]) : [[...own, match]])), [[]]);

const nameOf = (when: readonly Match[]) => when.flatMap((match) => (match.kind === "answers" ? match.answers : match.kind === "range" ? [match.to === undefined ? `${match.from ?? 0} or more` : `${match.from ?? 0} to ${match.to}`] : [])).join(", ");

export function referHigherCounts(item: RatingItem, set: QuestionSet): RatingItem {
  const questions = ratedQuestions(set);
  const at = item.factors.findIndex(({ question }) => questions.get(question)?.rowsOf !== undefined);
  const counted = questions.get(item.factors[at]?.question ?? "")?.rowsOf;
  if (item.basis !== "loading" || counted === undefined) return item;
  const others = (when: readonly Match[]) => when.filter((_, index) => index !== at);
  const lines = new Map(item.cells.filter(({ when }) => when[at]?.kind === "range").flatMap(({ when }) => single(others(when))).map((when) => [JSON.stringify(when), when]));
  const open = [...lines.values()].flatMap((line) => {
    const bands = item.cells.filter(({ when }) => others(when).every((wide, index) => isWithin(line[index] ?? { kind: "any" }, wide))).map(({ when }) => when[at]);
    const ends = bands.map((band) => (band?.kind === "range" && band.to !== undefined ? Number(band.to) : Infinity));
    const last = Math.max(...ends);
    return Number.isFinite(last) ? [{ line, from: String(last + 1) }] : [];
  });
  const table = questionWords(set).textOf(counted);
  const added = open.map(({ line, from }): Cell => {
    const own = open.length > 1 ? nameOf(line) : "";
    return {
      label: `${own === "" ? "" : `${own}, `}${from} or more`,
      when: [...line.slice(0, at), { kind: "range", from }, ...line.slice(at)],
      state: "refer",
      noRate: `The specification gives no loading for ${from} or more rows of "${table}"${own === "" ? "" : ` with ${own}`}.`,
    };
  });
  return added.length === 0 ? item : { ...item, cells: [...item.cells, ...added] };
}
