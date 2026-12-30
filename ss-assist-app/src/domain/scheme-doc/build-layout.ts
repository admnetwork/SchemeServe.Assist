import { counted } from "../chat/index-text";
import { hasConditionWords, isRule, sectionLimit, specChecklist, type ChecklistItem } from "../build/spec-checklist";
import { resolveCondition } from "../build/spec-condition-text";
import { specSections } from "../build/spec-sections";
import { plainWords } from "../build/spec-texts";
import { writeDocx, type DocxText } from "../office/docx";
import { markdownLayout, plainOf, type MarkdownBlock } from "../office/markdown";
import { ALL_QUOTES, LEFT_OUT } from "../chat/tools/question-set";
import { isNumberControl } from "../ingest/check-mapping";
import { isMultiRow, parseControlType, type ControlType } from "../question-set/control-types";
import type { ComparisonType } from "../question-set/types";
import { bullets, COMPARISON_TEXT, gapBullets, gapLineOf, gapsSection, heading, LAYER_TEXT, ofKind, paragraph, timeWords, VERSION_TEXT, type Specification, type SpecEntry, type SpecSection } from "./document";
import { TEMPLATE_LINKS } from "./facts";
import type { FactOf, PartName, SchemeFacts, TriggerCondition } from "./types";

// The build version of the specification (slice 13 Task 35). The build of slice 11 reads its file. Spec:
// docs/specs/doing/slice-13-chat-and-generation.md, "The product specification". Pure functions, with no model.
//
// The layout follows the reader of slice 11:
// - A heading with "#" and a number starts each section (spec-sections.ts). A title has at most 100 characters, starts with a capital
//   letter, has no end mark and no "|". A title with words such as "if" would limit each question of the section (sectionLimit).
// - Code reads a table with the headings Question, Answer type, Required, and Condition (HEADINGS in spec-checklist.ts). The options stand in
//   the cell of the type, after a colon (answerType). It keeps each other column as it is, and the model of the build reads it.
// - The build keeps the words of the question. So the cell has the whole text and nothing more.
// - A condition names a question by its reference in the same section. In another section it has the whole text, because the call of a section
//   does not see the references of the others. The call can also miss the question itself, and then it needs the form name for the condition.
//   Code adds the condition by that name, and it checks the name against the finished set (spec-conditions.ts). So the file gives the system ID
//   too. It has a column of its own, because the reader does not read a condition with a system ID in it (resolveCondition), and code would then
//   not check the built condition. The reader does not take the sentence of a table as a condition, so that sentence has the system ID in it.
// - The columns of a table stand in a section of their own, with words that say that they repeat (spec-place-words.ts).
// - A text with a "?" or with more than 200 characters gives one more model call for the section (needsRead in spec-checklist-text.ts). So a
//   section has a short text before its table and one after it.
// - The layout reads its own file back with that reader, and it writes a condition only when the reader gets the same question and the same
//   answers. The reader gives no result for a tick box, a number, and two questions with "or". The model of the build reads those three forms.
// - SchemeServe gives a question only the triggers of its own page (TemplateParser.cs:114, :485-509, and :559-583 of QuestionSetsApi in
//   ../SchemeServe.Core at 8274e3ec7). So a trigger with a target on another page gives no condition.
//   For a question on more than one page, SchemeServe joins the Show triggers of these pages with "or" (ValidationData.cs:203-226 and
//   InternalValidationServiceDataProcessor.cs:215-226 of QuoteApi). The condition has all of them, or the question has no condition.
// - A question that loses a trigger is optional in the file. It shows in more cases than in the scheme, and a required one would stop the quote.
//   The build has the same rule (spec-conditions.ts).
// The file has questions only. A list of what the build cannot take would give the build text to read, so the page shows that list.

// The words of spec-answer-types.ts for each type that the build can make from words. Each other type goes on the list of the page.
const ANSWER_TYPE: Readonly<Partial<Record<ControlType, string>>> = {
  YesNo: "Yes/No",
  YesNoDropDown: "Yes/No",
  DropDown: "Dropdown",
  Radio: "Radio button",
  TermChoice: "Dropdown",
  CheckBox: "Tick box",
  Text: "Text",
  TextCapitalized: "Text",
  TextArea: "Text area",
  "Client.CompanyName": "Text",
  "Client.ContactName": "Text",
  "Client.BusinessDescription": "Text area",
  "Standard.ContactName": "Text",
  Money: "Money",
  Number: "Number",
  Kilometre: "Number",
  Metre: "Number",
  Mile: "Number",
  Percentage: "Percentage",
  DatePicker: "Date",
  InceptionDate: "Date",
  ExpiryDate: "Date",
  "Client.DOB": "Date of birth",
  Address: "Address",
  AddressNoPostCode: "Address",
  ePostcode_Address_Lookup: "Address",
  "Client.Address": "Address",
  "Client.AddressNoPostCode": "Address",
  Postcode: "Postcode",
  "Client.Email": "Email",
  "Client.EmailAndPassword": "Email",
  "Client.Phone": "Telephone",
  "Client.MobilePhone": "Mobile number",
  FileUpload: "File upload",
};
const typeOf = (type: string | null): string | undefined => ANSWER_TYPE[parseControlType(type) ?? ("" as ControlType)];
const YES_NO = ["YesNo", "YesNoDropDown"];
const LISTS = ["DropDown", "Radio", "TermChoice"];

