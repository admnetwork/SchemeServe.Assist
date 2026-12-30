// The words of a person that do not ask for something, although they name it (slice 13 Task 17): a negative directly before it, or a
// question about it. Code reads only the near forms. When it is not clear, the caller asks, because a needless question is better than
// a wrong action.

// "do not decline", "don't put it on cover", "why not lapse". A comma or a full stop ends it, so "do not wait, decline it" asks.
const NEGATIVE = "(?:not|never|cannot|dont|\\p{L}+n['\\u2019]t)";
const SMALL_WORDS = "(?: (?:ever|yet|just|please|we|you|i|want|to|be))*";
const SET_VERB = "(?: (?:put|set|mark|move|change|make)(?: (?:it|this|that|one|the|case|status|\\d+|of|back|to|as|at|in))*)?";
const NEGATIVE_BEFORE = new RegExp(`(?<![\\p{L}\\p{N}])${NEGATIVE}${SMALL_WORDS}${SET_VERB} $`, "iu");
// The text before the words that code looks at. It keeps the work small for a long message.
const BEFORE = 80;

const POLITE_START = "\\W*(?:(?:and|so|but|ok|okay|hi|hello|please|sorry)\\b\\W*)?";
// "Can you" and "could you" are not here, because they ask for the action.
const WITH_MARK = new RegExp(`^${POLITE_START}(?:what|which|who|when|where|why|how|do (?:we|i)|did|does|should|shall|is|are|was|were|has|have|had)\\b[^]*\\?$`, "iu");
const WITHOUT_MARK = new RegExp(`^${POLITE_START}(?:do (?:we|i)|(?:did|does|should|shall|is|are|was|were|has|have|had) (?:we|i|it|this|that|the|they|he|she|you))\\b`, "iu");

// A condition, such as "if I decline it". The words after its comma can be a request.
const IN_CONDITION = new RegExp(`^${POLITE_START}if\\b(?![^]*(?:,|\\bthen\\b))`, "iu");

export const oneLine = (text: string): string => text.replace(/\s+/g, " ");

// The words of the person only, on one line. Words in quotation marks, a line that starts with ">", and the text after a colon can be
// from another person, such as a pasted mail. A quotation mark with no end hides the rest.
export function ownWords(text: string): string {
  const doubled = text.replace(/^[ \t]*>.*$/gm, " ").replace(/(?<![\p{L}\p{N}])"[^"]*(?:"|$)|\u201c[^\u201d]*(?:\u201d|$)/gu, " ");
  const straight = hidePairs(doubled, /(?<![\p{L}\p{N}])'[^]*?'(?![\p{L}\p{N}])/gu, /'(?![\p{L}\p{N}])/gu);
  const own = hidePairs(straight, /\u2018[^]*?\u2019(?![\p{L}\p{N}])/gu, /\u2019(?![\p{L}\p{N}])/gu);
  return oneLine(own.replace(/:(?:\s[^]*)?$/, " "));
}

// A single mark can be an apostrophe, so a pair needs its end. After the last end there is no pair, and to look for one from each mark
// takes too long in a long text.
function hidePairs(text: string, pair: RegExp, end: RegExp): string {
  const last = ([...text.matchAll(end)].at(-1)?.index ?? -1) + 1;
  return text.slice(0, last).replace(pair, " ") + text.slice(last);
}

const isQuestion = (sentence: string): boolean => WITH_MARK.test(sentence.trim()) || WITHOUT_MARK.test(sentence);

// The place where the sentence that holds this index starts.
export const sentenceStart = (flat: string, index: number): number => (index === 0 ? 0 : Math.max(...[".", "!", "?"].map((mark) => flat.lastIndexOf(mark, index - 1))) + 1);

// True when the words of flat at this place ask for the thing that they name. flat comes from oneLine.
export function asksAt(flat: string, index: number): boolean {
  if (NEGATIVE_BEFORE.test(flat.slice(Math.max(0, index - BEFORE), index))) return false;
  const start = sentenceStart(flat, index);
  if (IN_CONDITION.test(flat.slice(start, index))) return false;
  const rest = flat.slice(index).search(/[.!?]/);
  return !isQuestion(flat.slice(start, rest === -1 ? undefined : index + rest + 1));
}
