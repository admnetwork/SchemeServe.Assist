import { contentHash } from "../../change/content-hash";
import type { QuestionSet } from "../../question-set/types";
import type { RuleSource } from "../rules/record";
import type { SpecReferrals } from "../rules/no-price-rules";
import { checkItems, type OpenDecision } from "./check-items";
import type { Cell, QuestionName, RatingItem, RatingSpec } from "./items";
import { sentencesOf } from "./left-over";
import { columnHeader } from "./price-places";
import { contentWords, stemsOf } from "./price-words";
import { questionWords, ratedQuestions, wordsOfName } from "./questions";

// The amount that each price multiplies (slice 12 Part B Task 24). SchemeServe has one amount for each cover, and the model names it one time for the
// cover, not for the rate. So it can be a limit of the cover, or a part of the correct amount. The price is then wrong, and it looks normal.
//
// No check of words can prove that an amount is correct: "0.5% of the stock" fits "Stock in the open" too. So one question that blocks has each
// amount of the rating, and the person can change each one. The checks here only put a doubtful row first, with a reason.
//
// The answer is about the amounts. A new price does not open the question again, and a new amount does.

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

export const PRICE_AMOUNTS = "The amount of each price";
export const AMOUNTS_QUESTION = "Is each price worked out on the correct amount?";

// One amount of a row. kind and item: the change that gives it another question (edits.ts). item is the name of the cover, or the id of the item for a count.
// rate: the price in words, up to the amount. choices: the other questions that can give the amount, the ones that fit first.
// limits: after a new amount, the question that the limits of the rate use, and the two questions that they can use. was: the one before the change.
type QuestionChoice = { question: QuestionName; text: string };
export type AmountPart = { kind: "amount" | "count"; item: string; rate: string; question: QuestionName; text: string; choices: QuestionChoice[]; limits?: { question: QuestionName; was: QuestionName; choices: QuestionChoice[] } };
// One row for each cover. With more than one part, the parts add up, and the person can use only one of them. reason: why it can be wrong.
// key: the amounts of the row. undo: the changes that the person made here.
export type AmountRow = { key: string; cover: string; reason?: string; parts: AmountPart[]; undo: string[] };

const HIGH: readonly string[] = ["Greater_Than", "Greater_Than_Or_EqualTo"];
const isHighTest = (rule: RuleSource, base: QuestionName) =>
  (rule.result.kind === "refer" || rule.result.kind === "decline") && rule.result.rules.flat().some(({ measure, question, column, operator, testValue }) => measure === "answer" && (column === null ? question : `${question}_${column}`) === base && HIGH.includes(operator) && Number(testValue) > 0);

// The price of a table has its name only.
function rateText(item: RatingItem): string {
  const [cell, ...others] = builtOf(item);
  if (cell === undefined || others.length > 0) return `the table "${item.label}"${item.each === undefined ? ", on" : ", for each"}`;
  return item.each !== undefined ? `£${cell.value} for each` : item.basis === "percent" ? `${cell.value}% of` : `£${cell.value} for each £1,000 of`;
}

// True when a row of the item is for a part of the amount, such as "up to £50,000", also when the other rows refer and the item has no bands.
export const hasRangeOf = ({ factors, cells, bands }: RatingItem, amount: string): boolean =>
  factors.some(({ question }, index) => question === amount && (bands !== undefined || cells.some(({ when }) => when[index]?.kind === "range")));

