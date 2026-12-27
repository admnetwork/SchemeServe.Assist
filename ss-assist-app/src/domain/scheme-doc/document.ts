import { dateWords } from "../case/date-words";
import { counted } from "../chat/index-text";
import { writeDocx, type DocxBlock, type DocxText } from "../office/docx";
import { markdownLayout, quoteTable, type MarkdownBlock } from "../office/markdown";
import type { ComparisonType } from "../question-set/types";
import { IN_SPEC } from "./facts";
import { sourceKey, type Fact, type FactOf, type FactSource, type PartName, type RatingFactor, type SchemeFacts, type TriggerCondition } from "./types";

// The internal specification of a scheme (slice 13 Task 32). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "The product
// specification". One list of sections gives the page, the Markdown, and the DOCX, so the three have the same text. Pure
// functions: the clock of made comes from the caller.
// The reader always sees who wrote a statement. Each section has the mark of its layer, and each note is a quote with its author
// and date. So the words of a person never stand between the facts.
// Each name, text, and value is source text. The page shows it as plain text, and each writer escapes it.

export type Layer = "about" | "fact" | "note" | "summary";

// The words of each mark. The page shows them too.
export const LAYER_TEXT: Readonly<Record<Layer, { name: string; what: string }>> = {
  about: { name: "About this document", what: "Assist wrote this part from its reads of SchemeServe." },
  fact: { name: "Facts", what: "Assist read these facts from SchemeServe. An author's note between them has a frame, a name, and a date." },
  // The checks of summary.ts do not read the meaning of a sentence, so the words say that.
  summary: {
    name: "Summary",
    what: "The model wrote the sentences from the items named. Assist checked that each item exists and that each figure is in it. Assist did not check the meaning, such as over or under, yes or no, or a condition that is missing. Read the items before you send this text to a person.",
  },
  note: { name: "Author's notes", what: "These are the words of the authors. They are not facts from SchemeServe." },
};

// One item, or one part of a long table. source is the item that the entry is about. items is the number of items of the section that
// the entry has, such as 1 for a question and 0 for the head of its page.
export type SpecEntry = Readonly<{ source?: FactSource; items: number; blocks: readonly MarkdownBlock[] }>;

export type SectionId = "scheme" | "summary" | "note-list" | "gaps" | "insurers" | "pages" | "page-triggers" | "risk-groups" | "rules" | "endorsements" | "documents" | "lookups" | "ratings" | "notes" | "summary-rules" | "build" | "build-limits";

// count is the sum of the items of the entries, or null when Assist did not read them in full. Undefined for a section with no items.
// In "gaps" it is the number of the parts with a gap. unit names one item, when the title has more than one kind.
// notes is the number of the notes in the section.
export type SpecSection = Readonly<{ id: SectionId; title: string; layer: Layer; count?: number | null; unit?: string; notes?: number; lead?: string; entries: readonly SpecEntry[] }>;

// Where a note stands. entry is the place in the entries of the section. head is that of the frame of the note.
export type NotePlace = Readonly<{ item: string; author: string; date: string; section: SectionId; sectionTitle: string; entry: number; head: string }>;

// What a file for one insurer has in place of the words of the internal document (slice 13 Task 34). plainTitle has no name of the scheme.
export type ForInsurer = Readonly<{ name: string; plainTitle: string; header: string; fileName: string; layers: typeof LAYER_TEXT }>;

// gapLine names the parts that Assist did not read in full. It is absent when there is none. forInsurer is absent for the internal document.
// layers has the words of the marks on the page for the build version (build-layout.ts).
export type Specification = Readonly<{ layers?: typeof LAYER_TEXT; facts: SchemeFacts; made: Date; title: string; gapLine?: string; notes: readonly NotePlace[]; sections: readonly SpecSection[]; forInsurer?: ForInsurer }>;

export const countText = (count: number, unit?: string): string => (unit === undefined ? String(count) : counted(count, unit));

// The title with its numbers, such as "Rules (26), 1 note". The page and the files show the same one.
export const sectionTitle = ({ title, count, unit, notes = 0 }: SpecSection): string =>
  `${title}${count === undefined ? "" : ` (${count === null ? "not read in full" : countText(count, unit)})`}${notes === 0 ? "" : `, ${counted(notes, "note")}`}`;

export const VERSION_TEXT = { saved: "Saved", published: "Published" } as const;

export const INTERNAL_TEXT = "Internal. This document has commercial data, such as rates. Do not send it to an insurer or a broker.";

export const PART_TEXT: Readonly<Record<PartName | "scheme", string>> = {
  scheme: "Scheme",
  insurers: "Insurers",
  pages: "Pages",
  questions: "Questions",
  triggers: "Triggers",
  riskGroups: "Risk groups",
  rules: "Rules",
  endorsements: "Endorsements",
  documents: "Document templates",
  lookups: "Lookups",
  ratings: "Ratings",
  notes: "Author's notes",
};

