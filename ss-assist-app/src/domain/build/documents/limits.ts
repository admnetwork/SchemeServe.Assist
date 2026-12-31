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

// The amount of a text, or null when it is not clear. undefined is a text with no standard limit.
function amountOf({ source, cells, text }: SpecUnit): string | null | undefined {
  const amounts = text.match(ANY_AMOUNT) ?? [];
  if (!NAMES_LIMIT.test(text) || amounts.length === 0) return undefined;
  const parts = (source === "row" ? cells : [text.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "")]).map((part) => part.replace(/\s+/g, " ").trim());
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
// nothing. When two texts give different amounts for one cover, or when one of them is not clear, code proposes nothing for it.
export function proposedLimits(sections: readonly SpecSection[], covers: readonly string[]): Proposal | null {
  const found = new Map<string, { cover: string; amounts: Set<string | null>; units: SpecUnit[] }>();
  for (const unit of specUnits(sections).units) {
    const amount = amountOf(unit);
    const cover = coverOf(unit);
    if (amount === undefined || !covers.some((one) => isOfCover(cover, one))) continue;
    const own = found.get(plainOf(cover)) ?? { cover, amounts: new Set(), units: [] };
    own.amounts.add(amount);
    own.units.push(unit);
    found.set(plainOf(cover), own);
  }
  const clear = [...found.values()].flatMap(({ cover, amounts, units }) => {
    const [amount] = amounts;
    return amounts.size === 1 && amount ? [{ line: `${cover}: ${amount}`, units }] : [];
  });
  return clear.length === 0 ? null : { text: clear.map(({ line }) => line).join("\n"), units: clear.flatMap(({ units }) => units) };
}
