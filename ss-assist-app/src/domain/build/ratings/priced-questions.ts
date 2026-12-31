import { noAnswerReferrals } from "./empty-number";
import type { QuestionName, RatingItem, RatingSpec } from "./items";
import { loadingCovers } from "./prepare-set";
import type { RatingReview } from "./review";
import type { RatingSettings } from "./settings";

// The questions whose answer sets a price, and whose empty answer refers no case (slice 18). With no answer, no cell of a rate or of a loading
// fits, and an empty sum insured is 0. The price is then too low, and nobody sees that. decision-questions.ts makes a suggested one required.
//
// A cell that refers has no price. Its rule is with the referrals of the rating.
//
// - price: the question chooses a cell, or gives a number that the rating multiplies.
// - cover: only the choice of a cover, or the sum insured of a cover that no question chooses. Its empty answer can mean that the client does
//   not want the cover.
export type PricedUse = "price" | "cover";
export type PricedQuestions = ReadonlyMap<QuestionName, PricedUse>;

type Input = Pick<RatingReview, "referCells"> & { spec: Pick<RatingSpec, "covers" | "items">; settings: RatingSettings };

export function pricedQuestions({ spec, referCells, settings }: Input): PricedQuestions {
  const coverOf = ({ target }: RatingItem) => (target.kind === "cover" ? target.cover : undefined);
  const itemCover = new Map(spec.items.map((item) => [item.id, coverOf(item)]));
  // The covers whose cases refer when the question has no answer.
  const referred = new Set(noAnswerReferrals(referCells).map(({ item, question }) => JSON.stringify([itemCover.get(item), question])));
  const found = new Map<QuestionName, PricedUse>();
  const add = (question: QuestionName | undefined, covers: readonly (string | undefined)[], use: PricedUse = "price") => {
    if (question === undefined || covers.every((cover) => referred.has(JSON.stringify([cover, question])))) return;
    if (use === "price" || !found.has(question)) found.set(question, use);
  };
  for (const item of spec.items) {
    const priced = item.cells.filter(({ state }) => state === "built");
    // A loading that changes no cover changes no price.
    const covers = item.basis === "loading" ? loadingCovers(item, spec, settings) : [coverOf(item)];
    if (priced.length === 0 || covers.length === 0) continue;
    item.factors.forEach(({ question }, index) => {
      if (priced.some(({ when }) => when[index] !== undefined && when[index].kind !== "any")) add(question, covers);
    });
    add(item.each, covers);
    const cover = item.target.kind === "cover" ? spec.covers.find(({ name }) => name === coverOf(item)) : undefined;
    if (cover === undefined) continue;
    add(cover.selectedBy?.question, covers, "cover");
    add(cover.sumInsured, covers, cover.selectedBy === undefined ? "cover" : "price");
  }
  return found;
}

// A question that the price of a cover needs, only when the client takes the cover.
// - covers: the answers that take a cover that uses it.
// - isSum: it is the sum insured of these covers, and no other price reads it. So a client without the cover has no answer to give.
// - isNumber: the premium is this number times a rate, so an empty answer gives a premium of 0.
// - refers: the rating refers each case with the cover and with no answer.
export type CoverNeed = { covers: { question: QuestionName; answer: string }[]; isSum: boolean; isNumber: boolean; refers: boolean };
export type CoverNeeds = ReadonlyMap<QuestionName, CoverNeed>;

export function coverNeeds({ spec, referCells }: Pick<Input, "spec" | "referCells">): CoverNeeds {
  const itemCover = new Map(spec.items.map(({ id, target }) => [id, target.kind === "cover" ? target.cover : undefined]));
  const referred = new Set(noAnswerReferrals(referCells).map(({ item, question }) => JSON.stringify([itemCover.get(item), question])));
  const found = new Map<QuestionName, CoverNeed>();
  // The questions that a price reads for a client without the cover too.
  const others = new Set<QuestionName>();
  for (const item of spec.items) {
    const priced = item.cells.filter(({ state }) => state === "built");
    if (priced.length === 0) continue;
    const factors = item.factors.flatMap(({ question }, index) => (priced.some(({ when }) => when[index] !== undefined && when[index].kind !== "any") ? [question] : []));
    const cover = spec.covers.find(({ name }) => name === itemCover.get(item.id));
    const chosen = cover?.selectedBy;
    const used = new Set([...factors, ...[item.each, cover?.sumInsured].flatMap((one) => one ?? [])]);
    if (cover === undefined || chosen === undefined) {
      for (const question of used) others.add(question);
      continue;
    }
    for (const question of used) {
      if (question === chosen.question) continue;
      const own = found.get(question) ?? { covers: [], isSum: true, isNumber: false, refers: true };
      const isSum = question === cover.sumInsured;
      found.set(question, {
        covers: own.covers.some((one) => one.question === chosen.question && one.answer === chosen.answer) ? own.covers : [...own.covers, chosen],
        isSum: own.isSum && isSum,
        isNumber: own.isNumber || isSum || question === item.each,
        refers: own.refers && referred.has(JSON.stringify([cover.name, question])),
      });
    }
  }
  return new Map([...found].map(([question, need]) => [question, { ...need, isSum: need.isSum && !others.has(question) }]));
}