// Such as "24 December 2026, 10:15 UTC". The text names the zone, because a reader can be in another one.
export const timeWords = (iso: string): string => `${dateWords(iso.slice(0, 10))}, ${iso.slice(11, 16)} UTC`;

// Takes the fields that a function does not use. So a field that is new in the facts does not compile here.
const nothingElse = (_rest: Record<string, never>): void => undefined;

// The parts of an entry

export const heading = (level: 3 | 4, text: string): MarkdownBlock => ({ kind: "heading", level, text });
export const bullets = (items: readonly DocxText[]): MarkdownBlock[] => (items.length === 0 ? [] : [{ kind: "list", ordered: false, items }]);
export const paragraph = (text: string): MarkdownBlock => ({ kind: "paragraph", text });

// "Label: value", or nothing when there is no value.
export const line = (label: string, value: string | number | null | undefined): DocxText[] => (value === undefined || value === null || value === "" ? [] : [[{ text: `${label}: `, bold: true }, String(value)]]);
export const yesNo = (value: boolean): string => (value ? "Yes" : "No");
export const joined = (parts: readonly (string | false | undefined)[]): string => parts.filter(Boolean).join("; ");

// The rows of one table in a list. A long table goes in parts, so that the page can show a part of it.
const TABLE_ROWS = 100;
export function tableEntries(head: readonly string[], rows: readonly (readonly string[])[], widths: readonly number[], source?: FactSource): SpecEntry[] {
  return Array.from({ length: Math.ceil(rows.length / TABLE_ROWS) }, (_, index) => {
    const part = rows.slice(index * TABLE_ROWS, (index + 1) * TABLE_ROWS);
    // The rows of an item are not items of the section.
    return { ...(source ? { source, items: 0 } : { items: part.length }), blocks: [{ kind: "table", head, rows: part, widths }] };
  });
}

// An item in words, such as "risk group Main" or "trigger 2 of the page Page1".
export function itemWords({ kind, id }: FactSource): string {
  if (kind === "scheme") return "the scheme";
  if (kind === "risk-group") return `risk group ${id}`;
  if (kind !== "trigger") return `${kind} ${id}`;
  // domain/scheme-doc/facts.ts makes the id of a trigger: the page and the place, or "pages" for a trigger of a page.
  const cut = id.lastIndexOf("/");
  const page = id.slice(0, cut);
  return page === "pages" ? `trigger ${id.slice(cut + 1)} of the pages` : `trigger ${id.slice(cut + 1)} of the page ${page}`;
}

export const upperFirst = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

const noteHead = ({ source, data: { author, savedAt } }: FactOf<"note">): string => `Author's note on ${itemWords(source)} by ${author}, ${timeWords(savedAt)}`;

// isAlone: the document does not have the item, so the note needs a place of its own.
function noteBlocks(note: FactOf<"note">, isAlone = false): MarkdownBlock[] {
  const { state, name, text, author: _author, savedAt: _savedAt, ...rest } = note.data;
  nothingElse(rest);
  const place = !isAlone ? [] : [
    heading(3, upperFirst(itemWords(note.source))),
    ...bullets([
      ...line("Item", state === "gone" ? "Item not found. The scheme does not have this item now." : "This document does not have the item. Assist does not know if the scheme has it."),
      ...line("Name of the item at the last save of the note", name),
    ]),
  ];
  return [...place, { kind: "quote", head: noteHead(note), text }];
}

type QuestionData = FactOf<"question">["data"];
export type ColumnData = NonNullable<QuestionData["columns"]>[number];
// What a question and a column have in common.
type ControlData = Omit<ColumnData, "includeHour">;
// T with no field that ControlData does not have.
type Known<T> = T & Readonly<Record<Exclude<keyof T, keyof ControlData>, never>>;

const optionText = (option: NonNullable<QuestionData["options"]>[number]): string => (option === null ? "(empty)" : typeof option === "string" ? option : `${option.value ?? "(empty)"} (key ${option.key ?? "(empty)"})`);

export type Part = readonly [label: string, value: string | number | null | undefined];
export const yesOnly = (value: boolean | undefined): string | undefined => (value ? "Yes" : undefined);
const isThere = (value: unknown): boolean => value !== undefined && value !== null && value !== "";

