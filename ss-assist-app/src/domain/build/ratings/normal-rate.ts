import type { OtherCases, RatingItem } from "./items";
import { stemsOf } from "./price-words";
import type { GivenCell, GivenItem } from "./reply";

// An item with one number for the normal case, and another case with no number, such as "25% unless an agreement applies" (slice 12 Part B
// Task 24). The rating uses the number for each case, and the person sees the other case.

const ONE_NUMBER: readonly GivenItem["basis"][] = ["minimum", "fee", "commission", "tax"];
export const hasOneNumber = ({ basis }: Pick<GivenItem, "basis">): boolean => ONE_NUMBER.includes(basis);
export const hasNumber = ({ cells }: GivenItem): boolean => cells.some(({ result }) => result === "number");

// Words that say that a number is for the normal case. "£30 for a charity, otherwise to be agreed" has none of them.
const NORMAL = /\b(?:unless|except\w*|other than|apart from|standard|default|normal\w*|usual\w*)\b/i;

const quoted = (cells: readonly GivenCell[]) => new Intl.ListFormat("en-GB").format(cells.map(({ label }) => `"${label}"`));

// The item with its normal number and no condition, and the text about the other cases. Undefined: the item has no normal number. A case with
// "no change" has nothing to pay, so it has a number. A fixed price that refers for an answer keeps that referral.
export function normalRate(given: GivenItem, sources: readonly string[]): { given: GivenItem; others: OtherCases } | undefined {
  const isUnasked = given.factors.some(({ question }) => question === null);
  const isUplift = given.basis === "loading" && given.appliesTo === "renewal";
  if (!hasOneNumber(given) && !(isUnasked && (isUplift || given.basis === "flat-premium"))) return undefined;
  if (given.factors.length === 0) return undefined;
  const priced = given.cells.filter(({ result }) => result === "number");
  const others = given.cells.filter(({ result }) => result === "not-decided" || (result === "refer" && given.basis !== "flat-premium"));
  const [first] = priced;
  if (first === undefined || others.length === 0 || priced.length + others.length < given.cells.length) return undefined;
  if (new Set(priced.map(({ value, isDiscount }) => `${Number(value)} ${isDiscount}`)).size > 1) return undefined;
  const isNo = given.factors.length === 1 && priced.every(({ when }) => when.every(({ answers }) => answers?.length === 1 && /^no$/i.test(answers[0]!)));
  if (!isNo && !sources.some((text) => NORMAL.test(text))) return undefined;
  const refers = others.filter(({ result }) => result === "refer");
  const open = others.filter(({ result }) => result !== "refer");
  const texts = [...(open.length === 0 ? [] : [`The specification gives no number for ${quoted(open)}.`]), ...(refers.length === 0 ? [] : [`The specification refers ${quoted(refers)}, and Assist adds no rule for it.`])];
  return {
    given: { ...given, factors: [], cells: [{ ...first, label: given.label, when: [] }], alsoFrom: [...new Set([...given.alsoFrom, ...given.cells.map(({ unitId }) => unitId)])].filter((id) => id !== first.unitId) },
    others: { ...(priced.length === 1 ? { label: first.label } : {}), texts },
  };
}

const plainOf = (text: string) => text.trim().replace(/^[-*•]\s+|^\|\s*|\s*\|$|\.$/g, "");
const PERCENTS: readonly string[] = ["commission", "tax", "loading", "percent"];

// What the person reads about the other cases. The number is the one of the rating now, also after a change of the person.
export function otherCasesText({ basis, cells, otherCases }: Pick<RatingItem, "basis" | "cells" | "otherCases">): string | undefined {
  if (otherCases === undefined) return undefined;
  const values = cells.flatMap((cell) => (cell.state === "built" ? [PERCENTS.includes(basis) ? `${cell.value}%` : `£${cell.value}`] : []));
  const { label, texts } = otherCases;
  return `${texts.join(" ")} The rating uses ${values.length === 1 ? values[0] : "its numbers"}${label === undefined ? "" : ` (given for "${label}")`} for each case. A person must set another number by hand.`;
}

// The words of a text that only says that no number is given yet, such as "The fee is to be agreed" and "Flat fee". It is not the list of the
// general words of a price: "each", "additional", and "optional" name another case. When in doubt, leave a word out, because the person then
// reads one text more. "No fee" is a price, so only "no number" and "not yet" say nothing more.
const NOTHING_MORE = new Set(
  stemsOf("the a of for is are to be been has yet it this specification give policy premium fee minimum smallest uplift commission ipt tax flat percentage number agree agreed confirm confirmed decide decided tbc tba"),
);

function saysMore(text: string, { cover, appliesTo }: GivenItem): boolean {
  const known = new Set([...NOTHING_MORE, ...stemsOf(cover ?? ""), ...(appliesTo === "renewal" ? stemsOf("renewal") : [])]);
  const rest = text.replace(/\bno number\b|\bnot yet\b/gi, " ");
  return /[\d£€$%]/.test(rest) || stemsOf(rest).some((word) => !known.has(word));
}

// The text of an item with no number, for the item that has the number. Undefined: it says nothing more.
export function otherText(given: GivenItem, text: string): string | undefined {
  const refers = given.cells.some(({ result }) => result === "refer");
  if (!refers && !saysMore(text, given)) return undefined;
  const quote = text.split("\n").map((line) => `"${plainOf(line)}"`).join(" and ");
  return `The specification also says: ${quote}.${refers ? " It refers that case, and Assist adds no rule for it." : ""}`;
}

// Each number of an item that Assist cannot build, with its text. textOf gives the text of a unit.
export function givenRates({ basis, cells }: GivenItem, textOf: (unitId: string) => string): string {
  if (!cells.some(({ result }) => result === "number")) return "";
  const valueOf = ({ result, value }: GivenCell) => (result === "number" ? (basis === "commission" || basis === "tax" ? `${value}%` : `£${value}`) : result === "refer" ? "a referral" : result === "no-change" ? "no change" : "no number");
  const texts = [...new Set(cells.map(({ unitId }) => unitId))];
  const parts = texts.map((unitId) => `${new Intl.ListFormat("en-GB").format(cells.filter((cell) => cell.unitId === unitId).map((cell) => `${valueOf(cell)} for "${cell.label}"`))}: "${plainOf(textOf(unitId))}"`);
  return ` The specification gives ${parts.join("; ")}.`;
}
