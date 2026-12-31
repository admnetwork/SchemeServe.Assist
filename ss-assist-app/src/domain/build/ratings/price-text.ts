import type { QuestionSet } from "../../question-set/types";
import type { Cell, OpenWords, RatingItem } from "./items";
import { eachThing, limitWords, namesIt, numberWords, sentencesOf, stemsOf, type LimitKind } from "./left-over";
import type { GivenItem } from "./reply";
import { questionWords, ratedQuestions } from "./questions";
import { canRefer, rowCells, wordsOf } from "./source-words";

// The text of each price against what its rating item uses (slice 12 Part B Task 24). It reads each unit of the item, the next unit when no
// other item has it, and each other unit of the section that names the cover. The answer is a question for the person, with the words. It
// takes no part of a known word from the label of an item, because the model writes the label.

// before: the lines that introduce the unit. isRule: the reply gives the unit as a rule.
export type TextUnit = { id: string; sectionId: string; text: string; header: readonly string[]; before: string; isRule: boolean };
export type HeldItem = { item: RatingItem; given: GivenItem; unitIds: readonly string[] };
export type PriceTexts = {
  units: readonly TextUnit[];
  built: readonly HeldItem[];
  // The items that the rating does not have, each with its units.
  aside: readonly Omit<HeldItem, "item">[];
  // The names of all covers of the specification, also the ones with no price.
  covers: readonly string[];
  // The sentences that gave a default (choice.ts).
  defaults: readonly string[];
  set: QuestionSet;
};

const quoted = new Intl.ListFormat("en-GB");
const isRate = ({ basis }: RatingItem) => basis === "per-1000" || basis === "percent";
const amountsOf = (text: string) => numberWords(text).map(({ value }) => value);
const isNear = (a: number, b: number, steps: readonly number[]) => steps.some((step) => Math.abs(Math.abs(a - b) - step) < 1e-6);
const same = (a: string | null | undefined, b: string | null | undefined) => a?.trim().toLowerCase() === b?.trim().toLowerCase();

