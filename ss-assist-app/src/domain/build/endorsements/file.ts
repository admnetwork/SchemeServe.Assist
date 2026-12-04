import { isBlank as isDotNetBlank } from "../../question-set/blank";
import { checkBodyHtml, htmlToMarkdown, markdownToHtml } from "./markdown";

// The endorsement file: the endorsements of a scheme as Markdown that a person can read and edit.
// Spec: docs/specs/doing/slice-11-build-from-specification.md, "The endorsement file". Plan: Task 1.
//
// The file has a header, then one section for each endorsement:
//
//   # Endorsements
//
//   - Format: SchemeServe Assist endorsements
//   - Version: 1
//   - Scheme: <scheme name>
//   - Environment: <environment>
//
//   ## <identifier>: <title>
//
//   - Type: <Conditions or Memorandum>
//   - Insurer: <insurer name, or "Any insurer" for insurer 0>
//
//   <wording, as Markdown (markdown.ts)>
//
// The file holds no id of an environment. The insurer is a name, which the load maps to an insurer of the target.
// The identifier is the key of each section.

export const ENDORSEMENT_FILE_FORMAT = "SchemeServe Assist endorsements";
export const ENDORSEMENT_FILE_VERSION = 1;
export const ANY_INSURER = "Any insurer";

// EndorsementLibsInput (EndorsementsApi/Models/EndorsementLibs.cs:25-58): the type is Conditions or Memorandum, the
// identifier has up to 25 characters, and the title has up to 4000.
export const ENDORSEMENT_TYPES = ["Conditions", "Memorandum"] as const;
export type EndorsementType = (typeof ENDORSEMENT_TYPES)[number];
export const IDENTIFIER_MAX_LENGTH = 25;
export const TITLE_MAX_LENGTH = 4000;

// The fields of one endorsement that the file holds, with the insurer id of the source to look up its name.
export type Endorsement = { identifier: string; title: string; type: string; insurerId: number; body: string };

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// One item of the library list (getEndorsementRecords), or the body of a bundle endorsement record. Undefined when a
// field is missing or has the wrong type.
export function endorsementOf(raw: unknown): Endorsement | undefined {
  if (!isObject(raw)) return undefined;
  const { identifier, title, type, insurerId, body } = raw;
  if (typeof identifier !== "string" || typeof title !== "string" || typeof type !== "string" || typeof body !== "string") return undefined;
  if (typeof insurerId !== "number" || !Number.isSafeInteger(insurerId) || insurerId < 0) return undefined;
  return { identifier, title, type, insurerId, body };
}

// The scheme and the environment that the file came from, by name. Both are optional.
export type EndorsementFileSource = { schemeName?: string; environment?: string };

// The text of the file, and the identifier of each endorsement whose insurer has no name in the map. Such a section
// has an empty insurer, so that it does not load until a person names the insurer.
export type WrittenEndorsementFile = { text: string; unnamedInsurer: string[] };

function oneLine(text: string): string {
  return text.replace(/\r\n|\r|\n/g, " ");
}

// The heading splits at the first colon that is not escaped, so the identifier escapes its colons and backslashes.
function escapeIdentifier(identifier: string): string {
  return identifier.replace(/[\\:]/g, "\\$&");
}

export function writeEndorsementFile(
  endorsements: readonly Endorsement[],
  insurerNames: ReadonlyMap<number, string>,
  source: EndorsementFileSource,
): WrittenEndorsementFile {
  const lines = ["# Endorsements", "", `- Format: ${ENDORSEMENT_FILE_FORMAT}`, `- Version: ${ENDORSEMENT_FILE_VERSION}`];
  if (source.schemeName !== undefined) lines.push(`- Scheme: ${oneLine(source.schemeName)}`);
  if (source.environment !== undefined) lines.push(`- Environment: ${oneLine(source.environment)}`);
  lines.push("");
  const unnamedInsurer: string[] = [];
  for (const endorsement of endorsements) {
    const name = endorsement.insurerId === 0 ? ANY_INSURER : insurerNames.get(endorsement.insurerId);
    if (name === undefined) unnamedInsurer.push(endorsement.identifier);
    lines.push(`## ${escapeIdentifier(oneLine(endorsement.identifier))}: ${oneLine(endorsement.title)}`, "");
    lines.push(`- Type: ${oneLine(endorsement.type)}`, name === undefined ? "- Insurer:" : `- Insurer: ${oneLine(name)}`, "");
    const wording = htmlToMarkdown(endorsement.body);
    if (wording !== "") lines.push(wording, "");
  }
  return { text: lines.join("\n"), unnamedInsurer };
}

