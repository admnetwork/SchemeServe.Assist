// The words of a question or of a requested item, for a match in code.

// The word with no plural "s", such as "covers" and "cover". "status", "gross", and "gas" stay.
const single = (word: string) => (word.length > 3 && /[^su]s$/.test(word) ? word.slice(0, -1) : word);

export const wordsOf = (text: string): string[] => (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).map(single);

const NO_SINGULAR = new Set(["premises", "contents", "works", "goods", "series", "species", "means", "news", "belongings", "earnings"]);
// "Insured properties" gives "Insured property". A name that code does not know stays as it is.
export function singularOf(text: string): string {
  const last = /[A-Za-z]+$/.exec(text)?.[0];
  if (last === undefined || NO_SINGULAR.has(last.toLowerCase())) return text;
  const one = /[a-z]{3}ies$/i.test(last) ? last.replace(/ies$/i, "y") : /(?:ss|x|ch|sh)es$/i.test(last) ? last.slice(0, -2) : /[a-z]{2}[^siu]s$/i.test(last) ? last.slice(0, -1) : last;
  return `${text.slice(0, -last.length)}${one}`;
}

// True when the text has each of the words. No word is no match.
export function hasWords(text: string, words: readonly string[]): boolean {
  const own = new Set(wordsOf(text));
  return words.length > 0 && words.every((word) => own.has(word));
}
