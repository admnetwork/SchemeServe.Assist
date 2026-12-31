import { specUnits, type SpecUnit } from "../rules/units";
import type { SpecSection } from "../spec-sections";
import { isOfCover } from "./certain";

// A proposal for the text of the limits, from each standard limit that the specification gives for a cover. It is never certain: a text can
// say "unless the MGA confirms otherwise", or the limit of a case can be different. So the person uses it, changes it, or writes another
// text, and the document says "Wording needed" until then.

// units has the texts that give the limits.
export type Proposal = { text: string; units: SpecUnit[] };

const LIMIT = /\b(?:standard|default)\s+(?:cover\s+|indemnity\s+)?limit\b([^.;]{0,30}?)((?:GBP|£)\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:million|m|k)\b)?)/i;

// The cover that a text is about: the question or the cover of its row, or the title of its section.
function coverOf({ source, cells, header, sectionTitle }: SpecUnit): string {
  const cell = source === "row" ? cells[header.findIndex((title) => /\b(?:question|cover)\b/i.test(title))] : undefined;
  return (cell ?? sectionTitle.replace(/^[\d.]+\s*/, "")).replace(/\s*(?:\bcover)?\s*(?:\brequired|\bselected)?\s*\??\s*$/i, "").trim();
}

// covers has the covers that the specification lists for the schedule. A limit of another thing, such as the number of properties, gives
// nothing. When two texts give different amounts for one cover, code proposes nothing for it.
export function proposedLimits(sections: readonly SpecSection[], covers: readonly string[]): Proposal | null {
  const found = new Map<string, { cover: string; amounts: Set<string>; units: SpecUnit[] }>();
  for (const unit of specUnits(sections).units) {
    const [, between = "", amount] = LIMIT.exec(unit.text) ?? [];
    const cover = coverOf(unit);
    if (amount === undefined || /\bnot\b/i.test(between) || !covers.some((one) => isOfCover(cover, one))) continue;
    const own = found.get(cover.toLowerCase()) ?? { cover, amounts: new Set(), units: [] };
    own.amounts.add(amount.replace(/\s+/g, " ").trim());
    own.units.push(unit);
    found.set(cover.toLowerCase(), own);
  }
  const clear = [...found.values()].filter(({ amounts }) => amounts.size === 1);
  return clear.length === 0 ? null : { text: clear.map(({ cover, amounts }) => `${cover}: ${[...amounts].join("")}`).join("\n"), units: clear.flatMap(({ units }) => units) };
}
