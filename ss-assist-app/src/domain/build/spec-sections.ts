import { convertMarks, withoutImages } from "../ingest/convert-marks";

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
// in every form where one exists. This gives the same titles for a DOCX and a PDF of the same specification.
//
// The lines that the convert route adds are never headings and are not content: the structural headings and the
// Metadata section (convert-marks.ts).
//
// A numbered line is a candidate heading when all of these are true:
// 1. Code first removes the Markdown marks of the line: up to 3 spaces and 1 to 6 "#" with a space at the start and
//    closing "#" marks at the end (the "#" form), or one pair of "**" or "__" around the whole line (the bold form).
//    A line with neither has the plain form.
// 2. What is left starts at the first column, with no space before it. An indented line is not a candidate.
// 3. It is an outline number, then spaces, tabs, or no-break spaces, then a title. An outline number is 1 to 3 digits,
//    then 0 or more groups of a dot and 1 to 3 digits, then an optional dot: "2", "2.", "2.1", "2.1.". So "2026
//    Renewal" is not a candidate.
// 4. The title starts with a capital letter. It does not end with ".", ":", ";", ",", "?", or "!". It holds no "|",
//    so a table row is not a candidate. The line, with the number, has at most 100 characters.
//
// The heading form of the document:
// 5. When a candidate has the "#" form, only candidates of the "#" form are headings. A numbered list in Markdown is
//    then never a heading.
// 6. Else, when a candidate has the bold form, only candidates of the bold form are headings.
// 7. Else, the candidates of the plain form are headings when their numbers go up in outline order, and each step goes
//    at most one level deeper. The first can have any number. So a numbered list that starts again at 1 under heading
//    3 stays in section 3. This is the form of a PDF.
// 8. When no rule gives a heading, each "#" heading is a heading, with or without a number. Word can number its
//    headings itself, and the convert route can then give the headings with no number.
// 9. With rule 5, a "#" heading that is no candidate also starts a section when it has fewer "#" marks than the numbered heading before it, because it
//    then cannot belong to that heading. Text must be directly under it, with no lower heading after that text. An example is "## Boats we
//    refuse" after "### 1.1 Hull". At the same level or lower, it stays with its subject, such as "### Hull answers". After such
//    a heading, each heading before the next numbered one needs only the text, because it is not under 1.1. Without this rule, the text has the
//    title of a section with another subject. A heading before the first numbered one stays in Start.
// The title of a section is the number and the title of rule 3, or the text of the "#" heading of rule 8 or 9, with each
// run of spaces, tabs, and no-break spaces made one space.
//
// Limits:
// - A "#" heading with no number at the level of the numbered heading before it can have another subject, such as "# Notes" after "# 1. Boats".
//   Its text stays in the section before it.
// - A "#" heading with no number that has text and also a lower heading does not start a section. Its text stays in the section before it. The
//   same is true for each heading with no number in the bold form and in the plain form.
// - In the plain form, a numbered list item at the first column whose number continues the outline is a heading. An
//   example is "2. Year built" directly under heading "1.". A PDF transcript cannot tell the two apart.
// - A PDF heading that wraps to a second line gives only its first line as the title.
// - A specification whose headings have no number and no "#" mark is one section, Start. startOnly() tells the UI, and
//   divideText (spec-divide.ts) then gives the sections.
//
// The part of the text before the first heading is the section "Start". When that part has no content, it joins the
// first section, so that no section is empty of content. Content is a letter or a digit outside blank lines, "Page N"
// lines, the lines that the convert route adds, and image marks. A text with no heading is one section, "Start". An
// empty text has no section.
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
  // True for a title that a model or code made (divideText in spec-divide.ts). It is not in the text, so it is not a statement of the
  // specification. Code shows it, and gives it to the calls as the title only.
  isMadeTitle?: true;
  // If the model that found the sections says that this one asks the broker for something (divideParts in spec-divide.ts). Absent when that is
  // not known. It chooses the calls that list questions before the plan. A section with false and no question mark
  // gets such a call only when a page of the plan has it, so a wrong false can lose its questions.
  asks?: boolean;
};

