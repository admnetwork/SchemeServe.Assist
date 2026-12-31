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
