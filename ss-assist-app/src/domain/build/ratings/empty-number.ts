import type { QuestionSet } from "../../question-set/types";
import { isLevel, NO_PRICE_RULE_TEXT, refersEachCase, type NoPriceView, type SpecReferrals } from "../rules/no-price-rules";
import type { ReferCellView } from "../rules/refer-cells";
import { MAX_REASON_CHARS, type CheckedResult } from "../rules/result";
import { shownWhen } from "../rules/shown-when";
import type { Cover, QuestionName, RatingItem, RatingSpec } from "./items";
import { questionWords, ratedQuestions } from "./questions";

// A cover with a premium that code multiplies by a number of the policy: a sum insured, or a count of things (each-thing.ts). With no number
// the premium is zero, and SchemeServe gives the cover for nothing. So a case with the cover and with no number refers by default, when the
// client can leave the question empty or does not see it (slice 12 Part B Task 24). The person can take the rule out, as for each other cell.

type Input = { spec: RatingSpec; set: QuestionSet; rules: SpecReferrals | undefined; noPrice: readonly NoPriceView[]; without: readonly string[]; level: number | undefined };

// The question, and the page of the question.
const holdersOf = (question: QuestionName, set: QuestionSet) => [question, ...set.questionPages.filter((page) => page.questions.some(({ formName }) => formName === question)).flatMap(({ questionPageId }) => questionPageId ?? [])];

// False only when the client must answer the question, and sees it in each case with the cover.
function canBeEmpty(question: QuestionName, chosen: Cover["selectedBy"], set: QuestionSet): boolean {
  if (set.questionPages.some(({ questions }) => questions.some(({ formName, required }) => formName === question && required !== true))) return true;
  const holders = holdersOf(question, set);
  return shownWhen(set).some(({ name, action, anyOf }) => {
    if (!holders.includes(name)) return false;
    const showsWithCover = anyOf.some((all) => all.every((one) => one.question === chosen?.question && one.test === "is" && one.answer === chosen.answer));
    return action === "hide" || !showsWithCover;
  });
}

// The number questions of the policy that the premium of each cover needs.
function numbersOf({ covers, items }: RatingSpec, set: QuestionSet): { item: RatingItem; question: QuestionName; chosen: Cover["selectedBy"] }[] {
  const questions = ratedQuestions(set);
  return covers.flatMap(({ name, sumInsured, selectedBy }) => {
    const own = items.filter(({ target, cells }) => target.kind === "cover" && target.cover === name && cells.some(({ state }) => state === "built"));
    // With no question for the cover, an empty sum can say that the client does not want it.
    const sum = sumInsured === undefined || selectedBy === undefined || own[0] === undefined || questions.get(sumInsured)?.table !== undefined ? [] : [{ item: own[0], question: sumInsured, chosen: selectedBy }];
    const things = own.flatMap((item) => (item.each === undefined ? [] : [{ item, question: item.each, chosen: selectedBy }]));
    return [...new Map([...sum, ...things].map((one) => [one.question, one])).values()];
  });
}

export function emptyNumbers({ spec, set, rules = {}, noPrice, without, level: given }: Input): ReferCellView[] {
  const levels = rules.levels ?? [];
  const level = given ?? (levels.length === 1 ? levels[0] : undefined);
  const words = questionWords(set);
  const decided = new Set(noPrice.map(({ cover }) => cover));
  return numbersOf(spec, set).flatMap(({ item, question, chosen }): ReferCellView[] => {
    if ((item.target.kind === "cover" && decided.has(item.target.cover)) || !canBeEmpty(question, chosen, set)) return [];
    const label = `No answer to "${words.textOf(question)}"`;
    const key = JSON.stringify([item.id, "no-answer", question]);
    // It is no cell of the table, so it has no index of a cell.
    const base = { key, item: item.id, itemLabel: item.label, cell: -1, label };
    const test = (name: QuestionName, testValue: string) => ({ measure: "answer" as const, question: name, column: null, operator: "Equal_To" as const, testValue });
    const reason = `${item.label} has no premium, because the client gave ${label.replace(/^No/, "no")}.`;
    const result: CheckedResult = {
      unitId: `refer:${key}`,
      kind: "refer",
      reason: reason.length > MAX_REASON_CHARS ? `${reason.slice(0, MAX_REASON_CHARS - 3)}...` : reason,
      authorityLevel: isLevel(level) ? level : null,
      endorsement: null,
      untested: null,
      untestedKinds: [],
      rules: [[...(chosen === undefined ? [] : [test(chosen.question, chosen.answer)]), test(question, "")]],
    };
    const already = rules.withoutRules ? undefined : refersEachCase(rules.accepted ?? [], result);
    if (already !== undefined) return [{ ...base, state: "refers-already", references: already }];
    if (without.includes(key)) return [{ ...base, state: "without" }];
    if (rules.withoutRules) return [{ ...base, state: "no-rule", reason: NO_PRICE_RULE_TEXT.noRules }];
    if (refersEachCase(rules.leftOut ?? [], result) !== undefined) return [{ ...base, state: "no-rule", reason: NO_PRICE_RULE_TEXT.leftOut }];
    return [isLevel(level) ? { ...base, state: "refers", level, source: { result, reference: null } } : { ...base, state: "needs-level" }];
  });
}