// The words of a client who wants the cover: "if the client chooses it".
const WANTS = /^(?:\s+[\w'’-]+){0,5}?\s+(?:want|choos|chose|select|tak|requir|request|need|opt|add|buy)/i;
const TAX = /^\s*(?:ipt|insurance premium tax|tax|vat)\b/i;
const FLOOR = /^\s+(?:be\s+)?(?:below|less|lower|under|fall)/i;
const TIME = /^(?:month|week|day|quarter)s?$/i;

const coverOf = ({ target, share }: RatingItem) => (target.kind === "cover" ? target.cover : share?.cover);

// What an item uses. key is the first cell of a row, when the answers of the case choose the row.
function usesOf({ item, given }: HeldItem, set: QuestionSet, units: ReadonlyMap<string, TextUnit>, { unitIds }: HeldItem) {
  const { textOf } = questionWords(set);
  const questions = ratedQuestions(set);
  const asks = (item.factors.length > 0 && item.share === undefined) || item.choice !== undefined;
  const keys = asks ? unitIds.flatMap((id) => rowCells(units.get(id)?.text ?? "")[0] ?? []) : [];
  const answers = item.factors.flatMap(({ question }) => [textOf(question), ...(questions.get(question)?.answers ?? [])]);
  const known = [...answers, ...(item.source.header ?? []), coverOf(item) ?? "", ...(item.covers ?? []), ...keys, ...(item.choice === undefined ? [] : item.cells.map(({ label }) => label))].join("\n");
  const values = item.cells.flatMap((cell) => (cell.state === "built" ? [Number(cell.value)] : []));
  const ends = item.cells.flatMap(({ when }) => when.flatMap((match) => (match.kind === "range" ? [match.from, match.to] : []))).flatMap((end) => (end === undefined ? [] : [Number(end)]));
  const whole = item.basis === "per-1000" ? [1000] : item.basis === "percent" ? [100] : [];
  // The build takes out a row for a client who does not want the cover.
  const read = given.cells.flatMap(({ value }) => (value === null ? [] : [Number(value)]));
  return { asks, keys, values, ends, numbers: [...values, ...read, ...whole, ...amountsOf(known)], stems: new Set(stemsOf(known)) };
}
type Uses = ReturnType<typeof usesOf>;

const usesNumber = ({ numbers, ends }: Uses, value: number) => numbers.some((one) => isNear(one, value, [0])) || ends.some((one) => isNear(one, value, [0, 0.01, 1]));

// The words of a sentence that the item does not use.
function leftIn(sentence: string, { basis, share }: RatingItem, uses: Uses, others: readonly Uses[]): string[] {
  const { asks, stems, values } = uses;
  const numbers = numberWords(sentence);
  const isLoading = basis === "loading" && share === undefined;
  const isKnown = (kind: LimitKind, word: string, after: string): boolean => {
    if (stems.has(word)) return true;
    if (kind === "condition") return asks || WANTS.test(after);
    if (kind === "compare") return asks || isLoading || basis === "minimum";
    if (kind === "not") return basis === "minimum" && FLOOR.test(after);
    return word === "plus" ? isLoading || TAX.test(after) : word !== "on top" && basis !== "minimum";
  };
  // "£100 for each property" and "10% for each claim". The number of the item is directly before the words.
  const each = numbers.filter(({ value }) => values.includes(value)).flatMap(({ text, start }) => {
    const [, words, thing] = /^\s*((?:an?|per|each|every|for (?:each|every))\s+([a-z][a-z-]*))/i.exec(sentence.slice(start + text.length)) ?? [];
    const isWhole = thing === undefined || /^(?:policy|year|annum|case|quote|client|insured|cent|mille|thousand|new)$/i.test(thing);
    return isWhole || (basis === "per-1000" || basis === "percent" ? !TIME.test(thing) : asks) ? [] : [words!];
  });
  return [...numbers.filter(({ value }) => !usesNumber(uses, value) && !others.some((one) => usesNumber(one, value))).map(({ text }) => text), ...limitWords(sentence, isKnown), ...each];
}

const DOES = "Use the price without these words";
const question = (text: string, left: readonly string[], { basis }: RatingItem): OpenWords => ({
  reason: `The specification says: "${text.replace(/[.;]$/, "")}". The rating does not use ${quoted.format([...new Set(left)].map((word) => `"${word}"`))}.${basis === "minimum" ? " The minimum of the rating is on the premium of all covers together." : ""}`,
  does: DOES,
});

// Words that each specification and each table uses, so they do not show that a cover belongs to a table.
const GENERAL = new Set(["cover", "premium", "price", "cost", "charge", "insured", "insurance", "value", "detail", "question", "policy", "each", "with", "their", "that", "this"]);
const nounsOf = (text: string) => stemsOf(text).filter((word) => word.length > 3 && !/\d/.test(word) && !GENERAL.has(word));

// A cover can belong to the things of a table, such as the vehicles. The text must then say that a fixed price is for the policy.
function thingOf(item: RatingItem, own: readonly TextUnit[], set: QuestionSet): OpenWords[] {
  const cover = coverOf(item);
  const prices = item.cells.flatMap((cell: Cell) => (cell.state === "built" && Number(cell.value) > 0 ? [cell.value] : []));
  if (item.basis !== "fixed" || cover === undefined || prices.length === 0) return [];
  if (own.some(({ text, header, before }) => /\bpolic(?:y|ies)\b/i.test([text, ...header, before].join("\n")))) return [];
  const words = new Set([cover, ...own.map(({ text }) => text)].flatMap(nounsOf));
  const { textOf } = questionWords(set);
  const table = set.questionPages.flatMap(({ questions }) => questions).filter(({ controlType, formName }) => controlType === "MultiPage" && formName !== null).map(({ formName }) => textOf(formName!)).find((text) => nounsOf(text).some((word) => words.has(word)));
  if (table === undefined) return [];
  return [{ reason: `The text does not say that the price of ${cover} is for the policy, and ${cover} can be for each row of "${table}".`, does: "Charge it one time for each policy" }];
}

// The open words of each item, by the id of the item. A sentence comes one time only, also when two items have it.
export function openWords({ units, built, aside, covers, defaults, set }: PriceTexts): Map<string, OpenWords[]> {
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  const uses = new Map(built.map((one) => [one, usesOf(one, set, byId, one)]));
  const holders = (id: string) => built.filter(({ unitIds }) => unitIds.includes(id));
  const seen = new Set<string>();
  const found = new Map<string, OpenWords[]>();
  for (const held of built) {
    const { item, given, unitIds } = held;
    // An item with no number has no price that can be wrong.
    if (!item.cells.some(({ state }) => state === "built")) continue;
    const cover = coverOf(item);
    const own = units.filter(({ id }) => unitIds.includes(id));
    const names = [...(cover === undefined ? [] : [cover]), ...(item.basis === "minimum" ? ["minimum"] : [])];
    const isNamed = (text: string) => names.some((name) => namesIt(text, name));
    const isOfOther = (text: string) => covers.some((name) => !same(name, cover) && namesIt(text, name)) && !isNamed(text);
    // An item that the rating does not have, for another cover or for another type of quote, has its own line in the hand over.
    const isElsewhere = (id: string) => aside.some((one) => one.unitIds.includes(id) && (one.given.appliesTo !== given.appliesTo || !same(one.given.cover, given.cover) || (given.cover === null && one.given.basis !== given.basis)));
    const last = units.findIndex(({ id }) => id === own.at(-1)?.id);
    const near = units.filter((unit, index) => {
      if (unit.sectionId !== own.at(-1)?.sectionId || holders(unit.id).length > 0 || isElsewhere(unit.id) || (unit.isRule && canRefer(unit.text))) return false;
      return isNamed(unit.text) || (index === last + 1 && !isOfOther(unit.text));
    });
    const asked = [...own, ...near].flatMap((unit): OpenWords[] => {
      const others = holders(unit.id).filter((one) => one !== held).map((one) => uses.get(one)!);
      const cells = rowCells(unit.text);
      const elsewhere = aside.filter((one) => one.unitIds.includes(unit.id) && isElsewhere(unit.id)).flatMap((one) => one.given.cells.flatMap(({ value }) => (value === null ? [] : [Number(value)])));
      const isSkipped = (cell: string) => uses.get(held)!.keys.includes(cell) || (amountsOf(cell).length > 0 && amountsOf(cell).every((value) => elsewhere.includes(value)));
      const parts = cells.length > 0 ? [{ text: cells.join(" | "), words: cells.filter((cell) => !isSkipped(cell)).join(" | ") }] : sentencesOf(unit.text).map((text) => ({ text, words: text }));
      return parts.flatMap(({ text, words }): OpenWords[] => {
        const key = `${unit.id}\n${text}`;
        const values = amountsOf(words);
        const isOther = others.length > 0 && values.length > 0 && !values.some((value) => uses.get(held)!.values.includes(value)) && !isNamed(words) && values.some((value) => others.some((one) => one.values.includes(value)));
        if (seen.has(key) || isOther || defaults.includes(text)) return [];
        const left = leftIn(words, item, uses.get(held)!, others);
        if (left.length === 0) return [];
        seen.add(key);
        return [question(text, left, item)];
      });
    });
    const all = [...asked, ...thingOf(item, own, set)];
    if (all.length > 0) found.set(item.id, all);
  }
  return found;
}
