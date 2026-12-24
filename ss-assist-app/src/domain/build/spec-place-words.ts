import type { Checklist, ChecklistItem } from "./spec-checklist";
import { contentWords, plainWords } from "./spec-texts";

// What the words of a specification say about the place of a cover (slice 11 Task 33): one time for the policy, or in each
// item of a table. Code reads clear words only. All other words give "unclear".

export type PlaceWords = "policy" | "each" | "unclear";

const POLICY = [
  String.raw`\b(?:whole|entire) policy\b`,
  String.raw`\bpolicy (?:level|wide)\b`,
  String.raw`\b(?:per|for the|one time for each|once for each) policy\b(?! (?:period|term|year|holder|wording|fee|number|document))`,
  String.raw`\ball (?:the )?(?:\w+ ){1,3}(?:together|combined|as a whole|in total)\b`,
  String.raw`\b(?:one|single) (?:\w+ ){1,4}(?:for|across) all\b`,
].map((source) => new RegExp(source));
const NEGATED = /\b(?:not|never|no longer|instead of|rather than)(?: \w+){0,3} ?$/;
// The sentence is about the price or the decision, such as "The discount applies to the whole policy".
const OTHER_SUBJECT = /\b(?:premiums?|rated?|rates|discounts?|loadings?|excess(?:es)?|fees?|charges?|refer(?:s|red|rals?)?|declin\w*|endorse\w*|cancel\w*)\b/;
const EXCEPTION = /\b(?:except|excluding|unless|other than|apart from|but not)\b/;
// The sentence speaks of the covers of its section and names none of them.
const ALL_COVERS = /\b(?:these|all|each of the|the following|the|both) (?:\w+ ){0,2}(?:covers|questions)\b|\bthis section\b/;
// Words that each cover can have, so they do not name one.
const NOT_A_NAME = new Set(["cover", "required", "require", "insured", "insurance", "insure", "want", "wanted", "need", "needed", "include", "included", "selected", "optional"]);

const sentencesOf = (text: string) => text.split(/(?<=[.;!?])\s+|\n/).map(plainWords).filter((sentence) => sentence !== "");
const isSaid = (sentence: string, pattern: RegExp) => [...sentence.matchAll(new RegExp(pattern, "g"))].some(({ index }) => !NEGATED.test(sentence.slice(0, index)));

// The words for one item of the table, from the text of the table: "Properties" gives "property".
const stem = (word: string) => word.replace(/ies$/, "y").replace(/s$/, "");
const itemNouns = (tableText: string) => new Set([...plainWords(tableText).split(" ").map(stem), "item"]);

function readSentence(sentence: string, nouns: ReadonlySet<string>): PlaceWords {
  if (OTHER_SUBJECT.test(sentence) || EXCEPTION.test(sentence)) return "unclear";
  const each = [...sentence.matchAll(/\b(?:per|each|every) (\w+)/g)].filter(([, noun]) => nouns.has(stem(noun!)));
  const isEach = each.some(({ index }) => !NEGATED.test(sentence.slice(0, index)));
  const isPolicy = POLICY.some((pattern) => isSaid(sentence, pattern)) || (each.length > 0 && !isEach);
  return isEach === isPolicy ? "unclear" : isPolicy ? "policy" : "each";
}

// A cell such as "Level: Policy" gives its place with one word.
const PLACE_HEADING = /\b(?:level|basis|scope|applies|asked|place)\b/i;
const cellsOf = ({ text, notes, other }: ChecklistItem) => [text, notes ?? "", ...other.map(({ heading, text: cell }) => (PLACE_HEADING.test(heading) && /^\w+$/.test(cell.trim()) ? `per ${cell}` : cell))];

export type CoverWords = {
  text: string;
  sectionId: string;
  // The row of the cover, and the rows of the amounts that depend on it.
  rows: readonly ChecklistItem[];
  tableText: string;
};

// The rows of the cover and of its amounts count, and each sentence outside the lists that names the cover. A sentence of its
// own section also counts when it speaks of all the covers there. When one sentence is clear for the policy, the result is
// "policy", also when another one says "each", because the cover then stays where the reply put it.
export function placeWords(checklist: Checklist, { text, sectionId, rows, tableText }: CoverWords): PlaceWords {
  const nouns = itemNouns(tableText);
  const name = [...contentWords(text)].filter((word) => !NOT_A_NAME.has(word));
  const isNamed = (sentence: string) => name.length > 0 && name.every((word) => contentWords(sentence).has(word));
  const outside = checklist.sections.flatMap((section) =>
    [section.title, ...section.notRead.map((part) => part.text)].flatMap(sentencesOf).filter((sentence) => isNamed(sentence) || (section.sectionId === sectionId && ALL_COVERS.test(sentence))),
  );
  const found = [...rows.flatMap(cellsOf).flatMap(sentencesOf), ...outside].map((sentence) => readSentence(sentence, nouns));
  return found.includes("policy") ? "policy" : found.includes("each") ? "each" : "unclear";
}
