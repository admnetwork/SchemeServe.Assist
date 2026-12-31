import { contentHash } from "../../change/content-hash";
import type { QuestionSet } from "../../question-set/types";
import type { RuleSource } from "../rules/record";
import { absentCharges } from "./absent-charges";
import type { IdleText, OpenDecision } from "./check-items";
import type { OpenWords, RatingItem, RatingSpec } from "./items";
import { hasCompare, limitWords, numberWords, timesWords } from "./left-over";
import { nounsOf, wordsQuestion } from "./price-text";
import { namesIt } from "./price-words";
import { questionWords, ratedQuestions } from "./questions";
import { numberPlaces } from "./source-numbers";

// The numbers and the words that the rating does not use, and that seem to change no price (slice 12 Part B Task 24). A person who gets many
// questions that block accepts each one with no check. But code cannot prove that a text is harmless. So one question that blocks has all of
// these texts, and the person can give each text a question of its own.
//
// Each word needs a reason of its own, from the rating, the rules, or the question set, and never from a list of texts. A number with "£" or "%"
// that nothing uses has no reason, so it still blocks. The reasons come from the rating as it is now, so a change of the person can ask again.

export const NO_PRICE_TEXTS = "Texts that change no price";
const REASON = {
  rate: "A rate or a loading of the rating has this number.",
  factor: "The rating multiplies by the factor.",
  other: (label: string) => `The question about "${label}" has it.`,
  change: "The fee for a change of the policy has it.",
  example: "It is an example of the loadings that add.",
  rule: "A rule of the specification tests it.",
  option: (question: string) => `It is an option of "${question}".`,
  limit: "It is a limit of the cover.",
  count: "The text has no price, no percentage, and no comparison.",
} as const;

const CHARGE = /\b(?:premiums?|pric(?:e|es|ed|ing)|costs?|charg(?:e|es|ed|ing)|rates?|rated|loadings?|discounts?|fees?|pay(?:s|able|ment|ments)?|add(?:s|ed)?|least|minimum)\b/i;
const LIMIT_OF = /\b(?:limits?|sums? insured|indemnity|excess(?:es)?)\b/i;
// A count above this is more often an amount, an age, or a period than a number of things.
const LARGEST_COUNT = 12;
// "Any one claim" counts nothing.
const ANY_ONE = /\bany one\b/gi;
const hasOneNumber = (text: string) => numberWords(text.replace(ANY_ONE, " ")).length === 1;
const EACH_TIME = /^(?:per|(?:for )?(?:each|every)) time$/i;
const isPercentAfter = (after: string) => /^\s*(?:%|per ?cent\b)/i.test(after);
const isMoneyBefore = (before: string) => /(?:[£€$]|\b(?:GBP|EUR|USD))\s*$/i.test(before);

type Unit = "money" | "percent" | "none";
const unitOf = (text: string, { text: word, value }: { text: string; value: number }): Unit => {
  if (/%/.test(word)) return "percent";
  if (/[£€$]/.test(word)) return "money";
  const places = numberPlaces(text, value);
  return places.some(({ after }) => isPercentAfter(after)) ? "percent" : places.some(({ before }) => isMoneyBefore(before)) ? "money" : "none";
};
const amountsIn = (text: string) => numberWords(text).flatMap((one) => { const unit = unitOf(text, one); return unit === "none" ? [] : [{ value: one.value, unit }]; });
const isEqual = (a: number, b: number) => Math.abs(a - b) < 1e-6;

type Context = { spec: RatingSpec; set: QuestionSet; rules: readonly RuleSource[] };

// The effects of the loadings of a group that adds: each one, and each sum of them. An item gives one of its loadings to a case.
function effectsOf(group: readonly RatingItem[]): number[] {
  const all = new Set([0]);
  for (const { cells } of group) {
    const own = cells.flatMap((cell) => (cell.state === "built" ? [cell.discount ? -Number(cell.value) : Number(cell.value)] : []));
    for (const sum of [...all]) for (const value of own) if (all.size < 5000) all.add(Math.round((sum + value) * 1e6) / 1e6);
  }
  return [...all].filter((value) => value !== 0).map(Math.abs);
}

