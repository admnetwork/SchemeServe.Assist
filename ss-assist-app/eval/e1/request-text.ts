// Text helpers for the tests of the E1 cases. They check what a request states. They do not score a reply.

// Lower case, with each run of white space as one space.
function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// True when the request holds the phrase as whole words. Case and runs of white space have no effect.
// A letter or a digit must not touch the phrase at either end, so "No" does not match "not" or "know".
export function says(request: string, phrase: string): boolean {
  const words = normalize(phrase);
  if (words.length === 0) return false;
  return new RegExp(`(^|[^a-z0-9])${escape(words)}($|[^a-z0-9])`).test(normalize(request));
}

// The words of a form name in lower case, for example "floor area" for "FloorArea".
export function wordsOf(formName: string): string {
  return normalize(formName.replace(/([a-z0-9])([A-Z])/g, "$1 $2"));
}