// The pairs of a label and a value. The caller shows the name and the text.
export function controlParts<T extends ControlData>(control: Known<T>): Part[] {
  const { name: _name, text: _text, type, required, readOnly, quoteTypes, options, lookup, help, info, linkText, ...more }: ControlData = control;
  const { minDays, maxDays, minMonths, maxMonths, minYears, maxYears, minDateOffset, maxDateOffset, includeTime, maxWordLength, uploadTypes, ...rest } = more;
  nothingElse(rest);
  const parts: Part[] = [
    ["Type in SchemeServe", type],
    ["Required", yesNo(required)],
    ["Read only", yesOnly(readOnly)],
    ["Shows only for", quoteTypes && (quoteTypes.join(", ") || "no quote type")],
    ["Options", options?.map(optionText).join("; ")],
    ["Lookup", lookup],
    ["Help text", help],
    ["Information text", info],
    ["Link text", linkText],
    ["Limit in the past, in days", minDays],
    ["Limit in the past, in months", minMonths],
    ["Limit in the past, in years", minYears],
    ["Limit in the future, in days", maxDays],
    ["Limit in the future, in months", maxMonths],
    ["Limit in the future, in years", maxYears],
    ["Minimum date offset", minDateOffset],
    ["Maximum date offset", maxDateOffset],
    ["Includes the time", yesOnly(includeTime)],
    ["Maximum length", maxWordLength],
    ["File types", uploadTypes],
  ];
  return parts.filter(([, value]) => isThere(value));
}

function columnRow({ includeHour, ...control }: ColumnData): string[] {
  const parts: Part[] = [...controlParts(control), ...(includeHour ? [["Includes the hour", "Yes"] as const] : [])];
  return [control.text || control.name || "No name", control.name ?? "No system id", joined(parts.map(([label, value]) => `${label}: ${value}`))];
}

function questionBlocks({ data, source }: FactOf<"question">): MarkdownBlock[] {
  // The question stands below its page.
  const { page: _page, riskGroup, columns = [], terms, maxPageLimit, maxQuestionsPerPage, text, ...control } = data;
  return [
    heading(4, text || control.name || `Question ${source.id}`),
    ...bullets([
      ...line("System id", control.name ?? "None"),
      ...controlParts({ ...control, text: undefined }).flatMap(([label, value]) => line(label, value)),
      ...line("Policy terms", terms?.join(", ")),
      ...line("Maximum number of pages", maxPageLimit),
      ...line("Maximum number of questions on a page", maxQuestionsPerPage),
      ...line("Risk group", riskGroup),
    ]),
    ...(columns.length === 0 ? [] : [{ kind: "table", head: ["Column", "System id", "Details"], rows: columns.map(columnRow), widths: [3, 3, 5] } satisfies MarkdownBlock]),
  ];
}

function chargeText({ name, systemId, type, basis, riskGroup, coverColumn, insurer, value, ...rest }: FactOf<"charge">["data"]): DocxText {
  nothingElse(rest);
  const label = value === undefined ? "Charge" : insurer === undefined ? "Charge with a default value" : `Charge for ${insurer}`;
  return [
    { text: `${label}: `, bold: true },
    joined([name || systemId || "No name", isThere(name) && isThere(systemId) && `system id ${systemId}`, type, `basis ${basis}`, riskGroup && `risk group ${riskGroup}`, coverColumn && `cover from the column ${coverColumn}`, value !== undefined && `value ${value}`]),
  ];
}

// The triggers

// A comparison with no words here shows as SchemeServe names it.
export const COMPARISON_TEXT: Partial<Record<ComparisonType, string>> = {
  EQUAL: "is",
  NOT_EQUAL: "is not",
  GREATER_THAN: "is more than",
  LESS_THAN: "is less than",
  CONTAINS: "contains",
  NOT_CONTAINS: "does not contain",
  REGEX: "matches the pattern",
  NOT_REGEX: "does not match the pattern",
};

type Names = Readonly<{ questions: ReadonlyMap<string, string>; pages: ReadonlyMap<string, string> }>;

const named = (id: string | null, names: ReadonlyMap<string, string>): string => {
  if (id === null) return "an item with no name";
  const text = names.get(id);
  return text ? `“${text}” (${id})` : id;
};

function conditionText({ question, comparison, value, valueType, parameter, column, withheld, ...rest }: TriggerCondition, { questions }: Names): string {
  nothingElse(rest);
  const compared = value === null ? (withheld ? "a value that Assist held back" : "no value") : `“${value}”`;
  const more = joined([valueType !== "String" && `value type ${valueType}`, parameter && `parameter ${parameter}`, column !== undefined && `column ${column}`, withheld && value !== null && "Assist held back a part"]);
  return `${named(question, questions)} ${COMPARISON_TEXT[comparison as ComparisonType] ?? comparison} ${compared}${more === "" ? "" : ` (${more})`}`;
}

// Core shows or hides the target when each condition of the trigger is true (domain/ingest/in-play.ts).
export function triggerText({ data }: FactOf<"trigger">, names: Names): DocxText {
  // The heading above the trigger names its page.
  const { action, targetKind, target: id, page: _page, conditions, hidden, ...rest } = data;
  nothingElse(rest);
  const target = `the ${targetKind} ${named(id, targetKind === "page" ? names.pages : names.questions)}`;
  if (hidden) return [{ text: "Hidden: ", bold: true }, `the editor of SchemeServe hides ${target} at all times`];
  const when = conditions.length === 0 ? "with no condition" : `when ${conditions.map((condition) => conditionText(condition, names)).join(" and ")}`;
  return [{ text: `${action}: `, bold: true }, `${target}, ${when}`];
}