// "Two of them give 25%, and not 10% and then 15%": each percentage is a loading of the group or a sum of them. A limit such as "never more than
// 25%" is no example.
function isExample(item: RatingItem, text: string, value: number, unit: Unit, { spec }: Context): boolean {
  if (item.adds === undefined || hasCompare(text)) return false;
  const group = spec.items.filter(({ adds }) => adds?.section === item.adds?.section);
  const effects = effectsOf(group);
  const amounts = amountsIn(text);
  if (!amounts.some((one) => one.unit === "percent") || !amounts.every((one) => one.unit === "percent" && effects.some((effect) => isEqual(effect, one.value)))) return false;
  // A year or another number of the example that chooses one of the loadings.
  return unit === "percent" || group.some(({ cells }) => cells.some(({ when }) => when.some((match) => match.kind === "range" && value >= Number(match.from ?? 0) && value <= Number(match.to ?? Infinity))));
}

// Another rule can test the same number of another thing, so its question or its reason must name a thing of the text. No rule tests a percentage
// of a price.
function isInRule(text: string, value: number, { rules, set }: Context): boolean {
  const { textOf } = questionWords(set);
  const things = nounsOf(text);
  return rules.some(({ result }) => {
    const tests = result.rules.flat().filter(({ testValue }) => testValue.trim() !== "" && isEqual(Number(testValue), value));
    const about = nounsOf(tests.flatMap(({ question, column }) => [textOf(column === null ? question : `${question}_${column}`), result.reason ?? ""]).join("\n"));
    return tests.length > 0 && things.some((thing) => about.includes(thing));
  });
}

// Each list of limits has the word "limit", and more than one cover can have the word "liability". So the question must name the full cover.
function optionOf(item: RatingItem, value: number, { set, spec }: Context): string | undefined {
  const { textOf } = questionWords(set);
  const names = [...(item.target.kind === "cover" ? [item.target.cover] : []), ...(item.covers ?? [])].map((name) => spec.covers.find((cover) => cover.name === name)?.partOf ?? name);
  const found = [...ratedQuestions(set).values()].find((one) => one.answers.some((answer) => numberWords(answer).some((own) => isEqual(own.value, value))) && names.some((name) => namesIt(textOf(one.name), name)));
  return found === undefined ? undefined : textOf(found.name);
}

// "£25 each time the policy changes": the fee for a change has the amount directly before these words, and a change is one time.
function isOfChange(text: string, word: string, { spec }: Context): boolean {
  const before = text.slice(0, text.indexOf(word));
  const amount = amountsIn(before).at(-1);
  return EACH_TIME.test(word) && amount !== undefined && spec.items.some(({ appliesTo, basis, source, cells }) => appliesTo === "adjustment" && basis === "fee" && source.text.includes(text) && cells.some((cell) => cell.state === "built" && isEqual(Number(cell.value), amount.value)));
}

// "Two horses count as one" can change a premium for each horse.
const namesThing = ({ each }: RatingItem, text: string, { set }: Context) => { const things = nounsOf(text); return each !== undefined && nounsOf(questionWords(set).textOf(each)).some((one) => things.includes(one)); };

function otherOf(text: string, value: number, { spec }: Context): string | undefined {
  return (spec.notBuilt ?? []).find((one) => one.source?.includes(text) && one.values?.some((own) => isEqual(Number(own), value)) && absentCharges({ ...spec, notBuilt: [one] }).length > 0)?.label;
}

// A sentence that only gives a limit of the cover. With a charge, a condition, or a percentage, it can be about the price.
function isLimit(text: string): boolean {
  const amounts = amountsIn(text);
  return hasOneNumber(text) && LIMIT_OF.test(text) && !CHARGE.test(text) && limitWords(text).length === 0 && amounts.length > 0 && amounts.every(({ unit }) => unit === "money");
}

