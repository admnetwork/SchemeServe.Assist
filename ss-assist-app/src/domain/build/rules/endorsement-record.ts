import { endorsementRecord } from "../../bundle/library";
import type { BundleRecord } from "../../bundle/types";
import { isBlank } from "../../question-set/blank";
import { checkIdentifier, checkTitle, parseType, READ_TEXT, type Endorsement, type EndorsementType } from "../endorsements/file";
import { LOAD_TEXT } from "../endorsements/load";
import { checkBodyHtml, markdownToHtml } from "../endorsements/markdown";
import { WORDING_TAGS, wordingNodes, type WordingNode } from "../endorsements/wording";
import { headingText, type SpecSection } from "../spec-sections";
import { notBuilt } from "./not-built";
import { specUnits, type SpecUnit } from "./units";

// The endorsement records of a specification build (slice 18 Task 10). Each row of an endorsement table is a record of the bundle, or
// a refusal with its reasons. The text is the text of the specification. No model and no code writes wording.
//
// A paragraph can also give the wording, such as "K1 Turf. We do not cover ...". Code reads it when a table gives the same identifier and
// title, because only the table shows where the title ends. The wording goes on to the next line that starts with such an identifier and title.
// The paragraph takes the place of a table with only a description or a summary. A full wording in the table comes first.
//
// Limit: an endorsement in another form, such as the text of a PDF, is in unread.

// unit has the whole row, such as its trigger. The other texts are "" when the row does not have them.
// quote is the place of the wording in the unit. It is there only when one unit has more than one wording.
type EndorsementRow = { unit: SpecUnit; identifier: string; title: string; text: string; quote?: { start: number; end: number } };

// - needsWording: the mark "Wording needed". It is not in the record, so no document can print it.
// - warnings: what the person must check in the row.
export type BuiltEndorsement = EndorsementRow & { record: BundleRecord; needsWording: boolean; warnings: string[] };
export type RefusedEndorsement = EndorsementRow & { reasons: string[] };

// unread has each other unit of a section about endorsements, and each other row of a table whose header names an endorsement. Examples
// are the triggers, the introduction, and a header that comes again.
export type SpecEndorsements = { built: BuiltEndorsement[]; refused: RefusedEndorsement[]; unread: SpecUnit[] };

export const ENDORSEMENT_ROW_TEXT = {
  noIdentifier: "The row has no identifier. A rule finds an endorsement by its identifier.",
  noTitle: "The row has no title.",
  noText: "The row has no wording and no summary. SchemeServe does not save an endorsement with no text.",
  noColumn: (what: "identifier" | "title" | "wording") => `Assist found no column for the ${what}.`,
  twoIdentifiers: (headings: readonly string[]) => `Assist cannot choose the column of the identifier. These columns can have it: ${headings.join(", ")}.`,
  moreCells: 'The row has more cells than the header of its table. A "|" in the wording can cause this.',
  split: (identifier: string) => `The identifier "${identifier}" has "," or "/". A rule reads it as more than one identifier. Use another character, such as "-".`,
  duplicate: (identifier: string, count: number) => `The identifier "${identifier}" is on ${count} rows. Each endorsement needs its own identifier.`,
  type: (type: string) => `The type "${type}" is not Conditions or Memorandum. Assist uses Memorandum.`,
  tags: (tags: readonly string[]) => `Assist took these tags out of the identifier or the title: ${tags.join(", ")}. Check that no word is missing.`,
  unsafe: (items: readonly string[]) => `The identifier or the title holds HTML that Assist does not save: ${items.join(", ")}.`,
  moreText: "The next row has more text and no title of its own. The text can be a part of this wording.",
  moreParagraph: "The next paragraph has no identifier. It can be a part of this wording.",
  moreTable: "A table comes after this text, and it gives no title and no wording for an endorsement. It can be a part of this wording.",
  otherLine: (identifier: string) => `A line of this text starts with "${identifier}", and no table gives this identifier and title. Another endorsement can start there.`,
  textBefore: "Another text is above the identifier. It is not in this wording.",
  longerTitle: "The title in this text can be longer than the one in the table. Check where the wording starts.",
  twoWordings: (section: string) => `The specification has another wording for this endorsement, in "${section}". The two are not the same. Assist uses this one.`,
  replaced: (column: string, table: string, section: string) => `The column "${column}" in "${table}" only says where the wording is. Assist uses the text in "${section}".`,
  otherText: (used: string, others: readonly string[]) => `Assist uses the text of the column "${used}". The row also has text in: ${others.join(", ")}.`,
} as const;