export const BUILD_TEXT = {
  reader: "The build of Assist. The files have only the questions that the build can read.",
  title: "What this version is for",
  purpose: [
    "Use this version to make a new scheme with the same questions.",
    "For a copy of the scheme, use “Export” and then “Import a bundle”. That copy also has parts that the build cannot take, such as rules and risk groups.",
  ],
  steps: [
    "Step 1: Download the Markdown file. The build also takes the DOCX file, but Assist converts it before it reads it.",
    "Step 2: Copy or download the list in “What the build cannot take”.",
    "Step 3: Press “Start” at the top, and then the card “Build from a source”. The card shows only in a session that can write. Drop the file there.",
    "Step 4: Build the sections. Then check the questions and the list “What to check”.",
    "Step 5: Press “Import as a new scheme”, review the import, and press Confirm. Assist writes nothing before that.",
    "Step 6: Open the new scheme, and add the parts of the list.",
  ],
  limits: "What the build cannot take",
  limitsLead: "The file does not have these parts. Add them to the new scheme after the import.",
  where: [
    "In Assist, you can ask in the chat to add a question or an option, to make a question required or optional, or to change its help text, its information text, or its quote types. “Load endorsements” adds endorsements from a file.",
    "Add the other parts in SchemeServe, such as triggers, risk groups, charges, validators, and default values.",
  ],
  listNote: "The specification does not have this list. Copy it or download it now, because you need it after the import.",
  copy: "Copy this list",
  download: "Download this list",
  view: "View this list",
  copied: "Assist copied the list.",
  refused: "The browser did not copy the list. Download it.",
  downloaded: (name: string) => `Assist made the file ${name}. Look in your downloads.`,
  filesNote: "The two files have the questions only. The list in “What the build cannot take” has its own file.",
  again: "The document has the scheme at the time of the read. After a change to the scheme, read it again.",
  listGaps: "Parts that Assist did not read in full",
  listTitle: (name: string) => `Parts to add after the import: ${name}`,
  questions: "Questions in the file",
  none: "The file would have no question, so there is no download.",
  // The heading of a column of the file. The reader of slice 11 must not know it as a heading of its own (HEADINGS in spec-checklist.ts).
  testedId: "System ID that the condition tests",
  fact: "Assist read these questions from SchemeServe. The files have the same tables.",
} as const;

// One group of parts that the file does not have. items is empty for a part that the facts do not have.
export type Limit = Readonly<{ title: string; text: string; items: readonly string[] }>;
type Row = Readonly<{ ref: string; text: string; answer: string; required: boolean; condition: string; testedId: string; quoteTypes?: readonly string[]; systemId: string; type: string }>;
// testedId has the system ID of each question of another section that the condition tests.
// table is the text of the table whose columns the section has. after has the sentences below the rows.
export type BuildSection = Readonly<{ title: string; intro: readonly string[]; after: readonly string[]; rows: readonly Row[]; table?: string }>;
// document has the sections of the page. sections has those of the file. tables is the number of the tables that have a section.
// triggersNotInFile has the source ids of the triggers that no condition of the file has.
export type BuildVersion = Readonly<{ document: Specification; sections: readonly BuildSection[]; limits: readonly Limit[]; questions: number; tables: number; triggersNotInFile: readonly string[] }>;

type Question = FactOf<"question">["data"];
type Control = Omit<Question, "page" | "riskGroup" | "columns" | "terms" | "maxPageLimit" | "maxQuestionsPerPage" | "text"> & Readonly<{ text?: string | null }>;
// A question or a column that the file has. name is the form name, or "<table>_<column>".
type Item = { control: Control; name: string; own: string; table?: Question; section: number; ref: string; terms: readonly string[] };

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
const labelOf = ({ text, name }: Pick<Control, "text" | "name">): string => oneLine(text ?? "") || (name ?? "No name");
const quoted = (text: string): string => `“${oneLine(text)}”`;
const MAX_TITLE = 80;

// The title that starts a section of slice 11, and the sentence with the real words when they are not the same.
function titleOf(words: string, spare: string, of: "page" | "table"): { title: string; intro: string[] } {
  const own = oneLine(words);
  const short = own.length <= MAX_TITLE ? own : own.slice(0, MAX_TITLE).replace(/\s+\S*$/, "");
  const clean = short.replace(/\|/g, "/").replace(/[.:;,?!\s]+$/, "").replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
  const title = /^\p{Lu}/u.test(clean) && !(hasConditionWords(clean) && !isRule(clean)) ? clean : spare;
  return { title, intro: title === own || own === "" ? [] : [`The title of the ${of} is ${quoted(own)}.`] };
}

// The answers that the person can choose. SchemeServe shows the value, and the key can be another text.
const answersOf = ({ options }: Control): string[] => (options ?? []).flatMap((option) => (option === null ? [] : [typeof option === "string" ? option : (option.value ?? option.key ?? "")])).filter((text) => text.trim() !== "");
const hasOwnKeys = ({ options }: Pick<Control, "options">): boolean => (options ?? []).some((option) => option !== null && typeof option !== "string");

// "Dropdown: Red; Blue". The reader takes a line end first, then ";".
function answerCell(control: Control, terms: readonly string[] = []): string {
  const words = typeOf(control.type)!;
  const answers = LISTS.includes(control.type ?? "") ? [...answersOf(control), ...terms] : [];
  return answers.length === 0 ? words : `${words}: ${answers.join(answers.some((one) => one.includes(";")) ? "\n" : "; ")}`;
}

// The answer of a pattern for one whole answer, such as "^£1,000,000$", or null. The build writes an answer with a digit or the name of a month in
// this form (textTest in spec-conditions.ts). A sign with a meaning in a pattern has a "\" before it.
const SIGN = String.raw`\\[\\^$.*+?()[\]{}|]`;
const PLAIN = String.raw`(?:[^\\^$.*+?()[\]{}|]|${SIGN})+`;
const plainOfPattern = (text: string): string => text.replace(new RegExp(SIGN, "g"), (sign) => sign.slice(1));
const SIMPLE = new RegExp(`^(\\^?)(${PLAIN})(\\$?)$`);
export function exactAnswer(pattern: string): string | null {
  const [, start, text, end] = SIMPLE.exec(pattern) ?? [];
  return start && end ? plainOfPattern(text!) : null;
}

