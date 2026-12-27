import { convertMarks } from "../../ingest/convert-marks";
import { specBlocks } from "../spec-rule-text";
import { headingText, isContent, ownTitle, type SpecSection } from "../spec-sections";

// The units of a specification (slice 18 Task 4): one for each row of a table, each item of a list, and each paragraph. A rule can
// be in any of them, such as in the note of a question, so code does not choose. The match call of Task 6 gives each unit its kind,
// and "no rule" is one of the kinds.
//
// Each word of the text is in exactly one unit or in one left-out item, so nothing drops silently.
//
// A rule can start in the title of its section, because an item of a numbered list can look like a title. The unit has the words of
// the title only when the title has nothing under it, or when the next line goes on with a small letter. So the match call of Task 6
// must also send sectionTitle with each unit.
//
// Limit: the text of a PDF has no "|" between its columns. A table of a PDF is then a paragraph, not one unit for each row.

// start and end are the place of the text in the text of all the sections, as in specOutline (spec-rule-text.ts).
type SpecPlace = { sectionId: string; sectionTitle: string; text: string; start: number; end: number };

// cells and header are empty for a unit that is not a row. header is also empty for a table with no line under its first row.
export type SpecUnit = SpecPlace & { id: string; source: "row" | "item" | "text"; cells: string[]; header: string[] };

// Why a part of the text is not a unit:
// - title: the title of a section, or a line with "#".
// - header: the header of a table. Each row of the table has it.
// - line: the line under a header, such as "| --- | --- |".
// - page: the line "Page N" of a PDF.
// - file: a line that the convert route added (convert-marks.ts).
// - empty: a row or a line with no letter and no digit outside an image mark.
export type LeftOutReason = "title" | "header" | "line" | "page" | "file" | "empty";
export type LeftOutText = SpecPlace & { reason: LeftOutReason };

export type SpecUnits = { units: SpecUnit[]; leftOut: LeftOutText[] };

// FNV-1a, 32 bits. Two texts with the same hash get different ids, as two identical texts do.
function hashOf(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

// The starts of the lines that the convert route added.
function fileLines(text: string): Set<number> {
  const lines = text.split("\n");
  const marks = convertMarks(lines.map((line) => line.replace(/\r$/, "")));
  const starts = new Set<number>();
  let at = 0;
  lines.forEach((line, index) => {
    if (marks[index]) starts.add(at);
    at += line.length + 1;
  });
  return starts;
}

// The id comes from the words of the unit only, not from its section or its place. So a change of another part of the
// specification does not change it. When a text occurs again, each one is a unit, and the later ones get "-2", "-3", and so on.
export function specUnits(sections: readonly SpecSection[]): SpecUnits {
  const all = sections.map(({ text }) => text).join("");
  const fromFile = fileLines(all);
  const seen = new Map<string, number>();
  const units: SpecUnit[] = [];
  const leftOut: LeftOutText[] = [];
  let offset = 0;

  for (const section of sections) {
    const { id: sectionId, title: sectionTitle, text } = section;
    // Empty for a title that a model or code made. No line is then the title.
    const lineTitle = ownTitle(section);
    const placeOf = (start: number, end: number): SpecPlace => ({ sectionId, sectionTitle, text: text.slice(start, end), start: offset + start, end: offset + end });
    const leave = (reason: LeftOutReason, start: number, end: number) => void leftOut.push({ ...placeOf(start, end), reason });
    // specBlocks gives no block for an empty line and for the line "Page N".
    const leaveGap = (start: number, end: number) => {
      const gap = text.slice(start, end);
      if (gap.trim() !== "") leave("page", start + gap.search(/\S/), start + gap.trimEnd().length);
    };
    const blocks = specBlocks(text, lineTitle).map((block) => {
      const isFile = fromFile.has(all.lastIndexOf("\n", offset + block.start - 1) + 1);
      return { ...block, isFile, isEmpty: !text.slice(block.start, block.end).split("\n").some(isContent) };
    });
    // "1. Decline if the dog bites" and then "and has no vet" is one rule on two lines. A line with "#" or in bold is a heading.
    const own = blocks.findIndex(({ kind, start, end, isFile }) => kind === "title" && !isFile && headingText(text.slice(start, end)) === lineTitle);
    const [title, rest] = [blocks[own], blocks[own + 1]];
    if (title !== undefined && rest?.kind === "text" && !/^(#|\*\*|__)/.test(text.slice(title.start, title.end)) && /^\r?\n[ \t]*$/.test(text.slice(title.end, rest.start)) && /^\p{Ll}/u.test(text.slice(rest.start))) {
      blocks.splice(own, 2, { ...rest, start: title.start });
    }
    // A title with nothing under it is a unit.
    const isTitleOnly = !blocks.some(({ kind, isFile, isEmpty }) => !isFile && !isEmpty && kind !== "title");
    let after = 0;
    blocks.forEach(({ kind, cells, header, start, end, isFile, isEmpty }) => {
      leaveGap(after, start);
      after = end;
      if (isFile) return leave("file", start, end);
      if (kind === "line" || kind === "header") return leave(kind, start, end);
      if (isEmpty) return leave("empty", start, end);
      if (kind === "title" && !(isTitleOnly && headingText(text.slice(start, end)) === lineTitle)) return leave("title", start, end);
      const place = placeOf(start, end);
      const hash = hashOf(kind === "row" ? cells.join(" | ") : place.text.replace(/\s+/g, " "));
      const count = (seen.get(hash) ?? 0) + 1;
      seen.set(hash, count);
      units.push({ ...place, id: `unit-${hash}${count === 1 ? "" : `-${count}`}`, source: kind === "title" ? "text" : kind, cells, header });
    });
    leaveGap(after, text.length);
    offset += text.length;
  }
  return { units, leftOut };
}
