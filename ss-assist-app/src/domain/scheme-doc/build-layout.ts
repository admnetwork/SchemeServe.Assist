import { counted } from "../chat/index-text";
import { hasConditionWords, isRule } from "../build/spec-checklist";
import { writeDocx, type DocxText } from "../office/docx";
import { markdownLayout, plainOf, type MarkdownBlock } from "../office/markdown";
import { isNumberControl } from "../ingest/check-mapping";
import { isMultiRow, parseControlType, type ControlType } from "../question-set/control-types";
import { bullets, heading, LAYER_TEXT, ofKind, paragraph, timeWords, triggerText, VERSION_TEXT, type Specification, type SpecEntry, type SpecSection } from "./document";
import type { FactOf, TriggerCondition } from "./types";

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
//   does not see the references of the others.
// - The columns of a table stand in a section of their own, with words that say that they repeat (spec-place-words.ts).
// - A text with a "?" or with more than 200 characters gives one more model call for the section (needsRead in spec-checklist-text.ts). So a
//   section has a short text before its table and one after it.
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
    "Use this version to make a new scheme with the same questions. Give the file to “Build from a source” in Assist, as a written specification. The page there shows each question before you import the scheme.",
    "Use the Markdown file if you can. Assist converts a DOCX file before it reads it.",
    "For an exact copy of the scheme, use “Export” and then “Import a bundle”. That copy also has the parts that the build cannot take.",
  ],
  limits: "What the build cannot take",
  limitsLead: "The file does not have these parts. Add them to the new scheme after the build.",
  questions: "Questions in the file",
  none: "The file would have no question, so there is no download.",
  fact: "Assist read these questions from SchemeServe. The files have the same tables.",
} as const;

// One group of parts that the file does not have. items is empty for a part that the facts do not have.
export type Limit = Readonly<{ title: string; text: string; items: readonly string[] }>;
type Row = Readonly<{ ref: string; text: string; answer: string; required: boolean; condition: string; quoteTypes?: readonly string[]; systemId: string; type: string }>;
// table is the text of the table whose columns the section has. after has the sentences below the rows.
export type BuildSection = Readonly<{ title: string; intro: readonly string[]; after: readonly string[]; rows: readonly Row[]; table?: string }>;
// document has the sections of the page. sections has those of the file. tables is the number of the tables that have a section.
export type BuildVersion = Readonly<{ document: Specification; sections: readonly BuildSection[]; limits: readonly Limit[]; questions: number; tables: number }>;

type Question = FactOf<"question">["data"];
type Control = Omit<Question, "page" | "riskGroup" | "columns" | "terms" | "maxPageLimit" | "maxQuestionsPerPage" | "text"> & Readonly<{ text?: string | null }>;
// A question or a column that the file has. name is the form name, or "<table>_<column>".
type Item = { control: Control; name: string; own: string; table?: Question; section: number; ref: string };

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

// The answer of the condition in words, or null when the build has no such test (spec-conditions.ts).
function testWords({ control }: Item, { comparison, value, parameter, withheld }: TriggerCondition): string | null {
  if (withheld || parameter || value === null || value.trim() === "") return null;
  const type = control.type ?? "";
  if (isNumberControl(type) && /^\d{1,15}(\.\d{1,6})?$/.test(value)) return comparison === "GREATER_THAN" ? `is more than ${value}` : comparison === "EQUAL" && Number(value) !== 0 ? `is ${value}` : null;
  if (comparison !== "EQUAL") return null;
  const same = (text: string | null) => text?.trim().toLowerCase() === value.trim().toLowerCase();
  if (type === "CheckBox") return same("checked") ? "is ticked" : null;
  if (YES_NO.includes(type)) return same("Yes") ? "is Yes" : same("No") ? "is No" : null;
  if (!LISTS.includes(type)) return null;
  const answer = answersOf(control).find(same) ?? (control.options ?? []).flatMap((option) => (option !== null && typeof option !== "string" && same(option.key) && option.value ? [option.value] : []))[0];
  return answer === undefined ? null : `is ${answer}`;
}

type Trigger = FactOf<"trigger">["data"];

