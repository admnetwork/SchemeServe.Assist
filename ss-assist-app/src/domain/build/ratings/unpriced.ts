import type { QuestionSet } from "../../question-set/types";
import { noPriceRules, noPriceText, refersEachCase, NO_PRICE_RULE_TEXT, type NoPriceCover, type NoPriceInput, type NoPriceView } from "../rules/no-price-rules";
import type { CheckedResult } from "../rules/result";
import type { OpenDecision } from "./check-items";
import type { PriceCase } from "./case";
import type { ChargeText, Cover, QuestionName } from "./items";
import { ratedQuestions } from "./questions";

// The referral of a cover with no price and no question that chooses it (slice 12 Part B Task 26b). SchemeServe gives a price that leaves
// the cover out, so each such case refers by default, and the person can take the rule out (Nic, 2026-12-31).

// texts: the words of the specification for a price that each case must have (no-base-price.ts).
// amount: the money question of the cover. Its case refers only when the amount is not 0.
export type UnpricedCover = NoPriceCover & { amount?: QuestionName; texts?: ChargeText[] };

// The one money question of the cover. When another cover has it too, 0 does not say that the client does not want this cover.
export function amountOf(name: string, covers: readonly { name: string; sumInsured?: string | null }[], set: QuestionSet): Pick<UnpricedCover, "amount"> {
  const key = (text: string) => text.trim().toLowerCase();
  const sums = [...new Set(covers.flatMap((one) => (key(one.name) === key(name) ? (one.sumInsured ?? []) : [])))];
  const [amount] = sums;
  if (amount === undefined || sums.length > 1 || ratedQuestions(set).get(amount)?.controlType !== "Money") return {};
  return covers.some((one) => key(one.name) !== key(name) && one.sumInsured === amount) ? {} : { amount };
}

// Above 0, or empty. A case can have an empty answer to a required question (to-come.ts), so an empty amount does not say that the client
// does not want the cover.
function amountTests(amount: QuestionName, set: QuestionSet): CheckedResult["rules"] {
  const table = ratedQuestions(set).get(amount)?.table;
  const subject = { measure: "answer" as const, question: table ?? amount, column: table === undefined ? null : amount.slice(table.length + 1) };
  return [[{ ...subject, operator: "Greater_Than", testValue: "0" }], [{ ...subject, operator: "Equal_To", testValue: "" }]];
}

function amountView({ name, amount }: UnpricedCover & { amount: QuestionName }, input: Omit<NoPriceInput, "covers">): NoPriceView {
  const [view] = noPriceRules({ ...input, covers: [{ name, chosenBy: [], always: true }] });
  const { always: _always, ...own } = view!;
  const { rules = {} } = input;
  const result: CheckedResult = { unitId: `no-price:${name}`, kind: "refer", reason: noPriceText(name), authorityLevel: own.state === "refers" ? own.level : null, endorsement: null, untested: null, untestedKinds: [], rules: amountTests(amount, input.set) };
  const already = rules.withoutRules ? undefined : refersEachCase(rules.accepted ?? [], result);
  if (already !== undefined) return { cover: name, chosenBy: [], state: "refers-already", references: already };
  if (own.state !== "without" && !rules.withoutRules && refersEachCase(rules.leftOut ?? [], result) !== undefined) return { cover: name, chosenBy: [], state: "no-rule", reason: NO_PRICE_RULE_TEXT.leftOut };
  return own.state === "refers" ? { ...own, source: { result, reference: null } } : own;
}

export const unpricedViews = (covers: readonly UnpricedCover[], input: Omit<NoPriceInput, "covers">): NoPriceView[] =>
  covers.flatMap(({ amount, texts: _texts, ...cover }) => {
    if (cover.chosenBy.length > 0) return noPriceRules({ ...input, covers: [cover] });
    return amount === undefined ? noPriceRules({ ...input, covers: [{ ...cover, always: true }] }) : [amountView({ ...cover, amount }, input)];
  });

// True when the case has the cover, by the same tests as its rule. One property is enough.
export function hasCover({ chosenBy, amount }: UnpricedCover, { answers, properties }: PriceCase): boolean {
  const given = (question: QuestionName) => [answers, ...properties].flatMap((own) => (Object.hasOwn(own, question) ? [own[question] ?? ""] : []));
  if (chosenBy.length > 0) return chosenBy.some(({ question, answer }) => given(question).includes(answer));
  return amount === undefined || given(amount).some((text) => text.trim() === "" || Number(text) > 0);
}

export const EACH_CASE = "Each case refers";
// The name of the price that each case must have, for its rule and its switch.
export const BASE_PRICE = "The base premium";
// One text for all the covers. told: the covers whose question already says it (ratesToCome).
export function eachCaseRefers(views: readonly NoPriceView[], told: readonly Pick<Cover, "name">[]): OpenDecision[] {
  const names = views.flatMap(({ cover, always, state }) => (always && cover !== BASE_PRICE && (state === "refers" || state === "needs-level") && !told.some(({ name }) => name === cover) ? [cover] : []));
  if (names.length === 0) return [];
  const isOne = names.length === 1;
  return [{ item: EACH_CASE, label: EACH_CASE, reason: `Each case of this scheme refers to an underwriter, because ${new Intl.ListFormat("en-GB").format(names)} ${isOne ? "has" : "have"} no price, and no question says that the client wants ${isOne ? "it" : "them"}. You can take out the rule of each cover.`, does: "Refer each case" }];
}
