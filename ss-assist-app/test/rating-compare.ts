import type { PriceCase } from "../src/domain/build/ratings/case";
import type { RatingItem, RatingSpec } from "../src/domain/build/ratings/items";
import type { OldQuote } from "../src/domain/build/ratings/price";
import { ratedQuestions } from "../src/domain/build/ratings/questions";
import type { QuestionSet } from "../src/domain/question-set/types";
import { caseOf, house } from "./rating-case";

// The cases that compare the two price calculations of slice 12 Part B.

// The answers that a factor can need: each option, and each end of each band with the number on each side of it.
function answersOf(item: RatingItem, index: number, questions: ReturnType<typeof ratedQuestions>): string[] {
  const { question, kind } = item.factors[index];
  if (kind === "answers") return questions.get(question)?.answers ?? [];
  const step = questions.get(question)?.controlType === "Number" ? 1 : 0.01;
  const ends = item.cells.flatMap(({ when }) => (when[index].kind === "range" ? [when[index].from, when[index].to] : [])).flatMap((end) => (end === undefined ? [] : [Number(end)]));
  const near = ends.flatMap((end) => [end - step, end, end + step]).filter((value) => value >= 0);
  return [...new Set(near.map((value) => String(Math.round(value * 100) / 100)))];
}

// The contents sum is large, because a small one hides an error of 1% in a small discount.
export function casesOf(item: RatingItem, set: QuestionSet): PriceCase[] {
  const questions = ratedQuestions(set);
  const all = item.factors.reduce<Record<string, string>[]>((sets, { question }, index) => sets.flatMap((one) => answersOf(item, index, questions).map((value) => ({ ...one, [question]: value }))), [{}]);
  return ["90000", "294117.65", "731313.13"].flatMap((sum) =>
    all.map((answers) => {
      const priced = caseOf([house({ BuildingsSI: sum, ContentsCover: "Yes", ContentsSI: "912345.67" }), house({ PropertyType: "Flat" })]);
      for (const [name, value] of Object.entries(answers)) {
        if (name.startsWith("MP_")) priced.properties[0][name] = value;
        else priced.answers[name] = value;
      }
      return priced;
    }),
  );
}
export const itemCases = (spec: RatingSpec, set: QuestionSet) => spec.items.filter(({ factors }) => factors.length > 0).map((item) => [item.id, casesOf(item, set)] as const);

// 250 / 0.9 / 0.00085 = 326,797.39: the sum that gives the policy minimum, with the discount for no claims.  13 gives 0.01, the lowest net with a minimum.
export const AROUND_MINIMUM = ["0", "1", "13", "100000", "326790", "326797.39", "326800", "326830"].map((sum) => caseOf([house({ BuildingsSI: sum })]));
// A cover that the client does not want, with a sum that is still in the answers.
export const COVER_OFF = [
  { BuildingsCover: "Yes", ContentsCover: "No" },
  { BuildingsCover: "No", ContentsCover: "Yes" },
  { BuildingsCover: "No", ContentsCover: "No" },
].map((covers) => caseOf([house({ ...covers, BuildingsSI: "500000", ContentsSI: "300000" })]));
export const TEN_PROPERTIES = caseOf(
  Array.from({ length: 10 }, (_, n) => house({ BuildingsSI: String(123456.78 + n * 7777.77), Listed: n % 2 === 0 ? "Grade II" : "Not listed", Security: n % 3 === 0 ? "No" : "Yes" })),
  { ClaimCount: "2", TotalClaims: "8000" },
);
// A new case, and a second quote of a case that holds the values of the first one, as rates and as amounts.
const old = { cover: "654321", rate: "0.5", minimum: "77" };
export const OLD_QUOTES: (OldQuote | undefined)[] = [undefined, { ...old, loading: { rate: "20" } }, { ...old, loading: { amount: "33" } }];