// The title in the words of the specification, or an empty text for a title that a model or code made. Use it for each compare of the title with
// the text, and for each decision about a question.
export const ownTitle = ({ title, isMadeTitle }: Pick<SpecSection, "title" | "isMadeTitle">): string => (isMadeTitle ? "" : title);

export const START_TITLE = "Start";

// A text of more characters than this that gives only the section Start needs other sections (startOnly).
export const START_ONLY_NOTE_CHARACTERS = 2_000;

const MAX_HEADING_LENGTH = 100;

const ATX_OPEN = /^ {0,3}#{1,6}[ \t]+/;
const ATX_CLOSE = /[ \t]+#+[ \t]*$/;
const WRAPPED = /^(\*\*|__)(.+)\1$/;
const NUMBERED = /^(\d{1,3}(?:\.\d{1,3})*)(\.?)[\t\p{Zs}]+(\S.*)$/u;
const SPACES = /[\t\p{Zs}]+/gu;
const TITLE_START = /^\p{Lu}/u;
const TITLE_END = /[.:;,?!]$/;
const PAGE_MARKER = /^Page[ \t]+\d+$/;

type Form = "atx" | "bold" | "plain";

// mark is true for a line that the convert route added.
export type Line = { at: number; text: string; mark: boolean };

type Candidate = { at: number; form: Form; number: number[]; title: string };

// The line with its Markdown marks removed, and its form (rule 1).
function unmarked(line: string): { text: string; form: Form } {
  if (ATX_OPEN.test(line)) return { text: line.replace(ATX_OPEN, "").replace(ATX_CLOSE, "").trimEnd(), form: "atx" };
  const wrapped = WRAPPED.exec(line.trimEnd());
  if (wrapped !== null) return { text: wrapped[2]!.trimEnd(), form: "bold" };
  return { text: line.trimEnd(), form: "plain" };
}

// The candidate heading of a line by rules 1 to 4, or null.
function candidateOf(line: Line): Candidate | null {
  if (line.mark) return null;
  const { text, form } = unmarked(line.text);
  if (text.length > MAX_HEADING_LENGTH) return null;
  const match = NUMBERED.exec(text);
  if (match === null) return null;
  const [, number, dot, rest] = match as unknown as [string, string, string, string];
  const title = rest.replace(SPACES, " ");
  if (!TITLE_START.test(title) || TITLE_END.test(title) || title.includes("|")) return null;
  return { at: line.at, form, number: number.split(".").map(Number), title: `${number}${dot} ${title}` };
}

// True when the number b comes after a in outline order and is at most one level deeper (rule 7).
function follows(a: readonly number[], b: readonly number[]): boolean {
  if (b.length > a.length + 1) return false;
  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    if (b[index]! !== a[index]!) return b[index]! > a[index]!;
  }
  return b.length > a.length;
}

type Start = { at: number; title: string };

// The headings by rules 5 to 7.
function numberedHeadings(candidates: readonly Candidate[]): Start[] {
  const form: Form = candidates.some((one) => one.form === "atx") ? "atx" : candidates.some((one) => one.form === "bold") ? "bold" : "plain";
  const ofForm = candidates.filter((one) => one.form === form);
  if (form !== "plain") return ofForm.map(({ at, title }) => ({ at, title }));
  const starts: Start[] = [];
  let previous: number[] | null = null;
  for (const one of ofForm) {
    if (previous !== null && !follows(previous, one.number)) continue;
    starts.push({ at: one.at, title: one.title });
    previous = one.number;
  }
  return starts;
}

// The "#" headings of rule 8. A heading with no text is not a heading.
function markdownHeadings(lines: readonly Line[]): Start[] {
  return lines.flatMap((line) => {
    if (line.mark || !ATX_OPEN.test(line.text)) return [];
    const title = unmarked(line.text).text.replace(SPACES, " ").trim();
    return title === "" ? [] : [{ at: line.at, title }];
  });
}

