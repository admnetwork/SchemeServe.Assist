import type { QuestionSet } from "../../question-set/types";
import { parseControlType } from "../../question-set/control-types";
import type { QuestionTexts } from "../../rules/words";
import { controlsOf, findControl } from "../spec-conditions";
import { numbersIn } from "./quote-numbers";
import type { SpecUnit } from "./units";
import type { CheckedResult, RuleTest } from "./result";

// Two questions can ask for the same amount, such as the wages of last year and the estimated wages of the coming year. A rule on "wages" then
// does not say which one it means, and the model chooses one without a word. So code finds such a rule, and the person chooses.
//
// Code compares only the words of the rule with the words of the questions. It asks when the words fit two questions equally well.
// - Words about the time, such as "last" and "estimated", count only when they are beside the word for the amount. In "wages over £500 with a
//   claim in the last 5 years", they are about another fact, so code asks.
// - A rule with no word for the amount, such as "Above £500, refer", takes the words of its section.
// - A rule that tests two of the questions names both, so it is no question. One question must never take the place of both.

export type AmountQuestion = { name: string; text: string };
// One limit of a rule. id is the limit, because one rule can have two limits for one question, and only one of them in doubt. question is
// the one of the model. among has the questions to choose from, in the order of the set, and question is one of them.
export type OpenAmount = { id: string; question: string; among: AmountQuestion[] };
// The question that the person chose for a limit, by the id of the limit.
export type ChosenAmounts = Readonly<Record<string, string>>;

const NUMBERS = ["Money", "Number", "Decimal", "Percentage"];
const isLimit = ({ measure, operator }: RuleTest) => measure === "answer" && /^(Greater|Less)_Than/.test(operator);
export const amountName = ({ question, column }: Pick<RuleTest, "question" | "column">) => (column === null ? question : `${question}_${column}`);
const idOf = (test: RuleTest) => `${amountName(test)} ${test.operator} ${test.testValue}`;

