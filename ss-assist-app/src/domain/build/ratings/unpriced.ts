import type { QuestionSet } from "../../question-set/types";
import { noPriceRules, noPriceText, refersEachCase, NO_PRICE_RULE_TEXT, type NoPriceCover, type NoPriceInput, type NoPriceView } from "../rules/no-price-rules";
import type { PreparedGroup } from "./prepare-set";
import { netFormula } from "../rules/record";
import { checkResult, type CheckedResult } from "../rules/result";
import type { OpenDecision } from "./check-items";
import type { PriceCase } from "./case";
import type { ChargeText, Cover, QuestionName } from "./items";
import { ratedQuestions } from "./questions";

// The referral of a cover with no price and no question that chooses it (slice 12 Part B Task 26b). SchemeServe gives a price that leaves
// the cover out, so each such case refers by default, and the person can take the rule out (Nic, 2026-12-31).

// texts: the words of the specification for a price that each case must have (no-base-price.ts).
// amount: the money question of the cover. Its case refers only when the amount is not 0.
// minimum: the smallest premium of a cover. Its case is one with a lower premium. groups: the risk groups of the cover in the prepared set. A cover with parts has one for each part. renewalAmount: absent when a renewal has the same amount.
// period: a charge for a time from a date, such as a firm that started less than three years before the start of the policy.
export type SmallestPremium = { cover: string; amount: string; renewalAmount?: string; groups?: readonly Pick<PreparedGroup, "cover" | "id">[] };
export type ChargePeriod = { question: QuestionName; text: string; measure: "years-since" | "months-since"; count: string; measuredAt: "start" | "today" };
export type UnpricedCover = NoPriceCover & { amount?: QuestionName; texts?: ChargeText[]; minimum?: SmallestPremium; period?: ChargePeriod };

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

const poundsOf = (amount: string) => `£${Number(amount).toLocaleString("en-GB", { minimumFractionDigits: Number.isInteger(Number(amount)) ? 0 : 2 })}`;
export const minimumText = ({ cover, amount }: SmallestPremium) => `The premium of ${cover} is below its smallest premium of ${poundsOf(amount)}.`;

// On an adjustment, the premium is the difference for the days that remain, so only a new policy and a renewal have the test. A case without the cover has a premium of 0.
function minimumView(name: string, minimum: SmallestPremium & Required<Pick<SmallestPremium, "groups">>, input: Omit<NoPriceInput, "covers">): NoPriceView {
  const subject = { measure: "premium" as const, question: netFormula(minimum.groups.map(({ id }) => id)), column: null };
  const reason = `${minimumText(minimum)} An underwriter must set it.`;
  const testsOf = (amount: string): CheckedResult["rules"] => [[{ ...subject, operator: "Greater_Than", testValue: "0" }, { ...subject, operator: "Less_Than", testValue: amount }]];
  const atRenewal = { ...minimum, amount: minimum.renewalAmount ?? minimum.amount };
  const view = testedView(name, testsOf(minimum.amount), input, reason);
  if (view.state !== "refers") return { ...view, isMinimum: true };
  const { result } = view.source;
  return { ...view, isMinimum: true, source: { ...view.source, recordType: "First Premium" }, more: [{ result: { ...result, rules: testsOf(atRenewal.amount), reason: `Renewal: ${minimumText(atRenewal)} An underwriter must set it.` }, reference: null, recordType: "Renewal" }] };
}

function periodView(name: string, { question, text, measure, count, measuredAt }: ChargePeriod, input: Omit<NoPriceInput, "covers">): NoPriceView {
  const checked = checkResult({ unitId: `no-price:${name}`, kind: "refer", anyOf: [[{ question, measure, test: "less-than", answers: [count], measuredAt }]], reason: noPriceText(name), authorityLevel: null, endorsement: null, untested: null, untestedKinds: [] }, { set: input.set, endorsements: [] });
  const about = `The rule tests the question "${text.replace(/[.:?]+$/, "")}": the date is less than ${count} ${measure === "years-since" ? "years" : "months"} before ${measuredAt === "today" ? "the day of the quote" : "the start of the policy"}.`;
  return checked.ok ? { ...testedView(name, checked.result.rules, input), about } : { cover: name, chosenBy: [], state: "no-rule", reason: checked.faults.map(({ text }) => text).join(" ") };
}

const amountView = ({ name, amount }: UnpricedCover & { amount: QuestionName }, input: Omit<NoPriceInput, "covers">): NoPriceView => testedView(name, amountTests(amount, input.set), input);

function testedView(name: string, tests: CheckedResult["rules"], input: Omit<NoPriceInput, "covers">, reason = noPriceText(name)): NoPriceView {
  const [view] = noPriceRules({ ...input, covers: [{ name, chosenBy: [], always: true }] });
  const { always: _always, ...own } = view!;
  const { rules = {} } = input;
  const result: CheckedResult = { unitId: `no-price:${name}`, kind: "refer", reason, authorityLevel: own.state === "refers" ? own.level : null, endorsement: null, untested: null, untestedKinds: [], rules: tests };
  const already = rules.withoutRules ? undefined : refersEachCase(rules.accepted ?? [], result);
  if (already !== undefined) return { cover: name, chosenBy: [], state: "refers-already", references: already };
  if (own.state !== "without" && !rules.withoutRules && refersEachCase(rules.leftOut ?? [], result) !== undefined) return { cover: name, chosenBy: [], state: "no-rule", reason: NO_PRICE_RULE_TEXT.leftOut };
  return own.state === "refers" ? { ...own, source: { result, reference: null } } : own;
}

export const unpricedViews = (covers: readonly UnpricedCover[], input: Omit<NoPriceInput, "covers">): NoPriceView[] =>
  covers.flatMap(({ amount, texts: _texts, minimum, period, ...cover }) => {
    if (minimum !== undefined) return minimum.groups === undefined ? [] : [minimumView(cover.name, { ...minimum, groups: minimum.groups }, input)];
    if (period !== undefined) return [periodView(cover.name, period, input)];
    if (cover.chosenBy.length > 0) return noPriceRules({ ...input, covers: [cover] });
    return amount === undefined ? noPriceRules({ ...input, covers: [{ ...cover, always: true }] }) : [amountView({ ...cover, amount }, input)];
  });

const DAY = /^\d{4}-\d{2}-\d{2}/;
// An example has no start date, so the period counts to today.
function isInPeriod({ question, measure, count }: ChargePeriod, { answers }: PriceCase): boolean {
  const day = DAY.exec(answers[question] ?? "")?.[0];
  if (day === undefined) return false;
  const limit = new Date();
  limit.setUTCMonth(limit.getUTCMonth() - Number(count) * (measure === "years-since" ? 12 : 1));
  return day > limit.toISOString().slice(0, 10);
}

// True when the case has the cover, by the same tests as its rule. One property is enough. premiums: the premium of each cover of the case.
export function hasCover({ chosenBy, amount, minimum, period }: UnpricedCover, priced: PriceCase, premiums: Readonly<Record<string, string>> = {}): boolean {
  const { answers, properties } = priced;
  if (minimum !== undefined) {
    const pence = (minimum.groups ?? []).reduce((sum, { cover }) => sum + Math.round(Number(premiums[cover] ?? 0) * 100), 0);
    return pence > 0 && pence < Math.round(Number(minimum.amount) * 100);
  }
  if (period !== undefined) return isInPeriod(period, priced);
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