export function amountRows(spec: RatingSpec, set: QuestionSet, { accepted = [], warnings = [], required }: SpecReferrals, undoOf: (item: string) => string[] = () => []): AmountRow[] {
  const { textOf } = questionWords(set);
  const questions = ratedQuestions(set);
  const wordsIn = new Map([...questions.keys()].map((name) => [name, new Set(stemsOf(`${textOf(name)} ${wordsOfName(name)}`))]));
  const fits = (question: QuestionName, words: readonly string[]) => words.length > 0 && words.every((word) => wordsIn.get(question)?.has(word));
  const suggested = new Set((required?.added ?? []).map(({ name, table }) => (table === null || name.startsWith(`${table}_`) ? name : `${table}_${name}`)));
  const rules = [...accepted, ...warnings];

  const choicesOf = (base: QuestionName, wanted: readonly string[], canUse: (question: QuestionName) => boolean) =>
    [...questions.values()].filter(({ name, controlType }) => name !== base && controlType === questions.get(base)?.controlType && canUse(name))
      .map(({ name }) => ({ question: name, text: textOf(name), isFit: fits(name, wanted) }))
      .sort((a, b) => Number(b.isFit) - Number(a.isFit));

  type Found = { part: AmountPart; reasons: (string | undefined)[]; source: RatingItem["source"][] };
  const limitsOf = ({ sumInsured, limits }: RatingSpec["covers"][number]): Pick<AmountPart, "limits"> =>
    limits === undefined || sumInsured === undefined ? {} : { limits: { question: limits.stay ? limits.was : sumInsured, was: limits.was, choices: [sumInsured, limits.was].map((question) => ({ question, text: textOf(question) })) } };
  const found = (part: Omit<AmountPart, "text" | "choices">, items: readonly RatingItem[], choices: ReturnType<typeof choicesOf>, reasons: (string | undefined)[]): Found => ({
    part: { ...part, text: textOf(part.question), choices: choices.map(({ question, text }) => ({ question, text })) },
    reasons,
    source: items.map(({ source }) => source),
  });

  const rated = spec.covers.flatMap((cover): (Found & { cover: string })[] => {
    const { name, sumInsured: base, partOf } = cover;
    const items = spec.items.filter((item) => isRate(item) && item.target.kind === "cover" && item.target.cover === name && builtOf(item).length > 0);
    const first = items.find(({ appliesTo }) => appliesTo === undefined) ?? items[0];
    if (base === undefined || first === undefined) return [];
    const said = items.flatMap((item) => builtOf(item).flatMap((cell) => saidOf(item, cell)));
    const other = said.find(({ thing }) => !fits(base, wordsOf(thing)));
    const wanted = said.length > 0 ? wordsOf((other ?? said[0]!).thing) : contentWords(name).flatMap(stemsOf);
    // A question of another place can make the rating impossible, such as a rate with a question of each property on an amount of the policy.
    const isBanded = items.some((item) => item.bands !== undefined || hasRangeOf(item, base));
    const faultsWith = (question: QuestionName) => checkItems({ covers: [{ ...cover, sumInsured: question }], items: [...items] }, set).faults.length;
    const now = faultsWith(base);
    // The faults depend on the table of the question, so one question answers for each other one of its table.
    const byTable = new Map<string | undefined, boolean>();
    const canUse = (question: QuestionName) => {
      const table = questions.get(question)?.table;
      if (items.some(({ factors }) => factors.some((factor) => factor.question === question))) return !isBanded && faultsWith(question) <= now;
      if (isBanded) return table === questions.get(base)?.table;
      if (!byTable.has(table)) byTable.set(table, faultsWith(question) <= now);
      return byTable.get(table) === true;
    };
    const choices = choicesOf(base, wanted, canUse);
    // The amount of another cover fits that cover, so it is no doubt here.
    const near = choices.find(({ question, isFit }) => isFit && !spec.covers.some((one) => one.sumInsured === question));
    // An amount with each answer in one row chooses no row, so the rating does not use it.
    const unused = items.flatMap((item) => item.factors.filter(({ question }, index) => question !== base && questions.get(question)?.controlType === "Money" && item.cells.every(({ when }) => when[index]?.kind === "any")))[0];
    const reasons = [
      other === undefined ? undefined : `The specification says "${other.thing}".`,
      ...items.flatMap(({ asks = [] }) => asks.flatMap(({ reason, isAmount }) => (isAmount ? [reason] : []))),
      unused === undefined ? undefined : `The rate is beside "${textOf(unused.question)}".`,
      suggested.has(base) ? "Assist added this question for a rule, so it can be a limit." : undefined,
      near === undefined || partOf !== undefined ? undefined : `"${near.text}" can also be the amount.`,
      rules.some((rule) => isHighTest(rule, base)) ? "A rule has a limit on this amount." : undefined,
    ];
    return [{ cover: partOf ?? name, ...found({ kind: "amount", item: name, rate: rateText(first), question: base, ...limitsOf(cover) }, items, choices, reasons) }];
  });
  const counted = spec.items.flatMap((item): (Found & { cover: string })[] => {
    const { each, eachAsk } = item;
    if (each === undefined || builtOf(item).length === 0) return [];
    const canUse = (question: QuestionName) => questions.get(question)?.table === undefined && questions.get(question)?.rowsOf === undefined && !item.factors.some((factor) => factor.question === question);
    return [{ cover: item.target.kind === "cover" ? item.target.cover : item.label, ...found({ kind: "count", item: item.id, rate: rateText(item), question: each }, [item], choicesOf(each, [], canUse), [eachAsk === undefined ? undefined : `The specification says "${eachAsk}".`]) }];
  });

  const rows = [...new Set([...rated.map(({ cover }) => cover)])].map((cover) => rated.filter((one) => one.cover === cover)).concat(counted.map((one) => [one])).map((own): AmountRow => {
    const { cover } = own[0]!;
    const reasons = own.flatMap(({ reasons }) => reasons.flatMap((reason) => reason ?? []));
    const reason = own.length > 1 ? ["These add up.", ...reasons.slice(0, 1)].join(" ") : reasons[0];
    // A new price in the text is no new amount.
    const texts = own.flatMap(({ source }) => source.flatMap(({ text, context = "" }) => [text, context])).map((text) => text.replace(/\d[\d,.]*/g, "#"));
    return {
      key: contentHash(JSON.stringify([cover, own.map(({ part }) => [part.question, part.text, ...(part.limits === undefined ? [] : [part.limits.question])]), texts])),
      cover,
      ...(reason === undefined ? {} : { reason }),
      parts: own.map(({ part }) => part),
      undo: [...new Set([cover, ...own.map(({ part }) => part.item)].flatMap(undoOf))],
    };
  });
  return [...rows.filter(({ reason }) => reason !== undefined), ...rows.filter(({ reason }) => reason === undefined)];
}

const limitsLine = ({ limits }: AmountPart) => (limits === undefined ? "" : ` The limits of the rate are on "${limits.choices.find(({ question }) => question === limits.question)!.text}".`);
export const amountLine = ({ cover, parts, reason }: AmountRow): string =>
  `${cover}: ${parts.map(({ rate, text }) => `${rate} "${text}"`).join(" plus ")}.${parts.map(limitsLine).join("")}${reason === undefined ? "" : ` ${reason}`}`;

export function amountsToAsk(rows: AmountRow[]): OpenDecision[] {
  return rows.length === 0 ? [] : [{ item: PRICE_AMOUNTS, label: PRICE_AMOUNTS, reason: `${AMOUNTS_QUESTION} ${rows.map(amountLine).join(" ")}`, agreeTo: `${AMOUNTS_QUESTION} ${rows.map(({ key }) => key).join(" ")}`, does: "These amounts are correct", blocks: true, amounts: rows }];
}
