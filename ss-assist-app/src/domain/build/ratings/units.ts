import { specUnits, type SpecUnit } from "../rules/units";
import { sentencesOf } from "./left-over";
import type { SpecSection } from "../spec-sections";
import { MAX_PART_CHARS } from "../spec-suggest-parts";

// The units of a specification that can hold a rate, in groups for the calls (slice 12 Part B Task 19). The units are the ones
// of slice 18 (rules/units.ts).
//
// Code sends whole sections. A section goes in a call when its title has a word of a price, or when its text has such a word and
// an amount, or when an amount is in one sentence or one column with a word such as "charge" or "costs", or when a table has two or more amounts in one row, such as a limit and its price. The person sees the title of each section that is not sent and that has an amount (unused-tables.ts).

// The size of a group sets how long the person waits, and what one failed call loses. The numbers are our choice until the
// first evaluation.
export const MAX_GROUP_UNITS = 40;
export const MAX_GROUP_CHARS = MAX_PART_CHARS;

const PRICE_WORD = /\b(?:rat(?:e|es|ed|ing)|premiums?|loadings?|discounts?|commissions?|fees?|surcharges?|uplifts?|ipt|tax(?:es|able)?)\b/i;
export const hasPriceWord = (text: string): boolean => PRICE_WORD.test(text);
const AMOUNT = /(?:[£€$]|\b(?:GBP|EUR|USD))\s?\d|\d\s?%|\d\s?per ?cent\b|[‰]/i;

// "We charge £45 for each set". These words are also in texts about other subjects, so they must be in the sentence or the header of the amount.
const CHARGE_WORD = /\b(?:charg(?:e|es|ed|ing)|cost(?:s|ing)?|pric(?:e|es|ed|ing))\b/i;
// A sentence with an amount beside a word for a charge or a premium. It always goes to the model, and with no item it always has a line (price-text.ts).
export const hasChargeAmount = (sentence: string): boolean => AMOUNT.test(sentence) && (CHARGE_WORD.test(sentence) || /\bpremiums?\b/i.test(sentence));
const hasCharge = ({ source, text, header }: SpecUnit) =>
  source === "row" ? /\d/.test(text) && CHARGE_WORD.test([...header, text].join(" ")) : sentencesOf(text).some(hasChargeAmount);

// "£35", with no other word. A row with two of them can be a grid of prices, also with no word of a price near it.
const ONLY_AMOUNT = /^(?:(?:[£€$]|(?:GBP|EUR|USD)\s?)\s?[\d,]+(?:\.\d+)?|\d+(?:\.\d+)?\s?%)$/i;
const isGrid = ({ source, cells }: SpecUnit) => source === "row" && cells.filter((cell) => ONLY_AMOUNT.test(cell.trim())).length > 1;

function canHoldRate({ title, text }: SpecSection, units: readonly SpecUnit[]): boolean {
  if (PRICE_WORD.test(title) || (PRICE_WORD.test(text) && AMOUNT.test(text))) return true;
  // A table can have the sign in no cell: "Rate per mille" and "0.85".
  return units.some((unit) => isGrid(unit) || hasCharge(unit) || (/\d/.test(unit.text) && PRICE_WORD.test(unit.header.join(" "))));
}

const sizeOf = (units: readonly SpecUnit[]) => units.reduce((sum, { text }) => sum + text.length, 0);
const fits = (units: readonly SpecUnit[]) => units.length <= MAX_GROUP_UNITS && sizeOf(units) <= MAX_GROUP_CHARS;

// The rows of one table stay together, because a table is one rating item. Two rows after each other with the same header are
// of one table.
function blocksOf(units: readonly SpecUnit[]): SpecUnit[][] {
  const blocks: SpecUnit[][] = [];
  for (const unit of units) {
    const last = blocks.at(-1);
    const before = last?.at(-1);
    if (last !== undefined && before?.source === "row" && unit.source === "row" && before.header.join("|") === unit.header.join("|")) last.push(unit);
    else blocks.push([unit]);
  }
  return blocks;
}

const joined = (lists: readonly SpecUnit[][]) =>
  lists.reduce<SpecUnit[][]>((groups, list) => {
    const last = groups.at(-1);
    return last !== undefined && fits([...last, ...list]) ? [...groups.slice(0, -1), [...last, ...list]] : [...groups, list];
  }, []);

// groups: the units of each call, in the order of the specification. A section stays together when it fits, and a table always does.
export function rateUnits(sections: readonly SpecSection[]): { groups: SpecUnit[][]; notSent: SpecUnit[] } {
  const { units } = specUnits(sections);
  const parts = sections.map((section) => {
    const own = units.filter(({ sectionId }) => sectionId === section.id);
    return { own, isSent: canHoldRate(section, own) };
  });
  const lists = parts.filter(({ own, isSent }) => isSent && own.length > 0).flatMap(({ own }) => (fits(own) ? [own] : joined(blocksOf(own))));
  return { groups: joined(lists), notSent: parts.flatMap(({ own, isSent }) => (isSent ? [] : own)) };
}
