import type { GivenItem } from "./reply";
import type { Cell, RatingItem, RatingSpec } from "./items";
import { limitWords, numberWords, sentencesOf } from "./left-over";
import { contentWords, stemsOf } from "./price-words";
import { hasWords, rowCells, wordsOf } from "./source-words";

// A fixed price that depends on a fact that no question asks, such as the limit of a liability cover (slice 12 Part B Task 24). The rating
// can use one row only. It uses the default of the specification, or the row that the person chooses. With no default, each case refers.
//
// This file has no amount, no limit, and no name of a cover. They all come from the specification.

const DEFAULT_WORD = /\b(?:default|standard|unless|normally|usual(?:ly)?)\b/i;
const DEFAULT_WORDS = new RegExp(DEFAULT_WORD, "gi");
// "unless the insurer confirms otherwise" leaves the default as it is.
const OTHERWISE = /\bunless\s+(?:[\w'’-]+\s+){1,3}?(?:agree|confirm|say|choose|select|ask|request|specif|state)\w*(?:\s+(?:otherwise|differently|another\s+\w+|a different\s+\w+))?/gi;
const amountsIn = (text: string): number[] => numberWords(text).map(({ value }) => value);

// The words between "standard" and the value: "excess" in "The standard excess is £2m". The last one says what the default is of.
const SUBJECT = /\b(?:default|standard|normal|usual)\s+((?:[a-z-]+\s+)*?)(?:is|are|of|for|to|on|at|will|=)\b/i;
function isAbout(sentence: string, about: readonly string[]): boolean {
  const known = new Set(about.flatMap(stemsOf));
  const subject = stemsOf(SUBJECT.exec(sentence)?.[1] ?? "").at(-1);
  if (subject !== undefined) return known.has(subject);
  return stemsOf(sentence).some((word) => word.length > 3 && known.has(word));
}

// The label that the specification gives as the default, with its sentence. Undefined: no sentence names exactly one of the labels. about: the
// fact, and the header of the labels. A default with a condition, with another number, or for another subject is not one. asks: the sentence has
// another word, such as "for a garage in Wales".
export function defaultOf(labels: readonly string[], texts: readonly string[], about: readonly string[]): { used: string; source: string; asks?: true } | undefined {
  for (const source of texts.flatMap(sentencesOf).filter((text) => DEFAULT_WORD.test(text) && isAbout(text, about))) {
    const amounts = amountsIn(source);
    const named = labels.filter((label) => {
      const own = amountsIn(label);
      return own.length > 0 ? own.some((amount) => amounts.includes(amount)) : hasWords(wordsOf(source), wordsOf(label));
    });
    const [used] = named;
    if (used === undefined || named.length > 1) continue;
    const own = amountsIn(used);
    const known = new Set([...about, ...labels].flatMap(stemsOf));
    const plain = source.replace(OTHERWISE, "");
    if (amounts.some((amount) => !own.includes(amount)) || limitWords(plain).some((word) => !stemsOf(used).includes(word.toLowerCase()))) continue;
    return { used, source, ...(contentWords(plain.replace(DEFAULT_WORDS, ""), known).length === 0 ? {} : { asks: true as const }) };
  }
  return undefined;
}

// "limit £2 million assumed": the row that the rating uses, with the header of its column.
export function assumedText({ choice, source: { header = [] } }: RatingItem): string | undefined {
  if (choice === undefined || choice.used === null) return undefined;
  const column = rowCells(header[0] ?? "")[0];
  return `${column === undefined || hasWords(wordsOf(choice.used), wordsOf(column)) ? "" : `${column.toLowerCase()} `}${choice.used} assumed`;
}

const list = new Intl.ListFormat("en-GB", { type: "disjunction" });
export const factOf = ({ factors }: GivenItem, labels: readonly string[]): string => factors.flatMap(({ question, fact }) => (question === null ? [fact] : [])).join(" and ") || `Which one applies: ${list.format(labels)}`;

export const choiceText = ({ label, choice }: RatingItem, cover: string): { reason: string; does: string; blocks?: true } | undefined => {
  if (choice === undefined || choice.byPerson) return undefined;
  const { fact, used, source, asks } = choice;
  if (used === null) return { reason: `No question asks this: ${fact}. The specification gives no default, so each case with ${cover || label} refers to an underwriter.`, does: "Refer each case" };
  return { reason: `No question asks this: ${fact}. The rating uses ${used}${source === undefined ? "." : `, because the specification says: "${source}"`}`, does: `Use ${used}`, ...(asks ? { blocks: true } : {}) };
};

// The items with only the row that the rating uses. Each cell keeps its place, because the views of the editor count the cells.
export function inUse(spec: RatingSpec): RatingSpec {
  if (spec.items.every(({ choice }) => choice === undefined)) return spec;
  const only = (item: RatingItem, used: string | null): RatingItem => {
    const at = item.cells.findIndex(({ label }) => label === used);
    return {
      ...item,
      cells: item.cells.map((cell, index): Cell => {
        if (index === at) return cell;
        const base = { label: cell.label, when: cell.when, ...(cell.source === undefined ? {} : { source: cell.source }) };
        return used === null ? { ...base, state: "refer" } : { ...base, state: "not-built", reason: `The rating uses ${used}.` };
      }),
    };
  };
  return { ...spec, items: spec.items.map((item) => (item.choice === undefined ? item : only(item, item.choice.used))) };
}
