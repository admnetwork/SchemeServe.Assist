import { endorsementRecord } from "../../bundle/library";
import type { BundleRecord } from "../../bundle/types";
import { isBlank } from "../../question-set/blank";
import { checkIdentifier, checkTitle, parseType, READ_TEXT, type Endorsement } from "../endorsements/file";
import { LOAD_TEXT } from "../endorsements/load";
import { checkBodyHtml, markdownToHtml } from "../endorsements/markdown";
import { headingText, type SpecSection } from "../spec-sections";
import { notBuilt } from "./not-built";
import { specUnits, type SpecUnit } from "./units";

// The endorsement records of a specification build (slice 18 Task 10). Each row of an endorsement table is a record of the bundle, or
// a refusal with its reasons. The text is the text of the specification. No model and no code writes wording.
//
// Limit: code reads the rows of a table with a header. An endorsement in another form, such as the text of a PDF, is in unread.

// unit has the whole row, such as its trigger. The other texts are "" when the row does not have them.
type EndorsementRow = { unit: SpecUnit; identifier: string; title: string; text: string };

// - needsWording: the mark "Wording needed". It is not in the record, so no document can print it.
// - warnings: what the person must check in the text.
export type BuiltEndorsement = EndorsementRow & { record: BundleRecord; needsWording: boolean; warnings: string[] };
export type RefusedEndorsement = EndorsementRow & { reasons: string[] };

// unread has each unit of an endorsement section that is not a row of an endorsement table, such as the triggers and the introduction.
export type SpecEndorsements = { built: BuiltEndorsement[]; refused: RefusedEndorsement[]; unread: SpecUnit[] };

export const ENDORSEMENT_ROW_TEXT = {
  noIdentifier: "The row has no identifier. A rule finds an endorsement by its identifier.",
  noTitle: "The row has no title.",
  noText: "The row has no wording and no summary. SchemeServe does not save an endorsement with no text.",
  split: (identifier: string) => `The identifier "${identifier}" has "," or "/". A rule reads it as more than one identifier. Use another character, such as "-".`,
  duplicate: (identifier: string, count: number) => `The identifier "${identifier}" is on ${count} rows. Each endorsement needs its own identifier.`,
  type: (type: string) => `The type "${type}" is not Conditions or Memorandum. Assist uses Conditions.`,
} as const;

// The rule engine splits the EndorsementValue of a rule on these two characters (bundle/rules.ts:49-50). Core has no code for that value.
// Core has no check of the characters, only the limit of 25 (EndorsementsApi/Models/EndorsementLibs.cs:55-57), which checkIdentifier has.
const SPLITS = /[,/]/;