// The rules

type RuleData = FactOf<"rule">["data"];
const HELD_BACK = "Assist held back a part, because it can hold a password or a key, or because Assist does not know its type.";
const NO_PART_WORDS = "Assist has no words for this part.";
// Core stores no AND or OR between the conditions of a rule (../SchemeServe.Core at 8274e3ec7, RulesApi/Models/RuleCondition.cs:32-43).
// The rule engine is not in Core. It is in the package admSchemeServeDBLib: RuleConditions.Evaluate stops at the first false condition
// (docs/rule-engine.md, reading ALL_CONDITIONS of rules/readings.ts).
const ALL_TRUE = "All its conditions must be true.";

// The words, and then the parts as SchemeServe has them, so that the reader can check the words.
function partText(label: string, { type, words, noWords, parameters = [], withheld, ...rest }: RuleData["actions"][number], more: readonly (string | undefined)[] = []): DocxText {
  nothingElse(rest);
  const raw = joined([`type ${type}`, ...parameters.map(({ name, value }) => `${name} = ${value}`), ...more]);
  return [{ text: `${label}: `, bold: true }, withheld ? HELD_BACK : noWords || words === undefined ? NO_PART_WORDS : words, { text: ` (${raw})`, isRaw: true }];
}

const conditionPart = ({ operator, testValue, ...part }: RuleData["conditions"][number]): DocxText =>
  partText("Condition", part, [operator ? `operator ${operator}` : undefined, testValue ? `test value ${testValue}` : undefined]);

// Bullets, and no ordered list: Word permits 2,047 lists, and each ordered list is one of them (domain/office/docx.ts).
function ruleBlocks({ data }: FactOf<"rule">): MarkdownBlock[] {
  const { ruleId, words, insurer, recordType, status, priority, on, position, withheld, conditions, actions, ...rest } = data;
  nothingElse(rest);
  const noWords = [withheld ? HELD_BACK : "Assist has no words for the whole rule.", conditions.length > 0 && ALL_TRUE, "Read its parts."].filter(Boolean).join(" ");
  return [
    heading(3, `Rule ${ruleId}`),
    ...bullets([
      ...line("In words", words ?? noWords),
      ...line("Insurer", insurer),
      ...line("Record type", recordType ?? "None"),
      ...line("Status", status ?? "None"),
      ...line("State", on ? "On" : "Off"),
      ...line("Priority", priority),
      ...line("Place in the run order of the status", position ?? "The rule does not run"),
      ...conditions.map(conditionPart),
      ...(conditions.length === 0 ? line("Condition", "None") : []),
      ...actions.map((part) => partText("Action", part)),
      ...(actions.length === 0 ? line("Action", "None") : []),
    ]),
  ];
}

// The ratings

type RatingRow = FactOf<"rating-values">["data"]["rows"][number];

function ratingItemText({ name, parameter, value, rangeMin, rangeMax, withheld, ...rest }: RatingRow["conditions"][number]): string {
  nothingElse(rest);
  return [name, parameter, isThere(value) && `= ${value}`, isThere(rangeMin) && `from ${rangeMin}`, isThere(rangeMax) && `to ${rangeMax}`, withheld && "(Assist held back a part)"].filter(Boolean).join(" ");
}

export function ratingRow({ table, row, conditions, actions, ...rest }: RatingRow): string[] {
  nothingElse(rest);
  // Markdown has no line end in a cell, so the sign shows where the next item starts.
  const items = (list: RatingRow["conditions"]) => list.map(ratingItemText).join(";\n");
  return [String(table), String(row), items(conditions), items(actions)];
}

export function factorText({ kind, name, questions, withheld, ...rest }: RatingFactor): DocxText[] {
  nothingElse(rest);
  return line(kind === "condition" ? "Condition" : "Action", `${name}${questions.length > 0 ? ` on ${questions.join(", ")}` : ""}${withheld ? ` (${HELD_BACK})` : ""}`);
}

function ratingBlocks({ data }: FactOf<"rating">): MarkdownBlock[] {
  const { ratingId, insurer, riskGroup, recordTypes, from, to, factors, ...rest } = data;
  nothingElse(rest);
  return [
    heading(3, `Rating ${ratingId}: ${riskGroup}`),
    ...bullets([
      ...line("Insurer", insurer ?? "None"),
      ...line("Record types", recordTypes.join(", ")),
      ...line("From", from),
      ...line("To", to),
      ...(factors?.flatMap(factorText) ?? line("Factors", "Assist did not read this rating. See “Gaps”.")),
    ]),
  ];
}

// The sections

const orId = (value: string | null | undefined, id: number): string => value?.trim() || `No name (id ${id})`;