const levelOf = (line: string): number => /^ {0,3}(#+)/.exec(line)?.[1]!.length ?? 0;

// starts, with the "#" headings of rule 9.
function withUnnumbered(lines: readonly Line[], starts: readonly Start[]): Start[] {
  const headings = lines.flatMap((line, index) => (line.mark || !ATX_OPEN.test(line.text) || headingText(line.text) === "" ? [] : [{ index, at: line.at, level: levelOf(line.text), title: headingText(line.text) }]));
  const numbered = new Map(starts.map((start) => [start.at, start]));
  const all: Start[] = [];
  // The level of the last numbered heading, and if a higher heading came after it.
  let subject: number | null = null;
  let isLeft = false;
  headings.forEach(({ index, at, level, title }, place) => {
    const known = numbered.get(at);
    if (known !== undefined) {
      all.push(known);
      subject = level;
      isLeft = false;
      return;
    }
    isLeft ||= subject !== null && level < subject;
    const next = headings[place + 1];
    if (isLeft && title.length <= MAX_HEADING_LENGTH && (next === undefined || next.level <= level) && hasContent(lines.slice(index + 1, next?.index))) all.push({ at, title });
  });
  return all;
}

// True when a line that the convert route did not add has a letter or a digit outside an image mark, and is not a page mark.
export function isContent(line: string): boolean {
  return !PAGE_MARKER.test(line.trim()) && /[\p{L}\p{N}]/u.test(withoutImages(line));
}

// True when the lines have a letter or a digit outside the lines that carry no content.
function hasContent(lines: readonly Line[]): boolean {
  return lines.some((line) => !line.mark && isContent(line.text));
}

// The text of a heading line as the title of its section has it.
export function headingText(line: string): string {
  return unmarked(line).text.replace(SPACES, " ").trim();
}

// The lines of the text, with no line end, each with its offset and whether the convert route added it.
export function linesOf(text: string): Line[] {
  const raw = text.split("\n");
  const marks = convertMarks(raw.map((line) => line.replace(/\r$/, "")));
  const lines: Line[] = [];
  let at = 0;
  raw.forEach((line, index) => {
    lines.push({ at, text: line.replace(/\r$/, ""), mark: marks[index]! });
    at += line.length + 1;
  });
  return lines;
}

// The sections of the text, in order.
export function specSections(text: string): SpecSection[] {
  if (text === "") return [];
  const lines = linesOf(text);
  const candidates = lines.map(candidateOf).filter((one): one is Candidate => one !== null);
  let starts = numberedHeadings(candidates);
  if (starts.length === 0) starts = markdownHeadings(lines);
  else if (candidates.some(({ form }) => form === "atx")) starts = withUnnumbered(lines, starts);

  // The part before the first heading: the section Start, or a part of the first section.
  const first = starts[0];
  if (first === undefined) starts = [{ at: 0, title: START_TITLE }];
  else if (first.at > 0) {
    if (hasContent(lines.filter((line) => line.at < first.at))) starts = [{ at: 0, title: START_TITLE }, ...starts];
    else starts = [{ at: 0, title: first.title }, ...starts.slice(1)];
  }

  return starts.map((start, index) => {
    const end = starts[index + 1]?.at ?? text.length;
    return { id: `section-${index + 1}`, title: start.title, start: start.at, end, text: text.slice(start.at, end) };
  });
}

// True when a text of more than START_ONLY_NOTE_CHARACTERS characters gives only the section Start. Such a text gets
// its sections from divideText (spec-divide.ts). A text with the heading "# Start" has a heading, so it does not.
export function startOnly(text: string, sections: readonly SpecSection[]): boolean {
  return text.length > START_ONLY_NOTE_CHARACTERS && sections.length === 1 && sections[0]!.title === START_TITLE && markdownHeadings(linesOf(text)).length === 0;
}