const plainHeading = (cell: string) => headingText(cell).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const IDENTIFIER = /^((endorsement|clause) )?(id|identifier|ref|reference|code|no|number)$/;
const NAMED_IDENTIFIER = /^(endorsement|clause)\b/;
// This heading is the identifier in "Endorsement | Title", and the title in "Code | Endorsement".
const SUBJECT = /^(endorsement|clause)$/;
const TITLE = /^((endorsement|clause) )?(title|name|heading)$/;
const TEXT = /^((endorsement|clause|policy|full|complete|final|approved|draft|sample) )*(wording|text)( summary)?$|^(summary( of( the)? wording)?|description|content)$/;
// Only the specification can say that a text is the complete wording. Code cannot see it in the words, because a summary is also a
// correct sentence. So each other heading gives the mark, and also a text with no full stop or with a note such as "to be confirmed".
const COMPLETE = /^(full|complete|final|approved)\b.*\b(wording|text)$/;
const UNFINISHED = /\b(tbc|tba|to follow|to be (added|advised|agreed|confirmed|provided|supplied))\b|[^.!?"'”’)\]*_]\s*$/i;

type Columns = { identifier: number; title: number; texts: number[]; complete: number[]; type: number };

// The columns of an endorsement table, or null for another table. A column that the table does not have is -1.
function columnsOf(header: readonly string[], isInSection: boolean): Columns | null {
  const names = header.map(plainHeading);
  const place = (pattern: RegExp) => names.findIndex((name) => pattern.test(name));
  const [ownIdentifier, ownTitle, subject] = [place(IDENTIFIER), place(TITLE), place(SUBJECT)];
  const identifier = ownIdentifier === -1 && ownTitle !== -1 ? subject : ownIdentifier;
  const title = ownTitle === -1 ? subject : ownTitle;
  const texts = names.flatMap((name, index) => (TEXT.test(name) ? [index] : []));
  const isNamed = identifier !== -1 && NAMED_IDENTIFIER.test(names[identifier]!);
  // In a section with another title, only the heading of the identifier can show that a table has endorsements.
  const isTable = texts.length > 0 ? isNamed || (isInSection && title !== -1) : isInSection && identifier !== -1 && ownTitle !== -1;
  return isTable ? { identifier, title, texts, complete: texts.filter((index) => COMPLETE.test(names[index]!)), type: names.indexOf("type") } : null;
}

const hasWords = (cell: string) => /[\p{L}\p{N}]/u.test(cell);

export function specEndorsements(sections: readonly SpecSection[]): SpecEndorsements {
  const inSection = new Set(notBuilt(sections).parts.flatMap(({ kinds, sectionIds }) => (kinds.includes("endorsement") ? sectionIds : [])));
  const unread: SpecUnit[] = [];
  const rows = specUnits(sections).units.flatMap((unit) => {
    const isInSection = inSection.has(unit.sectionId);
    const columns = unit.source === "row" ? columnsOf(unit.header, isInSection) : null;
    if (columns === null) {
      if (isInSection) unread.push(unit);
      return [];
    }
    // A cell such as "-" is empty. "\|" is the sign "|" in a cell.
    const cell = (index: number) => (hasWords(unit.cells[index] ?? "") ? unit.cells[index]!.replaceAll("\\|", "|") : "");
    const from = [...columns.complete, ...columns.texts].find((index) => cell(index) !== "") ?? -1;
    const text = cell(from);
    const row: EndorsementRow = { unit, identifier: headingText(cell(columns.identifier)), title: headingText(cell(columns.title)), text };
    const body = markdownToHtml(text);
    const html = checkBodyHtml(body);
    const reasons = [
      isBlank(row.identifier) ? ENDORSEMENT_ROW_TEXT.noIdentifier : checkIdentifier(row.identifier),
      SPLITS.test(row.identifier) ? ENDORSEMENT_ROW_TEXT.split(row.identifier) : undefined,
      isBlank(row.title) ? ENDORSEMENT_ROW_TEXT.noTitle : checkTitle(row.title),
      isBlank(text) ? ENDORSEMENT_ROW_TEXT.noText : undefined,
      html.unsafe.length > 0 ? READ_TEXT.unsafe(html.unsafe) : undefined,
    ].filter((reason) => reason !== undefined);
    // SchemeServe needs a type, and a specification seldom gives one.
    const givenType = cell(columns.type);
    const type = parseType(givenType);
    const warnings = [...(html.unusual.length > 0 ? [LOAD_TEXT.unusualHtml(html.unusual)] : []), ...(givenType !== "" && type === undefined ? [ENDORSEMENT_ROW_TEXT.type(givenType)] : [])];
    return [{ row, body, reasons, type: type ?? "Conditions", needsWording: !columns.complete.includes(from) || UNFINISHED.test(text), warnings }];
  });

  // checkResult finds an identifier in any case, so two rows that differ only in case are the same here.
  const counts = new Map<string, number>();
  const keyOf = ({ identifier }: EndorsementRow) => identifier.toLowerCase();
  for (const { row, reasons } of rows) if (reasons.length === 0) counts.set(keyOf(row), (counts.get(keyOf(row)) ?? 0) + 1);

  const built: BuiltEndorsement[] = [];
  const refused: RefusedEndorsement[] = [];
  rows.forEach(({ row, body, reasons, type, needsWording, warnings }, index) => {
    const count = counts.get(keyOf(row)) ?? 0;
    if (reasons.length > 0) return void refused.push({ ...row, reasons });
    if (count > 1) return void refused.push({ ...row, reasons: [ENDORSEMENT_ROW_TEXT.duplicate(row.identifier, count)] });
    built.push({ ...row, record: recordOf({ identifier: row.identifier, title: row.title, type, insurerId: 0, body }, index + 1), needsWording, warnings });
  });
  return { built, refused, unread };
}

// The scheme id is 0 until withSchemeId (record.ts) gives it. endorsementRecord makes no slot for 0, so this adds the slot.
function recordOf(endorsement: Endorsement, id: number): BundleRecord {
  const record = endorsementRecord({ ...endorsement, endorsementLibId: id, schemeId: 0 });
  if (record === undefined) throw new Error("Assist made an endorsement that it cannot read.");
  return { ...record, sourceIds: [...record.sourceIds, { path: "schemeId", idKind: "scheme", sourceId: 0 }] };
}