const insurerRow = ({ insurerId, name, onScheme, ...rest }: FactOf<"insurer">["data"]): string[] => (nothingElse(rest), [String(insurerId), orId(name, insurerId), onScheme === null ? "Not known" : yesNo(onScheme)]);
const documentRow = ({ id, name, insurer, ...rest }: FactOf<"document">["data"]): string[] => (nothingElse(rest), [String(id), orId(name, id), insurer]);
const lookupRow = ({ id, name, ...rest }: FactOf<"lookup">["data"]): string[] => (nothingElse(rest), [String(id), orId(name, id)]);

function schemeSection({ scheme, environment, readAt, counts, facts }: SchemeFacts, made: Date): SpecSection {
  const [first, next] = facts;
  const own = first?.kind === "scheme" ? first.data : { ...scheme, questionSetId: undefined };
  const { schemeId, name, version, questionSetId, ...rest } = own;
  nothingElse(rest);
  const note = next?.kind === "note" && isNoteOf(next, first) ? noteBlocks(next) : [];
  const rows = [
    ["Scheme", `${name || "No name"} (id ${schemeId})`],
    ["Environment", environment],
    ["Version of the question set", `${VERSION_TEXT[version]}${questionSetId ? ` (question set ${questionSetId})` : ""}`],
    ["Read started", timeWords(readAt)],
    ["Read ended", timeWords(made.toISOString())],
    ["Reader", INTERNAL_TEXT],
  ];
  const countRows = (Object.keys(counts) as PartName[]).map((part) => [PART_TEXT[part], counts[part] === null ? "Not read in full. See “Gaps”." : String(counts[part])]);
  return {
    id: "scheme",
    title: "The scheme",
    layer: "about",
    entries: [
      ...(first ? [{ source: first.source, items: 0, blocks: [{ kind: "table", head: ["Part", "Value"], rows, widths: [1, 2] } satisfies MarkdownBlock, ...note] }] : []),
      { items: 0, blocks: [heading(3, "Number of items"), { kind: "table", head: ["Part", "Number"], rows: countRows, widths: [1, 2] }] },
    ],
  };
}

// The items that lost a part, such as "rule 5010, rule 5011". Each one shows, because the reader must find it.
const itemsText = (items: readonly FactSource[] = []): string => (items.length === 0 ? "" : `Items: ${items.map(itemWords).join(", ")}`);

// The parts with a gap, each one once.
const gapParts = ({ gaps }: SchemeFacts): string[] => [...new Set(gaps.map(({ part }) => PART_TEXT[part]))];

export function gapLineOf(facts: SchemeFacts): string | undefined {
  const parts = gapParts(facts);
  if (parts.length === 0) return undefined;
  const line = `${counted(parts.length, "part")} ${parts.length === 1 ? "was" : "were"} not read in full: ${parts.join(", ")}.`;
  // A question set with no risk groups can be of a scheme of another account (setFacts in facts.ts).
  const isOther = facts.counts.questions !== null && facts.counts.riskGroups === null;
  return isOther ? `${line} SchemeServe can hide other parts, because the scheme can be of another account.` : line;
}

export const gapBullets = ({ gaps }: Pick<SchemeFacts, "gaps">): MarkdownBlock[] => bullets(gaps.flatMap(({ part, text, details = [] }) => line(PART_TEXT[part], [text, ...details].join(" "))));

export function gapsSection(facts: SchemeFacts): SpecSection {
  const { gaps, cautions, leftOut } = facts;
  const rows = leftOut
    .filter(({ count }) => count !== 0)
    .map(({ part, what, count, reason, items }) => [PART_TEXT[part], what, count === null ? "Not counted" : String(count), [reason.replace(IN_SPEC, "").trim(), itemsText(items)].filter(Boolean).join(" ")]);
  const missing = gapBullets(facts);
  const entries: SpecEntry[] = [
    ...(missing.length === 0 ? [] : [{ items: 0, blocks: missing }]),
    { items: 0, blocks: [heading(3, "What to know about the facts"), ...bullets(cautions.flatMap(({ part, text }) => line(PART_TEXT[part], text)))] },
    { items: 0, blocks: [heading(3, "What this document leaves out"), { kind: "table", head: ["Part", "Left out", "Number", "Details"], rows, widths: [3, 4, 2, 4] }] },
  ];
  return {
    id: "gaps",
    title: "Gaps",
    layer: "about",
    count: gapParts(facts).length,
    unit: "part",
    lead: gaps.length === 0 ? "Assist read each part of the scheme that this document has." : `Assist did not read these parts, or did not read them in full: ${counted(gaps.length, "gap")}.`,
    entries,
  };
}

export const NOT_FULL = "Assist did not read this part in full. See “Gaps”.";
type PartSection = (id: SectionId, title: string, name: PartName, entries: readonly SpecEntry[], unit?: string) => SpecSection;

