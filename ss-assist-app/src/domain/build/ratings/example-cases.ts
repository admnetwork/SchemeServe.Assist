import type { QuestionSet } from "../../question-set/types";
import type { PriceCase } from "./case";
import { inUse } from "./choice";
import { matches } from "./coverage";
import type { Cell, Match, RatingItem, RatingSpec } from "./items";
import { itemsFor, type QuoteType } from "./quote-types";
import { ratedQuestions, type RatedQuestion } from "./questions";

// The made-up cases of the example prices in the editor, slice 12 Part B Task 20. Code makes them from the items and the
// question set, so each scheme has them. Each case has one property. No value comes from a client.

export type ExampleCase = { id: string; label: string; priced: PriceCase };

// The case of the row that the person is in. It changes with each move, so nothing that blocks can depend on it.
export const ROW_CASE = "row";

// The sums insured are round numbers. The first cover has the large one. SMALL_SUM gives a premium below a policy minimum.
export const FIRST_SUM = "400000";
export const OTHER_SUM = "50000";
const SMALL_SUM = "1000";
// How many things an example has, for an amount for each one.
const COUNT = "3";

type Answers = Record<string, string>;

const answerOf = (question: string, kind: "answers" | "range", answers: Answers) => (kind === "range" ? Number(answers[question] ?? "0") : (answers[question] ?? ""));
const cellsFor = (item: RatingItem, answers: Answers): Cell[] => item.cells.filter((cell) => cell.when.every((match, index) => matches(match, answerOf(item.factors[index].question, item.factors[index].kind, answers))));

// The lower number is the better case. A rate must have a number. plain: a loading is a cost. loaded: a loading is a gain. both: a
// loading and a discount are a gain, so the example uses the switches of the two.
type Wants = "plain" | "loaded" | "both";
function costOf(spec: RatingSpec, answers: Answers, wants: Wants): number {
  return spec.items.reduce((cost, item) => {
    if (item.factors.length === 0) return cost;
    const found = cellsFor(item, answers);
    if (item.basis !== "loading") return cost + (found.some(({ state }) => state === "built") ? 0 : 100) + (found.some(({ state }) => state === "refer") ? 50 : 0);
    const loading = found.find(({ state }) => state === "built");
    const refers = found.some((cell) => cell.state === "refer" || (cell.state === "built" && cell.alsoRefers));
    return cost + (refers ? (wants === "plain" ? 10 : 20) : 0) + (loading?.state !== "built" || (loading.discount && wants !== "both") ? 0 : wants === "plain" ? 1 : -30);
  }, 0);
}

// The answers to try for each question of a factor: each option, or 0 and each end of a band.
function choicesOf(spec: RatingSpec, questions: ReadonlyMap<string, RatedQuestion>): Map<string, string[]> {
  const found = new Map<string, Set<string>>();
  for (const item of spec.items) {
    item.factors.forEach(({ question, kind }, index) => {
      const choices = found.get(question) ?? new Set(kind === "range" ? ["0"] : (questions.get(question)?.answers ?? []));
      found.set(question, choices);
      if (kind === "range") for (const { when } of item.cells) for (const end of ends(when[index])) choices.add(end);
    });
  }
  return new Map([...found].map(([question, choices]) => [question, [...choices]]));
}

const ends = (match: Match | undefined): string[] => (match?.kind === "range" ? [match.from, match.to].flatMap((end) => (end === undefined || !Number.isFinite(Number(end)) ? [] : [end])) : []);

// The covers of the examples, the ones with a sum insured first. A fixed price that only refers has no amount to show, so it is not one.
export function exampleCovers({ covers, items }: RatingSpec): string[] {
  const { items: used } = inUse({ covers, items });
  const hasPrice = (name: string) => used.some(({ target, appliesTo, cells }) => appliesTo === undefined && target.kind === "cover" && target.cover === name && cells.some(({ state }) => state === "built"));
  return [...covers.filter(({ sumInsured }) => sumInsured !== undefined), ...covers.filter(({ name, sumInsured }) => sumInsured === undefined && hasPrice(name))].map(({ name }) => name);
}

type Wish = { wants: Wants; covers: readonly string[]; fixed?: Answers; sum?: string };

