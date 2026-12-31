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
// - A period in the clause of the amount, such as "last year", decides the question. In "wages over £500 with a claim in the last 5 years",
//   it is in another clause and can be about another fact, so code asks.
// - A rule with no word for the amount, such as "Above £500, refer", takes the words of its section.
// - Code looks at each limit alone. A rule can have a clear limit and one in doubt.
// - A rule with a word about the time never joins the question for a group. So a choice for the group cannot change what such a rule says.

export type AmountQuestion = { name: string; text: string };
// One limit of a rule. id is the limit, because one rule can have two limits for one question, and only one of them in doubt. question is
// the one of the model. among has the questions to choose from, and question is one of them. They are in the order of the set. isAlone is
// true for a limit that asks only at its own rule, and question is then the first of among. value is the number of the limit.
export type OpenAmount = { id: string; question: string; among: AmountQuestion[]; isAlone: boolean; value: string };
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
// Words that can be between an amount or a number and its period, such as "wages for the last financial year".
const LINK = setOf("full most figure amount k m million thousand pound gbp");
const isKnown = (word: string) => EMPTY.has(word) || LINK.has(word) || PAST.has(word) || FUTURE.has(word);
// "last" alone gives no period. It can be about a survey or a claim.
const NEEDS_PERIOD = setOf("last previous past prior latest recent coming next future");
const PERIOD = setOf("year month week day period");
// Words that also show a time, for which code knows no question. They keep a rule out of the group.
const OTHER_TIME = setOf("current preceding forthcoming");
const hasTime = (text: string) => wordsIn(text).some(({ word }) => PAST.has(word) || FUTURE.has(word) || PERIOD.has(word) || OTHER_TIME.has(word));