// The number of insurers is that of the scheme, as in the table of the numbers. The table can have more of them.
function insurersSection(part: PartSection, insurers: readonly FactOf<"insurer">[]): SpecSection {
  const others = insurers.filter(({ data }) => !data.onScheme).length;
  const entries = tableEntries(["Id", "Name", "On the scheme"], insurers.map(({ data }) => insurerRow(data)), [1, 4, 1]).map((entry, index) => ({
    ...entry,
    items: insurers.slice(index * TABLE_ROWS, (index + 1) * TABLE_ROWS).filter(({ data }) => data.onScheme).length,
  }));
  const section = part("insurers", "Insurers", "insurers", entries);
  if (others === 0) return section;
  // One list gives the mark of each insurer, so all the others have the same one.
  const isKnown = insurers.every(({ data }) => data.onScheme !== null);
  const more = isKnown
    ? `The table also has ${counted(others, "insurer")} that an item names and that ${others === 1 ? "is" : "are"} not on the scheme.`
    : `The table has ${counted(others, "insurer")} that an item names. Assist does not know if ${others === 1 ? "it is" : "they are"} on the scheme.`;
  return { ...section, lead: [section.lead, more].filter(Boolean).join(" ") };
}

// One line for each note, so that a reader finds the reasons without a search.
function noteListSection({ counts }: SchemeFacts, notes: readonly NotePlace[]): SpecSection {
  const lead = counts.notes === null ? NOT_FULL : notes.length === 0 ? "SchemeServe gave no note. See “Gaps”." : undefined;
  return {
    id: "note-list",
    title: "Authors' notes",
    layer: "about",
    count: counts.notes === null ? null : notes.length,
    ...(lead === undefined ? {} : { lead }),
    entries: tableEntries(["Item", "Author", "Date", "Section"], notes.map(({ item, author, date, sectionTitle: section }) => [item, author, date, section]), [4, 2, 3, 3]),
  };
}

// The name of an item beside its id, or nothing.
function itemName({ kind, data }: Fact): string {
  if (kind === "scheme") return data.name;
  if (kind === "page" || kind === "endorsement") return data.title ?? "";
  return kind === "question" ? (data.text ?? "") : "";
}

// The facts put a note that matches directly after its item (domain/scheme-doc/facts.ts).
const isNoteOf = (note: FactOf<"note">, item: Fact | undefined): item is Fact =>
  note.data.state === "found" && item !== undefined && item.kind === item.source.kind && sourceKey(item.source) === sourceKey(note.source);

// Only the made part of an entry changes, while the sections grow.
type Growing = { source?: FactSource; items: number; blocks: MarkdownBlock[] };

export const ofKind = <Kind extends Fact["kind"]>(facts: readonly Fact[], kind: Kind): Extract<Fact, { kind: Kind }>[] => facts.filter((fact): fact is Extract<Fact, { kind: Kind }> => fact.kind === kind);

