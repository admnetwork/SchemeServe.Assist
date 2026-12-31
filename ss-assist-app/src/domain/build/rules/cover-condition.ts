import type { QuestionSet } from "../../question-set/types";
import type { CoverNeed } from "../ratings/priced-questions";
import { recordsOf, type ConditionsOfSection } from "../spec-conditions";
import { conditionsOf, holdersOf, showsForCover, testsCover } from "./cover-shown";
import type { RuleSource } from "./record";
import { shownWhen } from "./shown-when";

// How a question that the price of a cover needs can be required only for a client who takes the cover (slice 18). Core does not check a hidden
// question, so the condition of the question must be the one of the cover.
//
// - shown: each client with the cover sees the question, and no other client.
// - add: the question has no condition, and it is the sum insured of the cover. Code can give it the condition of the cover.
// - none: why says what prevents it.
//   - everyone: a client without the cover sees the question too.
//   - condition: the condition is not the one of the cover. It can also hide the question from a client with the cover.
//   - rule: something else reads the sum for a client without the cover. With the condition, that rule would not work. readBy names it.
export type CoverGate = { kind: "shown" } | { kind: "none"; why: "everyone" | "condition" | "rule"; readBy?: string[] } | { kind: "add"; section: ConditionsOfSection };

// The key of the referral of the rating for a number with no answer (empty-number.ts).
const NO_ANSWER = "no-answer";
export const noAnswerKey = (item: string, question: string) => JSON.stringify([item, NO_ANSWER, question]);
// Such a rule looks for the empty answer that the condition and the required answer prevent, so it never prevents them.
const isNoAnswerRule = ({ unitId }: RuleSource["result"], question: string) => unitId.startsWith("refer:[") && unitId.endsWith(`,${JSON.stringify(NO_ANSWER)},${JSON.stringify(question)}]`);

export const nameOf = ({ question, column }: { question: string; column: string | null }) => (column === null ? question : `${question}_${column}`);

export const ruleName = ({ reason, endorsement, kind }: RuleSource["result"]) => reason ?? endorsement ?? kind;

// The rules of each kind that read the question in a case without the cover, and the questions and the pages that show for its answer.
function readersOf(set: QuestionSet, name: string, covers: CoverNeed["covers"], rules: readonly RuleSource["result"][]): string[] {
  const isForCover = ({ question, column, operator, testValue }: RuleSource["result"]["rules"][number][number]) =>
    operator === "Equal_To" && covers.some((cover) => nameOf({ question, column }) === cover.question && testValue.toLowerCase() === cover.answer.toLowerCase());
  const ofRules = rules
    .filter((result) => !isNoAnswerRule(result, name) && result.rules.some((tests) => tests.some((one) => one.measure !== "row-count" && nameOf(one) === name) && !tests.some(isForCover)))
    .map(ruleName);
  const texts = new Map(set.questionPages.flatMap(({ questionPageId, pageTitle, questions }) => [[questionPageId ?? "", pageTitle] as const, ...questions.flatMap(({ formName, text, columns }) => [[formName ?? "", text] as const, ...columns.map((column) => [`${formName ?? ""}_${column.formName ?? ""}`, column.text] as const)])]));
  const ofConditions = shownWhen(set)
    .filter(({ anyOf }) => anyOf.some((tests) => tests.some(({ question }) => question === name) && !tests.some((one) => covers.some((cover) => testsCover(one, cover)))))
    .map((one) => texts.get(one.name) ?? one.name);
  return [...new Set([...ofRules, ...ofConditions])];
}

// True when the question is the other one, or shows only for an answer that depends on it.
export function waitsFor(set: QuestionSet, question: string, other: string): boolean {
  const seen = new Set<string>();
  const open = [question];
  for (let one = open.pop(); one !== undefined; one = open.pop()) {
    if (one === other) return true;
    if (seen.has(one)) continue;
    seen.add(one);
    open.push(...conditionsOf(set, one).flatMap(({ anyOf }) => anyOf.flat().map((test) => test.question)));
  }
  return false;
}

export function coverGate(set: QuestionSet, name: string, { covers, isSum }: Pick<CoverNeed, "covers" | "isSum">, rules: readonly RuleSource["result"][] = []): CoverGate {
  const own = conditionsOf(set, name);
  const isForEach = covers.every((cover) => showsForCover(set, name, cover));
  if (own.length > 0 && isForEach && own.some(({ anyOf }) => anyOf.every((tests) => tests.some((one) => covers.some((cover) => testsCover(one, cover)))))) return { kind: "shown" };
  if (!isForEach || own.some((one) => one.name === name)) return { kind: "none", why: "condition" };
  if (!isSum) return { kind: "none", why: "everyone" };
  // A question of a later page would send the broker back.
  const pageOf = (question: string) => set.questionPages.findIndex(({ questionPageId }) => questionPageId !== null && holdersOf(set, question).includes(questionPageId));
  if (covers.some(({ question }) => pageOf(question) === -1 || pageOf(question) > pageOf(name))) return { kind: "none", why: "everyone" };
  // The question of the cover must not wait for the sum.
  if (covers.some(({ question }) => waitsFor(set, question, name))) return { kind: "none", why: "everyone" };
  const readBy = readersOf(set, name, covers, rules);
  if (readBy.length > 0) return { kind: "none", why: "rule", readBy };
  const section: ConditionsOfSection = { sectionId: "cover", conditions: covers.map(({ question, answer }) => ({ target: name, hasTarget: true, required: true, question, test: "is", answers: [answer] })) };
  return recordsOf(set, [section]).every(({ state }) => state === "built") ? { kind: "add", section } : { kind: "none", why: "everyone" };
}
