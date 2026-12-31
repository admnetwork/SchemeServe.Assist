import type { QuestionSet } from "../../question-set/types";
import type { RuleSource } from "../rules/record";
import type { SpecReferrals } from "../rules/no-price-rules";
import type { OpenDecision } from "./check-items";
import type { Cell, Cover, OpenWords, QuestionName, RatingItem, RatingSpec } from "./items";
import { sentencesOf } from "./left-over";
import { columnHeader } from "./price-places";
import { contentWords, stemsOf } from "./price-words";
import { questionWords, ratedQuestions, wordsOfName } from "./questions";

// The amount that a rate multiplies (slice 12 Part B Task 24). SchemeServe has one amount for each cover, and the model names it one time for the
// cover, not for the rate. So it can be a limit of the cover, or another amount that is near the rate in the specification. The price is then wrong,
// and it looks normal. So code compares the question with the text of the rate, and with the rules.
//
// - The text says what the rate is a percentage of: "Percentage of the takings" in the header of its column, "0.5% of the takings", or "£2 for each
//   £1,000 of the takings". Each word of that thing must be in the question. If not, a question that blocks names both.
// - Assist suggested the question, because a rule needs it. A rule needs a limit more often than an amount, so it blocks.
// - A rule refers or declines a high answer. A sum insured can have such a rule too, so one question is for all these covers.
//
// There is no list of words for a limit, because each specification has its own.

const OF = String.raw`(?:%|\bper ?cent(?:age)?|\b(?:each|every|per)\s+(?:£|GBP\s?)?(?:1[, ]?000|100|thousand|hundred))\s+of\s+([^.,;:()|\n]+)`;
const AT_START = new RegExp(String.raw`^\s*(?:(?:for|on)\s+)?${OF}`, "i");
const ANYWHERE = new RegExp(OF, "i");
// "0.5% of the takings" in a line above can be another price.
const NUMBER_BEFORE = /\d\s*$/;
// What comes after these words says which one, or when.
const REST = /\s(?:for|in|at|on|to|from|by|that|which|who|when|where|if|as|is|are|with|during)\s/i;

type Said = { quote: string; thing: string };
const clean = (text: string) => text.trim().replace(/[.:]$/, "");

// The words of the thing, up to the first word that starts another part of the sentence. "The value of the horses" has "horses".
function wordsOf(thing: string): string[] {
  const [head = "", ...rest] = ` ${thing} `.split(REST);
  const own = contentWords(head);
  return (own.length > 0 ? own : contentWords(rest.join(" "))).flatMap((word) => stemsOf(word));
}

const placesOf = (text: string, value: string) =>
  [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].filter(([number]) => Number(number.replaceAll(",", "")) === Number(value)).map((match) => text.slice(match.index + match[0].length));

// "£3 for each £1,000 of the first £20,000" is a slice, and not a thing (slices.ts).
// The nearest text comes first: the words after the number, the header of its column, and then the lines above.
function saidOf(item: RatingItem, cell: Cell & { state: "built" }): Said[] {
  const text = cell.source ?? item.source.text;
  const own = sentencesOf(text).flatMap((quote) => placesOf(quote, cell.value).map((after) => ({ quote, thing: AT_START.exec(after)?.[1] })));
  const headers = (item.source.header ?? []).flatMap((row) => columnHeader(text, row.split(" | "), Number(cell.value)) ?? []).map((quote) => ({ quote, thing: ANYWHERE.exec(quote)?.[1] }));
  const above = (item.source.context ?? "").split("\n").flatMap(sentencesOf).map((quote) => {
    const found = ANYWHERE.exec(quote);
    return { quote, thing: found === null || NUMBER_BEFORE.test(quote.slice(0, found.index)) ? undefined : found[1] };
  });
  const all = [own, headers, above].map((list) => list.flatMap(({ quote, thing }) => (thing === undefined || /\d/.test(thing) || wordsOf(thing).length === 0 ? [] : [{ quote: clean(quote), thing: thing.trim() }])));
  return all.find((list) => list.length > 0) ?? [];
}

const isRate = ({ basis, target }: RatingItem) => (basis === "percent" || basis === "per-1000") && target.kind === "cover";
const builtOf = ({ cells }: RatingItem) => cells.flatMap((cell) => (cell.state === "built" ? [cell] : []));

