import { withoutImages } from "../ingest/convert-marks";
import { MAX_PLAN_SECTIONS } from "./spec-index";
import { specQuotePlaces } from "./spec-quote";
import { cutsIn, specBlocks, type SpecBlock } from "./spec-rule-text";
import { headingText, isContent, linesOf, type SpecSection } from "./spec-sections";
import { MAX_PART_CHARS } from "./spec-suggest-parts";

// The sections of a long specification with no heading (slice 11 Task 35). specSections gives one section, Start, for such a
// text (startOnly). A model then gives the places where a new subject starts, each as a quote with a title. Code finds each quote
// and cuts there. The model never gives a copy of the text, so no word can change. With no usable place, code cuts at paragraphs.
//
// Every character of the text is in exactly one section, as in spec-sections.ts. The same input gives the same sections.

// Add 1 for each change that can cut a text at another place or give another title. The input hash of E4 has it, so a run never mixes the
// sections of two versions (e4InputHash in eval/prompt.ts).
export const DIVISION_VERSION = 3;

// A quote with more places than this names no place. It also limits the time of the search.
const MAX_QUOTE_PLACES = 50;
// The last line of a paragraph of a PDF is mostly shorter than this share of the longest line.
const SHORT_LINE = 0.85;

// The size of a piece that code cuts. The longest section of the specification that the gate runs of E4 measured has 3,493
// characters, so a longer section has no measured result. A much smaller piece would cut a subject in more parts.
export const SAFE_SECTION_CHARS = 4000;
// The last piece can have a few more characters, so that no very small piece is left at the end.
export const LAST_PIECE_CHARS = 1.25 * SAFE_SECTION_CHARS;
// A subject of the model stays whole up to this size, because its questions belong together. It is the size of a part of the
// calls that suggest questions, so these calls do not have to split a section.
export const LONG_SUBJECT_CHARS = MAX_PART_CHARS;

export const MAX_SUBJECT_TITLE_CHARS = 100;
// A section with more subjects names them all, up to this size. The plan call takes at most 500 characters, and a part adds its first words.
const MAX_JOINED_TITLE_CHARS = 3 * MAX_SUBJECT_TITLE_CHARS;
const FIRST_WORDS_CHARS = 60;

// The first words of a place where a new subject starts, and the title of the subject.
export type SubjectStart = { quote: string; title: string };