// ---- Read ----

export type EndorsementFileHeader = { format?: string; version?: string; schemeName?: string; environment?: string };

// One section of the file. `line` is the line of its heading, or of its first line when it has no heading, from 1.
// A failed section keeps the identifier and the title when its heading gave them. `unusualHtml` names each tag and
// attribute of the body that the real bodies do not use (checkBodyHtml), for the person to check.
export type ReadSection =
  | {
      ok: true;
      line: number;
      identifier: string;
      title: string;
      type: EndorsementType;
      insurerName: string | null;
      body: string;
      unusualHtml: string[];
    }
  | { ok: false; line: number; identifier?: string; title?: string; reason: string };

// `problems` holds the problems of the header. They do not stop the read of the sections.
export type ReadEndorsementFile = { header: EndorsementFileHeader; problems: string[]; sections: ReadSection[] };

export const READ_TEXT = {
  noHeading: 'This text has no heading. Each section starts with a heading "## <identifier>: <title>".',
  badHeading: 'This heading is not correct. Write the heading as "## <identifier>: <title>".',
  cut: "A section with no heading starts inside the wording of this section. Check where this section ends, then add the missing heading.",
  unexpected: "Assist could not read this section because of an unexpected error. Check the wording of the section.",
  unsafe: (items: string[]) => `The wording holds HTML that Assist does not save: ${items.join(", ")}.`,
  noIdentifier: 'The heading has no identifier. Write the heading as "## <identifier>: <title>".',
  noTitle: "The heading has no title.",
  noWording: "The section has no wording. SchemeServe does not save an endorsement that has no wording. Add the wording under the fields.",
  identifierLength: (length: number) => `The identifier has ${length} characters. The limit is ${IDENTIFIER_MAX_LENGTH}.`,
  titleLength: (length: number) => `The title has ${length} characters. The limit is ${TITLE_MAX_LENGTH}.`,
  noType: `The section has no type. Add "- Type: Conditions" or "- Type: Memorandum".`,
  badType: (type: string) => `The type "${type}" is not Conditions or Memorandum.`,
  noInsurer: `The section has no insurer. Add "- Insurer: <insurer name>" or "- Insurer: ${ANY_INSURER}".`,
  twice: (field: string) => `The field ${field} occurs more than once.`,
  format: (format: string) => `The format "${format}" is not "${ENDORSEMENT_FILE_FORMAT}".`,
  version: (version: string) => `Assist reads version ${ENDORSEMENT_FILE_VERSION} of the file, not version ${version}.`,
} as const;

const HEADING = /^##(?:[ \t](.*))?$/;
const TITLE_LINE = /^# /;
const SECTION_FIELD = /^- (type|insurer):(.*)$/i;
const HEADER_FIELD = /^- (format|version|scheme|environment):(.*)$/i;

function isBlank(line: string): boolean {
  return line.trim() === "";
}

// A run of lines of the file: the header, a section with a heading, or a section with no heading. `start` is the index
// of the heading line, or of the first line when there is no heading. `first` is the index of `lines[0]`.
// `badHeading` marks a line that starts with "#" but is not a section heading. `cut` marks a section whose wording a
// section with no heading follows.
type Chunk = { start: number; first: number; heading?: string; badHeading?: boolean; cut?: boolean; lines: string[] };

// The end of the field lines that start at `from`, or `from` when there are none.
function fieldsEnd(lines: string[], from: number): number {
  let index = from;
  while (index < lines.length && SECTION_FIELD.test(lines[index])) index += 1;
  return index;
}