// The words of all the Show triggers of one target, or null when the build cannot make one of them. A part of them would show the target in
// other cases than the scheme does. SchemeServe joins the triggers with "or", and the conditions of one trigger with "and".
function conditionOf(target: { name: string; table?: Question; section: number }, triggers: readonly Trigger[], items: ReadonlyMap<string, Item>, isOnce: (text: string) => boolean): string | null {
  const tests = new Map<Item, string[]>();
  for (const { conditions } of triggers) {
    const [condition, second] = conditions;
    const item = condition === undefined || second !== undefined ? undefined : (items.get(condition.question ?? "") ?? (target.table && items.get(`${target.table.name}_${condition.question}`)));
    if (item === undefined || item.name === target.name) return null;
    const isOwnTable = item.table?.name === target.table?.name;
    if (item.table !== undefined && !isOwnTable && (target.table !== undefined || item.table.type !== "MultiPage" || item.table.name === target.name)) return null;
    if (item.table === undefined && target.table?.type === "TableControl") return null;
    const words = testWords(item, condition!);
    if (words === null) return null;
    tests.set(item, [...new Set([...(tests.get(item) ?? []), words])]);
  }
  return [...tests].map(([item, words]) => {
    const text = labelOf(item.control);
    const name = item.section === target.section || !isOnce(text) ? item.ref : quoted(text);
    // "is A or B" for two answers of one question.
    const canJoin = words.every((one) => !one.startsWith("is more than "));
    return canJoin ? `${name} is ${words.map((one) => one.slice(3)).join(" or ")}` : words.map((one) => `${name} ${one}`).join(" or ");
  }).join(" or ");
}

// The settings of a question that no change of the build has (NewQuestion in one-change.ts).
function settingsOf({ readOnly, lookup, help, info, linkText, minDays, maxDays, minMonths, maxMonths, minYears, maxYears, minDateOffset, maxDateOffset, includeTime, maxWordLength, uploadTypes, ...control }: Control, isTable: boolean): string[] {
  const names: readonly (readonly [string, unknown])[] = [
    ["help text", help],
    ["information text", info],
    ["link text", !isTable && linkText],
    ["read only", readOnly],
    ["answers from a lookup", lookup],
    ["other keys for the options", hasOwnKeys(control)],
    ["limits of the date", minDays || maxDays || minMonths || maxMonths || minYears || maxYears || minDateOffset || maxDateOffset],
    ["time of the date", includeTime],
    ["maximum length", maxWordLength],
    ["file types", uploadTypes],
  ];
  return names.filter(([, value]) => Boolean(value)).map(([name]) => name);
}