// The answer of the condition in words, or why the build has no such test (spec-conditions.ts).
function testOf({ control }: Item, { comparison, value, parameter, withheld }: TriggerCondition): { words: string } | { why: string } {
  if (withheld) return { why: "Assist held back its value" };
  if (parameter) return { why: "the build cannot compare with a parameter" };
  if (value === null || value.trim() === "") return { why: "it has no value to compare with" };
  const type = control.type ?? "";
  const isNumber = isNumberControl(type);
  const exact = comparison === "REGEX" ? exactAnswer(value) : null;
  if (exact === null && ["REGEX", "NOT_REGEX", "CONTAINS", "NOT_CONTAINS"].includes(comparison)) return { why: "the build cannot test a part of an answer" };
  if (comparison === "GREATER_THAN" && !isNumber) return { why: "the build can use “is more than” only for a number" };
  if (exact === null && comparison !== "EQUAL" && comparison !== "GREATER_THAN") return { why: `the build has no test with “${COMPARISON_TEXT[comparison as ComparisonType] ?? comparison}”` };
  if (isNumber) {
    if (exact !== null || !/^\d{1,15}(\.\d{1,6})?$/.test(value)) return { why: `${quoted(value)} is not a plain number` };
    if (comparison === "GREATER_THAN") return { words: `is more than ${value}` };
    return Number(value) === 0 ? { why: "SchemeServe reads an empty number as 0" } : { words: `is ${value}` };
  }
  const wanted = (exact ?? value).trim().toLowerCase();
  const same = (text: string | null) => text?.trim().toLowerCase() === wanted;
  if (type === "CheckBox") return same("checked") ? { words: "is ticked" } : { why: "the build can test a tick box only for a tick" };
  const notOption = { why: `${quoted(exact ?? value)} is not an option of ${quoted(labelOf(control))}` };
  if (YES_NO.includes(type)) return same("Yes") ? { words: "is Yes" } : same("No") ? { words: "is No" } : notOption;
  if (!LISTS.includes(type)) return { why: `the build cannot test the answer of ${quoted(labelOf(control))}, because its type is ${type}` };
  const answer = answersOf(control).find(same) ?? (control.options ?? []).flatMap((option) => (option !== null && typeof option !== "string" && same(option.key) && option.value ? [option.value] : []))[0];
  return answer === undefined ? notOption : { words: `is ${answer}` };
}

type Trigger = FactOf<"trigger">["data"];

type Target = { name: string; table?: Question; section: number; reader: ChecklistItem | undefined };

// What the reader of slice 11 takes from the file without its conditions. A condition changes no other cell.
type Reader = { items: readonly ChecklistItem[]; byRef: ReadonlyMap<string, ChecklistItem> };

const sameAnswers = (one: readonly string[], other: readonly string[]) => one.length === other.length && one.every((text) => other.includes(text));

// The name of a question in the words of the page. target is the target of the trigger, which can be a column of the same table.
type NameOf = (id: string | null, target?: string) => string;
type Reasons = ReadonlyMap<Trigger, string>;
// words is the condition for the reader. withIds has the system ID of each question of another section in it. ids has these system IDs.
type Condition = { words: string; withIds: string; ids: readonly string[] };
const OTHER_TRIGGER = "another trigger of the question is not in the file, and one part alone would hide the question too often";
const UNCLEAR = "the build could read the words of the condition in another way";

// Why the build cannot make this trigger, or the question that it tests with the words of the test.
function readTrigger(target: Target, { conditions }: Trigger, items: ReadonlyMap<string, Item>, nameOf: NameOf): { item: Item; words: string } | { why: string } {
  const [condition] = conditions;
  if (condition === undefined) return { why: "it has no condition" };
  if (conditions.length > 1) return { why: `it has ${conditions.length} conditions, and the build makes a trigger with 1` };
  const item = items.get(condition.question ?? "") ?? (target.table && items.get(`${target.table.name}_${condition.question}`));
  if (item === undefined) return { why: `${nameOf(condition.question, target.name)} is not in the file` };
  if (item.name === target.name) return { why: "it tests the answer of its own question" };
  const isOwnTable = item.table?.name === target.table?.name;
  if (item.table !== undefined && item.table.name === target.name) return { why: "the table would depend on its own column" };
  if (item.table !== undefined && !isOwnTable && target.table !== undefined) return { why: "it tests a column of another table" };
  if (item.table !== undefined && !isOwnTable && item.table.type !== "MultiPage") return { why: `the table ${quoted(labelOf(item.table))} shows its items as rows (TableControl), and the build can test a column from outside its table only when each item has its own page (MultiPage)` };
  if (item.table === undefined && target.table?.type === "TableControl") return { why: "a column of a TableControl cannot depend on a question outside the table" };
  const test = testOf(item, condition);
  return "why" in test ? test : { item, words: test.words };
}

// The words of all the Show triggers of one target, or the reason of each trigger when the build cannot make one of them. A part of them would show the target in
// other cases than the scheme does. SchemeServe joins the triggers with "or", and the conditions of one trigger with "and".
function conditionOf(target: Target, triggers: readonly Trigger[], items: ReadonlyMap<string, Item>, isOnce: (text: string) => boolean, reader: Reader, nameOf: NameOf): Condition | Reasons {
  const tests = new Map<Item, string[]>();
  const reasons = new Map<Trigger, string>();
  for (const trigger of triggers) {
    const read = readTrigger(target, trigger, items, nameOf);
    if ("why" in read) reasons.set(trigger, read.why);
    else tests.set(read.item, [...new Set([...(tests.get(read.item) ?? []), read.words])]);
  }
  if (reasons.size > 0) return new Map(triggers.map((trigger) => [trigger, reasons.get(trigger) ?? OTHER_TRIGGER]));
  const unclear = new Map(triggers.map((trigger) => [trigger, UNCLEAR]));
  const parts = [...tests].map(([item, words]) => {
    const text = labelOf(item.control);
    const isHere = item.section === target.section;
    const longName = isHere ? item.ref : `${quoted(text)} (system ID ${item.name})`;
    const name = !isHere && isOnce(text) ? quoted(text) : longName;
    // "is A or B" for two answers of one question.
    const canJoin = words.every((one) => !one.startsWith("is more than "));
    const after = canJoin ? `is ${words.map((one) => one.slice(3)).join(" or ")}` : null;
    const withName = (own: string) => (after === null ? words.map((one) => `${own} ${one}`).join(" or ") : `${own} ${after}`);
    return { item, answers: words.map((one) => one.slice(3)), name, after, text: withName(name), withId: withName(longName), ids: isHere ? [] : [item.name] };
  });
  // The reader gives null when it cannot read the words, and then the model of the build reads them.
  const { reader: own } = target;
  if (own === undefined) return unclear;
  const read = (words: string) => resolveCondition(words, own, reader.items);
  for (const { item, answers, name, after, text } of parts) {
    const isRight = (words: string) => {
      const found = read(words);
      return found === null ? null : found.itemId === reader.byRef.get(item.ref)?.id && sameAnswers(found.answers, answers);
    };
    const result = isRight(text);
    if (result === false) return unclear;
    if (result || ![...LISTS, ...YES_NO].includes(item.control.type ?? "")) continue;
    // The reader does not know a system ID, so the reference proves the answers.
    if (name === item.ref || name === quoted(labelOf(item.control)) || isRight(`${item.ref} ${after}`) !== true) return unclear;
  }
  const whole = parts.map(({ text }) => text).join(" or ");
  if (parts.length > 1 && read(whole) !== null) return unclear;
  return { words: whole, withIds: parts.map(({ withId }) => withId).join(" or "), ids: parts.flatMap(({ ids }) => ids) };
}

