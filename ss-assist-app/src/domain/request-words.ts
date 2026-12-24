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

export const oneLine = (text: string): string => text.replace(/\s+/g, " ");

const isQuestion = (sentence: string): boolean => WITH_MARK.test(sentence.trim()) || WITHOUT_MARK.test(sentence);

// True when the words of flat at this place ask for the thing that they name. flat comes from oneLine.
export function asksAt(flat: string, index: number): boolean {
  if (NEGATIVE_BEFORE.test(flat.slice(Math.max(0, index - BEFORE), index))) return false;
  const start = Math.max(...[".", "!", "?"].map((mark) => flat.lastIndexOf(mark, index - 1))) + 1;
  const rest = flat.slice(index).search(/[.!?]/);
  return !isQuestion(flat.slice(index === 0 ? 0 : start, rest === -1 ? undefined : index + rest + 1));
}