function makeCase(spec: RatingSpec, set: QuestionSet, { wants, covers, fixed = {}, sum }: Wish): PriceCase {
  const questions = ratedQuestions(set);
  const answers: Answers = {};
  const used = new Set<string>();
  const withSum = spec.covers.filter(({ sumInsured }) => sumInsured !== undefined);
  [...withSum, ...spec.covers.filter((cover) => !withSum.includes(cover))].forEach(({ name, sumInsured, selectedBy }, index) => {
    const isOn = covers.includes(name);
    if (selectedBy) answers[selectedBy.question] = isOn ? selectedBy.answer : (questions.get(selectedBy.question)?.answers.find((answer) => answer !== selectedBy.answer) ?? "");
    if (sumInsured === undefined) return;
    const isUsed = isOn || selectedBy === undefined;
    // Two covers can have one sum. A cover that the case does not have must not clear the sum of the other one.
    if (isUsed) used.add(sumInsured);
    if (isUsed || !used.has(sumInsured)) answers[sumInsured] = isUsed ? (sum ?? (index === 0 ? FIRST_SUM : OTHER_SUM)) : "";
  });
  for (const { each } of spec.items) if (each !== undefined) answers[each] = COUNT;
  Object.assign(answers, fixed);
  const free = [...choicesOf(spec, questions)].filter(([question]) => !Object.hasOwn(answers, question));
  for (const [question, [first = ""]] of free) answers[question] = first;
  // Each question takes its best answer. The second and third round find an answer that needs another question first.
  for (let round = 0; round < 3; round += 1) {
    for (const [question, choices] of free) {
      const costs = choices.map((choice) => costOf(spec, { ...answers, [question]: choice }, wants));
      const now = costOf(spec, answers, wants);
      const best = costs.indexOf(Math.min(...costs));
      if (best !== -1 && costs[best] < now) answers[question] = choices[best];
    }
  }
  const isColumn = (name: string) => questions.get(name)?.table !== undefined;
  const pick = (wanted: boolean) => Object.fromEntries(Object.entries(answers).filter(([name]) => isColumn(name) === wanted));
  return { answers: pick(false), properties: [pick(true)] };
}

export function exampleCases(all: RatingSpec, set: QuestionSet): ExampleCase[] {
  const spec = itemsFor(all, "new-business");
  const names = exampleCovers(spec);
  if (names.length === 0) return [];
  const loaded = makeCase(spec, set, { wants: "loaded", covers: names });
  const both = makeCase(spec, set, { wants: "both", covers: names });
  const loadings = spec.items.filter(({ basis }) => basis === "loading");
  const hasDiscount = loadings.some(({ cells }) => cells.some((cell) => cell.state === "built" && cell.discount));
  return [
    { id: "one-cover", label: `One property, ${names[0]} only`, priced: makeCase(spec, set, { wants: "plain", covers: names.slice(0, 1) }) },
    ...(names.length > 1 ? [{ id: "each-cover", label: "One property, each cover", priced: makeCase(spec, set, { wants: "plain", covers: names }) }] : []),
    ...(loadings.length > 0 ? [{ id: "loadings", label: "One property, each cover, with loadings", priced: loaded }] : []),
    ...(hasDiscount && JSON.stringify(both) !== JSON.stringify(loaded) ? [{ id: "loadings-discount", label: "One property, each cover, with loadings and a discount", priced: both }] : []),
  ];
}

// A case that uses one row, so that the person sees what a change of the row does. Undefined: the items have no such row.
// end: the end of each band that the case has.
// type: the rating that the case is for. A case of "all" has an answer for each question of the three ratings. An item of an adjustment or a renewal is not in the price of a new policy, and the prices of its type
// show it (other-prices.ts).
export function caseForCell(all: RatingSpec, set: QuestionSet, itemId: string, cell: number, type: QuoteType | "all" = "new-business", end: "from" | "to" = "from"): PriceCase | undefined {
  const spec = type === "all" ? all : itemsFor(all, type);
  const item = spec.items.find(({ id }) => id === itemId);
  const found = item?.cells[cell];
  if (item === undefined || found === undefined) return undefined;
  const fixed = Object.fromEntries(
    found.when.flatMap((match, index): [string, string][] => {
      if (match.kind === "any") return [];
      return [[item.factors[index].question, match.kind === "answers" ? (match.answers[0] ?? "") : (match[end] ?? match.from ?? match.to ?? "0")]];
    }),
  );
  const covers = [...exampleCovers(spec), ...(item.target.kind === "cover" ? [item.target.cover] : [])];
  return makeCase(spec, set, { wants: "plain", covers, fixed, ...(item.basis === "minimum" ? { sum: SMALL_SUM } : {}) });
}