// Two words for one amount in the accounts of a firm.
const SAME: Readonly<Record<string, string>> = { sale: "turnover", revenue: "turnover", taking: "turnover", payroll: "wage", wageroll: "wage", salary: "wage", salarie: "wage" };
// One form for "year", "years", and "year's".
const plainWord = (word: string) => {
  const one = word.toLowerCase().replace(/['’]\p{L}*$/u, "");
  const single = one.length > 3 && !one.endsWith("ss") ? one.replace(/s$/, "") : one;
  return SAME[single] ?? single;
};
const setOf = (words: string) => new Set(words.split(" ").map(plainWord));
// Words that name no amount.
const EMPTY = setOf("a an and any are as at be been by do does for from has have how if in is it its many much of on or our per that the their there these this to was were what will with you your year month week day twelve annual financial fiscal trading calendar accounting period business firm company client total overall number amount value sum figure please give enter");
const PAST = setOf("last previous past prior latest recent completed actual ended");
const FUTURE = setOf("coming next future ahead estimate estimated expected forecast projected anticipated predicted budgeted");
// The words that can be between an amount and its time, such as "wages for the last financial year".
const LINK = setOf("a an the of for in to is are was were be your our their its annual total overall year month week day twelve financial fiscal trading calendar accounting period full most figure amount");

type Word = { word: string; start: number; end: number };
const wordsIn = (text: string): Word[] => [...text.matchAll(/\p{L}+(?:['’]\p{L}+)?/gu)].map(({ 0: word, index }) => ({ word: plainWord(word), start: index, end: index + word.length }));
const subjectOf = (text: string) => new Set(wordsIn(text).map(({ word }) => word).filter((word) => !EMPTY.has(word) && !PAST.has(word) && !FUTURE.has(word)));

type Time = { isPast: boolean; isFuture: boolean };
const NO_TIME: Time = { isPast: false, isFuture: false };
const join = (times: readonly Time[]): Time => ({ isPast: times.some(({ isPast }) => isPast), isFuture: times.some(({ isFuture }) => isFuture) });
const timeOf = (words: readonly string[]): Time => ({ isPast: words.some((word) => PAST.has(word)), isFuture: words.some((word) => FUTURE.has(word)) });

// Each place of the amount in a text, with the time that is beside it. Any other word, a number, or a sign ends the look.
function placesOf(text: string, subject: ReadonlySet<string>): { start: number; time: Time }[] {
  const words = wordsIn(text);
  const beside = (from: number, step: 1 | -1): string[] => {
    const found: string[] = [];
    for (let at = from + step; at >= 0 && at < words.length; at += step) {
      const [left, right] = step === 1 ? [words[at - 1]!, words[at]!] : [words[at]!, words[at + 1]!];
      const { word } = words[at]!;
      if (/[^\s'’*_-]/.test(text.slice(left.end, right.start)) || !(LINK.has(word) || PAST.has(word) || FUTURE.has(word))) break;
      found.push(word);
    }
    return found;
  };
  return words.flatMap(({ word, start }, at) => (subject.has(word) ? [{ start, time: timeOf([...beside(at, -1), ...beside(at, 1)]) }] : []));
}

// The time that a text gives for the amount of one limit: the one of the last place before the number, or else of the first place after it.
function timeAt(text: string, subject: ReadonlySet<string>, limit: string): Time {
  const places = placesOf(text, subject);
  const near = numbersIn(text).filter(({ values }) => values.includes(Number(limit))).flatMap(({ start }) => places.filter((one) => one.start < start).at(-1) ?? places[0] ?? []);
  return join((near.length > 0 ? near : places).map(({ time }) => time));
}

const isSame = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((word) => b.includes(word));

// - quote: the words of the rule. sectionText: the text of the section of the unit.
// - beside: the rules of other results for the same words.
// - saved: the choices of the person for this result, also the ones that no longer fit the set.
export type AmountInput = { unit: Pick<SpecUnit, "sectionTitle" | "header">; quote: string; sectionText: string; rules: CheckedResult["rules"]; beside: CheckedResult["rules"]; saved?: ChosenAmounts };

// The limits of a rule whose question the words do not decide. texts has the plain words of each question.
export function amountReader(set: QuestionSet, texts: QuestionTexts) {
  const controls = controlsOf(set);
  const amounts = controls.filter(({ field }) => NUMBERS.includes(parseControlType(field.controlType) ?? "")).map((control) => {
    const text = texts.get(control.name) ?? control.name;
    return { control, name: control.name, text, subject: subjectOf(text), time: timeOf(wordsIn(text).map(({ word }) => word)) };
  });
  type Amount = (typeof amounts)[number];
  const controlOf = (name: string) => findControl(controls, name);

  // The questions that the words of the rule fit as well as the one of the model.
  const fitting = (own: Amount, likes: readonly Amount[], words: ReadonlySet<string>): Amount[] => {
    if (own.subject.size === 0) return [own];
    const hits = ({ subject }: Amount) => [...subject].filter((word) => words.has(word));
    const ownHits = hits(own);
    if (ownHits.length === 0) return likes.filter(({ subject }) => isSame([...subject], [...own.subject]));
    return likes.filter((one) => one.subject.size === own.subject.size && isSame(hits(one), ownHits));
  };

  return ({ unit, quote, sectionText, rules, beside, saved = {} }: AmountInput): OpenAmount[] => {
    const usedIn = (all: CheckedResult["rules"]) => new Set(all.flat().filter(isLimit).map((test) => controlOf(amountName(test))));
    const [used, usedBeside] = [usedIn(rules), usedIn(beside)];
    const headings = [unit.sectionTitle, ...unit.header];
    const words = new Set(wordsIn([quote, ...headings].join(" | ")).map(({ word }) => word));
    const limits = new Map(rules.flat().filter(isLimit).map((test) => [idOf(test), test]));
    return [...limits].flatMap(([id, test]): OpenAmount[] => {
      const own = amounts.find((one) => one.control === controlOf(amountName(test)));
      if (own === undefined) return [];
      const likes = amounts.filter(({ control: other }) => other.table === own.control.table && other.field.controlType === own.control.field.controlType && other.page.isPostQuote === own.control.page.isPostQuote);
      const fits = fitting(own, likes, words);
      const isOther = (names: ReturnType<typeof usedIn>) => fits.some((one) => one !== own && names.has(one.control));
      const all = join(placesOf(quote, own.subject).map(({ time }) => time));
      if (isOther(used) || (all.isPast && all.isFuture && isOther(usedBeside))) return [];

      const inQuote = placesOf(quote, own.subject).length > 0;
      const first = inQuote ? timeAt(quote, own.subject, test.testValue) : NO_TIME;
      const others = [...headings, ...(inQuote ? [] : [sectionText])];
      const said = first.isPast || first.isFuture ? first : join(others.flatMap((text) => placesOf(text, own.subject)).map(({ time }) => time));
      const left = fits.filter(({ time }) => (said.isPast && time.isPast) || (said.isFuture && time.isFuture));
      const isOpen = fits.length > 1 && !(left.length === 1 && left[0] === own);

      // A choice for a question that is not in the build now asks again, also when only one question is left.
      const name = Object.hasOwn(saved, id) ? saved[id] : undefined;
      if (!isOpen && name === undefined) return [];
      const kept = likes.find((one) => one.name === name);
      const among = likes.filter((one) => one === own || one === kept || (isOpen && fits.includes(one)));
      return [{ id, question: own.name, among: among.map((one) => ({ name: one.name, text: one.text })) }];
    });
  };
}

// The choices that still fit the set. The others ask again.
export const validAmounts = (amounts: readonly OpenAmount[], saved: ChosenAmounts = {}): ChosenAmounts =>
  Object.fromEntries(amounts.flatMap(({ id, among }) => (among.some(({ name }) => name === saved[id]) ? [[id, saved[id]!] as const] : [])));

// The rules with the questions that the person chose. Both questions are in one table, or in no table. A test beside a limit, such as the one
// for an empty answer, goes with its limit.
export const withAmounts = (rules: CheckedResult["rules"], chosen: ChosenAmounts): CheckedResult["rules"] =>
  rules.map((tests) => {
    const newName = (test: RuleTest) => chosen[idOf(test)] ?? amountName(test);
    const rename = (test: RuleTest, name: string): RuleTest => (name === amountName(test) ? test : test.column === null ? { ...test, question: name } : { ...test, column: name.slice(test.question.length + 1) });
    return tests.flatMap((test) => {
      if (isLimit(test)) return [rename(test, newName(test))];
      const limits = test.measure === "answer" ? tests.filter((other) => isLimit(other) && amountName(other) === amountName(test)) : [];
      return limits.length === 0 ? [test] : [...new Set(limits.map(newName))].map((name) => rename(test, name));
    });
  });

// The rules with the same questions to choose from are one group.
export const amountKey = (among: readonly AmountQuestion[]): string => among.map(({ name }) => name).join("|");

// The amounts of a rule, one for each list of questions. chosen is there when each text of the rule has the same choice.
export function amountsOf({ sources }: { sources: readonly { amounts: readonly OpenAmount[]; chosenAmounts: ChosenAmounts }[] }): { key: string; among: AmountQuestion[]; chosen: string | undefined; isOpen: boolean }[] {
  const all = sources.flatMap(({ amounts, chosenAmounts }) => amounts.map(({ id, among }) => ({ key: amountKey(among), among, chosen: chosenAmounts[id] })));
  return [...new Set(all.map(({ key }) => key))].map((key) => {
    const own = all.filter((one) => one.key === key);
    const [{ among, chosen }] = own as [(typeof own)[number]];
    return { key, among, chosen: own.every((one) => one.chosen === chosen) ? chosen : undefined, isOpen: own.some((one) => one.chosen === undefined) };
  });
}