// other: a thing that is not in the question. isSame: the text names the thing of the question, and no other one.
function compare(item: RatingItem, base: QuestionName, set: QuestionSet): { other?: Said; isSame: boolean } {
  const known = new Set(stemsOf(`${questionWords(set).textOf(base)} ${wordsOfName(base)}`));
  const said = builtOf(item).flatMap((cell) => saidOf(item, cell));
  const other = said.find(({ thing }) => !wordsOf(thing).every((word) => known.has(word)));
  return { ...(other === undefined ? {} : { other }), isSame: said.length > 0 && other === undefined };
}

// The rates with a question for each amount that is not the one of the text.
export function askBases(items: readonly RatingItem[], covers: readonly Cover[], set: QuestionSet): RatingItem[] {
  const { textOf } = questionWords(set);
  const questions = ratedQuestions(set);
  return items.map((item) => {
    const base = covers.find(({ name }) => item.target.kind === "cover" && item.target.cover === name)?.sumInsured;
    // A copied rate has its own question about the amount (cover-parts.ts).
    if (!isRate(item) || base === undefined || item.copyOf !== undefined || builtOf(item).length === 0) return item;
    const { other } = compare(item, base, set);
    // An amount with each answer in one row chooses no row, so the rating does not use it.
    const unused = item.factors.filter(({ question }, index) => question !== base && questions.get(question)?.controlType === "Money" && item.cells.every(({ when }) => when[index]?.kind === "any"));
    const asks: OpenWords[] = [
      ...(other === undefined ? [] : [{ reason: `The specification says: "${other.quote}". The rate is for "${other.thing}". The rating multiplies it by the answer of "${textOf(base)}". Say if it is the same amount.`, does: "Use this amount" }]),
      ...unused.map(({ question }) => ({ reason: `The rate is beside the question "${textOf(question)}". The rating multiplies it by the answer of "${textOf(base)}", and it does not use the other answer. Say if this is the correct amount.`, does: "Use this amount" })),
    ];
    return asks.length === 0 ? item : { ...item, asks: [...(item.asks ?? []), ...asks] };
  });
}

export const LIMITED_AMOUNTS = "Amounts with a limit";
const HIGH: readonly string[] = ["Greater_Than", "Greater_Than_Or_EqualTo"];
const isHighTest = (rule: RuleSource, base: QuestionName) =>
  (rule.result.kind === "refer" || rule.result.kind === "decline") && rule.result.rules.flat().some(({ measure, question, column, operator, testValue }) => measure === "answer" && (column === null ? question : `${question}_${column}`) === base && HIGH.includes(operator) && Number(testValue) > 0);

// Only the review has the rules and the suggested questions.
export function limitsAsBases(spec: RatingSpec, set: QuestionSet, { accepted = [], required }: SpecReferrals): OpenDecision[] {
  const { textOf } = questionWords(set);
  const suggested = new Set((required?.added ?? []).map(({ name, table }) => (table === null || name.startsWith(`${table}_`) ? name : `${table}_${name}`)));
  const used = spec.covers.flatMap(({ name, sumInsured }) => {
    const items = spec.items.filter((item) => isRate(item) && item.target.kind === "cover" && item.target.cover === name && builtOf(item).length > 0);
    return sumInsured === undefined || items.length === 0 ? [] : [{ name, base: sumInsured, items }];
  });
  const own = used.filter(({ base }) => suggested.has(base)).flatMap(({ base, items }) => items.map(({ id, label }): OpenDecision => ({
    item: id,
    label,
    reason: `The rating multiplies the rate by the answer of "${textOf(base)}". Assist suggested this question for a rule of the specification, so the answer can be a limit. Say if the rate is for this amount.`,
    does: "Use this amount",
    blocks: true,
  })));
  const limited = used.filter(({ base, items }) => !suggested.has(base) && accepted.some((rule) => isHighTest(rule, base)) && !items.every((item) => compare(item, base, set).isSame));
  const list = limited.map(({ name, base }) => `${name}: "${textOf(base)}"`);
  return [...own, ...(list.length === 0 ? [] : [{
    item: LIMITED_AMOUNTS,
    label: LIMITED_AMOUNTS,
    reason: `The rating multiplies the rate of each of these covers by an answer that also has a limit in a rule. The specification does not say in the text of the rate that it is for this amount. Is each amount correct? ${list.join("; ")}.`,
    does: "Use these amounts",
    blocks: true as const,
  }])];
}
