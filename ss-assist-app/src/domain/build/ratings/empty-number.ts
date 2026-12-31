import type { QuestionSet } from "../../question-set/types";
import { isLevel, NO_PRICE_RULE_TEXT, refersEachCase, type NoPriceView, type SpecReferrals } from "../rules/no-price-rules";
import type { ReferCellView } from "../rules/refer-cells";
import { MAX_REASON_CHARS, type CheckedResult } from "../rules/result";
import { shownWhen } from "../rules/shown-when";
import type { Cover, QuestionName, RatingItem, RatingSpec } from "./items";
import { questionWords, ratedQuestions } from "./questions";

// A cover with a premium that code multiplies by a number of the policy: a sum insured, or a count of things (each-thing.ts). With no number
// the premium is zero, and SchemeServe gives the cover for nothing. So a case with the cover and with no number refers by default, when the
// client can leave the question empty or does not see it (slice 12 Part B Task 24). A sum insured of each property is a column of a table. One
// property with an empty sum then has no premium, and the total has only the other properties. The person can take the rule out, as for each other cell.

type Input = { spec: RatingSpec; set: QuestionSet; rules: SpecReferrals | undefined; noPrice: readonly NoPriceView[]; without: readonly string[]; level: number | undefined };

// The question, its table, and the page of the question.
function holdersOf(question: QuestionName, table: string | undefined, set: QuestionSet): string[] {
  const own = table ?? question;
  return [...new Set([question, own]), ...set.questionPages.filter((page) => page.questions.some(({ formName }) => formName === own)).flatMap(({ questionPageId }) => questionPageId ?? [])];
}

// False only when the client must answer the question, and sees it in each case with the cover.
function canBeEmpty(question: QuestionName, chosen: Cover["selectedBy"], set: QuestionSet): boolean {
  const table = ratedQuestions(set).get(question)?.table;
  const isOptional = ({ formName, required, columns }: QuestionSet["questionPages"][number]["questions"][number]) =>
    table === undefined ? formName === question && required !== true : formName === table && columns.some((column) => `${table}_${column.formName}` === question && column.required !== true);
  if (set.questionPages.some(({ questions }) => questions.some(isOptional))) return true;
  const holders = holdersOf(question, table, set);
  return shownWhen(set).some(({ name, action, anyOf }) => {
    if (!holders.includes(name)) return false;
    const showsWithCover = anyOf.some((all) => all.every((one) => one.question === chosen?.question && one.test === "is" && one.answer === chosen.answer));
    return action === "hide" || !showsWithCover;
  });
}

// The number questions that the premium of each cover needs.
function numbersOf({ covers, items }: RatingSpec, set: QuestionSet): { item: RatingItem; question: QuestionName; chosen: Cover["selectedBy"] }[] {
  return covers.flatMap(({ name, sumInsured, selectedBy }) => {
    const own = items.filter(({ target, cells }) => target.kind === "cover" && target.cover === name && cells.some(({ state }) => state === "built"));
    // With no question for the cover, an empty sum can say that the client does not want it.
    const sum = sumInsured === undefined || selectedBy === undefined || own[0] === undefined ? [] : [{ item: own[0], question: sumInsured, chosen: selectedBy }];
    const things = own.flatMap((item) => (item.each === undefined ? [] : [{ item, question: item.each, chosen: selectedBy }]));
    return [...new Map([...sum, ...things].map((one) => [one.question, one])).values()];
  });
}

// The key of the referral is also the switch of the person.
const NO_ANSWER = "no-answer";
const keyOf = (item: string, question: QuestionName) => JSON.stringify([item, NO_ANSWER, question]);

// The questions whose empty answer refers the case, each with the item that has the referral. One that needs a level counts, because it blocks
// the import until it refers.
export function noAnswerReferrals(cells: readonly ReferCellView[]): { item: string; question: QuestionName }[] {
  return cells.filter(({ cell, state }) => cell === -1 && state !== "without" && state !== "no-rule").map(({ item, key }) => {
    const [, , question] = JSON.parse(key) as [string, string, QuestionName];
    return { item, question };
  });
}

export function emptyNumbers({ spec, set, rules = {}, noPrice, without, level: given }: Input): ReferCellView[] {
  const levels = rules.levels ?? [];
  const level = given ?? (levels.length === 1 ? levels[0] : undefined);
  const words = questionWords(set);
  const questions = ratedQuestions(set);
  const decided = new Set(noPrice.map(({ cover }) => cover));
  return numbersOf(spec, set).flatMap(({ item, question, chosen }): ReferCellView[] => {
    if ((item.target.kind === "cover" && decided.has(item.target.cover)) || !canBeEmpty(question, chosen, set)) return [];
    const label = `No answer to "${words.textOf(question)}"`;
    const key = keyOf(item.id, question);
    // It is no cell of the table, so it has no index of a cell.
    const base = { key, item: item.id, itemLabel: item.label, cell: -1, label };
    const tableOf = (name: QuestionName) => questions.get(name)?.table;
    const test = (name: QuestionName, testValue: string) => { const table = tableOf(name); return { measure: "answer" as const, question: table ?? name, column: table === undefined ? null : name.slice(table.length + 1), operator: "Equal_To" as const, testValue }; };
    // SchemeServe tests two answers in one row only when the table has a key column (docs/rule-engine.md). Without it, the rule tests the sum only.
    const table = tableOf(question);
    const hasKey = set.questionPages.some(({ questions: all }) => all.some(({ formName, columns }) => formName === table && columns.some(({ key: isKey }) => isKey === true)));
    const isWider = table !== undefined && chosen !== undefined && tableOf(chosen.question) !== undefined && !hasKey;
    const reason = `${item.label} has no premium, because the client gave ${label.replace(/^No/, "no")}.`;
    const result: CheckedResult = {
      unitId: `refer:${key}`,
      kind: "refer",
      reason: reason.length > MAX_REASON_CHARS ? `${reason.slice(0, MAX_REASON_CHARS - 3)}...` : reason,
      authorityLevel: isLevel(level) ? level : null,
      endorsement: null,
      untested: null,
      untestedKinds: [],
      rules: [[...(chosen === undefined || isWider ? [] : [test(chosen.question, chosen.answer)]), test(question, "")]],
    };
    const already = rules.withoutRules ? undefined : refersEachCase(rules.accepted ?? [], result);
    if (already !== undefined) return [{ ...base, state: "refers-already", references: already }];
    if (without.includes(key)) return [{ ...base, state: "without" }];
    if (rules.withoutRules) return [{ ...base, state: "no-rule", reason: NO_PRICE_RULE_TEXT.noRules }];
    if (refersEachCase(rules.leftOut ?? [], result) !== undefined) return [{ ...base, state: "no-rule", reason: NO_PRICE_RULE_TEXT.leftOut }];
    return [isLevel(level) ? { ...base, ...(isWider ? { isWider: true as const } : {}), state: "refers", level, source: { result, reference: null } } : { ...base, state: "needs-level" }];
  });
}