// The trigger in the words of a person, for the list of the page.
function patternWords(pattern: string, isNot: boolean): string {
  const [, start, text, end] = SIMPLE.exec(pattern) ?? [];
  if (text === undefined) return `${isNot ? "does not fit" : "fits"} the text rule ${quoted(pattern)}`;
  const words = start && end ? ["is", "is not"] : start ? ["starts with", "does not start with"] : end ? ["ends with", "does not end with"] : ["contains", "does not contain"];
  return `${words[isNot ? 1 : 0]} ${quoted(plainOfPattern(text))}`;
}
function triggerWords({ action, targetKind, target, conditions }: Trigger, nameOf: NameOf, pageOf: (id: string | null) => string): string {
  const tableOf = conditions.length > 0 && targetKind === "question" ? (target ?? undefined) : undefined;
  const when = conditions.map(({ question, comparison, value, parameter, withheld }) => {
    const isPattern = comparison === "REGEX" || comparison === "NOT_REGEX";
    const test = value !== null && isPattern ? patternWords(value, comparison === "NOT_REGEX") : `${COMPARISON_TEXT[comparison as ComparisonType] ?? comparison} ${value === null ? (withheld ? "a value that Assist held back" : "no value") : quoted(value)}`;
    return `${nameOf(question, tableOf)} ${test}${parameter ? ` (with the parameter ${quoted(parameter)})` : ""}`;
  });
  return `${action} ${targetKind === "page" ? `the page ${pageOf(target)}` : nameOf(target)} ${when.length === 0 ? "with no condition" : `when ${when.join(" and ")}`}`;
}

// True when the reader takes the words as a limit of all the questions of their section.
const limitsAll = (text: string): boolean => sectionLimit({ sectionId: "", title: "", items: [], notRead: [{ kind: "text", text }] }) !== null;

// The settings of a question that no change of the build has (NewQuestion in one-change.ts).
function settingsOf({ readOnly, lookup, help, info, linkText, minDays, maxDays, minMonths, maxMonths, minYears, maxYears, minDateOffset, maxDateOffset, includeTime, maxWordLength, uploadTypes, ...control }: Control, isTable: boolean): string[] {
  const names: readonly (readonly [string, unknown])[] = [
    ["help text", help],
    ["information text", info],
    ["link text", !isTable && linkText],
    ["read only", readOnly],
    ["answers from a lookup", lookup],
    ["options that SchemeServe saves as another text", hasOwnKeys(control)],
    ["limits of the date", minDays || maxDays || minMonths || maxMonths || minYears || maxYears || minDateOffset || maxDateOffset],
    ["time of the date", includeTime],
    ["maximum length", maxWordLength],
    ["file types", uploadTypes],
  ];
  return names.filter(([, value]) => Boolean(value)).map(([name]) => name);
}

type Draft = { title: string; intro: string[]; after: string[]; items: Item[]; page: string; table?: Question };
const wasRequired = (label: string, required: boolean) => `${label}${required ? " (required in the scheme)" : ""}`;

