// The words of a question or of a requested item, for a match in code.

// The word with no plural "s", such as "covers" and "cover". "status", "gross", and "gas" stay.
const single = (word: string) => (word.length > 3 && /[^su]s$/.test(word) ? word.slice(0, -1) : word);

// The words of a count that say nothing: "How many dogs are there?" is "Number of dogs".
const COUNT_FILLERS = /\b(?:are|is|there|do|does|you|have|the)\b/gi;
export const countText = (text: string): string => text.replace(/\bhow many\b(.*)/is, (_, rest: string) => `number of${rest.replace(COUNT_FILLERS, "")}`);

export const wordsOf = (text: string): string[] => (countText(text).toLowerCase().match(/[a-z0-9]+/g) ?? []).map(single);

// A text with only its words, so that two texts can be compared. "Broker's" is "broker".
export const plainOf = (text: string): string => wordsOf(text.replace(/['\u2019]s\b/gi, "")).join(" ");

// The things that a table of an insurance scheme usually lists, with the name of one of them. The list is closed, because English has no
// safe rule: "Buses" and "Movies" would give a word that does not exist.
const ONE_OF = new Map(["address", "animal", "building", "claim", "director", "driver", "employee", "kennel", "location", "partner", "property", "risk", "site", "trailer", "unit", "vehicle"].map((one) => [one.endsWith("y") ? `${one.slice(0, -1)}ies` : one.endsWith("s") ? `${one}es` : `${one}s`, one] as const));
const THINGS = new Set([...ONE_OF.values(), "premises"]);
const QUALIFIER = /^(?:the|your|insured|additional|named|commercial|residential)$/i;
// "Insured properties" and "Property schedule" give "Insured property" and "Property". A name that code does not know stays as it is.
export function singularOf(text: string): string {
  const name = text.trim().replace(/^(?:schedule|list) of /i, "").replace(/ (?:schedule|list)$/i, "");
  const words = name.split(" ");
  const last = (words.pop() ?? "").toLowerCase();
  const one = ONE_OF.get(last) ?? last;
  if (!THINGS.has(one) || !words.every((word) => QUALIFIER.test(word))) return text;
  const whole = [...words, one].join(" ");
  return whole.charAt(0).toUpperCase() + whole.slice(1);
}

// True when the text has each of the words. No word is no match.
export function hasWords(text: string, words: readonly string[]): boolean {
  const own = new Set(wordsOf(text));
  return words.length > 0 && words.every((word) => own.has(word));
}
