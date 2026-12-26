import { IMAGE_MARK } from "../ingest/convert-marks";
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

// The size of a piece that code cuts. The longest section of the specification that the gate runs of E4 measured has 3,493
// characters, so a longer section has no measured result. A much smaller piece would cut a subject in more parts.
export const SAFE_SECTION_CHARS = 4000;
// The last piece can have a few more characters, so that no very small piece is left at the end.
export const LAST_PIECE_CHARS = 1.25 * SAFE_SECTION_CHARS;
// A subject of the model stays whole up to this size, because its questions belong together. It is the size of a part of the
// calls that suggest questions, so these calls do not have to split a section.
export const LONG_SUBJECT_CHARS = MAX_PART_CHARS;

export const MAX_SUBJECT_TITLE_CHARS = 100;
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

// by is "model" when at least one place of the model is in use. notPlaced counts the places that code refused, because the quote
// is not at one clear place, or is in a table under its header.
export type Division = { sections: SpecSection[]; by: "model" | "code"; notPlaced: number };

type Cut = { at: number; title: string };

const cutWords = (text: string, most: number) => {
  if (text.length <= most) return text;
  const space = text.lastIndexOf(" ", most);
  return `${space > 0 ? text.slice(0, space) : [...text].slice(0, most / 2).join("")}…`;
};
const oneLine = (text: string) => text.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();

function dividerOf(text: string) {
  const lines = linesOf(text).filter((line) => !line.mark && isContent(line.text));
  const blocks = specBlocks(text, "");
  const lineStart = (at: number) => (at === 0 ? 0 : text.lastIndexOf("\n", at - 1) + 1);
  // The starts of the lines where a block can start a section. A bold line stays with the text after it.
  const blockCuts = cutsIn(text, "", Number.POSITIVE_INFINITY);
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
      found = `${found} ${oneLine(headingText(line).replace(IMAGE_MARK, "").replace(/^\s*[-*+•‣◦▪–]\s+/, "").replace(/\|/g, " "))}`.trim();
    }
    const short = cutWords(found, FIRST_WORDS_CHARS);
    return short.endsWith("…") ? short : `${short}…`;
  };

  // The place of a section that starts at a quote, or null. A row under a header needs the header, so no section starts there.
  const cutAt = (at: number): number | null => {
    const block = blocks.filter(({ start }) => start <= at).at(-1);
    const isRow = block !== undefined && at < block.end && (block.kind === "row" || block.kind === "header" || block.kind === "line");
    if (isRow && block.header.length > 0) return null;
    const line = lineStart(isRow ? block.start : at);
    if (block !== undefined && line > lineStart(block.start)) return line;
    return isBlockCut.has(line) ? line : (blockCuts.filter((cut) => cut < line).at(-1) ?? 0);
  };

  // The places of code, in the order of preference: a paragraph, another block, a line after a full stop, a line, a sentence, a word.
  // rows has the rows under a header. A cut there takes the header from the rows, so it comes last.
  const blockAt = new Map(blocks.map((block, index) => [lineStart(block.start), { block, before: blocks[index - 1] }]));
  const endsWithColon = (block: SpecBlock | undefined) => block !== undefined && /:\**$/.test(text.slice(block.start, block.end).trimEnd());
  const rows = blockCuts.filter((cut) => (blockAt.get(cut)?.block.header.length ?? 0) > 0);
  const underHeader = new Set(rows);
  const starts = blockCuts.filter((cut) => !underHeader.has(cut));
  const paragraphs = starts.filter((cut) => {
    const { block, before } = blockAt.get(cut) ?? {};
    return block !== undefined && block.kind !== "item" && block.kind !== "row" && !endsWithColon(before);
  });
  const inBlocks = (pattern: RegExp) =>
    blocks.filter(({ kind }) => kind === "text" || kind === "item").flatMap(({ start, end }) => [...text.slice(start, end).matchAll(pattern)].map(({ 0: found, index }) => start + index + found.length));
  const [fullStopLines, allLines, sentences, spaces] = [inBlocks(/[.!?]["'”’)\]]*[ \t]*\r?\n/g), inBlocks(/\n/g), inBlocks(/[.!?]["'”’)\]]*[ \t]+(?=\S)/g), inBlocks(/[ \t]+(?=\S)/g)];

  const nextCut = (from: number, to: number): number | null => {
    const lastIn = (places: readonly number[], share: number) => places.filter((place) => place > from && place >= from + share * SAFE_SECTION_CHARS && place <= from + SAFE_SECTION_CHARS && place < to).at(-1);
    return (
      lastIn(paragraphs, 0.5) ?? lastIn(starts, 0.5) ?? lastIn(starts, 0.25) ??
      lastIn(fullStopLines, 0.5) ?? lastIn(allLines, 0.5) ?? lastIn(sentences, 0.5) ?? lastIn(spaces, 0.5) ??
      lastIn(starts, 0) ?? lastIn(rows, 0) ??
      // The next block is longer than a section, and it is one row or one word.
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

  return { cutAt, firstWords, piecesOf, withContent, isLineStart: (at: number) => !/[\p{L}\p{N}]/u.test(text.slice(lineStart(at), at)) };
}

// The places of the quotes in the text, in the order of the reply, or null for a quote with no clear place. A quote with more places
// takes the one between the clear places of the subjects before it and after it. A place at the start of a line comes first.
function placesOf(text: string, starts: readonly SubjectStart[], isLineStart: (at: number) => boolean): (number | null)[] {
  const find = specQuotePlaces(text);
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
  const subjects = new Map<number, string>();
  let notPlaced = 0;
  placesOf(text, starts ?? [], isLineStart).forEach((place, index) => {
    const at = place === null ? null : cutAt(place);
    if (at === null) notPlaced += 1;
    else if (!subjects.has(at)) subjects.set(at, cutWords(oneLine(starts![index]!.title), MAX_SUBJECT_TITLE_CHARS));
  });

  const sectionsOf = (cuts: readonly Cut[]): SpecSection[] =>
    cuts.map(({ at, title }, index) => {
      const end = cuts[index + 1]?.at ?? text.length;
      return { id: `section-${index + 1}`, title, start: at, end, text: text.slice(at, end) };
    });
  // The title of a piece has the count of the pieces. So the plan call does not take the first piece for a short introduction.
  const piecesWith = (from: number, to: number, title: string): Cut[] => {
    const pieces = withContent(piecesOf(from, to).map((at) => ({ at })), to);
    if (pieces.length === 1) return [{ at: from, title: title === "" ? firstWords(from, to) : title }];
    return pieces.map(({ at }, index) => ({ at, title: `${title === "" ? "Part" : `${title}, part`} ${index + 1} of ${pieces.length}: ${firstWords(at, pieces[index + 1]?.at ?? to)}` }));
  };

  if (subjects.size > 0) {
    const found = [...subjects].map(([at, title]) => ({ at, title })).sort((a, b) => a.at - b.at);
    const cuts = withContent(found[0]!.at === 0 ? found : [{ at: 0, title: "" }, ...found], text.length);
    const sections = cuts.flatMap(({ at, title }, index) => {
      const to = cuts[index + 1]?.at ?? text.length;
      return to - at > LONG_SUBJECT_CHARS ? piecesWith(at, to, title) : [{ at, title: title === "" ? firstWords(at, to) : title }];
    });
    if (sections.length <= MAX_PLAN_SECTIONS) return { sections: sectionsOf(sections), by: "model", notPlaced };
  }
  return { sections: sectionsOf(piecesWith(0, text.length, "")), by: "code", notPlaced };
}