// The rule engine splits the EndorsementValue of a rule on these two characters (bundle/rules.ts:49-50). Core has no code for that value.
// Core has no check of the characters, only the limit of 25 (EndorsementsApi/Models/EndorsementLibs.cs:55-57), which checkIdentifier has.
export const SPLITS = /[,/]/;

// The Endorsements tab of the admin screen shows only this type (SchemeServe.Frontend.Mono apps/endorsements/src/dataLayer/types.ts:5).
const DEFAULT_TYPE = "Memorandum";

// A heading of a column matches when all its words are in the list, in any order, and one of them is a main word.
const plainHeading = (cell: string) => headingText(cell.replace(/#/g, " number ")).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const ABOUT = "endorsements?|clauses?|endts?";
const headingOf = (main: string, other: string) => new RegExp(`^(?=.*\\b(${main})\\b)((${main}|${other})( |$))+$`);
const IDENTIFIER = headingOf("id|identifier|ref|reference|code|no|number", ABOUT);
const TITLE = headingOf("title|name|heading", ABOUT);
const TEXT = headingOf("wording|text|summary|description|details|content", `${ABOUT}|policy|full|complete|final|approved|draft|sample|short|suggested|proposed|of|the`);
// This heading is the identifier in "Endorsement | Title", and the title in "Code | Endorsement".
const SUBJECT = new RegExp(`^(${ABOUT})$`);
const NAMES_ENDORSEMENT = new RegExp(`\\b(${ABOUT})\\b`);
// Only the specification can say that a text is the complete wording. Code cannot see it in the words, because a summary is also a
// correct sentence. So each other heading gives the mark, and also a text with no full stop or with a note such as "to be confirmed".
const COMPLETE = /^(?!.*\b(draft|sample|short|summary|suggested|proposed)\b)(?=.*\b(full|complete|final|approved)\b).*\b(wording|text)\b/;
const WORDING = /^(?!.*\b(short|summary)\b).*\b(wording|text)\b/;
const UNFINISHED = /\b(tb[acd]|to follow|attached|as per|to be (added|advised|agreed|confirmed|provided|supplied))\b|^\s*see\b|[^.!?"'”’)\]*_]\s*$/i;

// identifiers has more than one place when code cannot choose. texts has the best column first. A column that is not there is -1.
type Columns = { identifiers: number[]; title: number; texts: number[]; complete: number[]; type: number };

// The columns of an endorsement table, or null for another table.
function columnsOf(header: readonly string[], isInSection: boolean): Columns | null {
  const names = header.map(plainHeading);
  const places = (pattern: RegExp) => names.flatMap((name, index) => (pattern.test(name) ? [index] : []));
  const [ids, titles, subjects] = [places(IDENTIFIER), places(TITLE), places(SUBJECT)];
  const named = ids.filter((index) => NAMES_ENDORSEMENT.test(names[index]!));
  const identifiers = named.length > 0 ? named : titles.length > 0 ? [...ids, ...subjects] : ids;
  const isNamed = identifiers.some((index) => NAMES_ENDORSEMENT.test(names[index]!));
  const title = titles[0] ?? subjects[0] ?? -1;
  const [complete, wording] = [places(COMPLETE), places(WORDING)];
  const texts = [...new Set([...complete, ...wording, ...places(TEXT)])].filter((index) => TEXT.test(names[index]!));
  // In a section with another title, only the heading of the identifier can show that a table has endorsements.
  const isTable = texts.length > 0 ? isNamed || (isInSection && title !== -1) : isInSection && identifiers.length > 0 && titles.length > 0;
  return isTable ? { identifiers, title, texts, complete, type: names.indexOf("type") } : null;
}

// True for a row with the words of a header in the places of the identifier and the title.
function isHeaderAgain(cells: readonly string[], { identifiers, title }: Columns): boolean {
  const isHeading = (index: number | undefined, pattern: RegExp) => {
    const name = plainHeading(cells[index ?? -1] ?? "");
    return pattern.test(name) || SUBJECT.test(name);
  };
  const isIdentifier = isHeading(identifiers[0], IDENTIFIER);
  const isTitle = isHeading(title, TITLE) || isHeading(title, TEXT);
  return (isIdentifier || identifiers.length === 0) && (isTitle || title === -1) && (isIdentifier || isTitle);
}

const hasWords = (cell: string) => /[\p{L}\p{N}]/u.test(cell);
const printed = (nodes: readonly WordingNode[]): string => nodes.map((node) => (node.kind === "text" ? node.text : printed(node.children))).join(" ");
// True when a wording in Markdown prints a letter or a number. A reference such as "&ensp;" that the view does not know is a sign, and no word.
export const printsWords = (markdown: string) => hasWords(printed(wordingNodes(markdownToHtml(markdown))).replace(/&[a-z]+;/gi, " "));

// An identifier or a title with no Markdown, no usual tag, and no character that a person cannot see.
const TAGS = new RegExp(`</?(${WORDING_TAGS.join("|")})\\b[^>]*>`, "gi");
const cleaned = (cell: string) =>
  headingText(cell.replace(/<br\b[^>]*>/gi, " ").replace(TAGS, "").replace(/&nbsp;/gi, " ").replace(/[`\p{Cf}]/gu, ""))
    .replace(/\\(?=[^\p{L}\p{N}\s])/gu, "")
    .replace(/\s+/g, " ")
    .trim();

// table is the place of the header of the table. isPartial is true for a table that can be about the endorsements of another table.
// hasWording is true for a row with text in a column of wording, and not only in a column such as "Description".
type Draft = { row: EndorsementRow; table: number; isPartial: boolean; hasWording: boolean; textHeading: string; body: string; reasons: string[]; type: EndorsementType; needsWording: boolean; warnings: string[] };

function draftOf(unit: SpecUnit, header: readonly string[], columns: Columns, table: number): Draft {
  const { identifiers, title, texts, complete } = columns;
  // A cell such as "-" is empty. "\|" is the sign "|" in a cell.
  const cell = (index: number) => (hasWords(unit.cells[index] ?? "") ? unit.cells[index]!.replaceAll("\\|", "|") : "");
  const filled = texts.filter((index) => printsWords(cell(index)));
  const [from = -1, ...others] = filled;
  // With no text to print, the first cell is still read, so that unsafe HTML gives its reason.
  const text = cell(from === -1 ? (texts[0] ?? -1) : from);
  const row: EndorsementRow = { unit, identifier: identifiers.length > 1 ? "" : cleaned(cell(identifiers[0] ?? -1)), title: cleaned(cell(title)), text };
  const body = markdownToHtml(text);
  const html = checkBodyHtml(body);
  const { identifier } = row;
  const nameHtml = checkBodyHtml(`${identifier} ${row.title}`);
  const tags = [cell(identifiers[0] ?? -1), cell(title)].flatMap((words) => words.match(TAGS) ?? []);
  const { noColumn, noIdentifier, noTitle, noText, twoIdentifiers, moreCells, split, otherText } = ENDORSEMENT_ROW_TEXT;
  const identifierReason = () => {
    if (identifiers.length === 0) return noColumn("identifier");
    if (identifiers.length > 1) return twoIdentifiers(identifiers.map((index) => header[index]!));
    return isBlank(identifier) ? noIdentifier : checkIdentifier(identifier);
  };
  const reasons = [
    unit.cells.slice(header.length).some(hasWords) ? moreCells : undefined,
    identifierReason(),
    SPLITS.test(identifier) ? split(identifier) : undefined,
    title === -1 ? noColumn("title") : isBlank(row.title) ? noTitle : checkTitle(row.title),
    texts.length === 0 ? noColumn("wording") : from === -1 ? noText : undefined,
    nameHtml.unsafe.length > 0 ? ENDORSEMENT_ROW_TEXT.unsafe(nameHtml.unsafe) : undefined,
    html.unsafe.length > 0 ? READ_TEXT.unsafe(html.unsafe) : undefined,
  ].filter((reason) => reason !== undefined);
  // SchemeServe needs a type, and a specification seldom gives one.
  const givenType = cell(columns.type);
  const type = parseType(givenType);
  const warnings = [
    html.unusual.length > 0 ? LOAD_TEXT.unusualHtml(html.unusual) : undefined,
    tags.length > 0 ? ENDORSEMENT_ROW_TEXT.tags(tags) : undefined,
    givenType !== "" && type === undefined ? ENDORSEMENT_ROW_TEXT.type(givenType) : undefined,
    others.length > 0 ? otherText(header[from]!, others.map((index) => header[index]!)) : undefined,
  ].filter((warning) => warning !== undefined);
  const isPartial = title === -1 || texts.length === 0 || /\b(triggers?|rules?)\b/i.test(unit.sectionTitle);
  const hasWording = from !== -1 && WORDING.test(plainHeading(header[from]!));
  return { row, table, isPartial, hasWording, textHeading: headingText(header[from] ?? ""), body, reasons, type: type ?? DEFAULT_TYPE, needsWording: !complete.includes(from) || UNFINISHED.test(text), warnings };
}

// The titles that the tables give for each identifier, also a table with only the triggers.
type Names = Map<string, { identifier: string; titles: Set<string> }>;
function titlesOf(units: readonly SpecUnit[]): Names {
  const found: Names = new Map();
  for (const { cells, header } of units) {
    const names = header.map(plainHeading);
    const [identifier, title] = [IDENTIFIER, TITLE].map((pattern) => cleaned(cells[names.findIndex((name) => pattern.test(name))] ?? "")) as [string, string];
    if (isBlank(identifier) || isBlank(title)) continue;
    const own = found.get(identifier.toLowerCase()) ?? { identifier, titles: new Set() };
    own.titles.add(title);
    found.set(identifier.toLowerCase(), own);
  }
  return found;
}

const escaped = (words: string) => words.split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&")).join("\\s+");
// The start of a paragraph with a wording: the identifier, the title, and a sign after it. The title can be in bold.
const startOf = (identifier: string, title: string) => new RegExp(`^\\s*(?:[-*+•]\\s+|\\d+[.)]\\s+)?[*_]*${escaped(identifier)}[*_]*(?:\\s*[-:.)–—]\\s*|\\s+)[*_]*${escaped(title)}(?:[*_]*\\s*[-:.–—][*_]*|[*_]+)\\s+(?=\\S)`, "i");
const NAMES_WORDING = /\b(wordings?|texts?)\b/i;
const NOT_COMPLETE = /\b(draft|sample|short|summary|summaries|suggested|proposed)\b/i;

// A cell that only says where the wording is, such as "See section 5.2." A cell with any other words is a wording.
const POINTS = /^\s*(?:please\s+)?(?:see|refer to|shown in|as(?: per| in| shown in)?)\s+(?:the\s+)?(?:(?:(?:sections?|parts?|pages?|clauses?|schedules?|appendix|annex|wordings?)(?:\s+(?:\d[\d.]*|[a-z]))?|\d+(?:\.\d+)*)(?:\s+(?:below|above|attached))?|below|above|attached)(?:\s+for\s+the\s+(?:full\s+|complete\s+)?(?:wording|text))?\s*\.?\s*$/i;
// "K12" and "K-1" have another form than "K1". A short number alone can be the number of an item in a list.
const shapeOf = (identifier: string) => identifier.toLowerCase().replace(/\p{L}/gu, "a").replace(/\d/g, "9");
const LINE_IDENTIFIER = /^\s*(?:[-*+•]\s+)?[*_]*([\p{L}\d][\p{L}\d.-]*?)[*_]*(?:[.:)]?\s|$)/u;

type Start = { at: number; textAt: number; identifier: string; title: string; isLonger: boolean };

// Each line of a unit that starts with an identifier and its title.
function startsIn(text: string, names: Names): Start[] {
  const near = [...names].filter(([key]) => text.toLowerCase().includes(key));
  if (near.length === 0) return [];
  return [...text.matchAll(/^.*$/gm)].flatMap(({ 0: line, index: at }): Start[] => {
    if (line.trim() === "") return [];
    const rest = text.slice(at);
    for (const [key, { identifier, titles }] of near) {
      for (const title of titles) {
        const [found] = startOf(key, title).exec(rest) ?? [];
        if (found !== undefined) return [{ at, textAt: at + found.length, identifier, title, isLonger: /[-–—][*_]*\s+$/.test(found) && /^\p{Ll}/u.test(rest.slice(found.length)) }];
      }
    }
    return [];
  });
}

// The wordings in a paragraph or an item. The text after the title is the wording, with no change.
function paragraphDrafts(unit: SpecUnit, names: Names): Draft[] {
  const starts = startsIn(unit.text, names);
  const shapes = new Set([...names.keys()].map(shapeOf).filter((shape) => shape.includes("a") || shape.length > 2));
  return starts.map(({ at, textAt, identifier, title, isLonger }, index) => {
    const next = starts[index + 1]?.at;
    // The spaces or the sign of a hard break before the next wording are no part of this one.
    const text = next === undefined ? unit.text.slice(textAt) : unit.text.slice(textAt, next).replace(/\\?\s*$/, "");
    const found = draftOf({ ...unit, cells: [identifier, title, text] }, ["Identifier", "Title", "Full wording"], { identifiers: [0], title: 1, texts: [2], complete: [2], type: -1 }, -1);
    const other = text.split("\n").slice(1).flatMap((line) => LINE_IDENTIFIER.exec(line)?.[1] ?? []).find((word) => /\d/.test(word) && shapes.has(shapeOf(word)));
    const { longerTitle, otherLine, textBefore } = ENDORSEMENT_ROW_TEXT;
    const doubts = [...(isLonger ? [longerTitle] : []), ...(other === undefined ? [] : [otherLine(other)]), ...(index === 0 && hasWords(unit.text.slice(0, at)) ? [textBefore] : [])];
    const isComplete = /\bwordings?\b/i.test(unit.sectionTitle) && !NOT_COMPLETE.test(unit.sectionTitle);
    return {
      ...found,
      row: { ...found.row, unit, ...(starts.length === 1 ? {} : { quote: { start: at, end: textAt + text.length } }) },
      isPartial: false,
      needsWording: found.needsWording || !isComplete || doubts.length > 0,
      warnings: [...found.warnings, ...doubts],
    };
  });
}

// checkResult finds an identifier in any case, so two rows that differ only in case are the same here.
const keyOf = ({ row }: Draft) => row.identifier.toLowerCase();

export function specEndorsements(sections: readonly SpecSection[]): SpecEndorsements {
  const known = new Set(notBuilt(sections).parts.flatMap(({ kinds, sectionIds }) => (kinds.includes("endorsement") ? sectionIds : [])));
  const { units, leftOut } = specUnits(sections);
  const headers = leftOut.filter(({ reason }) => reason === "header").map(({ start }) => start);
  const unread: SpecUnit[] = [];
  const drafts: Draft[] = [];
  const names = titlesOf(units);
  const paragraphs = new Set<Draft>();
  // The wording above, for a paragraph or a table that can go on from it.
  let wording: Draft | null = null;
  const goesOn = (unit: SpecUnit, warning: string) => {
    if (wording === null || wording.row.unit.sectionId !== unit.sectionId || wording.warnings.includes(warning)) return;
    wording.warnings.push(warning);
    wording.needsWording = true;
  };
  const { moreParagraph, moreTable } = ENDORSEMENT_ROW_TEXT;
  const givesEndorsement = (header: readonly string[]) => header.map(plainHeading).some((name) => TITLE.test(name) || SUBJECT.test(name) || WORDING.test(name));
  // A header that comes again can have other columns. The rows under it then use it.
  let again: { table: number; header: readonly string[] } | null = null;
  for (const unit of units) {
    const table = headers.filter((start) => start < unit.start).at(-1) ?? -1;
    const header: readonly string[] = again !== null && again.table === table && unit.source === "row" ? again.header : unit.header;
    const columns = header.length === 0 ? null : columnsOf(header, known.has(unit.sectionId));
    if (columns !== null && !isHeaderAgain(unit.cells, columns)) {
      const draft = draftOf(unit, header, columns, table);
      if (draft.row.identifier !== "" && givesEndorsement(header)) wording = null;
      else goesOn(unit, moreTable);
      drafts.push(draft);
      continue;
    }
    const isText = unit.source !== "row" && !/\b(triggers?|rules?)\b/i.test(unit.sectionTitle) && (known.has(unit.sectionId) || NAMES_WORDING.test(unit.sectionTitle));
    const own = isText ? paragraphDrafts(unit, names) : [];
    if (own.length > 0) {
      if (own[0]!.warnings.includes(ENDORSEMENT_ROW_TEXT.textBefore)) goesOn(unit, moreParagraph);
      for (const paragraph of own) {
        drafts.push(paragraph);
        paragraphs.add(paragraph);
      }
      wording = own.at(-1)!;
      continue;
    }
    if (isText) goesOn(unit, moreParagraph);
    // A row with a known identifier starts another endorsement only when its table gives titles or wordings. A table of limits can also have it.
    else if (unit.source === "row" && givesEndorsement(header) && unit.cells.some((cell) => names.has(cleaned(cell).toLowerCase()))) wording = null;
    else if (unit.source === "row") goesOn(unit, moreTable);
    if (columns !== null) again = { table, header: unit.cells };
    if (known.has(unit.sectionId) || [unit.sectionTitle, ...unit.header, ...header].some((words) => NAMES_ENDORSEMENT.test(words.toLowerCase()))) unread.push(unit);
  }

  // A row of a trigger table repeats the identifier of an endorsement of another table, or has no column for one. A row with wording or
  // with another title is never a trigger. It stays as a record or a refusal, so that the person sees it.
  // A paragraph and a table can also give the text of one endorsement. The one that is not used goes to unread.
  const notUsed = new Set<Draft>();
  const isFull = ({ hasWording, row }: Draft) => hasWording && !POINTS.test(row.text);
  for (const inTable of drafts.filter((draft) => !paragraphs.has(draft) && draft.row.identifier !== "")) {
    const ofIdentifier = [...paragraphs].filter((one) => keyOf(one) === keyOf(inTable));
    const same = ofIdentifier.filter((one) => ["", one.row.title.toLowerCase()].includes(inTable.row.title.toLowerCase()));
    if (isFull(inTable) && inTable.reasons.length === 0) {
      // The paragraph can have the title of another table, and an identifier is for one endorsement.
      for (const one of ofIdentifier) {
        notUsed.add(one);
        if (one.row.text.replace(/\s+/g, " ").trim() === inTable.row.text.replace(/\s+/g, " ").trim()) continue;
        inTable.warnings.push(ENDORSEMENT_ROW_TEXT.twoWordings(one.row.unit.sectionTitle));
        inTable.needsWording = true;
      }
    } else if (!isFull(inTable) && same.some(({ reasons }) => reasons.length === 0)) {
      notUsed.add(inTable);
      for (const one of same) {
        if (inTable.type !== DEFAULT_TYPE) one.type = inTable.type;
        if (inTable.hasWording) one.warnings.push(ENDORSEMENT_ROW_TEXT.replaced(inTable.textHeading, inTable.row.unit.sectionTitle, one.row.unit.sectionTitle));
      }
    }
  }
  const complete = drafts.filter(({ isPartial }) => !isPartial);
  const repeats = (draft: Draft) => complete.some((other) => keyOf(other) === keyOf(draft) && ["", other.row.title.toLowerCase()].includes(draft.row.title.toLowerCase()));
  const hasNoIdentifier = ({ row, reasons }: Draft) => /\btriggers?\b/i.test(row.unit.sectionTitle) && reasons.includes(ENDORSEMENT_ROW_TEXT.noColumn("identifier"));
  const rows = drafts.filter((draft) => {
    const isTrigger = notUsed.has(draft) || (draft.isPartial && !draft.hasWording && (hasNoIdentifier(draft) || (draft.row.identifier !== "" && repeats(draft))));
    if (isTrigger) unread.push(draft.row.unit);
    return !isTrigger;
  });
  unread.sort((a, b) => a.start - b.start);

  // A row with text and no title of its own can go on from the row above it, as a merged cell does.
  let last: Draft | null = null;
  for (const draft of rows) {
    const above: Draft | null = last?.table === draft.table ? last : null;
    if (draft.row.title === "" && (draft.row.identifier === "" || (above !== null && keyOf(above) === keyOf(draft)))) {
      if (above === null || draft.row.text === "" || above.warnings.includes(ENDORSEMENT_ROW_TEXT.moreText)) continue;
      above.warnings.push(ENDORSEMENT_ROW_TEXT.moreText);
      above.needsWording = true;
    } else last = draft;
  }

  const counts = new Map<string, number>();
  for (const draft of rows) if (draft.reasons.length === 0) counts.set(keyOf(draft), (counts.get(keyOf(draft)) ?? 0) + 1);
  const built: BuiltEndorsement[] = [];
  const refused: RefusedEndorsement[] = [];
  rows.forEach((draft, index) => {
    const { row, body, reasons, type, needsWording, warnings } = draft;
    const count = counts.get(keyOf(draft)) ?? 0;
    if (reasons.length > 0) return void refused.push({ ...row, reasons });
    if (count > 1) return void refused.push({ ...row, reasons: [ENDORSEMENT_ROW_TEXT.duplicate(row.identifier, count)] });
    built.push({ ...row, record: recordOf({ identifier: row.identifier, title: row.title, type, insurerId: 0, body }, index + 1), needsWording, warnings });
  });
  return { built, refused, unread };
}

// The record of an endorsement whose wording comes from the person. The person says that the wording is complete, so it has no mark.
export const writtenEndorsement = (row: EndorsementRow, id: number): BuiltEndorsement => ({
  ...row,
  record: recordOf({ identifier: row.identifier, title: row.title, type: DEFAULT_TYPE, insurerId: 0, body: markdownToHtml(row.text) }, id),
  needsWording: false,
  warnings: [],
});

// The scheme id is 0 until withSchemeId (record.ts) gives it. endorsementRecord makes no slot for 0, so this adds the slot.
function recordOf(endorsement: Endorsement, id: number): BundleRecord {
  const record = endorsementRecord({ ...endorsement, endorsementLibId: id, schemeId: 0 });
  if (record === undefined) throw new Error("Assist made an endorsement that it cannot read.");
  return { ...record, sourceIds: [...record.sourceIds, { path: "schemeId", idKind: "scheme", sourceId: 0 }] };
}
