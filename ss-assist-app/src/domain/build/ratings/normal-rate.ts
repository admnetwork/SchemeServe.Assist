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
export function normalRate(given: GivenItem, texts: readonly string[]): { given: GivenItem; others: string } | undefined {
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
  if (!isNo && !texts.some((text) => NORMAL.test(text))) return undefined;
  const refers = others.filter(({ result }) => result === "refer");
  const open = others.filter(({ result }) => result !== "refer");
  const words = [
    ...(open.length === 0 ? [] : [`The specification gives no number for ${quoted(open)}. The rating uses its normal number, and a person must set the other one by hand.`]),
    ...(refers.length === 0 ? [] : [`The specification refers ${quoted(refers)}. The rating uses its normal number for that case too, and it adds no rule.`]),
  ];
  return {
    given: { ...given, factors: [], cells: [{ ...first, label: given.label, when: [] }], alsoFrom: [...new Set([...given.alsoFrom, ...given.cells.map(({ unitId }) => unitId)])].filter((id) => id !== first.unitId) },
    others: words.join(" "),
  };
}

// Each number of an item that Assist cannot build, with its text. textOf gives the text of a unit.
export function givenRates({ basis, cells }: GivenItem, textOf: (unitId: string) => string): string {
  if (!cells.some(({ result }) => result === "number")) return "";
  const valueOf = ({ result, value }: GivenCell) => (result === "number" ? (basis === "commission" || basis === "tax" ? `${value}%` : `£${value}`) : result === "refer" ? "a referral" : result === "no-change" ? "no change" : "no number");
  const texts = [...new Set(cells.map(({ unitId }) => unitId))];
  const parts = texts.map((unitId) => `${new Intl.ListFormat("en-GB").format(cells.filter((cell) => cell.unitId === unitId).map((cell) => `${valueOf(cell)} for "${cell.label}"`))}: "${textOf(unitId).trim().replace(/^[-*•]\s+|^\|\s*|\s*\|$|\.$/g, "")}"`);
  return ` The specification gives ${parts.join("; ")}.`;
}
