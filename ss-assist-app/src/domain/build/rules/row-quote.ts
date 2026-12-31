import { specQuoteFinder } from "../spec-quote";

// The place of the quote of a rule in the text of its unit. In a JSON text, a quotation mark ends the text, so a model leaves out the words
// that a cell has in quotation marks, and sometimes the rest of the cell. Such a quote is the whole row, because each other word is the same.
// Without this, a good result with its authority level became a fault.
export function ruleQuoteFinder(text: string): ReturnType<typeof specQuoteFinder> {
  const find = specQuoteFinder(text);
  if (!text.trimStart().startsWith("|") || !/["“”]/.test(text)) return find;
  const finders = [
    text.split("|").map((cell) => cell.replace(/["“”].*$/su, " ")).join("|"),
    text.replace(/["“][^"“”|]*["”]/gu, " "),
    text.replace(/\s*["“][^"“”|]*["”]\s*[,;]?\s*/gu, " "),
  ].map(specQuoteFinder);
  const row = { start: text.search(/\S/), end: text.trimEnd().length };
  return (quote) => find(quote) ?? (finders.some((one) => one(quote) !== null) ? row : null);
}