// made is the time when the read ended. The caller makes the document at once after the read.
export function specification(facts: SchemeFacts, made: Date): Specification {
  const { scheme, counts } = facts;
  const names: Names = {
    questions: new Map(ofKind(facts.facts, "question").flatMap(({ data }) => (data.name && data.text ? [[data.name, data.text] as const] : []))),
    pages: new Map(ofKind(facts.facts, "page").flatMap(({ data }) => (data.id && data.title ? [[data.id, data.title] as const] : []))),
  };
  const lists: Record<"pages" | "page-triggers" | "risk-groups" | "rules" | "endorsements" | "ratings" | "notes", Growing[]> = { pages: [], "page-triggers": [], "risk-groups": [], rules: [], endorsements: [], ratings: [], notes: [] };

  // Adds a line to the last list of the entry, or starts one with the heading.
  const addTo = (entry: Growing, item: DocxText, title?: string) => {
    const last = entry.blocks.at(-1);
    if (last?.kind === "list") entry.blocks[entry.blocks.length - 1] = { ...last, items: [...last.items, item] };
    else entry.blocks.push(...(title === undefined ? [] : [heading(4, title)]), ...bullets([item]));
  };

  // The entry of the last item, for the facts that follow it.
  let current: Growing | undefined;
  const start = (list: Growing[], source: FactSource, blocks: MarkdownBlock[], items = 1) => list.push((current = { source, items, blocks }));
  // The page of the first place of each question that has a note. A question can be on two pages, and the note is at the first one.
  const noted = new Map<string, string>();
  // Each note with the entry that has it. The sections below give the place.
  const placed: { note: FactOf<"note">; item: string; entry?: Growing }[] = [];
  // The entry with the triggers of the last page.
  let triggers: Growing | undefined;

  facts.facts.forEach((fact, index) => {
    switch (fact.kind) {
      case "page": {
        const { id, title, kind, isPostQuote, quoteTypes, ...rest } = fact.data;
        nothingElse(rest);
        triggers = undefined;
        start(lists.pages, fact.source, [
          heading(3, `Page: ${title || "No title"}`),
          ...bullets([...line("Id", id ?? "None"), ...line("Kind", kind), ...line("After the quote", yesOnly(isPostQuote)), ...line("Shows only for", quoteTypes && (quoteTypes.join(", ") || "no quote type"))]),
        ], 0);
        break;
      }
      case "question": {
        start(lists.pages, fact.source, questionBlocks(fact));
        const first = noted.get(sourceKey(fact.source));
        if (current && first !== undefined) current.blocks.push(paragraph(`The author's note on this question is at its first place, on the page ${named(first, names.pages)}.`));
        break;
      }
      case "trigger":
        if (fact.data.targetKind === "page") lists["page-triggers"].push({ source: fact.source, items: 1, blocks: bullets([triggerText(fact, names)]) });
        else {
          if (!triggers) lists.pages.push((triggers = { items: 0, blocks: [heading(4, `Triggers of the page ${named(fact.data.page ?? null, names.pages)}`)] }));
          addTo(triggers, triggerText(fact, names));
        }
        break;
      case "risk-group": {
        const { name, reportName, isAddOn, ...rest } = fact.data;
        nothingElse(rest);
        start(lists["risk-groups"], fact.source, [heading(3, name?.trim() || "Risk group with no name"), ...bullets([...line("Name in reports", reportName), ...line("Add-on", yesNo(isAddOn))])]);
        break;
      }
      case "default-insurer": {
        const { insurerId, insurer, ...rest } = fact.data;
        nothingElse(rest);
        if (current) addTo(current, [{ text: "Default insurer: ", bold: true }, `${insurer} (id ${insurerId})`]);
        break;
      }
      case "charge":
        if (current) addTo(current, chargeText(fact.data), "Charges, discounts, and loads");
        break;
      case "rule":
        start(lists.rules, fact.source, ruleBlocks(fact));
        break;
      case "endorsement": {
        const { code, title, id, type, insurer, body, ...rest } = fact.data;
        nothingElse(rest);
        start(lists.endorsements, fact.source, [heading(3, joined([code ?? "No code", title ?? "No title"]).replace("; ", ": ")), ...bullets([...line("Id", id), ...line("Type", type), ...line("Insurer", insurer ?? "Not known"), ...line("Wording", body || "None")])]);
        break;
      }
      case "rating":
        start(lists.ratings, fact.source, ratingBlocks(fact));
        break;
      case "rating-values": {
        const { ratingId: _ratingId, rows, ...rest } = fact.data;
        nothingElse(rest);
        if (rows.length === 0 && current) addTo(current, [{ text: "Rows: ", bold: true }, "None. SchemeServe gave this rating with no row."]);
        lists.ratings.push(...tableEntries(["Table", "Row", "Conditions", "Actions"], rows.map(ratingRow), [1, 1, 6, 3], fact.source).map((entry) => ({ ...entry, blocks: [...entry.blocks] })));
        break;
      }
      case "note": {
        const item = facts.facts[index - 1];
        const isAlone = !isNoteOf(fact, item);
        if (isAlone) lists.notes.push((current = { source: fact.source, items: 1, blocks: noteBlocks(fact, true) }));
        const label = isAlone ? (fact.data.name === fact.source.id ? "" : fact.data.name) : itemName(item);
        placed.push({ note: fact, item: upperFirst(`${itemWords(fact.source)}${label ? `: ${label}` : ""}`), entry: !isAlone && item.kind === "scheme" ? undefined : current });
        if (!isAlone && current && item.kind !== "scheme") {
          current.blocks.push(...noteBlocks(fact));
          if (item.kind === "question") noted.set(sourceKey(item.source), item.data.page);
        }
        break;
      }
      // The tables below have these, and the first section has the scheme.
      case "scheme":
      case "insurer":
      case "document":
      case "lookup":
        break;
    }
  });

  const part: PartSection = (id, title, name, entries, unit) => {
    const isWhole = counts[name] !== null;
    const lead = !isWhole ? NOT_FULL : entries.length === 0 ? "SchemeServe gave no item." : undefined;
    return { id, title, layer: "fact", count: isWhole ? entries.reduce((sum, { items }) => sum + items, 0) : null, ...(unit === undefined ? {} : { unit }), ...(lead === undefined ? {} : { lead }), entries };
  };
  const body: SpecSection[] = [
    insurersSection(part, ofKind(facts.facts, "insurer")),
    part("pages", "Pages and questions", "questions", lists.pages, "question"),
    part("page-triggers", "Triggers of pages", "triggers", lists["page-triggers"]),
    part("risk-groups", "Risk groups", "riskGroups", lists["risk-groups"]),
    part("rules", "Rules", "rules", lists.rules),
    part("endorsements", "Endorsements", "endorsements", lists.endorsements),
    part("documents", "Document templates", "documents", tableEntries(["Id", "Name", "Insurer"], ofKind(facts.facts, "document").map(({ data }) => documentRow(data)), [1, 4, 3])),
    part("lookups", "Lookups", "lookups", tableEntries(["Id", "Name"], ofKind(facts.facts, "lookup").map(({ data }) => lookupRow(data)), [1, 5])),
    part("ratings", "Ratings", "ratings", lists.ratings),
    ...(lists.notes.length === 0 ? [] : [{ id: "notes", title: "Notes with no item in this document", layer: "note", count: lists.notes.length, entries: lists.notes } satisfies SpecSection]),
  ];
  const first = schemeSection(facts, made);
  const notes = placed.map(({ note, item, entry }): NotePlace => {
    // The note on the scheme is in the first entry of the first section.
    const section = (entry && body.find(({ entries }) => entries.includes(entry))) ?? first;
    return { item, author: note.data.author, date: timeWords(note.data.savedAt), section: section.id, sectionTitle: section.title, entry: entry ? Math.max(0, section.entries.indexOf(entry)) : 0, head: noteHead(note) };
  });
  const gapLine = gapLineOf(facts);
  // The section of the notes with no item has only notes, so its title has one number.
  const withNotes = (section: SpecSection): SpecSection => (section.id === "notes" ? section : { ...section, notes: notes.filter(({ section: id }) => id === section.id).length });
  return {
    facts,
    made,
    title: `Product specification: ${scheme.name || `scheme ${scheme.schemeId}`}`,
    ...(gapLine === undefined ? {} : { gapLine }),
    notes,
    sections: [withNotes(first), noteListSection(facts, notes), gapsSection(facts), ...body.map(withNotes)],
  };
}

