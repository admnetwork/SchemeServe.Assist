import { specUnits, type SpecUnit } from "../rules/units";
import type { SpecSection } from "../spec-sections";
import { isOfCover } from "./certain";
import { plainOf } from "./words";

// A proposal for the text of the limits, from each standard limit that the specification gives for a cover. It is never certain: a text can
// say "unless the MGA confirms otherwise", or the limit of a case can be different. So the person uses it, changes it, or writes another
// text, and the document says "Wording needed" until then.

// units has the texts that give the limits.
export type Proposal = { text: string; units: SpecUnit[] };

const AMOUNT = String.raw`(?:GBP\s?|£\s?)\d[\d,]*(?:\.\d+)?(?:\s?(?:million|m|k)\b)?`;
// The only texts that code reads as the limit of a cover. A text with another word, such as "for glass" or "never", is not clear.
const LIMIT = new RegExp(String.raw`^(?:the )?(?:standard|default) (?:cover |indemnity )?limit(?: of(?: indemnity| liability)?)?(?: is| should be|:)? (${AMOUNT})(?: unless [\w ]+ (?:confirms?|agrees?) otherwise| unless otherwise agreed)?\.?$`, "i");
const NAMES_LIMIT = /\b(?:standard|default)\b.*\blimit\b/is;
const ANY_AMOUNT = /(?:GBP|£|\bEUR|\bUSD)\s?\d/gi;

// A table with a column "Standard limit" has only the amount in the cell. The amounts of the columns for the price are no limit.
const LIMIT_COLUMN = /^(?:standard|default) (?:cover |indemnity )?limit$/i;
const PRICE_COLUMN = /^(?:premium|rate|excess|standard excess|price)$/i;
const ONLY_AMOUNT = new RegExp(`^${AMOUNT}$`, "i");
const NAMES_OTHER = /\b(?:limits?|maximum|minimum|up to|exceeds?)\b/i;
const tidy = (text: string) => text.replace(/\s+/g, " ").trim();
const hasAmount = (text: string) => text.search(ANY_AMOUNT) >= 0;

// The amount of a text, or null when it is not clear. undefined is a text with no standard limit.
function amountOf({ source, cells, header, text }: SpecUnit): string | null | undefined {
  const column = source === "row" ? header.findIndex((title) => LIMIT_COLUMN.test(tidy(title))) : -1;
  if (column >= 0) {
    const own = tidy(cells[column] ?? "");
    if (!hasAmount(own)) return undefined;
    const isUnclear = cells.some((cell, index) => index !== column && (NAMES_OTHER.test(cell) || (hasAmount(cell) && !PRICE_COLUMN.test(tidy(header[index] ?? "")))));
    return ONLY_AMOUNT.test(own) && !isUnclear ? own : null;
  }
  const amounts = text.match(ANY_AMOUNT) ?? [];
  if (!NAMES_LIMIT.test(text) || amounts.length === 0) return undefined;
  const parts = (source === "row" ? cells : [text.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "")]).map(tidy);
  const own = parts.find((part) => LIMIT.test(part));
  if (own === undefined || amounts.length > 1 || parts.some((part) => part !== own && /\blimit/i.test(part))) return null;
  return LIMIT.exec(own)?.[1]?.trim() ?? null;
}

// The cover that a text is about: the question or the cover of its row, or the title of its section.
function coverOf({ source, cells, header, sectionTitle }: SpecUnit): string {
  const cell = source === "row" ? cells[header.findIndex((title) => /\b(?:question|cover)\b/i.test(title))] : undefined;
  return (cell ?? sectionTitle.replace(/^[\d.]+\s*/, "")).replace(/\s*(?:\bcover)?\s*(?:\brequired|\bselected)?\s*\??\s*$/i, "").trim();
}

// covers has the covers that the specification lists for the schedule. A limit of another thing, such as the number of properties, gives
// nothing. When two texts give different amounts for one cover, or when one of them is not clear, code proposes nothing for it. Another
// text with an amount for the same cover, such as a maximum, is a quote, so that the person sees it.
export function proposedLimits(sections: readonly SpecSection[], covers: readonly string[]): Proposal | null {
  const found = new Map<string, { cover: string; amounts: Set<string | null>; units: SpecUnit[] }>();
  for (const unit of specUnits(sections).units) {
    const amount = amountOf(unit);
    const cover = coverOf(unit);
    const isOther = amount === undefined && NAMES_OTHER.test(unit.text) && hasAmount(unit.text);
    if ((amount === undefined && !isOther) || !covers.some((one) => isOfCover(cover, one))) continue;
    const own = found.get(plainOf(cover)) ?? { cover, amounts: new Set(), units: [] };
    if (amount !== undefined) own.amounts.add(amount);
    own.units.push(unit);
    found.set(plainOf(cover), own);
  }
  // A limit for "Liability" is for no class of it, so it is only a quote beside the limit of a class.
  const general = found.get("liability");
  const classes = [...found.values()].filter((one) => one !== general && isOfCover(one.cover, "liability") && one.amounts.size > 0);
  const clear = [...found.values()].flatMap((one) => {
    const [amount] = one.amounts;
    return one.amounts.size === 1 && amount && (one !== general || classes.length === 0) ? [{ ...one, line: `${one.cover}: ${amount}` }] : [];
  });
  if (clear.length === 0) return null;
  const quotes = [...clear.flatMap(({ units }) => units), ...(classes.some((one) => clear.some(({ cover }) => cover === one.cover)) ? (general?.units ?? []) : [])];
  return { text: clear.map(({ line }) => line).join("\n"), units: quotes };
}
