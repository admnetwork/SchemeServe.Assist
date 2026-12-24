import { blocksOf, introducesNext, leadsOf, lastSentence } from "./spec-rule-text";
import { headingText, type SpecSection } from "./spec-sections";

// The lines above a section that its rules need (slice 11 Task 34): the titles of the sections that it is in, and the line that
// introduces it. "Refer a boat over 20 years old." in the section "1.1 Boats" can be under the title "1. Rules that do not
// apply any more". So the page shows these lines with each rule, and the model gets them with each section. Code does not
// judge the words.
//
// A section is in another one when its number continues the number of the other ("1.1" in "1."), or when it is under a "#"
// heading of a higher level. That heading can be one that starts no section.
//
// A line introduces a section when it is the last paragraph of a section that it is in. The last line of the section before
// it also does, when it ends with a colon or can be a heading. That line then stays for the next sections of the same level.

const NUMBER = /^(\d{1,3}(?:\.\d{1,3})*)\.?\s/;
const HASHES = /^ {0,3}(#{1,6})\s/;

// A longer last paragraph of a parent gives only its last sentence.
const MAX_INTRO_CHARS = 300;

type Line = { at: number; text: string };

// The lines above each section, in order. The title of the section itself is not one of them.
export function sectionPaths(sections: readonly SpecSection[]): string[][] {
  // The newest section of each number, the open "#" headings, and the lines that introduce the sections of a depth.
  const numbered = new Map<string, Line>();
  let headings: (Line & { level: number })[] = [];
  let intros: (Line & { depth: number })[] = [];
  let before: { number: string; level: number; lines: Line[]; own: Line[] } | undefined;
  let offset = 0;
  return sections.map(({ title, text }) => {
    const at = offset;
    offset += text.length;
    const blocks = blocksOf(text, [title]);
    const hasTitle = blocks[0]?.kind === "heading" && headingText(text.slice(blocks[0].start, blocks[0].end)) === title;
    const number = NUMBER.exec(title)?.[1] ?? "";
    const level = hasTitle ? (HASHES.exec(text.slice(blocks[0]!.start, blocks[0]!.end))?.[1]!.length ?? 0) : 0;
    const groups = number.split(".");
    const depth = number === "" ? level : groups.length;

    // A title with no "#" is under each open heading.
    if (level > 0) headings = headings.filter((heading) => heading.level < level);
    const parents = groups.slice(1).flatMap((_, index) => numbered.get(groups.slice(0, index + 1).join(".")) ?? []);
    const isInBefore = before !== undefined && ((before.number !== "" && number.startsWith(`${before.number}.`)) || (before.level > 0 && level > before.level));
    intros = intros.filter((intro) => intro.depth <= depth);
    const newest = isInBefore ? before!.own : (before?.lines ?? []);
    if (newest.length > 0) intros = [...intros.filter((intro) => intro.depth < depth), ...newest.map((line) => ({ ...line, depth }))];

    const lines = new Map([...parents, ...headings, ...intros].map((line) => [line.at, line.text]));
    const path = [...lines].sort(([a], [b]) => a - b).map(([, line]) => line);

    if (hasTitle) {
      if (number !== "") numbered.set(number, { at: at + blocks[0]!.start, text: title });
      if (level > 0) headings.push({ at: at + blocks[0]!.start, text: title, level });
    }
    const content = hasTitle ? blocks.slice(1) : blocks;
    for (const block of content) {
      const line = text.slice(block.start, block.end);
      const own = block.kind === "heading" ? HASHES.exec(line)?.[1]!.length : undefined;
      if (own !== undefined) headings = [...headings.filter((heading) => heading.level < own), { at: at + block.start, text: headingText(line), level: own }];
    }
    const last = content.at(-1);
    const lead = (start: number): Line[] => [...leadsOf(text, [title], blocks, blocks.length - 1), { start, end: last!.end }].map((place) => ({ at: at + place.start, text: text.slice(place.start, place.end) }));
    const isIntro = last !== undefined && !(last.kind === "heading" && HASHES.test(text.slice(last.start, last.end))) && introducesNext(text, blocks);
    const start = last === undefined ? 0 : last.end - last.start <= MAX_INTRO_CHARS ? last.start : lastSentence(text, last);
    before = { number, level, lines: isIntro ? lead(start) : [], own: isIntro || last?.kind === "text" ? lead(start) : [] };
    return path;
  });
}