// Undefined: the word can change the price.
function reasonOf(item: RatingItem, text: string, word: string, context: Context): string | undefined {
  if (item.isFactor && timesWords(word).length > 0) return REASON.factor;
  if (isOfChange(text, word, context)) return REASON.change;
  const [number, ...more] = numberWords(word);
  // "The limit is £8,000 for any one tow": each word is about the limit.
  if (number === undefined || more.length > 0) return isLimit(text) && timesWords(word).length === 0 ? REASON.limit : undefined;
  const { value } = number;
  const unit = unitOf(text, number);
  if (unit === "percent" && item.cells.some((cell) => cell.state === "built" && cell.plus !== undefined && (isEqual(Number(cell.value), value) || isEqual(Number(cell.plus.value), value)))) return REASON.rate;
  const other = otherOf(text, value, context);
  if (other !== undefined) return REASON.other(other);
  if (isExample(item, text, value, unit, context)) return REASON.example;
  // A sentence about a charge can use a limit as its condition, so it keeps its question.
  if (CHARGE.test(text)) return undefined;
  if (unit !== "percent" && isInRule(text, value, context)) return REASON.rule;
  const option = unit === "money" && hasOneNumber(text) ? optionOf(item, value, context) : undefined;
  if (option !== undefined) return REASON.option(option);
  if (unit === "money") return isLimit(text) ? REASON.limit : undefined;
  const isCount = unit === "none" && Number.isInteger(value) && value <= LARGEST_COUNT;
  return isCount && amountsIn(text).length === 0 && !hasCompare(text) && timesWords(text).length === 0 && !namesThing(item, text, context) ? REASON.count : undefined;
}

export const idleLine = ({ label, text, reason }: IdleText) => `${label}: "${text}". ${reason}`;
// The answer is about the rating at that time. So the agreement holds the items too, and each later change opens the question again.
function questionOf(idle: IdleText[], { items }: RatingSpec): OpenDecision {
  const these = idle.length === 1 ? "this text changes" : `these ${idle.length} texts change`;
  const reason = `Assist thinks that ${these} no price. Is that correct? ${idle.map(idleLine).join(" ")}`;
  return { item: NO_PRICE_TEXTS, label: NO_PRICE_TEXTS, reason, agreeTo: `${reason} ${contentHash(JSON.stringify(items))}`, does: "They change no price", blocks: true, idle };
}

// Takes each word with a reason out of the questions of the items. withPrice: the keys of the texts that change the price, as the person says.
export function withoutIdleWords(spec: RatingSpec, set: QuestionSet, rules: readonly RuleSource[] = [], withPrice: readonly string[] = []): { spec: RatingSpec; idle: OpenDecision[] } {
  const context = { spec, set, rules };
  const idle: IdleText[] = [];
  const items = spec.items.map((item): RatingItem => {
    if (item.openWords === undefined || !item.cells.some(({ state }) => state === "built")) return item;
    const openWords = item.openWords.flatMap((one): OpenWords[] => {
      if (one.said === undefined) return [one];
      const { text, words } = one.said;
      const key = JSON.stringify([item.id, text]);
      if (withPrice.includes(key)) return [one];
      const reasons = words.map((word) => reasonOf(item, text, word, context));
      const left = words.filter((_, index) => reasons[index] === undefined);
      if (left.length === words.length) return [one];
      if (left.length > 0) return [wordsQuestion(text, left, item)];
      idle.push({ key, label: item.label, text, reason: [...new Set(reasons.flatMap((reason) => reason ?? []))].join(" ") });
      return [];
    });
    const { openWords: _, ...rest } = item;
    return openWords.length === 0 ? rest : { ...rest, openWords };
  });
  return { spec: { ...spec, items }, idle: idle.length === 0 ? [] : [questionOf(idle, spec)] };
}