// internal is the document of the last read. Its facts have each question of the scheme.
export function buildVersion(internal: Specification): BuildVersion {
  const { facts } = internal;
  const all = facts.facts;
  const pages = ofKind(all, "page");
  const questions = ofKind(all, "question").map(({ data }) => data);
  const lost = { pages: [] as string[], types: [] as string[], texts: [] as string[], places: [] as string[], settings: [] as string[], required: [] as string[] };
  const drafts: { title: string; intro: string[]; after: string[]; items: Item[]; table?: Question }[] = [];
  const items = new Map<string, Item>();
  const seen = new Set<string>();
  let refs = 0;

  const add = (control: Control, table: Question | undefined, section: number, place: string): Item[] => {
    const label = `${table ? `${labelOf(table)}, column ` : ""}${labelOf(control)}`;
    if (typeOf(control.type) === undefined) return lost.types.push(`${label} (${control.type ?? "no type"})`), [];
    if (oneLine(control.text ?? "") === "") return lost.texts.push(`${label}, on the page ${place}`), [];
    refs += 1;
    const own = control.name ?? "";
    const item: Item = { control, own, name: table ? `${table.name}_${own}` : own, ...(table ? { table } : {}), section, ref: `Q${refs}` };
    if (own !== "") items.set(item.name, item);
    const settings = settingsOf(control, false);
    if (settings.length > 0) lost.settings.push(`${label}: ${settings.join(", ")}`);
    if (control.required && table?.type === "TableControl") lost.required.push(label);
    return [item];
  };

  pages.forEach(({ source, data: page }, index) => {
    const own = questions.filter((question) => question.page === source.id);
    const place = oneLine(page.title ?? "") || `Page ${index + 1}`;
    if (page.kind !== undefined) {
      lost.pages.push(`${place}: ${counted(own.length, "question")}`);
      return;
    }
    const { title, intro } = titleOf(place, `Page ${index + 1}`, "page");
    const limit = page.quoteTypes === undefined ? [] : [`The page is for these quote types: ${page.quoteTypes.join(", ") || "none"}.`];
    if (page.isPostQuote) lost.settings.push(`Page ${place}: it shows after the quote`);
    const first = own.filter((question) => {
      if (question.name === null || question.name === "") return true;
      if (seen.has(question.name)) return lost.places.push(`${labelOf(question)}, on the page ${place}`), false;
      return seen.add(question.name), true;
    });
    const section = drafts.length;
    const simple: Item[] = [];
    drafts.push({ title, intro: [...intro, ...limit], after: [], items: simple });
    for (const question of first) {
      const { page: _page, riskGroup: _group, columns = [], terms: _terms, maxPageLimit, maxQuestionsPerPage: _most, ...control } = question;
      if (!isMultiRow(question.type)) {
        simple.push(...add(control, undefined, section, place));
        continue;
      }
      const at = drafts.length;
      const name = titleOf(`${title}: ${labelOf(control)}`, `${title}: table ${at - section}`, "table");
      const rows = columns.flatMap(({ includeHour: _hour, ...column }) => add(column, question, at, place));
      if (rows.length === 0) {
        lost.types.push(`${labelOf(control)} (${question.type} with no column that the build can make)`);
        continue;
      }
      const settings = settingsOf(control, true);
      if (settings.length > 0) lost.settings.push(`${labelOf(control)}: ${settings.join(", ")}`);
      drafts.push({
        title: name.title,
        table: question,
        items: rows,
        intro: [`The following questions should be repeated for each item of ${quoted(labelOf(control))}.`],
        after: [
          [`SchemeServe type: ${question.type}`, control.name && `System ID: ${control.name}`, control.linkText && `Link text: ${quoted(control.linkText)}`, maxPageLimit && `Row limit: ${maxPageLimit}`].filter(Boolean).join(". ") + ".",
          ...(control.quoteTypes === undefined ? [] : [`The table is for these quote types: ${control.quoteTypes.join(", ") || "none"}.`]),
        ],
      });
    }
    // A page with tables only gives no section of its own, so its first table says what the page needs.
    if (simple.length === 0) {
      const next = drafts[section + 1];
      if (next) next.intro.push(...intro, ...limit);
      else lost.pages.push(`${place}: ${own.length === 0 ? "no question" : "no question that the build can take from this page"}`);
    }
  });

  const texts = new Map<string, number>();
  for (const { control } of items.values()) texts.set(labelOf(control).toLowerCase(), (texts.get(labelOf(control).toLowerCase()) ?? 0) + 1);
  const isOnce = (text: string) => texts.get(text.toLowerCase()) === 1;

  // The conditions, and the triggers that no cell has.
  const triggers = ofKind(all, "trigger").map(({ data }) => data);
  const shows = new Map<string, Trigger[]>();
  for (const trigger of triggers) if (trigger.targetKind === "question" && trigger.action === "Show" && !trigger.hidden && trigger.target !== null) shows.set(trigger.target, [...(shows.get(trigger.target) ?? []), trigger]);
  const written = new Set<Trigger>();
  const conditionFor = (target: Parameters<typeof conditionOf>[0]): string => {
    const own = shows.get(target.name) ?? [];
    const words = own.length === 0 ? null : conditionOf(target, own, items, isOnce);
    if (words === null) return "";
    for (const trigger of own) written.add(trigger);
    return words;
  };
  const sections = drafts.flatMap(({ title, intro, after, items: own, table }, section): BuildSection[] => {
    if (own.length === 0) return [];
    const condition = table === undefined ? "" : conditionFor({ name: table.name ?? "", section });
    const rows = own.map((item): Row => {
      const { control } = item;
      const { terms } = questions.find(({ name }) => item.table === undefined && name === control.name) ?? {};
      return { ref: item.ref, text: control.text!.trim(), answer: answerCell(control, control.type === "TermChoice" ? terms : []), required: control.required, condition: conditionFor(item), ...(control.quoteTypes === undefined ? {} : { quoteTypes: control.quoteTypes }), systemId: item.own, type: control.type ?? "" };
    });
    return [{ title, intro, after: [...after, ...(condition === "" ? [] : [`Show the table only if ${condition.replaceAll("?", "")}.`])], rows, ...(table === undefined ? {} : { table: labelOf(table) }) }];
  });

  const names = { questions: new Map(questions.flatMap(({ name, text }) => (name && text ? [[name, text] as const] : []))), pages: new Map(pages.flatMap(({ data }) => (data.id && data.title ? [[data.id, data.title] as const] : []))) };
  const lostTriggers = ofKind(all, "trigger").filter(({ data }) => !written.has(data)).map((fact) => plainOf(triggerText(fact, names)));
  const charges = new Map<string, number>();
  for (const { data, source } of ofKind(all, "charge")) charges.set(`${source.kind === "question" ? "Question" : "Risk group"} ${source.id}`, (charges.get(`${source.kind === "question" ? "Question" : "Risk group"} ${source.id}`) ?? 0) + (data.insurer === undefined ? 1 : 0));
  const limits: Limit[] = [
    { title: "Triggers", text: "The build can show a question for an answer of one other question. It cannot make these triggers.", items: lostTriggers },
    { title: "Risk groups", text: "The build makes no risk group.", items: ofKind(all, "risk-group").map(({ data }) => data.name?.trim() || "No name") },
    { title: "Charges, discounts, and loads", text: "The build makes none.", items: [...charges].filter(([, count]) => count > 0).map(([name, count]) => `${name}: ${count}`) },
    { title: "Questions with a type that the build cannot make", text: "These questions are not in the file.", items: lost.types },
    { title: "Questions with no text", text: "These questions are not in the file, because the build finds a question by its text.", items: lost.texts },
    { title: "Second places of a question", text: "The file has the question at its first place only.", items: lost.places },
    { title: "Pages that are not in the file", text: "SchemeServe makes its own pages for the price and the endorsements. A page with no question gives nothing to build.", items: lost.pages },
    { title: "Settings of questions and pages", text: "The question or the page is in the file, without these settings.", items: lost.settings },
    { title: "Required columns", text: "The file says that these columns are required. The build makes them optional, because SchemeServe refuses a quote when the table has no row.", items: lost.required },
  ].filter(({ items: own }) => own.length > 0);
  const always: Limit[] = [
    { title: "Validators and default values", text: "Assist does not read them for this document, so it cannot say which questions have one.", items: [] },
    { title: "Display settings and cancellation settings", text: "Assist does not read them for this document. The key column of a table is one of them.", items: [] },
    { title: "Rules, ratings, endorsements, document templates, lookups, and authors’ notes", text: "This version has questions only.", items: [] },
  ];
  const whole = [...limits, ...always];
  const count = sections.reduce((sum, { rows }) => sum + rows.length, 0);
  return { sections, limits: whole, questions: count, tables: sections.filter(({ table }) => table !== undefined).length, document: pageDocument(internal, sections, whole, count) };
}

