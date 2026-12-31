// The words of a question or of a requested item, for a match in code.

// The word with no plural "s", such as "covers" and "cover". "status", "gross", and "gas" stay.
const single = (word: string) => (word.length > 3 && /[^su]s$/.test(word) ? word.slice(0, -1) : word);

export const wordsOf = (text: string): string[] => (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).map(single);

// True when the text has each of the words. No word is no match.
export function hasWords(text: string, words: readonly string[]): boolean {
  const own = new Set(wordsOf(text));
  return words.length > 0 && words.every((word) => own.has(word));
}