// The first place of an item in the document, for a link. entry is absent for an item that is a row of a table.
export function itemPlace({ sections }: Pick<Specification, "sections">, source: FactSource): { section: SectionId; entry?: number } | undefined {
  if (source.kind === "insurer") return { section: sections.some(({ id }) => id === "insurers") ? "insurers" : "scheme" };
  for (const { id: section, layer, entries } of sections) {
    const entry = layer === "note" ? -1 : entries.findIndex((one) => one.source !== undefined && sourceKey(one.source) === sourceKey(source));
    if (entry !== -1) return { section, entry };
  }
  return undefined;
}

// The files

function documentBlocks({ title, gapLine, sections, forInsurer }: Specification): MarkdownBlock[] {
  return [
    { kind: "heading", level: 1, text: title },
    ...(gapLine === undefined ? [] : [paragraph(`${gapLine} See “Gaps”.`)]),
    ...sections.flatMap((section): MarkdownBlock[] => {
      const { layer, lead, entries } = section;
      const { name, what } = (forInsurer?.layers ?? LAYER_TEXT)[layer];
      return [
        { kind: "heading", level: 2, text: sectionTitle(section) },
        { kind: "paragraph", text: [{ text: `${name}. `, bold: true }, what] },
        ...(lead === undefined ? [] : [paragraph(lead)]),
        ...entries.flatMap(({ blocks }) => blocks),
      ];
    }),
  ];
}

export const specificationMarkdown = (document: Specification): string => markdownLayout(documentBlocks(document));

// True for a paragraph with only paragraphs between it and the heading above it.
function isLead(blocks: readonly MarkdownBlock[], index: number): boolean {
  let at = index;
  while (blocks[at]?.kind === "paragraph") at -= 1;
  return blocks[at]?.kind === "heading";
}

// It throws when the writer cannot write a block in full (domain/office/docx.ts).
export function specificationDocx(document: Specification): Uint8Array<ArrayBuffer> {
  const { scheme, environment, readAt } = document.facts;
  return writeDocx({
    title: document.title,
    date: document.made,
    header: document.forInsurer?.header ?? `Internal. Scheme ${scheme.schemeId}, ${environment}, ${VERSION_TEXT[scheme.version]}, read started ${timeWords(readAt)}`,
    pageNumbers: true,
    keepRows: true,
    // The end of an item stays with its note.
    blocks: documentBlocks(document).map((block, index, blocks): DocxBlock => {
      if (block.kind === "quote") return quoteTable(block);
      // The title and the first lines of a section stay with what follows them, such as the first rating.
      if (document.forInsurer && block.kind === "paragraph" && index + 1 < blocks.length && isLead(blocks, index)) return { ...block, keepNext: true };
      return blocks[index + 1]?.kind === "quote" && (block.kind === "list" || block.kind === "paragraph" || block.kind === "table") ? { ...block, keepNext: true } : block;
    }),
  });
}

export const specificationFileName = ({ facts: { scheme, environment, readAt }, forInsurer }: Specification, extension: "md" | "docx"): string =>
  forInsurer ? `${forInsurer.fileName}.${extension}` : `product-specification-internal-${environment}-${scheme.schemeId}-${scheme.version}-${readAt.slice(0, 10)}.${extension}`;