// The file

const HEAD = ["Ref", "Question", "Answer type", "Required", "Condition", "System ID", "SchemeServe type"];
const WIDTHS = [2, 5, 4, 2, 4, 3, 3];

function sectionBlocks({ title, intro, after, rows }: BuildSection, index: number): MarkdownBlock[] {
  // Most sections have no limit, so the column is there only when a row needs it.
  const hasTypes = rows.some(({ quoteTypes }) => quoteTypes !== undefined);
  return [
    { kind: "heading", level: 2, text: `${index + 1}. ${title}` },
    ...(intro.length === 0 ? [] : [paragraph(intro.join(" "))]),
    {
      kind: "table",
      head: hasTypes ? [...HEAD, "Quote types"] : HEAD,
      rows: rows.map(({ ref, text, answer, required, condition, systemId, type, quoteTypes }) => [ref, text, answer, required ? "Yes" : "No", condition, systemId, type, ...(hasTypes ? [quoteTypes === undefined ? "all" : quoteTypes.join(", ") || "none"] : [])]),
      widths: hasTypes ? [...WIDTHS, 2] : WIDTHS,
    },
    ...(after.length === 0 ? [] : [paragraph(after.join(" "))]),
  ];
}

const fileBlocks = ({ document: { title }, sections }: BuildVersion): MarkdownBlock[] => [{ kind: "heading", level: 1, text: title }, ...sections.flatMap(sectionBlocks)];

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

export const buildMarkdown = (version: BuildVersion): string => markdownLayout(fileBlocks(version), lineWords, cellWords);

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
    blocks: fileBlocks(version).flatMap((block) => (block.kind === "quote" ? [] : [block])),
  });
}

export const buildFileName = ({ document: { facts } }: BuildVersion, extension: "md" | "docx"): string =>
  `product-specification-build-${facts.environment}-${facts.scheme.schemeId}-${facts.scheme.version}-${facts.readAt.slice(0, 10)}.${extension}`;

// The page

function pageDocument({ facts, made, gapLine, sections: internal }: Specification, sections: readonly BuildSection[], limits: readonly Limit[], count: number): Specification {
  const limitEntries = limits.map(({ title, text, items }): SpecEntry => ({ items: 0, blocks: [heading(3, items.length === 0 ? title : `${title} (${items.length})`), paragraph(text), ...bullets(items)] }));
  const own: SpecSection[] = [
    { id: "build", title: BUILD_TEXT.title, layer: "about", entries: [{ items: 0, blocks: BUILD_TEXT.purpose.map(paragraph) }] },
    { id: "build-limits", title: BUILD_TEXT.limits, layer: "about", lead: BUILD_TEXT.limitsLead, entries: limitEntries },
    ...(gapLine === undefined ? [] : internal.filter(({ id }) => id === "gaps")),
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
    title: `Questions of ${facts.scheme.name || `scheme ${facts.scheme.schemeId}`}`,
    ...(gapLine === undefined ? {} : { gapLine }),
    notes: [],
    sections: own,
    layers: { ...LAYER_TEXT, fact: { name: LAYER_TEXT.fact.name, what: BUILD_TEXT.fact } },
  };
}