// internal is the document of the last read. Its facts have each question of the scheme.
export function buildVersion(internal: Specification): BuildVersion {
  const { facts } = internal;
  const all = facts.facts;
  const pages = ofKind(all, "page");
  const questions = ofKind(all, "question").map(({ data }) => data);
  const lost = { pages: [] as string[], types: [] as string[], texts: [] as string[], hidden: [] as string[], options: [] as string[], settings: [] as string[], open: [] as string[], required: [] as string[] };
  const drafts: Draft[] = [];
  const items = new Map<string, Item>();
  const seen = new Set<string>();
  // The place of each question that the file has, and the other places.
  const kept = new Map<string, Question>();
  const otherPlaces: { question: Question; place: string }[] = [];
  let refs = 0;

  const triggers = ofKind(all, "trigger");
  const byTarget = new Map<string, Trigger[]>();
  const keyOf = (kind: string, target: string, page = "") => JSON.stringify([kind, target, page]);
  for (const { data } of triggers) {
    const key = keyOf(data.targetKind, data.target ?? "", data.targetKind === "page" ? "" : data.page);
    byTarget.set(key, [...(byTarget.get(key) ?? []), data]);
  }
  const triggersOf = (name: string, page: string): readonly Trigger[] => (name === "" ? [] : (byTarget.get(keyOf("question", name, page)) ?? []));
  const triggersOfPage = (page: string): readonly Trigger[] => byTarget.get(keyOf("page", page)) ?? [];
  // SchemeServe shows a target when one of its Show triggers is true, and the trigger that the editor makes to hide it is never true.
  const isNever = (own: readonly Trigger[]) => {
    const shows = own.filter(({ action }) => action === "Show");
    return shows.length > 0 && shows.every(({ hidden }) => hidden);
  };
  // The pages that have a question or a column, each with the quotes that ask the question there. SchemeServe joins only the triggers of the pages of one quote.
  const placesOf = new Map<string, Map<string, string>>();
  const pageData = new Map(pages.map(({ source, data }) => [source.id, data]));
  for (const { name, page, quoteTypes, columns = [] } of questions) {
    const quotes = JSON.stringify([pageData.get(page)?.quoteTypes ?? null, Boolean(pageData.get(page)?.isPostQuote), quoteTypes ?? null]);
    for (const one of name ? [name, ...columns.map((column) => `${name}_${column.name}`)] : []) placesOf.set(one, (placesOf.get(one) ?? new Map<string, string>()).set(page, quotes));
  }
  const pagesOf = (name: string): readonly string[] => [...(placesOf.get(name)?.keys() ?? [])];
  const hasOtherQuotes = (name: string) => new Set(placesOf.get(name)?.values()).size > 1;
  const allTriggersOf = (name: string): readonly Trigger[] => pagesOf(name).flatMap((page) => triggersOf(name, page));
  const isHidden = (name: string) => pagesOf(name).length > 0 && pagesOf(name).every((page) => isNever(triggersOf(name, page)));

  const add = (control: Control, table: Question | undefined, section: number, place: string, terms: readonly string[] = []): Item[] => {
    const label = `${table ? `${labelOf(table)}, column ` : ""}${labelOf(control)}`;
    const own = control.name ?? "";
    const name = table ? `${table.name}_${own}` : own;
    if (table && isHidden(name)) return lost.hidden.push(label), [];
    if (typeOf(control.type) === undefined) return lost.types.push(`${label} (${control.type ?? "no type"})`), [];
    // The reader takes a text without a letter or a digit as an empty row.
    if (!/[\p{L}\p{N}]/u.test(control.text ?? "")) return lost.texts.push(`${label}, on the page ${place}`), [];
    refs += 1;
    const item: Item = { control, own, name, ...(table ? { table } : {}), section, ref: `Q${refs}`, terms };
    if (own !== "") items.set(item.name, item);
    const settings = settingsOf(control, false);
    if (settings.length > 0) lost.settings.push(`${label}: ${settings.join(", ")}`);
    return [item];
  };

  pages.forEach(({ source, data: page }, index) => {
    const own = questions.filter((question) => question.page === source.id);
    const place = oneLine(page.title ?? "") || `Page ${index + 1}`;
    if (page.kind !== undefined) {
      lost.pages.push(`${place}: ${counted(own.length, "question")}`);
      return;
    }
    if (isNever(triggersOfPage(source.id))) {
      lost.pages.push(`${place}: hidden at all times, with ${counted(own.length, "question")}`);
      return;
    }
    const { title, intro } = titleOf(place, `Page ${index + 1}`, "page");
    const limit = page.quoteTypes === undefined ? [] : [`The page is for these quote types: ${page.quoteTypes.join(", ") || "none"}.`];
    if (page.isPostQuote) lost.settings.push(`Page ${place}: it shows after the quote`);
    const first = own.filter((question) => {
      if (question.name === null || question.name === "") return true;
      if (isHidden(question.name)) {
        if (!seen.has(question.name)) lost.hidden.push(labelOf(question));
        return seen.add(question.name), false;
      }
      if (seen.has(question.name) || isNever(triggersOf(question.name, source.id))) return otherPlaces.push({ question, place }), false;
      kept.set(question.name, question);
      return seen.add(question.name), true;
    });
    const section = drafts.length;
    const simple: Item[] = [];
    drafts.push({ title, intro: [...intro, ...limit], after: [], items: simple, page: source.id });
    for (const question of first) {
      const { page: _page, riskGroup: _group, columns = [], terms = [], maxPageLimit, maxQuestionsPerPage, ...control } = question;
      if (!isMultiRow(question.type)) {
        simple.push(...add(control, undefined, section, place, question.type === "TermChoice" ? terms : []));
        continue;
      }
      const at = drafts.length;
      const label = labelOf(control);
      const name = titleOf(`${title}: ${label}`, `${title}: table ${at - section}`, "table");
      const rows = columns.flatMap(({ includeHour, ...column }) => {
        const made = add(column, question, at, place);
        if (made.length > 0 && includeHour) lost.settings.push(`${label}, column ${labelOf(column)}: hour of the date`);
        return made;
      });
      if (rows.length === 0) {
        lost.types.push(`${label} (${question.type} with no column that the build can make)`);
        continue;
      }
      const linkText = control.linkText && `Link text: ${quoted(control.linkText)}`;
      const isLimit = Boolean(linkText) && limitsAll(`${linkText}.`);
      const settings = [...settingsOf(control, true), ...(isLimit ? ["link text"] : []), ...(maxQuestionsPerPage ? ["maximum number of questions on a page"] : [])];
      if (settings.length > 0) lost.settings.push(`${label}: ${settings.join(", ")}`);
      const lead = `The following questions should be repeated for each item of ${quoted(label)}.`;
      // The settings stand before the rows, because the text after them has the condition, and each text has a limit of 200 characters.
      const tableSettings = [`SchemeServe type: ${question.type}`, control.name && `System ID: ${control.name}`, !isLimit && linkText, maxPageLimit && `Row limit: ${maxPageLimit}`].filter(Boolean).join(". ") + ".";
      drafts.push({
        title: name.title,
        table: question,
        page: source.id,
        items: rows,
        // The label "Losses (if any)" in the sentence of the questions would limit each question.
        intro: limitsAll(lead) ? ["The following questions should be repeated for each item.", `The text of the table is ${quoted(label)}.`, tableSettings] : [lead, tableSettings],
        after: control.quoteTypes === undefined ? [] : [`The table is for these quote types: ${control.quoteTypes.join(", ") || "none"}.`],
      });
    }
    // A page with tables only gives no section of its own, so its first table says what the page needs.
    if (simple.length === 0) {
      const next = drafts[section + 1];
      if (next) next.intro.push(...intro, ...limit);
      else lost.pages.push(`${place}: ${own.length === 0 ? "no question" : "no question that the build can take from this page"}`);
    }
  });
  // The words of the scheme can limit a section only when they say "this section" and "if". The file is then without them.
  for (const draft of drafts) {
    draft.intro = draft.intro.filter((sentence) => {
      if (!limitsAll(sentence)) return true;
      lost.settings.push(`${draft.title}: this sentence is not in the file, because it would limit each question: ${sentence}`);
      return false;
    });
  }

  const texts = new Map<string, number>();
  // The reader compares two texts without their signs and capital letters.
  for (const words of [...items.values()].map(({ control }) => plainWords(labelOf(control)))) texts.set(words, (texts.get(words) ?? 0) + 1);
  const isOnce = (text: string) => texts.get(plainWords(text)) === 1;

  const title = `Questions of ${facts.scheme.name || `scheme ${facts.scheme.schemeId}`}`;
  const plainRow = ({ control, ref, own, terms }: Item): Row => ({ ref, text: control.text!.trim(), answer: answerCell(control, terms), required: control.required, condition: "", testedId: "", ...(control.quoteTypes === undefined ? {} : { quoteTypes: control.quoteTypes }), systemId: own, type: control.type ?? "" });
  const used = drafts.flatMap((draft, section) => (draft.items.length === 0 ? [] : [{ ...draft, section }]));
  const plain = used.map(({ title: name, intro, after, items: own }): BuildSection => ({ title: name, intro, after, rows: own.map(plainRow) }));
  const readBack = specChecklist(specSections(fileText(title, plain))).sections.flatMap(({ items: own }) => own);
  const reader: Reader = { items: readBack, byRef: new Map(readBack.flatMap((item) => (item.ref === null ? [] : [[item.ref, item] as const]))) };

  // A name in the words of the page. A condition of a column can have the name of the column alone.
  const labels = new Map<string, string>();
  for (const { name, columns = [], ...question } of [...questions].reverse()) {
    if (!name) continue;
    labels.set(name, labelOf({ ...question, name }));
    for (const column of columns) labels.set(`${name}_${column.name}`, `${labelOf({ ...question, name })}, column ${labelOf(column)}`);
  }
  const uses = new Map<string, number>();
  for (const label of labels.values()) uses.set(label, (uses.get(label) ?? 0) + 1);
  const nameOf: NameOf = (id, target) => {
    const table = target === undefined || id === null || labels.has(id) ? undefined : questions.find(({ name, columns = [] }) => name && target.startsWith(`${name}_`) && columns.some((column) => column.name === id));
    const key = table ? `${table.name}_${id}` : (id ?? "");
    const label = labels.get(key);
    return label === undefined ? (id ? quoted(id) : "a question with no name") : `${quoted(label)}${(uses.get(label) ?? 0) > 1 ? ` (system ID ${key})` : ""}`;
  };

  // The conditions, and the triggers that no cell has, each with its reason.
  const written = new Set<Trigger>();
  const reasons = new Map<Trigger, string>();
  const conditionFor = (target: Target, canUse: (condition: Condition) => boolean = () => true): Condition | null => {
    const own = allTriggersOf(target.name).filter(({ action, hidden }) => action === "Show" && !hidden);
    if (own.length === 0) return null;
    const giveAll = (why: string) => new Map(own.map((trigger) => [trigger, why]));
    const found = hasOtherQuotes(target.name) ? giveAll("the question is on more than one page, for different quote types") : conditionOf(target, own, items, isOnce, reader, nameOf);
    const condition = "words" in found && !canUse(found) ? giveAll("its words would limit each question of the table") : found;
    if (!("words" in condition)) {
      for (const [trigger, why] of condition) reasons.set(trigger, why);
      return null;
    }
    for (const trigger of own) written.add(trigger);
    return condition;
  };
  // True when the target shows in more cases than in the scheme. One place can be hidden at all times, and then only a condition of another place proves the cases.
  const isOpen = ({ name }: Pick<Target, "name">) => {
    const own = allTriggersOf(name);
    return own.some((trigger) => !trigger.hidden && !written.has(trigger)) || (pagesOf(name).some((page) => isNever(triggersOf(name, page))) && !own.some((trigger) => written.has(trigger)));
  };
  const tableCondition = ({ withIds }: Condition) => `Show the table only if ${withIds.replaceAll("?", "")}.`;
  const sections = used.map(({ title: name, intro, after, items: own, table, page, section }): BuildSection => {
    const pageIsOpen = triggersOfPage(page).some(({ hidden }) => !hidden);
    const first = reader.byRef.get(own[0]!.ref);
    const target: Target = { name: table?.name ?? "", section, reader: first && { ...first, id: "" } };
    const condition = table === undefined ? null : conditionFor(target, (found) => !limitsAll(tableCondition(found)));
    const ownIsOpen = table !== undefined && isOpen(target);
    const tableIsOpen = pageIsOpen || ownIsOpen;
    if (ownIsOpen || (table?.required && tableIsOpen)) lost.open.push(wasRequired(labelOf(table!), table!.required));
    const rows = own.map((item): Row => {
      const { control } = item;
      const label = `${item.table ? `${labelOf(item.table)}, column ` : ""}${labelOf(control)}`;
      const shownBy = conditionFor({ ...item, reader: reader.byRef.get(item.ref) });
      const row = { ...plainRow(item), condition: shownBy?.words ?? "", testedId: shownBy?.ids.join(", ") ?? "" };
      const answers = LISTS.includes(control.type ?? "") ? [...answersOf(control), ...item.terms].map((text) => text.trim()) : [];
      if (answers.length > 0 && JSON.stringify(reader.byRef.get(item.ref)?.options) !== JSON.stringify(answers)) lost.options.push(label);
      const open = isOpen(item);
      if (open || (control.required && tableIsOpen)) lost.open.push(wasRequired(label, control.required));
      const required = control.required && !open && !tableIsOpen;
      if (required && table?.type === "TableControl") lost.required.push(label);
      return { ...row, required };
    });
    return {
      title: name,
      intro,
      after: [...after, ...(table === undefined ? [] : [`The table is ${table.required && !tableIsOpen ? "required" : "optional"}.`]), ...(condition === null ? [] : [tableCondition(condition)])],
      rows,
      ...(table === undefined ? {} : { table: labelOf(table) }),
    };
  });

  const pageTitles = new Map(pages.map(({ source, data }, index) => [source.id, quoted(oneLine(data.title ?? "") || `Page ${index + 1}`)]));
  const isGone = ({ targetKind, target }: Trigger) => (targetKind === "page" ? isNever(triggersOfPage(target ?? "")) : isHidden(target ?? ""));
  const lostTriggers = triggers.flatMap(({ data }) => {
    if (written.has(data) || data.hidden || isGone(data)) return [];
    const words = triggerWords(data, nameOf, (id) => pageTitles.get(id ?? "") ?? id ?? "with no name");
    const places = pagesOf(data.target ?? "");
    const why =
      data.targetKind === "page" ? "the build cannot show or hide a page"
      : places.length === 0 ? "the scheme does not have the question"
      : !places.includes(data.page ?? "") ? "SchemeServe ignores it, because the question is on another page"
      : data.action !== "Show" ? "the build cannot hide a question"
      : (reasons.get(data) ?? "the question is not in the file");
    return [`${words}. Reason: ${why}.`];
  });

  // The quote types that ask a question at one place.
  const typesAt = ({ page, quoteTypes }: Question) => ALL_QUOTES.filter((type) => [pageData.get(page)?.quoteTypes, quoteTypes].every((own) => own === undefined || own.includes(type)));
  const places = otherPlaces.map(({ question, place }) => {
    const first = kept.get(question.name ?? "");
    const lostTypes = first === undefined ? [] : typesAt(question).filter((type) => !typesAt(first).includes(type));
    return `${labelOf(question)}, on the page ${place}${lostTypes.length === 0 ? "" : `. The new scheme does not have the question for these quote types: ${lostTypes.join(", ")}.`}`;
  });

  // The facts name the items with these parts, and they do not have the values. SchemeServe makes its own pages for a new scheme.
  const itemsWith = (what: string) => facts.leftOut.find((one) => one.part === "questions" && one.what === what)?.items ?? [];
  const isOwnPage = (page: string) => pageData.get(page)?.kind === undefined;
  const ownQuestions = (what: string, after: (id: string) => string = () => "") =>
    itemsWith(what).flatMap(({ id }) => {
      const pagesOfItem = pagesOf(id);
      if (pagesOfItem.length > 0 && !pagesOfItem.some(isOwnPage)) return [];
      return [`${nameOf(id)}${questions.some(({ name, type }) => name === id && isMultiRow(type)) ? " or one of its columns" : ""}${after(id)}`];
    });
  const checks = [
    ...itemsWith(LEFT_OUT.validators).flatMap(({ id }) => (isOwnPage(id) ? [`Page ${pageTitles.get(id) ?? id}: validators`] : [])),
    ...ownQuestions(LEFT_OUT.defaults).map((name) => `${name}: default value`),
  ];
  // A question with a link can have a type that the build cannot make, such as DownloadDocument.
  const inFile = new Set([...items.values()].map(({ name, table }) => table?.name ?? name));
  const isNotInFile = (id: string) => questions.some(({ name }) => name === id) && !inFile.has(id);
  const links = ownQuestions(TEMPLATE_LINKS, (id) => (isNotInFile(id) ? " (the question is not in the file)" : ""));

  const charges = new Map<string, number>();
  for (const { data, source } of ofKind(all, "charge")) {
    const name = source.kind === "question" ? `Question ${nameOf(source.id)}` : `Risk group ${quoted(source.id)}`;
    charges.set(name, (charges.get(name) ?? 0) + (data.insurer === undefined ? 1 : 0));
  }
  const tables = sections.filter(({ table }) => table !== undefined).length;
  const limits: Limit[] = [
    { title: "Triggers", text: "The build can show a question for an answer of one other question. It does not make these triggers.", items: lostTriggers },
    { title: "Questions that show in more cases after the build", text: "The file does not have each trigger of these questions. So the file says that they are optional, because a required question would stop the quote in the cases where the scheme hides it. After the import, add the triggers and then make the questions required again.", items: lost.open },
    { title: "Questions that are hidden at all times", text: "These questions are not in the file, because the editor of SchemeServe hides them.", items: lost.hidden },
    { title: "Options that the build reads in another way", text: "The file has the options of these questions, but code cannot read them back as they are. Compare them on the page of the build.", items: lost.options },
    { title: "Risk groups", text: "The build makes no risk group. SchemeServe gives each new scheme the risk group Main.", items: ofKind(all, "risk-group").map(({ data }) => data.name?.trim() || "No name") },
    { title: "Charges, discounts, and loads", text: "The build makes none.", items: [...charges].filter(([, count]) => count > 0).map(([name, count]) => `${name}: ${count} ${count === 1 ? "charge, discount, or load" : "charges, discounts, or loads"}`) },
    { title: "Questions with a type that the build cannot make", text: "These questions are not in the file.", items: lost.types },
    { title: "Questions with no text", text: "These questions are not in the file, because the build finds a question by its text.", items: lost.texts },
    { title: "Second places of a question", text: "SchemeServe has these questions in more than one place. The file has each one time only, without the place that this list names.", items: places },
    { title: "Pages that are not in the file", text: "SchemeServe makes its own pages for the price and the endorsements. A page with no question, or a page that is hidden at all times, gives nothing to build.", items: lost.pages },
    { title: "Settings of questions and pages", text: "The question or the page is in the file, without these settings.", items: lost.settings },
    { title: "Links to document templates", text: "The file does not have these links.", items: links },
    { title: "Validators and default values", text: "The file does not have them. A validator checks the answers of a page. A default value is the answer that SchemeServe fills in first.", items: checks },
    { title: "Required columns", text: "The file says that these columns are required. The build makes them optional, because SchemeServe refuses a quote when the table has no row.", items: lost.required },
  ].filter(({ items: own }) => own.length > 0);
  const always: Limit[] = [
    ...(tables === 0 ? [] : [{ title: "Order of the tables", text: "In the file, the tables of a page come after its other questions. Move them after the import if the scheme has another order.", items: [] }]),
    { title: "Display settings and cancellation settings", text: "The file does not have them, and Assist cannot say here which questions have one. Examples are “Reset if hidden” and the column that identifies each row of a table.", items: [] },
    { title: "Rules, ratings, endorsements, document templates, lookups, and authors’ notes", text: "This version has questions only.", items: [] },
  ];
  const whole = [...limits, ...always];
  const count = sections.reduce((sum, { rows }) => sum + rows.length, 0);
  const triggersNotInFile = triggers.filter(({ data }) => !written.has(data)).map(({ source }) => source.id);
  return { sections, limits: whole, questions: count, tables, triggersNotInFile, document: pageDocument(internal, title, sections, whole, count) };
}