const words = (description: string) => ({ type: "string", minLength: 1, description });
export const SUBJECTS_SCHEMA: Record<string, unknown> = {
  type: "object",
  description: "The places in the specification where a new subject starts.",
  properties: {
    subjects: {
      type: "array",
      description: "One item for each subject, in the order of the text.",
      items: {
        type: "object",
        description: "One subject.",
        properties: { quote: words("The exact first words of the subject in the text."), title: words("A short title that says what the part holds.") },
        required: ["quote", "title"],
        additionalProperties: false,
      },
    },
  },
  required: ["subjects"],
  additionalProperties: false,
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function isStart(value: unknown): value is SubjectStart {
  return isObject(value) && Object.keys(value).length === 2 && typeof value.quote === "string" && typeof value.title === "string";
}

// Reads the shape of a reply strictly. divideText checks each quote and each title.
export function parseSubjects(value: unknown): { ok: true; starts: SubjectStart[] } | { ok: false } {
  if (!isObject(value) || Object.keys(value).length !== 1 || !Array.isArray(value.subjects) || !value.subjects.every(isStart)) return { ok: false };
  return { ok: true, starts: value.subjects.map(({ quote, title }) => ({ quote, title })) };
}

// by is "model" when at least one place of the model is in use. notPlaced counts the places with no section of their own: the quote is
// not at one clear place, it is in a table under its header, or it is in the same sentence as the place before it. When code knows the
// place, the title of the section also names that subject, so no text has only the title of an earlier subject.
export type Division = { sections: SpecSection[]; by: "model" | "code"; notPlaced: number };

type Cut = { at: number; title: string };

const cutWords = (text: string, most: number) => {
  if (text.length <= most) return text;
  const space = text.lastIndexOf(" ", most);
  return `${space > 0 ? text.slice(0, space) : [...text].slice(0, most / 2).join("")}…`;
};
const oneLine = (text: string) => text.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();

// The count of the items at or before a place, in a list in the order of the places.
function countUpTo<T>(list: readonly T[], place: number, placeOf: (item: T) => number): number {
  let [low, high] = [0, list.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (placeOf(list[middle]!) <= place) low = middle + 1;
    else high = middle;
  }
  return low;
}

const ABBREVIATION = /(?:^|[^\p{L}])(?:e\.g|i\.e|etc|approx|incl|no|nos|mr|mrs|ms|dr|st|vs)\.$/iu;

// A PDF has no empty line after a list, so its next paragraph is in the block of the last item. The paragraph starts at a line that goes
// back to the column of the item, starts with no small letter, and follows the end of a sentence.
function withoutParagraph(text: string, block: SpecBlock): SpecBlock[] {
  if (block.kind !== "item") return [block];
  const column = block.start - (text.lastIndexOf("\n", block.start - 1) + 1);
  const next = [...text.slice(block.start, block.end).matchAll(/[.!?]["'”’)\]]*[ \t]*\r?\n(?=([ \t]*)[^\s\p{Ll}])/gu)].find((found) => found[1]!.length <= column);
  if (next === undefined) return [block];
  const start = block.start + next.index + next[0].length;
  return [{ ...block, end: start }, { ...block, kind: "text", start }];
}

const isTableRow = (block: SpecBlock | undefined) => block?.kind === "row" || block?.kind === "header" || block?.kind === "line";
// A row with only a first cell, directly above the header of a table, is the title of the table.
const isTitleRow = (block: SpecBlock | undefined) => block?.kind === "row" && block.cells.length > 1 && block.cells[0] !== "" && block.cells.slice(1).every((cell) => cell === "");

function dividerOf(text: string) {
  const lines = linesOf(text).filter((line) => !line.mark && isContent(line.text));
  const blocks = specBlocks(text, "").flatMap((block) => withoutParagraph(text, block));
  // The start of each line, and its first letter or digit.
  const lineStarts = linesOf(text).map(({ at, text: line }) => ({ at, first: at + (/[\p{L}\p{N}]/u.exec(line)?.index ?? line.length) }));
  const lineOf = (at: number) => lineStarts[countUpTo(lineStarts, at, (line) => line.at) - 1]!;
  const lineStart = (at: number) => lineOf(at).at;
  // The starts of the lines where a block can start a section. A bold line stays with the text after it.
  const paragraphsInItems = blocks.filter(({ kind, start }, index) => kind === "text" && blocks[index - 1]?.end === start).map(({ start }) => lineStart(start));
  // A row with no header above it has lost the meaning of its cells, so no cut is inside a table.
  const inTable = new Set(blocks.filter((block, index) => (block.kind === "header" ? isTitleRow(blocks[index - 1]) : isTableRow(block) && isTableRow(blocks[index - 1]))).map(({ start }) => lineStart(start)));
  const blockCuts = [...cutsIn(text, "", Number.POSITIVE_INFINITY), ...paragraphsInItems].filter((cut) => !inTable.has(cut)).sort((a, b) => a - b);
  const isBlockCut = new Set(blockCuts);

  // The lines with content of a part of the text. The part can start or end inside a long line.
  const contentIn = (from: number, to: number) =>
    lines.filter((line) => line.at < to && line.at + line.text.length > from).map((line) => line.text.slice(Math.max(from - line.at, 0), to - line.at)).filter(isContent);
  // The sign at the end makes the title different from each line of the text. A line that equals the title of its section is
  // a title for the units of slice 18, and not a rule.
  const firstWords = (from: number, to: number) => {
    let found = "";
    for (const line of contentIn(from, to)) {
      if (found.length > FIRST_WORDS_CHARS) break;
      found = `${found} ${oneLine(withoutImages(headingText(line)).replace(/^\s*[-*+•‣◦▪–]\s+/, "").replace(/\|/g, " "))}`.trim();
    }
    const short = cutWords(found, FIRST_WORDS_CHARS);
    return short.endsWith("…") ? short : `${short}…`;
  };

  // Each place after the end of a sentence in a block. "e.g. " does not end a sentence.
  const sentenceStarts = blocks
    .filter(({ kind }) => kind === "text")
    .flatMap(({ start, end }) => [...text.slice(start, end).matchAll(/[.!?]["'”’)\]]*\s+(?=\S)/g)].filter(({ index }) => !ABBREVIATION.test(text.slice(Math.max(start + index - 6, start), start + index + 1))).map(({ 0: found, index }) => start + index + found.length));
  const isSentenceStart = new Set(sentenceStarts);
  // A line of a PDF can start inside a sentence. It then has a small letter, and the line before it has no full stop.
  const startsLine = (at: number, block: SpecBlock) => at <= lineOf(at).first && (at <= block.start || isSentenceStart.has(lineOf(at).at) || !/^\p{Ll}/u.test(text.slice(at, at + 2)));

  // The place of a section that starts at a quote, or null for a row inside a table.
  const cutAt = (at: number): number | null => {
    const block = blocks.filter(({ start }) => start <= at).at(-1);
    const isRow = block !== undefined && at < block.end && isTableRow(block);
    if (isRow && block.kind !== "header" && inTable.has(lineStart(block.start))) return null;
    // A list item is one unit, so the section starts with the item.
    if (block?.kind === "item" && at < block.end) at = block.start;
    // A quote inside a line starts a section when it follows the end of a sentence. If not, the section starts with its sentence.
    if (!isRow && block !== undefined && at < block.end && !startsLine(at, block)) {
      const sentence = sentenceStarts[countUpTo(sentenceStarts, at, (place) => place) - 1] ?? 0;
      if (sentence > block.start) return sentence;
      at = block.start;
    }
    const line = lineStart(isRow ? block.start : at);
    if (block !== undefined && line > lineStart(block.start)) return line;
    return isBlockCut.has(line) ? line : (blockCuts.filter((cut) => cut < line).at(-1) ?? 0);
  };

  // The places of code, in the order of preference: a paragraph, another block, a line after the short last line of a paragraph, a line
  // after a full stop, a line, a sentence, a word. No place is inside a table or a list item, so a long one stays whole.
  const blockAt = new Map(blocks.map((block, index) => [lineStart(block.start), { block, before: blocks[index - 1] }]));
  const endsWithColon = (block: SpecBlock | undefined) => block !== undefined && /:\**$/.test(text.slice(block.start, block.end).trimEnd());
  const paragraphs = blockCuts.filter((cut) => {
    const { block, before } = blockAt.get(cut) ?? {};
    return block !== undefined && block.kind !== "item" && block.kind !== "row" && !endsWithColon(before);
  });
  const inBlocks = (pattern: RegExp) =>
    blocks.filter(({ kind }) => kind === "text").flatMap(({ start, end }) => [...text.slice(start, end).matchAll(pattern)].map(({ 0: found, index }) => start + index + found.length));
  const [fullStopLines, linesInBlocks, sentences, spaces] = [inBlocks(/[.!?]["'”’)\]]*[ \t]*\r?\n/g), inBlocks(/\n/g), inBlocks(/[.!?]["'”’)\]]*[ \t]+(?=\S)/g), inBlocks(/(?<=[ \t])(?=\S)/g)];
  // A bold line is a block of its own, and its start is not in blockCuts when the line before it is also bold.
  const ownLines = blocks.filter(({ kind }) => kind === "text" || kind === "item" || kind === "title").map(({ start }) => lineStart(start));
  const allLines = [...new Set([...linesInBlocks, ...ownLines])].sort((a, b) => a - b);
  // A PDF has no empty line between two paragraphs.
  const longest = lines.reduce((most, line) => Math.max(most, line.text.trimEnd().length), 0);
  const shortEnds = fullStopLines.filter((cut) => cut - lineStart(cut - 1) - 1 <= SHORT_LINE * longest);

  const nextCut = (from: number, to: number): number | null => {
    const lastIn = (places: readonly number[], share: number) => places.filter((place) => place > from && place >= from + share * SAFE_SECTION_CHARS && place <= from + SAFE_SECTION_CHARS && place < to).at(-1);
    return (
      lastIn(paragraphs, 0.5) ?? lastIn(blockCuts, 0.5) ?? lastIn(blockCuts, 0.25) ?? lastIn(shortEnds, 0.5) ??
      lastIn(fullStopLines, 0.5) ?? lastIn(allLines, 0.5) ?? lastIn(sentences, 0.5) ?? lastIn(spaces, 0.5) ??
      lastIn(blockCuts, 0) ??
      // The next block is longer than a section, and it is a table, a list item, or one word.
      blockCuts.find((place) => place > from && place < to) ?? null
    );
  };
  const piecesOf = (from: number, to: number): number[] => {
    const cuts = [from];
    while (to - cuts.at(-1)! > LAST_PIECE_CHARS) {
      const next = nextCut(cuts.at(-1)!, to);
      if (next === null) break;
      cuts.push(next);
    }
    return cuts;
  };

  // Joins each part with no content to the part before it, and an empty first part to the next one.
  const withContent = <T extends { at: number }>(cuts: readonly T[], to: number): T[] => {
    const kept = cuts.filter(({ at }, index) => contentIn(at, cuts[index + 1]?.at ?? to).length > 0);
    return kept.length === 0 ? cuts.slice(0, 1) : kept.map((cut, index) => (index === 0 ? { ...cut, at: cuts[0]!.at } : cut));
  };

  return { cutAt, firstWords, piecesOf, withContent, isLineStart: (at: number) => at <= lineOf(at).first };
}

// The places of the quotes in the text, in the order of the reply, or null for a quote with no clear place. A quote with more places
// takes the one between the clear places of the subjects before it and after it. A place at the start of a line comes first.
function placesOf(text: string, starts: readonly SubjectStart[], isLineStart: (at: number) => boolean): (number | null)[] {
  const find = specQuotePlaces(text, MAX_QUOTE_PLACES);
  const all = starts.map(({ quote }) => {
    const places = find(quote).map(({ start }) => start);
    const atLine = places.filter(isLineStart);
    return atLine.length > 0 ? atLine : places;
  });
  return all.map((places, index) => {
    if (places.length <= 1) return places[0] ?? null;
    const after = all.slice(0, index).filter((one) => one.length === 1).at(-1)?.[0] ?? -1;
    const before = all.slice(index + 1).find((one) => one.length === 1)?.[0] ?? text.length;
    const between = places.filter((place) => place > after && place < before);
    return between.length === 1 ? between[0]! : null;
  });
}

// starts is null when there is no reply of the model that code can read.
export function divideText(text: string, starts: readonly SubjectStart[] | null): Division {
  const { cutAt, firstWords, piecesOf, withContent, isLineStart } = dividerOf(text);
  // The titles of each section, in the order of the text. A place in a table has no section of its own.
  const subjects = new Map<number, string[]>();
  const inTables: { place: number; title: string }[] = [];
  let notPlaced = 0;
  const placed = placesOf(text, starts ?? [], isLineStart).flatMap((place, index) => (place === null ? [] : [{ place, title: cutWords(oneLine(starts![index]!.title), MAX_SUBJECT_TITLE_CHARS) }]));
  notPlaced += (starts?.length ?? 0) - placed.length;
  for (const { place, title } of placed.sort((a, b) => a.place - b.place)) {
    const at = cutAt(place);
    if (at === null) inTables.push({ place, title });
    else if (subjects.has(at)) subjects.get(at)!.push(title);
    else subjects.set(at, [title]);
  }
  const joined = (titles: readonly string[]) => cutWords([...new Set(titles.filter((title) => title !== ""))].join(" and "), MAX_JOINED_TITLE_CHARS);

  const sectionsOf = (cuts: readonly Cut[]): SpecSection[] =>
    cuts.map(({ at, title }, index) => {
      const end = cuts[index + 1]?.at ?? text.length;
      return { id: `section-${index + 1}`, title, start: at, end, text: text.slice(at, end), isMadeTitle: true };
    });
  // The title of a piece has the count of the pieces. So the plan call does not take the first piece for a short introduction.
  const piecesWith = (from: number, to: number, title: string): Cut[] => {
    const pieces = withContent(piecesOf(from, to).map((at) => ({ at })), to);
    if (pieces.length === 1) return [{ at: from, title: title === "" ? firstWords(from, to) : title }];
    return pieces.map(({ at }, index) => ({ at, title: `${title === "" ? "Part" : `${title}, part`} ${index + 1} of ${pieces.length}: ${firstWords(at, pieces[index + 1]?.at ?? to)}` }));
  };

  if (subjects.size > 0) {
    const found = [...subjects].map(([at, titles]) => ({ at, titles })).sort((a, b) => a.at - b.at);
    const kept = withContent(found[0]!.at === 0 ? found : [{ at: 0, titles: [] }, ...found], text.length);
    const cuts = kept.map(({ at, titles }, index) => {
      const to = kept[index + 1]?.at ?? text.length;
      const inside = inTables.filter(({ place }) => place >= at && place < to).map(({ title }) => title);
      return { at, title: joined([...titles, ...inside]) };
    });
    notPlaced = starts!.length - kept.filter(({ titles }) => titles.length > 0).length;
    const sections = cuts.flatMap(({ at, title }, index) => {
      const to = cuts[index + 1]?.at ?? text.length;
      return to - at > LONG_SUBJECT_CHARS ? piecesWith(at, to, title) : [{ at, title: title === "" ? firstWords(at, to) : title }];
    });
    if (sections.length <= MAX_PLAN_SECTIONS) return { sections: sectionsOf(sections), by: "model", notPlaced };
  }
  return { sections: sectionsOf(piecesWith(0, text.length, "")), by: "code", notPlaced };
}
