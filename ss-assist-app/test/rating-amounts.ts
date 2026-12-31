import { agree, type RatingEdit } from "../src/domain/build/ratings/edits";
import { amountLine, PRICE_AMOUNTS } from "../src/domain/build/ratings/rate-base";
import { reviewRating, type RatingReview, type ReviewInput } from "../src/domain/build/ratings/review";

// Each rating with a rate has one question about its amounts (rate-base.ts). A test about another question leaves it out, or says yes to it.

type Open = RatingReview["open"][number];
export const isOtherBlock = ({ blocks, item }: Open): boolean => blocks === true && item !== PRICE_AMOUNTS;
export const amountLines = ({ open }: Pick<RatingReview, "open">): string[] => open.flatMap(({ amounts = [] }) => amounts.map(amountLine));

export function agreeAmounts(input: ReviewInput): RatingEdit[] {
  const one = reviewRating(input).open.find(({ item }) => item === PRICE_AMOUNTS);
  return one === undefined ? [...input.edits] : agree(input.edits, one.item, one.agreeTo ?? one.reason, one.label);
}
export const reviewWithAmounts = (input: ReviewInput): RatingReview => reviewRating({ ...input, edits: agreeAmounts(input) });