// The file

type Column = { head: string; width: number; cell: (row: Row) => string };
const COLUMNS: readonly Column[] = [
  { head: "Ref", width: 1.5, cell: ({ ref }) => ref },
  { head: "Question", width: 4.5, cell: ({ text }) => text },
  { head: "Answer type", width: 4, cell: ({ answer }) => answer },
  { head: "Required", width: 2.2, cell: ({ required }) => (required ? "Yes" : "No") },
  { head: "Condition", width: 3.5, cell: ({ condition }) => condition },
];
const TESTED: Column = { head: BUILD_TEXT.testedId, width: 3.5, cell: ({ testedId }) => testedId };
const NAMES: readonly Column[] = [
  { head: "System ID", width: 4.2, cell: ({ systemId }) => systemId },
  { head: "SchemeServe type", width: 4.2, cell: ({ type }) => type },
];
const QUOTES: Column = { head: "Quote types", width: 2, cell: ({ quoteTypes }) => (quoteTypes === undefined ? "all" : quoteTypes.join(", ") || "none") };

function sectionBlocks({ title, intro, after, rows }: BuildSection, index: number): MarkdownBlock[] {
  // Most sections do not need the two other columns, so each one is there only when a row needs it.
  const columns = [...COLUMNS, ...(rows.some(({ testedId }) => testedId !== "") ? [TESTED] : []), ...NAMES, ...(rows.some(({ quoteTypes }) => quoteTypes !== undefined) ? [QUOTES] : [])];
  return [
    { kind: "heading", level: 2, text: `${index + 1}. ${title}` },
    ...(intro.length === 0 ? [] : [paragraph(intro.join(" "))]),
    {
      kind: "table",
      head: columns.map(({ head }) => head),
      rows: rows.map((row) => columns.map(({ cell }) => cell(row))),
      widths: columns.map(({ width }) => width),
    },
    ...(after.length === 0 ? [] : [paragraph(after.join(" "))]),
  ];
}

