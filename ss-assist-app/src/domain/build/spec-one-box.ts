import { contentWords } from "./spec-texts";

// "We want one box for the name, the size, and the colour of the boat" asks for one question, and a model can list one question for each thing. The
// build with the one box then has false faults for the other things (slice 11 Task 35). Code joins them only when the words are clear.

const BOX = /\b(?:one|a single|1) (?:(?:free|text|large|big|open|combined|single) ){0,3}(?:box|field|question|answer) (?:for|that (?:holds|has|covers|takes|gives|asks for)|to hold|holding|with|covering)\s+/gi;
const LIST_END = /[.;:!?()|]|\n\s*\n/;
// A list with such a word can be about more than one box.
const NOT_CLEAR = /\b(?:each|every|all|another|other|others|separate|own|box|boxes|field|fields|question|questions|we|you|they|it|if|when|where|unless|but|not|or|yes|no)\b/i;

const SEPARATOR = /,\s*(?:and\s+)?|\s+and\s+/g;
// A part with its own subject and verb, such as "a surveyor will check it", is a second statement. "Whether it can float" is a thing.
const STATEMENT = /^(?:then\s+)?(?:(?:we|you|they|it|i|he|she|there)\s+\w|(?:(?!(?:that|which|who|whose|whether|what|when|where|how|if)\b)[\w'-]+\s+){1,5}(?:will|shall|must|should|can|may|is|are|was|were|has|have|does|do)\b)/i;
// A second statement with such a word can say that the things have more than one box.
const OTHER_BOX = /\b(?:each|every|separate|own|another|other|others|box|boxes|field|fields|question|questions|but|not)\b/i;

// The list without the second statement after it. The result is null when that statement can change the list.
function withoutStatement(list: string): string | null {
  const at = [...list.matchAll(SEPARATOR)].find((found) => STATEMENT.test(list.slice(found.index + found[0].length)));
  if (at === undefined) return list;
  return OTHER_BOX.test(list.slice(at.index)) ? null : list.slice(0, at.index).trimEnd();
}

// start and end are the place of the list in the text. things has the words of each thing.
export type OneBox = { start: number; end: number; text: string; things: ReadonlySet<string>[] };

export function oneBoxes(text: string): OneBox[] {
  return [...text.matchAll(BOX)].flatMap((found): OneBox[] => {
    const start = found.index + found[0].length;
    const list = withoutStatement(text.slice(start).split(LIST_END, 1)[0]!.trimEnd());
    if (list === null || NOT_CLEAR.test(list)) return [];
    // "The colour of the boat" is the thing "colour". The words after "of" can belong to each thing.
    const things = list.split(SEPARATOR).map((part) => contentWords(part.split(/\s+(?:of|for|in|on|at)\s+/, 1)[0]!));
    return things.length < 2 || things.some((words) => words.size === 0) ? [] : [{ start, end: start + list.length, text: list.replace(/\s+/g, " "), things }];
  });
}

// The indexes of the things that a question names.
export function thingsIn({ things }: OneBox, question: string): number[] {
  const words = contentWords(question);
  return things.flatMap((thing, index) => ([...thing].every((word) => words.has(word)) ? [index] : []));
}

// "the name, the size, and the colour of the boat" gives "Name, size, and colour of the boat".
export function boxText({ text }: OneBox): string {
  const words = text.replace(/(^|, (?:and )?| and )(?:the|an?|their|its) /gi, "$1");
  return `${words[0]!.toUpperCase()}${words.slice(1)}`;
}
