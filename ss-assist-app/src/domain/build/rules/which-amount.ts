import type { QuestionSet } from "../../question-set/types";
import { parseControlType } from "../../question-set/control-types";
import type { QuestionTexts } from "../../rules/words";
import { controlsOf, findControl } from "../spec-conditions";
import type { SpecUnit } from "./units";
import type { CheckedResult, RuleTest } from "./result";

// Two questions can ask for the same amount, such as the wages of last year and the estimated wages of the coming year. A rule on "wages" then
// does not say which one it means, and the model chooses one without a word. So code finds such a rule, and the person chooses.
//
// Code compares only the words of the rule with the words of the questions. It asks when the words fit two questions equally well.
// - Words about the time, such as "last" and "estimated", divide two questions only when the rule has such a word too.
// - A rule with no word for the amount, such as "Above £500, refer", takes the words of its section.

export type AmountQuestion = { name: string; text: string };
// question is the one of the model. among has all the questions that fit, in the order of the set, and question is one of them.
export type OpenAmount = { question: string; among: AmountQuestion[] };

const NUMBERS = ["Money", "Number", "Decimal", "Percentage"];
const isLimit = ({ measure, operator }: RuleTest) => measure === "answer" && /^(Greater|Less)_Than/.test(operator);
export const amountName = ({ question, column }: Pick<RuleTest, "question" | "column">) => (column === null ? question : `${question}_${column}`);
// Words that name no amount.
const EMPTY = new Set("a an and any are as at be been by do does for from has have how if in is it its many much of on or per that the their there these this to was what will with you your year month week day twelve annual total overall number amount value sum figure please give enter".split(" "));
const PAST = new Set("last previous past prior completed actual ended".split(" "));
const FUTURE = new Set("coming next future ahead estimate estimated expected forecast projected anticipated".split(" "));
// Two words for one amount in the accounts of a firm.
const SAME: Readonly<Record<string, string>> = { sale: "turnover", revenue: "turnover", taking: "turnover", payroll: "wage", wageroll: "wage", salary: "wage", salarie: "wage" };

const wordsOf = (text: string): string[] => (text.toLowerCase().match(/\p{L}+/gu) ?? []).map((word) => (word.length > 3 && !word.endsWith("ss") ? word.replace(/s$/, "") : word)).map((word) => SAME[word] ?? word);
const subjectOf = (text: string) => new Set(wordsOf(text).filter((word) => !EMPTY.has(word) && !PAST.has(word) && !FUTURE.has(word)));
const timesOf = (text: string) => {
  const words = wordsOf(text);
  return { isPast: words.some((word) => PAST.has(word)), isFuture: words.some((word) => FUTURE.has(word)) };
};
const isSame = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((word) => b.includes(word));

// The amounts of a rule that its words do not decide. texts has the plain words of each question. sectionText is the text of the section of the unit.
export function amountReader(set: QuestionSet, texts: QuestionTexts) {
  const controls = controlsOf(set);
  const amounts = controls.filter(({ field }) => NUMBERS.includes(parseControlType(field.controlType) ?? "")).map((control) => {
    const text = texts.get(control.name) ?? control.name;
    return { control, name: control.name, text, subject: subjectOf(text), time: timesOf(text) };
  });
  type Amount = (typeof amounts)[number];

  // The questions that the words of the rule fit as well as the one of the model.
  const fitting = (own: Amount, likes: readonly Amount[], words: ReadonlySet<string>): Amount[] => {
    const hits = ({ subject }: Amount) => [...subject].filter((word) => words.has(word));
    const ownHits = hits(own);
    if (ownHits.length === 0) return likes.filter(({ subject }) => isSame([...subject], [...own.subject]));
    return likes.filter((one) => one.subject.size === own.subject.size && isSame(hits(one), ownHits));
  };

  return (unit: Pick<SpecUnit, "sectionTitle" | "header">, quote: string, sectionText: string, rules: CheckedResult["rules"]): OpenAmount[] => {
    const names = new Set(rules.flat().filter(isLimit).map(amountName));
    const near = [quote, unit.sectionTitle, ...unit.header].join(" ");
    return [...names].flatMap((name): OpenAmount[] => {
      const control = findControl(controls, name);
      const own = amounts.find((one) => one.control === control);
      if (own === undefined || own.subject.size === 0) return [];
      const likes = amounts.filter(({ control: other }) => other.table === own.control.table && other.field.controlType === own.control.field.controlType && other.page.isPostQuote === own.control.page.isPostQuote);
      const words = new Set(wordsOf(near));
      const among = fitting(own, likes, words);
      if (among.length < 2) return [];
      const said = timesOf([...own.subject].some((word) => words.has(word)) ? near : sectionText);
      const isSaid = ({ time }: Amount) => (said.isPast && time.isPast) || (said.isFuture && time.isFuture);
      const left = among.filter(isSaid);
      if (left.length === 1 && left[0] === own) return [];
      return [{ question: name, among: among.map((one) => ({ name: one.name, text: one.text })) }];
    });
  };
}

// The rules with the questions that the person chose. chosen has the new question for a question of the model. Both are in one table, or
// in no table.
export const withAmounts = (rules: CheckedResult["rules"], chosen: Readonly<Record<string, string>>): CheckedResult["rules"] =>
  rules.map((tests) => tests.map((test) => {
    const name = test.measure === "answer" ? chosen[amountName(test)] : undefined;
    if (name === undefined) return test;
    return test.column === null ? { ...test, question: name } : { ...test, column: name.slice(test.question.length + 1) };
  }));

// The rules with the same questions to choose from are one group.
export const amountKey = (among: readonly AmountQuestion[]): string => among.map(({ name }) => name).join("|");

// The amounts of a rule, one for each list of questions. chosen is there when each text of the rule has the same choice.
export function amountsOf({ sources }: { sources: readonly { amounts: readonly OpenAmount[]; chosenAmounts: Readonly<Record<string, string>> }[] }): { key: string; among: AmountQuestion[]; chosen: string | undefined; isOpen: boolean }[] {
  const all = sources.flatMap(({ amounts, chosenAmounts }) => amounts.map(({ question, among }) => ({ key: amountKey(among), among, chosen: chosenAmounts[question] })));
  return [...new Set(all.map(({ key }) => key))].map((key) => {
    const own = all.filter((one) => one.key === key);
    const [{ among, chosen }] = own as [(typeof own)[number]];
    return { key, among, chosen: own.every((one) => one.chosen === chosen) ? chosen : undefined, isOpen: own.some((one) => one.chosen === undefined) };
  });
}