// A section whose heading was deleted: after a blank line, field lines that give both the type and the insurer, then a
// blank line or the end. The writer escapes "- " at the start of a wording line, so wording does not look like this.
function isHeadlessStart(lines: string[], index: number): boolean {
  if (index > 0 && !isBlank(lines[index - 1])) return false;
  const end = fieldsEnd(lines, index);
  if (end === index || (end < lines.length && !isBlank(lines[end]))) return false;
  const names = new Set(lines.slice(index, end).map((line) => SECTION_FIELD.exec(line)?.[1].toLowerCase()));
  return names.has("type") && names.has("insurer");
}

// Splits off each section with no heading. The field lines at the start of a chunk belong to that chunk.
function splitHeadless(chunk: Chunk): Chunk[] {
  const { lines } = chunk;
  let from = 0;
  while (from < lines.length && isBlank(lines[from])) from += 1;
  from = fieldsEnd(lines, from);
  for (let index = from; index < lines.length; index += 1) {
    if (!isHeadlessStart(lines, index)) continue;
    const first = chunk.first + index;
    const head = { ...chunk, lines: lines.slice(0, index), cut: chunk.heading !== undefined || chunk.badHeading === true };
    return [head, ...splitHeadless({ start: first, first, lines: lines.slice(index) })];
  }
  return [chunk];
}

function chunksOf(lines: string[]): Chunk[] {
  const chunks: Chunk[] = [];
  let current: Chunk = { start: 0, first: 0, lines: [] };
  lines.forEach((line, index) => {
    // The writer escapes "#" at the start of a wording line. So a line that starts with "#" is a heading: the title of
    // the file in the header, or the start of a section. A heading with a typo starts a failed section, so that it never
    // joins the wording of the section above it.
    const inHeader = chunks.length === 0 && current.heading === undefined && !current.badHeading;
    if (!line.startsWith("#") || (inHeader && TITLE_LINE.test(line))) {
      current.lines.push(line);
      return;
    }
    chunks.push(current);
    const heading = HEADING.exec(line);
    current = heading
      ? { start: index, first: index + 1, heading: heading[1] ?? "", lines: [] }
      : { start: index, first: index + 1, badHeading: true, lines: [] };
  });
  chunks.push(current);
  return chunks.flatMap(splitHeadless);
}

