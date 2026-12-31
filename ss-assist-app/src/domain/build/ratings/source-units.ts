import type { Basis, RatingItem } from "./items";
import { numberPlaces, numbersIn } from "./source-numbers";

// What the source text says about a number of a rating item: its unit, and words such as "over" and "under" beside it. The checks of
// check-items.ts use it. A wrong unit gives a price that is 10 or 100 times too large or too small, and both price calculations then agree.

type Source = RatingItem["source"];
const allText = ({ text, context = "" }: Source) => `${context}\n${text}`;

const THOUSAND = /(?<![\d,.])1[, ]?000(?![\d,]|\.\d)|\bthousand\b|\bmille\b|‰/i;
const HUNDRED = /\b(?:per|each|every)\s+(?:GBP|£)?\s*100(?![\d,]|\.\d)/i;
const PERCENT = /%|\bper ?cent\b|\bpercentage\b/i;
const MULTIPLIER = /(?:(?<![a-z])[x×*]|\btimes|\bmultipl\w+ by|\bfactor(?: of)?)\s*$/i;
const PERCENT_AFTER = /^\s*(?:%|per ?cent\b)/i;

// "conflict": the text gives another unit. "silent": the text gives no unit, so the person decides.
export function unitCheck(basis: Basis, source: Source, values: readonly string[]): "agrees" | "conflict" | "silent" {
  const text = allText(source);
  const places = values.flatMap((value) => numberPlaces(source.text, Number(value)));
  const hasPercent = places.some(({ after }) => PERCENT_AFTER.test(after));
  if (basis === "minimum" || basis === "fee" || basis === "fixed") return hasPercent ? "conflict" : "agrees";
  if (basis === "per-1000") {
    if (hasPercent) return "conflict";
    if (THOUSAND.test(text)) return "agrees";
    return HUNDRED.test(text) || PERCENT.test(text) ? "conflict" : "silent";
  }
  if (places.some(({ before, after }) => MULTIPLIER.test(before) && !PERCENT_AFTER.test(after))) return "conflict";
  if (basis === "loading") {
    // "The rate is 0.40%" above the price says nothing about the unit of this price. So a percent sign counts only with no other number.
    const others = text.replace(/(\d[\d,]*(?:\.\d+)?)\s?(?:%|per ?cent\b)/gi, (all, number: string) => (values.some((value) => Number(value) === Number(number.replaceAll(",", ""))) ? all : " "));
    return PERCENT.test(others) ? "agrees" : THOUSAND.test(text) && !PERCENT.test(text) ? "conflict" : "silent";
  }
  if (PERCENT.test(text) || (basis === "percent" && HUNDRED.test(text))) return "agrees";
  return THOUSAND.test(text) ? "conflict" : "silent";
}

const MONEY = String.raw`\s*(?:a |an |the )?(?:GBP|£)?\s*$`;
const OVER = String.raw`(?<!\b(?:no|not) )\b(?:over|more than|above|exceed(?:s|ing)?|greater than|higher than|beyond|after)\b|>`;
const UNDER = String.raw`(?<!\b(?:no|not) )\b(?:under|less than|fewer than|lower than|below|before|up to but not including)\b|<`;
const WORDS = { from: OVER, to: UNDER } as const;

const columns = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|");

// The numbers of the header above the price in its row, such as the band of a grid. A band of another column gives nothing. With no price
// in the row, such as "Refer", each column counts.
export function headerNumbers({ header = [] }: Source, row: string, price: string | undefined): Set<number> {
  const cells = row.includes("|") ? columns(row) : [];
  const at = new Set(cells.flatMap((cell, index) => (price === undefined || numbersIn(cell).has(Number(price)) ? [index] : [])));
  return numbersIn(header.flatMap((line) => columns(line).filter((_, index) => at.has(index))).join("\n"));
}

// True when the text says that the band starts after this number ("from"), or ends before it ("to"). The header of its own column can say
// it too, such as "Over". A word further away says nothing about the number.
export function isBeside(end: "from" | "to", value: number, { text, context = "", header = [] }: Source): boolean {
  const words = new RegExp(`(?:${WORDS[end]})${MONEY}`, "i");
  if (numberPlaces(`${context}\n${text}`, value).some(({ before }) => words.test(before))) return true;
  const inHeader = new RegExp(WORDS[end], "i");
  return text.split("\n").filter((line) => line.includes("|")).some((line) => columns(line).some((cell, index) => numberPlaces(cell, value).length > 0 && header.some((one) => inHeader.test(columns(one)[index] ?? ""))));
}