const fileBlocks = (title: string, sections: readonly BuildSection[]): MarkdownBlock[] => [{ kind: "heading", level: 1, text: title }, ...sections.flatMap(sectionBlocks)];

// The reader of slice 11 takes the text of a cell back (cellText in spec-checklist.ts). The model reads the file as it is, so only the signs
// that change a table have a mark.
const lineWords = (text: DocxText): string => oneLine(plainOf(text));
const cellWords = (text: DocxText): string =>
  plainOf(text)
    .trim()
    .replace(/\\(?=[!-/:-@[-`{-~])/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/^(?=\*\*|__|`)/, "\\")
    .replace(/<br(\s*\/?)>/gi, "<br$1\\>")
    .replace(/\r\n|[\r\n\u2028\u2029]/g, "<br>");

const fileText = (title: string, sections: readonly BuildSection[]): string => markdownLayout(fileBlocks(title, sections), lineWords, cellWords);
export const buildMarkdown = ({ document: { title }, sections }: BuildVersion): string => fileText(title, sections);

// It throws when the writer cannot write a block in full (domain/office/docx.ts).
export function buildDocx(version: BuildVersion): Uint8Array<ArrayBuffer> {
  const { facts, made, title } = version.document;
  const { scheme, environment, readAt } = facts;
  return writeDocx({
    title,
    date: made,
    header: `For the build of Assist. Scheme ${scheme.schemeId}, ${environment}, ${VERSION_TEXT[scheme.version]}, read started ${timeWords(readAt)}`,
    pageNumbers: true,
    keepRows: true,
    landscape: true,
    blocks: fileBlocks(title, version.sections).flatMap((block) => (block.kind === "quote" ? [] : [block])),
  });
}

export const buildFileName = ({ document: { facts } }: BuildVersion, extension: "md" | "docx"): string =>
  `product-specification-build-${facts.environment}-${facts.scheme.schemeId}-${facts.scheme.version}-${facts.readAt.slice(0, 10)}.${extension}`;

// The list of what the build cannot take, as a file of its own. The person needs it after the import.
export function buildListMarkdown({ document: { facts, gapLine }, limits }: BuildVersion): string {
  const { scheme, environment, readAt } = facts;
  return markdownLayout([
    { kind: "heading", level: 1, text: BUILD_TEXT.listTitle(scheme.name || `scheme ${scheme.schemeId}`) },
    paragraph(`From scheme ${scheme.schemeId}, ${environment}, ${VERSION_TEXT[scheme.version]}, read started ${timeWords(readAt)}. The specification for the build does not have these parts. Add them to the new scheme after the import.`),
    ...BUILD_TEXT.where.map(paragraph),
    // A part that Assist did not read has no group below, so the list names it as the page does.
    ...(gapLine === undefined ? [] : [{ kind: "heading" as const, level: 2 as const, text: BUILD_TEXT.listGaps }, paragraph(gapLine), ...gapBullets(usedOf(facts))]),
    ...limits.flatMap((limit) => limitBlocks(limit, 2)),
  ]);
}
export const buildListFileName = ({ document: { facts } }: BuildVersion): string => `parts-to-add-after-import-${facts.environment}-${facts.scheme.schemeId}-${facts.scheme.version}-${facts.readAt.slice(0, 10)}.md`;

const limitBlocks = ({ title, text, items }: Limit, level: 2 | 3): MarkdownBlock[] => [{ kind: "heading", level, text: items.length === 0 ? title : `${title} (${items.length})` }, paragraph(text), ...bullets(items)];

// The page

// The parts of the read that this version uses, in the file or in the list. A gap of another part changes nothing here.
const USED: readonly PartName[] = ["pages", "questions", "triggers", "riskGroups"];
const usedOf = ({ gaps, cautions, leftOut, ...facts }: SchemeFacts): SchemeFacts => {
  const isUsed = ({ part }: { part: PartName | "scheme" }) => part !== "scheme" && USED.includes(part);
  return { ...facts, gaps: gaps.filter(isUsed), cautions: cautions.filter(isUsed), leftOut: leftOut.filter(isUsed) };
};

function pageDocument({ facts, made }: Specification, title: string, sections: readonly BuildSection[], limits: readonly Limit[], count: number): Specification {
  const used = usedOf(facts);
  const gapLine = gapLineOf(used);
  const own: SpecSection[] = [
    { id: "build", title: BUILD_TEXT.title, layer: "about", entries: [{ items: 0, blocks: [...BUILD_TEXT.purpose.map(paragraph), ...bullets(BUILD_TEXT.steps)] }] },
    { id: "build-limits", title: BUILD_TEXT.limits, layer: "about", lead: BUILD_TEXT.limitsLead, entries: [{ items: 0, blocks: BUILD_TEXT.where.map(paragraph) }, ...limits.map((limit): SpecEntry => ({ items: 0, blocks: limitBlocks(limit, 3) }))] },
    ...(gapLine === undefined ? [] : [gapsSection(used)]),
    {
      id: "pages",
      title: BUILD_TEXT.questions,
      layer: "fact",
      count,
      unit: "question",
      ...(count === 0 ? { lead: BUILD_TEXT.none } : {}),
      entries: sections.map((section, index) => ({ items: section.rows.length, blocks: sectionBlocks(section, index) })),
    },
  ];
  return {
    facts,
    made,
    title,
    ...(gapLine === undefined ? {} : { gapLine }),
    notes: [],
    sections: own,
    layers: { ...LAYER_TEXT, fact: { name: LAYER_TEXT.fact.name, what: BUILD_TEXT.fact } },
  };
}