function readHeader(chunk: Chunk, header: EndorsementFileHeader, problems: string[]): ReadSection[] {
  const stray: number[] = [];
  chunk.lines.forEach((line, index) => {
    if (isBlank(line) || /^# /.test(line)) return;
    const field = HEADER_FIELD.exec(line);
    if (!field) {
      stray.push(index);
      return;
    }
    const value = field[2].trim();
    const name = field[1].toLowerCase();
    if (name === "format") header.format = value;
    else if (name === "version") header.version = value;
    else if (name === "scheme") header.schemeName = value;
    else header.environment = value;
  });
  if (header.format !== undefined && header.format !== ENDORSEMENT_FILE_FORMAT) problems.push(READ_TEXT.format(header.format));
  if (header.version !== undefined && header.version !== String(ENDORSEMENT_FILE_VERSION)) problems.push(READ_TEXT.version(header.version));
  return stray.length === 0 ? [] : [{ ok: false, line: chunk.first + stray[0] + 1, reason: READ_TEXT.noHeading }];
}

// The reason when an identifier cannot be saved, or undefined.
export function checkIdentifier(identifier: string): string | undefined {
  if (isDotNetBlank(identifier)) return READ_TEXT.noIdentifier;
  if (identifier.length > IDENTIFIER_MAX_LENGTH) return READ_TEXT.identifierLength(identifier.length);
  return undefined;
}

// The reason when a title cannot be saved, or undefined.
export function checkTitle(title: string): string | undefined {
  if (isDotNetBlank(title)) return READ_TEXT.noTitle;
  if (title.length > TITLE_MAX_LENGTH) return READ_TEXT.titleLength(title.length);
  return undefined;
}

// The type of an endorsement, in any case, or undefined when it is not Conditions or Memorandum.
export function parseType(text: string): EndorsementType | undefined {
  return ENDORSEMENT_TYPES.find((value) => value.toLowerCase() === text.trim().toLowerCase());
}

// The identifier and the title of a heading. The identifier ends at the first colon that is not escaped, and its escapes
// are removed. The title is the rest after one space. The title is not trimmed: some titles in Core start or end with
// a space (9 of the labs bundles), and the round trip keeps them as they are.
function splitHeading(heading: string): { identifier: string; title: string } | undefined {
  let identifier = "";
  for (let index = 0; index < heading.length; index += 1) {
    const char = heading[index];
    if (char === "\\" && (heading[index + 1] === "\\" || heading[index + 1] === ":")) {
      identifier += heading[index + 1];
      index += 1;
    } else if (char === ":") {
      return { identifier: identifier.trim(), title: heading.slice(index + 1).replace(/^ /, "") };
    } else {
      identifier += char;
    }
  }
  return undefined;
}

function readSection(chunk: Chunk): ReadSection {
  const line = chunk.start + 1;
  if (chunk.badHeading) return { ok: false, line, reason: READ_TEXT.badHeading };
  if (chunk.heading === undefined) {
    const first = chunk.lines.findIndex((text) => !isBlank(text));
    return { ok: false, line: chunk.first + Math.max(first, 0) + 1, reason: READ_TEXT.noHeading };
  }
  const parts = splitHeading(chunk.heading);
  if (parts === undefined || parts.identifier === "") return { ok: false, line, reason: READ_TEXT.noIdentifier };
  const { identifier, title } = parts;
  const failed = (reason: string): ReadSection => ({ ok: false, line, identifier, title, reason });
  const headingProblem = checkTitle(title) ?? checkIdentifier(identifier);
  if (headingProblem !== undefined) return failed(headingProblem);
  if (chunk.cut) return failed(READ_TEXT.cut);

  const { lines } = chunk;
  let index = 0;
  while (index < lines.length && isBlank(lines[index])) index += 1;
  const fields = new Map<string, string>();
  for (; index < lines.length; index += 1) {
    const field = SECTION_FIELD.exec(lines[index]);
    if (!field) break;
    const name = field[1].toLowerCase();
    if (fields.has(name)) return failed(READ_TEXT.twice(name === "type" ? "Type" : "Insurer"));
    fields.set(name, field[2].trim());
  }

  const typeText = fields.get("type");
  if (typeText === undefined || typeText === "") return failed(READ_TEXT.noType);
  const type = parseType(typeText);
  if (type === undefined) return failed(READ_TEXT.badType(typeText));
  const insurer = fields.get("insurer");
  if (insurer === undefined || insurer === "") return failed(READ_TEXT.noInsurer);
  const insurerName = insurer.toLowerCase() === ANY_INSURER.toLowerCase() ? null : insurer;

  const body = markdownToHtml(lines.slice(index).join("\n"));
  // Core refuses a create with an empty body or a body of only white space ([Required],
  // EndorsementsApi/Models/EndorsementLibs.cs:49-50). isDotNetBlank applies the .NET rule.
  if (isDotNetBlank(body)) return failed(READ_TEXT.noWording);
  const html = checkBodyHtml(body);
  if (html.unsafe.length > 0) return failed(READ_TEXT.unsafe(html.unsafe));
  return { ok: true, line, identifier, title, type, insurerName, body, unusualHtml: html.unusual };
}

// A section that makes the read throw is a failed section, so that one section never stops the read of the file.
function readSectionSafely(chunk: Chunk): ReadSection {
  try {
    return readSection(chunk);
  } catch {
    return { ok: false, line: chunk.start + 1, reason: READ_TEXT.unexpected };
  }
}

// Reads a file into sections. A section that cannot be read is a failed section with the reason. The read goes on with
// the next section, so one bad section never drops the rest of the file.
export function readEndorsementFile(text: string): ReadEndorsementFile {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const header: EndorsementFileHeader = {};
  const problems: string[] = [];
  const sections: ReadSection[] = [];
  chunksOf(lines).forEach((chunk, index) => {
    if (index === 0 && chunk.heading === undefined && chunk.start === 0) sections.push(...readHeader(chunk, header, problems));
    else sections.push(readSectionSafely(chunk));
  });
  return { header, problems, sections };
}
