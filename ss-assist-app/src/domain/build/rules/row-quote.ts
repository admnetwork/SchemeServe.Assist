import { specQuoteFinder } from "../spec-quote";

// The place of the quote of a rule in the text of its unit. In a JSON text, a quotation mark ends the text, so a model leaves out the words
// that a cell has in quotation marks, and sometimes the rest of the cell. Such a quote is the whole row, because each other word is the same.
// Without this, a good result with its authority level became a fault.
const MARK = /["“”]/;
// The texts of the row with less words, each as a model can write it.
const withoutQuoted = (text: string) => [text.replace(/["“][^"“”|]*["”]/gu, " "), text.replace(/\s*["“][^"“”|]*["”]\s*[,;]?\s*/gu, " ")];
const cutAtMark = (text: string) => text.split("|").map((cell) => cell.replace(/["“”].*$/su, " ")).join("|");
const isMarkedRow = (text: string) => text.trimStart().startsWith("|") && MARK.test(text);

export function ruleQuoteFinder(text: string): ReturnType<typeof specQuoteFinder> {
  const find = specQuoteFinder(text);
  if (!isMarkedRow(text)) return find;
  const finders = [cutAtMark(text), ...withoutQuoted(text)].map(specQuoteFinder);
  const row = { start: text.search(/\S/), end: text.trimEnd().length };
  return (quote) => find(quote) ?? (finders.some((one) => one(quote) !== null) ? row : null);
}

export const leftOutText = (words: readonly string[]) => `The model left out these words of the row: ${words.map((one) => `“${one}”`).join(", ")}. They can change the rule.`;

// The words outside the quotation marks that the quote of a row does not have, such as "and not listed", or null. They can turn a rule around,
// so the person must see them.
export function leftOutWords(text: string, quote: string): string | null {
  if (!isMarkedRow(text) || [text, ...withoutQuoted(text)].some((one) => specQuoteFinder(one)(quote) !== null)) return null;
  const words = text.split("|").flatMap((cell) => {
    const at = cell.search(MARK);
    const left = at === -1 ? "" : cell.slice(at).replace(/["“][^"“”]*["”]/gu, " ").replace(/^[\s"“”,;]+|\s+$/gu, "").replace(/\s+/g, " ");
    // A word that only joins two quoted values changes nothing.
    return /[\p{L}\p{N}]/u.test(left.replace(/\b(or|and)\b/gi, "")) ? [left] : [];
  });
  return words.length === 0 ? null : leftOutText(words);
}
