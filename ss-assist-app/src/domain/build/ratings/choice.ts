import type { GivenItem } from "./reply";
import type { Cell, RatingItem, RatingSpec } from "./items";
import { hasWords, wordsOf } from "./source-words";

// A fixed price that depends on a fact that no question asks, such as the limit of a liability cover (slice 12 Part B Task 24). The rating
// can use one row only. It uses the default of the specification, or the row that the person chooses. With no default, each case refers.
//
// This file has no amount, no limit, and no name of a cover. They all come from the specification.

const DEFAULT_WORD = /\b(?:default|standard|unless|normally|usual(?:ly)?)\b/i;
const SIZES: Record<string, number> = { thousand: 1e3, k: 1e3, million: 1e6, m: 1e6, mn: 1e6, billion: 1e9, bn: 1e9 };

// The amounts of a text, also as "£2 million", "£2m", and "£500k".
export function amountsIn(text: string): number[] {
  return [...text.matchAll(/([0-9][0-9,]*(?:\.[0-9]+)?)\s?(thousand|million|billion|mn|bn|m|k)?(?![a-z0-9])/gi)].map(([, number, size]) => Math.round(Number(number!.replaceAll(",", "")) * (SIZES[size?.toLowerCase() ?? ""] ?? 1) * 100) / 100);
}

const sentencesOf = (text: string) => text.split(/(?<=[.;])\s+|\n/).map((one) => one.trim()).filter((one) => one !== "");

// The label that the specification gives as the default, with its sentence. Undefined: no sentence names exactly one of the labels.
export function defaultOf(labels: readonly string[], texts: readonly string[]): { used: string; source: string } | undefined {
  for (const source of texts.flatMap(sentencesOf).filter((text) => DEFAULT_WORD.test(text))) {
    const amounts = amountsIn(source);
    const named = labels.filter((label) => {
      const own = amountsIn(label);
      return own.length > 0 ? own.some((amount) => amounts.includes(amount)) : hasWords(wordsOf(source), wordsOf(label));
    });
    if (named.length === 1) return { used: named[0]!, source };
  }
  return undefined;
}

const list = new Intl.ListFormat("en-GB", { type: "disjunction" });
export const factOf = ({ factors }: GivenItem, labels: readonly string[]): string => factors.flatMap(({ question, fact }) => (question === null ? [fact] : [])).join(" and ") || `Which one applies: ${list.format(labels)}`;

export const choiceText = ({ label, choice }: RatingItem, cover: string): { reason: string; does: string } | undefined => {
  if (choice === undefined || choice.byPerson) return undefined;
  const { fact, used, source } = choice;
  if (used === null) return { reason: `No question asks this: ${fact}. The specification gives no default, so each case with ${cover || label} refers to an underwriter.`, does: "Refer each case" };
  return { reason: `No question asks this: ${fact}. The rating uses ${used}${source === undefined ? "." : `, because the specification says: "${source}"`}`, does: `Use ${used}` };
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
