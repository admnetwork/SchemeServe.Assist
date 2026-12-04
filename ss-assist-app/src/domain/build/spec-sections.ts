// The sections of a specification (slice 11 Task 19). Code splits the text of a specification into sections by
// heading. Each section is a source unit of the specification build.
//
// The text comes in three forms:
// - Plain text, as the person wrote it. It can be Markdown, with "#" headings.
// - The text of a DOCX from the slice 5 convert route: "# submission.docx", a blank line, and Markdown. The form of a
//   Word heading in that Markdown was not captured. It can be a "#" heading, a bold paragraph, or a plain paragraph.
// - The transcript of a PDF from the slice 5 pdf.js reader: a "Page N" line before the lines of each page. The
//   transcript keeps the column of each line, but not the font size or the weight.
//
// A PDF transcript cannot show which line is a heading by its style. So a heading is a line with an outline number,
// in every form. This gives the same titles for a DOCX and a PDF of the same specification.
//
// The heading rules:
// 1. Code removes the Markdown marks of a line first: up to 3 spaces and 1 to 6 "#" with a space at the start, closing
//    "#" marks at the end, or one pair of "**" or "__" around the whole line.
// 2. What is left must start at the first column, with no space before it. An indented line is not a heading.
// 3. It must be an outline number, a space or a tab, and a title. An outline number is 1 to 3 digits, then 0 or more
//    groups of a dot and 1 to 3 digits, then an optional dot: "2", "2.", "2.1", "2.1.". So "2026 Renewal" is not.
// 4. The title starts with a capital letter. It does not end with ".", ":", ";", ",", "?", or "!". It holds no "|",
//    so a table row is not a heading. The line, with the number, has at most 100 characters.
// 5. The numbers of the headings go up in outline order, and each step goes at most one level deeper. A line that
//    breaks this order is not a heading. So a numbered list that starts again at 1 under heading 3 stays in section 3.
//    The first heading can have any number.
// The title of a section is the number and the title of rule 3, with each run of spaces and tabs made one space.
//
// The part of the text before the first heading is the section "Start". When that part has no content, it joins the
// first section, so that no section is empty of content. Content is a letter or a digit outside blank lines, "Page N"
// lines, the headings of the convert route ("submission.pdf", "submission.docx", "Contents", "Metadata", "Page N"),
// and image marks. A text with no heading is one section, "Start". An empty text has no section.
//
// Every character of the text is in exactly one section: the sections are in order, each starts where the one before
// it ends, and the last ends at the end of the text.

export type SpecSection = {
  // "section-1", "section-2", and so on, in text order.
  id: string;
  title: string;
  // The offsets of the section in the text. end is not in the section.
  start: number;
  end: number;
  text: string;
};

export const START_TITLE = "Start";

const MAX_HEADING_LENGTH = 100;

const ATX_OPEN = /^ {0,3}#{1,6}[ \t]+/;
const ATX_CLOSE = /[ \t]+#+[ \t]*$/;
const WRAPPED = /^(\*\*|__)(.+)\1$/;
const NUMBERED = /^(\d{1,3}(?:\.\d{1,3})*)(\.?)[ \t]+(\S.*)$/u;
const TITLE_START = /^\p{Lu}/u;
const TITLE_END = /[.:;,?!]$/;

const PAGE_MARKER = /^Page[ \t]+\d+$/;
const CONVERT_HEADING = /^#{1,6}[ \t]+(submission\.(pdf|docx)|contents|metadata|page[ \t]+\d+)[ \t]*$/i;
const IMAGE_MARK = /!\[[^\]]*\]\([^)]*\)/g;

type Heading = { number: number[]; title: string };

// The line with its Markdown marks removed (rule 1).
function unmarked(line: string): string {
  let text = line;
  if (ATX_OPEN.test(text)) text = text.replace(ATX_OPEN, "").replace(ATX_CLOSE, "");
  const wrapped = WRAPPED.exec(text.trimEnd());
  if (wrapped !== null) text = wrapped[2]!;
  return text.trimEnd();
}

// The heading of a line by rules 1 to 4, or null.
function headingOf(line: string): Heading | null {
  const text = unmarked(line);
  if (text.length > MAX_HEADING_LENGTH) return null;
  const match = NUMBERED.exec(text);
  if (match === null) return null;
  const [, number, dot, rest] = match as unknown as [string, string, string, string];
  const title = rest.replace(/[ \t]+/g, " ");
  if (!TITLE_START.test(title) || TITLE_END.test(title) || title.includes("|")) return null;
  return { number: number.split(".").map(Number), title: `${number}${dot} ${title}` };
}

// True when the number b comes after a in outline order and is at most one level deeper (rule 5).
function follows(a: readonly number[], b: readonly number[]): boolean {
  if (b.length > a.length + 1) return false;
  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    if (b[index]! !== a[index]!) return b[index]! > a[index]!;
  }
  return b.length > a.length;
}

// True when the part has a letter or a digit outside the lines that carry no content.
function hasContent(part: string): boolean {
  return part.split("\n").some((raw) => {
    const line = raw.replace(/\r$/, "");
    if (PAGE_MARKER.test(line.trim()) || CONVERT_HEADING.test(line)) return false;
    return /[\p{L}\p{N}]/u.test(line.replace(IMAGE_MARK, ""));
  });
}

// The sections of the text, in order.
export function specSections(text: string): SpecSection[] {
  if (text === "") return [];
  const starts: { at: number; title: string }[] = [];
  let previous: number[] | null = null;
  let at = 0;
  for (const raw of text.split("\n")) {
    const heading = headingOf(raw.replace(/\r$/, ""));
    if (heading !== null && (previous === null || follows(previous, heading.number))) {
      starts.push({ at, title: heading.title });
      previous = heading.number;
    }
    at += raw.length + 1;
  }

  // The part before the first heading: the section Start, or a part of the first section.
  const first = starts[0];
  if (first === undefined) starts.push({ at: 0, title: START_TITLE });
  else if (first.at > 0) {
    if (hasContent(text.slice(0, first.at))) starts.unshift({ at: 0, title: START_TITLE });
    else first.at = 0;
  }

  return starts.map((start, index) => {
    const end = starts[index + 1]?.at ?? text.length;
    return { id: `section-${index + 1}`, title: start.title, start: start.at, end, text: text.slice(start.at, end) };
  });
}