type Word = { word: string; start: number; end: number };
const wordsIn = (text: string): Word[] => [...text.matchAll(/\p{L}+(?:['’]\p{L}+)?/gu)].map(({ 0: word, index }) => ({ word: plainWord(word), start: index, end: index + word.length }));
const subjectOf = (text: string) => new Set(wordsIn(text).map(({ word }) => word).filter((word) => !EMPTY.has(word) && !PAST.has(word) && !FUTURE.has(word)));

type Time = { isPast: boolean; isFuture: boolean };
const NO_TIME: Time = { isPast: false, isFuture: false };
const join = (times: readonly Time[]): Time => ({ isPast: times.some(({ isPast }) => isPast), isFuture: times.some(({ isFuture }) => isFuture) });
const timeOf = (words: readonly string[]): Time => ({ isPast: words.some((word) => PAST.has(word)), isFuture: words.some((word) => FUTURE.has(word)) });

const CLAUSE_END = /\b(?:and|or|with|without|when|if|but|unless|except|where|while|because|who|whose)\b|[;:|]|[.,](?!\d)|\s[-–—]\s/giu;
// The word or the sign is the start of the next clause, so each place of a text is in one clause.
type Clause = { start: number; end: number };
function clausesOf(text: string): Clause[] {
  const ends = [...text.matchAll(CLAUSE_END)].map(({ index }) => index);
  return [...ends, text.length].map((end, at) => ({ start: ends[at - 1] ?? 0, end }));
}
const isIn = ({ start, end }: Clause, at: number) => at >= start && at < end;

// The time of a clause for its amount. It is null when the clause has a word about the time that can be about another fact.
// - Before the amount, one more word can be between, such as the adjective in "last year's declared wages".
// - After the amount or its number, each word between must be a known one. In "wages over £500 for drivers hired last year", it is not.
function timeIn(text: string, clause: Clause, subject: ReadonlySet<string>): Time | null {
  const words = wordsIn(text).filter(({ start }) => isIn(clause, start));
  const places = words.flatMap(({ word, start }) => (subject.has(word) ? [start] : []));
  const anchors = [...places, ...numbersIn(text).map(({ start }) => start).filter((start) => isIn(clause, start))];
  const times = words.flatMap(({ word, start }, at) => {
    if (!PAST.has(word) && !FUTURE.has(word)) return [];
    const rest = words.slice(at + 1);
    const next = rest.findIndex((one) => !isKnown(one.word));
    const passed = next === -1 ? rest : rest.slice(0, next);
    const others = next === -1 ? [] : rest.slice(next).filter((one) => !isKnown(one.word));
    const isBefore = others.slice(0, 2).some((one) => subject.has(one.word));
    const from = Math.max(...anchors.filter((anchor) => anchor < start));
    const period = passed.find((one) => PERIOD.has(one.word));
    // "last year's accounts" is about the accounts.
    const isOfOther = period !== undefined && /['’]/.test(text.slice(period.start, period.end)) && others.length > 0;
    const isAfter = from >= 0 && words.every((one) => one.start <= from || one.start >= start || isKnown(one.word)) && (!NEEDS_PERIOD.has(word) || period !== undefined) && !isOfOther;
    return [isBefore || isAfter ? timeOf([word]) : null];
  });
  return times.includes(null) ? null : join(times.flatMap((time) => time ?? []));
}

const placesOf = (text: string, subject: ReadonlySet<string>) => wordsIn(text).flatMap(({ word, start }) => (subject.has(word) ? [start] : []));

// The times that a quote gives for one limit. The first is the one of the nearest amount. The others are of the amounts before it that have
// no number of their own, as in "last year's wages or the estimated wages are over £500". A time of null is not certain.
function timesAt(quote: string, subject: ReadonlySet<string>, limit: string): (Time | null)[] {
  const clauses = clausesOf(quote);
  const clauseOf = (at: number) => clauses.find((clause) => isIn(clause, at))!;
  const timeOfPlace = (at: number) => timeIn(quote, clauseOf(at), subject);
  const places = placesOf(quote, subject);
  const numbers = numbersIn(quote);
  const near = numbers.filter(({ values }) => values.includes(Number(limit))).map(({ start }) => start);
  if (near.length !== 1) {
    // The place of the number is not certain, so each amount must give the same period.
    const all = places.map(timeOfPlace);
    const [first = null] = all;
    return [first !== null && all.every((time) => time !== null && time.isPast === first.isPast && time.isFuture === first.isFuture) ? first : null];
  }
  const [number] = near as [number];
  const own = clauseOf(number);
  const before = places.filter((at) => at < number);
  const nearest = before.filter((at) => isIn(own, at)).at(-1) ?? places.find((at) => isIn(own, at)) ?? before.at(-1) ?? places[0];
  if (nearest === undefined) return [timeIn(quote, own, subject)];
  // A period beside the number, in another clause than the amount, is not certain.
  const isApart = !isIn(own, nearest) && hasTime(quote.slice(own.start, own.end));
  const from = Math.max(-1, ...numbers.map(({ start }) => start).filter((start) => start < number));
  return [isApart ? null : timeOfPlace(nearest), ...before.filter((at) => at > from && at !== nearest).map(timeOfPlace)];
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
    const headings = [unit.sectionTitle, ...unit.header];
    const words = new Set(wordsIn([quote, ...headings].join(" | ")).map(({ word }) => word));
    const limits = new Map(rules.flat().filter(isLimit).map((test) => [idOf(test), test]));
    return [...limits].flatMap(([id, test]): OpenAmount[] => {
      const own = amounts.find((one) => one.control === controlOf(amountName(test)));
      if (own === undefined) return [];
      const likes = amounts.filter(({ control: other }) => other.table === own.control.table && other.field.controlType === own.control.field.controlType && other.page.isPostQuote === own.control.page.isPostQuote);
      const fits = fitting(own, likes, words);

      const isDecided = (time: Time | null, one: Amount) => {
        const left = time === null ? [] : fits.filter((fit) => (time.isPast && fit.time.isPast) || (time.isFuture && fit.time.isFuture));
        return left.length === 1 && left[0] === one;
      };
      const inText = hasTime(quote);
      const texts = [...headings, ...(placesOf(quote, own.subject).length > 0 ? [] : [sectionText])];
      // A period of the quote decides first. Without one, the headings and the section can give it.
      const said = join(inText ? [] : texts.flatMap((text) => {
        const clauses = clausesOf(text);
        return placesOf(text, own.subject).map((at) => timeIn(text, clauses.find((clause) => isIn(clause, at))!, own.subject) ?? NO_TIME);
      }));
      const [first = null, ...others] = inText ? timesAt(quote, own.subject, test.testValue) : [said];
      // The nearest amount can be the one of another limit with the same number.
      const near = fits.find((one) => isDecided(first, one));
      const isUsed = [...rules, ...beside].flat().some((other) => isLimit(other) && other.testValue === test.testValue && controlOf(amountName(other)) === near?.control);
      const isOpen = fits.length > 1 && near !== own && !(near !== undefined && isUsed && others.some((time) => isDecided(time, own)));
      const isAlone = inText || said.isPast || said.isFuture;

      // A choice for a question that is not in the build now asks again, also when only one question is left.
      const name = Object.hasOwn(saved, id) ? saved[id] : undefined;
      if (!isOpen && name === undefined) return [];
      const kept = likes.find((one) => one.name === name);
      const among = likes.filter((one) => one === own || one === kept || (isOpen && fits.includes(one)));
      const inOrder = isAlone ? [own, ...among.filter((one) => one !== own)] : among;
      return [{ id, question: own.name, among: inOrder.map((one) => ({ name: one.name, text: one.text })), isAlone, value: test.testValue }];
    });
  };
}

// The choices that still fit the set. The others ask again.
export const validAmounts = (amounts: readonly OpenAmount[], saved: ChosenAmounts = {}): ChosenAmounts =>
  Object.fromEntries(amounts.flatMap(({ id, among }) => (among.some(({ name }) => name === saved[id]) ? [[id, saved[id]!] as const] : [])));

// Two conditions can be the same after a choice.
const uniqueRules = (rules: CheckedResult["rules"]): CheckedResult["rules"] => rules.filter((tests, at) => rules.findIndex((other) => JSON.stringify(other) === JSON.stringify(tests)) === at);

// The rules with the questions that the person chose. Both questions are in one table, or in no table. A test beside a limit, such as the one
// for an empty answer, goes with its limit.
export const withAmounts = (rules: CheckedResult["rules"], chosen: ChosenAmounts): CheckedResult["rules"] =>
  uniqueRules(rules.map((tests) => {
    const newName = (test: RuleTest) => chosen[idOf(test)] ?? amountName(test);
    const rename = (test: RuleTest, name: string): RuleTest => (name === amountName(test) ? test : test.column === null ? { ...test, question: name } : { ...test, column: name.slice(test.question.length + 1) });
    return tests.flatMap((test) => {
      if (isLimit(test)) return [rename(test, newName(test))];
      const limits = test.measure === "answer" ? tests.filter((other) => isLimit(other) && amountName(other) === amountName(test)) : [];
      return limits.length === 0 ? [test] : [...new Set(limits.map(newName))].map((name) => rename(test, name));
    });
  }));

// The limits with the same questions to choose from are one group. A limit that asks alone has a key of its own.
export const amountKey = ({ id, among, isAlone }: Pick<OpenAmount, "id" | "among" | "isAlone">): string => `${isAlone ? `${id}: ` : ""}${among.map(({ name }) => name).join("|")}`;

export type RuleAmount = { key: string; among: AmountQuestion[]; chosen: string | undefined; isOpen: boolean; isAlone: boolean; value: string };
// The amounts of a rule, one for each key. chosen is there when each text of the rule has the same choice.
export function amountsOf({ sources }: { sources: readonly { amounts: readonly OpenAmount[]; chosenAmounts: ChosenAmounts }[] }): RuleAmount[] {
  const all = sources.flatMap(({ amounts, chosenAmounts }) => amounts.map((amount) => ({ ...amount, key: amountKey(amount), chosen: chosenAmounts[amount.id] })));
  return [...new Set(all.map(({ key }) => key))].map((key) => {
    const own = all.filter((one) => one.key === key);
    const [{ among, chosen, isAlone, value }] = own as [(typeof own)[number]];
    return { key, among, chosen: own.every((one) => one.chosen === chosen) ? chosen : undefined, isOpen: own.some((one) => one.chosen === undefined), isAlone, value };
  });
}
