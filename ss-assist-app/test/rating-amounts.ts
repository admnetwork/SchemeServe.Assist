import type { QuestionSet } from "../src/domain/question-set/types";
import { agree, type RatingEdit } from "../src/domain/build/ratings/edits";
import { amountLine, PRICE_AMOUNTS } from "../src/domain/build/ratings/rate-base";
import type { RatingSpec } from "../src/domain/build/ratings/items";
import { reviewRating, type RatingReview, type ReviewInput } from "../src/domain/build/ratings/review";
import { question } from "./question-set-builder";
import { readOf } from "./rating-fixed";
import { givenCell, givenItem } from "./rating-read";
import { cover, rate, schoolSet } from "./rating-school";

// Each rating with a rate has one question about its amounts (rate-base.ts). A test about another question leaves it out, or says yes to it.

type Open = RatingReview["open"][number];
export const isOtherBlock = ({ blocks, item }: Open): boolean => blocks === true && item !== PRICE_AMOUNTS;
export const amountLines = ({ open }: Pick<RatingReview, "open">): string[] => open.flatMap(({ amounts = [] }) => amounts.map(amountLine));

export function agreeAmounts(input: ReviewInput): RatingEdit[] {
  const one = reviewRating(input).open.find(({ item }) => item === PRICE_AMOUNTS);
  return one === undefined ? [...input.edits] : agree(input.edits, one.item, one.agreeTo ?? one.reason, one.label);
}
export const reviewWithAmounts = (input: ReviewInput): RatingReview => reviewRating({ ...input, edits: agreeAmounts(input) });

const ANY = { answers: null, from: null, to: null };
// A made-up rate with a limit on one question and its amount on another one. The model gave the question of the limit for the two.
export const limitedSpec = (): RatingSpec =>
  readOf("# Riding School Scheme\n\n## 1. Premiums\n\n| Hay at the yard | Percentage of the saddles |\n| --- | --- |\n| Up to £50,000 | 0.50% |\n| Over £50,000 | Refer |\n", amountsSet(), (id) => ({
    covers: [cover("Saddles", "AllHay", null)],
    items: [
      rate("Saddles", "percent-of-sum-insured", id("| Up to"), "0.50", {
        factors: [{ question: "AllHay", fact: "The hay" }],
        cells: [givenCell(id("| Up to"), "Up to £50,000", "0.50", [{ ...ANY, to: "50000" }]), givenCell(id("| Over"), "Over £50,000", null, [{ ...ANY, from: "50000.01" }], { result: "refer" })],
      }),
    ],
  })).spec;

// A made-up scheme with a doubtful amount, a sure one, two amounts that can be alternatives, and a count.
const money = (name: string, text: string) => ({ ...question(name, "Money"), text });
const OWN = [money("OpenHay", "Hay in the open"), money("AllHay", "Hay at the yard"), money("OldTack", "Market value of the tack"), money("NewTack", "Replacement value of the tack")];
export function amountsSet(): QuestionSet {
  const set = schoolSet();
  return { ...set, questionPages: set.questionPages.map((page, index) => (index === 0 ? { ...page, questions: [...page.questions.map((one) => (one.formName === "SaddleValue" ? { ...one, text: "Value of the saddles" } : one)), ...OWN] } : page)) };
}
const TEXT = "# Riding School Scheme\n\n## 1. Premiums\n\n- Hay: 0.50% of the hay\n- Saddles: 0.50% of the saddles\n- Vets: £15 for each horse\n\n| Tack | Rate |\n| --- | --- |\n| Market value | 0.50% |\n| Replacement value | 0.80% |\n";
export const amountsSpec = (): RatingSpec =>
  readOf(TEXT, amountsSet(), (id) => ({
    covers: [cover("Hay", "OpenHay", null), cover("Saddles", "SaddleValue", "SaddlesYN"), cover("Tack", null, null), cover("Vets", null, "TicketsYN")],
    items: [
      rate("Hay", "percent-of-sum-insured", id("- Hay"), "0.50"),
      rate("Saddles", "percent-of-sum-insured", id("- Saddles"), "0.50"),
      ...([["| Market", "0.50", "OldTack"], ["| Replacement", "0.80", "NewTack"]] as const).map(([start, value, amount]) =>
        givenItem(`Tack ${amount}`, "percent-of-sum-insured", [givenCell(id(start), amount, value, [ANY])], { target: "cover", cover: "Tack", factors: [{ question: amount, fact: "The value" }] })),
      rate("Vets", "flat-premium", id("- Vets"), "15", { factors: [{ question: "Horses", fact: "The horses" }], cells: [givenCell(id("- Vets"), "Vets", "15", [ANY])] }),
    ],
  })).spec;
