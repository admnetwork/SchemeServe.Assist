// The prompt of the page call of a specification build: the build-page task of the act route (slice 11 Task 21). It is
// the one source of the fixed part, the user message, and the model request, so that the E4 runner can send the same
// request. Spec: docs/specs/doing/slice-11-build-from-specification.md, "The model build", step 3.
//
// The model sees the name index of the set so far (page ids and titles without Core's own pages, and form names), the title of one page of the
// plan, and the text of that page's sections only. It never sees the text of a question, an option, or another
// section.
//
// Rules (docs/specs/doing/model-analysis.md, "Rules for GLM 5.3 calls"): the fixed part comes first, so that cached
// input applies (rule 4). The request sets no token cap and no reasoning effort, so the model default applies (spec
// "Boundaries": GLM 5.3 at its default for phase 5).
//
// Order of the text:
// 1. The system message: the task, the JSON schema of the reply with a section id as text, and the rules. It is the
//    same for each page.
// 2. The user message: the pages of the set so far, the form names of the set so far, the title of the page, then the
//    sections of the page as id, title, and text, in plan order.

import { PAGE_REPLY_SCHEMA, pageReplySchema, type IndexPage, type SpecNameIndex } from "../../domain/build/spec-build";
import { RESERVED_NAMES } from "../../domain/question-set/reserved-names";
import type { ChatMessage, ModelRequest } from "../model";
import { MAX_PAGE_TITLE_CHARS, MAX_PLAN_SECTIONS, MAX_SECTION_TITLE_CHARS } from "./build-plan";

// The name of the schema for the response_format method.
export const BUILD_PAGE_OUTPUT_NAME = "build_page";

// The limits of a build-page body. A page reads at most the sections of one plan. The character limit of one section
// is the limit of a submission (MAX_SUBMISSION_CHARS of the act route). The body limit and the token estimate of the
// act route also apply, so a large page gets 413 and nothing is cut.
export const MAX_PAGE_SECTIONS = MAX_PLAN_SECTIONS;
export const MAX_SECTION_TEXT_CHARS = 200_000;
export const MAX_INDEX_PAGES = 500;
export const MAX_INDEX_NAMES = 50_000;
export const MAX_INDEX_NAME_CHARS = 200;

// The ids that spec-sections.ts gives: "section-<n>" from 1.
const SECTION_ID = /^section-[1-9]\d*$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

export type PageSection = { id: string; title: string; text: string };

export type BuildPageInput = { pageTitle: string; sections: PageSection[]; index: SpecNameIndex };

// The reserved form names that the prompt lists. The source is the list of the name-reserved check. The prompt leaves out
// each name that breaks the rule for a form name in the prompt (letters and digits only, a letter first), such as
// "Agent.Name" or "Excess_1_Fire". So the list is complete for each name that follows the rule. A name of the shape
// "<table>_<column>" is refused only as the joined name of a column.
const reservedNames = (shape: RegExp): string =>
  [...new Set(RESERVED_NAMES)]
    .filter((name) => shape.test(name))
    .map((name) => JSON.stringify(name))
    .join(", ");
const RESERVED_SINGLE = reservedNames(/^[a-z][a-z0-9]*$/i);
const RESERVED_JOINED = reservedNames(/^[a-z][a-z0-9]*_[a-z][a-z0-9]*$/i);

const TASK = [
  "You build one page of an insurance question set in SchemeServe Assist from a specification.",
  "A question set has pages. Each page holds questions. A plan gave this page and the sections of the specification that it reads. Other calls build the other pages.",
  "The user message gives the pages and the form names of the set so far, the title of the page to build, and then the sections of the page, each with its id, its title, and its text.",
  "You give one JSON object: the changes that build the page, each with the id of the section that it came from, and the sections of the page that give no change, each with a reason.",
  "Code applies the changes and checks the set. A person reviews the result and must press Confirm before anything is written.",
].join("\n");

const RULES = [
  "Rules:",
  '1. Each change has one op: "add-page", "add-question", "add-table", or "add-option". Give the changes in the order that they must apply. A later change can name a page or a question that an earlier change adds.',
  '2. Give each change the "sectionId" of the section that asks for it. Use only the section ids of the user message.',
  '3. Put each section of the page in one place: give it at least one change or one column of a table, or put it in "notBuilt" with a reason. Never do both.',
  '4. Put a section in "notBuilt" only when it asks no question of the person, or when it asks for something that the ops cannot build, such as a rule, a trigger, or a risk group. The reason says this in one short sentence.',
  '5. When the set so far has a page with the title of the page to build, add the questions to that page. Otherwise, give "add-page" first, with "pageTitle" set to the title of the page to build.',
  '6. A new page id ("questionPageId") starts with "Page", is PascalCase, has no white space, and must not equal a page id that exists. Never use PageCalculation or PageUnderwriting, and never add a question or a table to them. They are pages of SchemeServe, and the list of pages leaves them out. The page to build can have the same title as one of them. It is then a new page. "stubTitle" is a short title. Use the title when you have no shorter one.',
  '7. "after" of "add-page" is the id of the page before the new page. Put a new page after the last page of the set so far with "postQuote": false, and before every page with "postQuote": true. Use null when the list has no page with "postQuote": false.',
  '8. "add-question" adds one question. "page" is the id of a page. "after" is the formName of the question before the new question on that page, or null for the start of the page. Give the questions in the order of the section.',
  '9. "add-table" adds one question that has rows, together with all its columns. Use it when the specification asks for a table, or asks the same questions again for each item, such as each property. "page" and "after" are as in "add-question". Use "MultiPage" when each row has many questions, because each row then has its own page. Use "TableControl" for a table with a few short columns.',
  '10. "columns" of "add-table" has one column for each question of a row, in the order of the specification. A column has the fields of a question. Its "sectionId" is the id of the section that asks for the column, which can differ from the section of the table. Give each column its own form name in the table. SchemeServe joins the two names as "<form name of the table>_<form name of the column>".',
  '11. "keyColumn" is the formName of the column that the specification names as the one that identifies a row, or null when it names none. "linkText" is the text of the link that adds a row, or null when the specification gives none. "rowLimit" is the largest number of rows, or null when the specification gives none. A TableControl has at most 200 rows. Never guess one of these values: code suggests each value that is null.',
  '12. A table cannot hold a table. When the specification asks for a table inside a row, give one TextArea column for its details, and name each part that the specification asks for in the text of that column. A TableControl cannot have a Radio column. Use "YesNoDropDown" for a Yes or No answer and "DropDown" for another choice.',
  "13. A new form name is PascalCase: letters and digits only, it starts with a capital letter, and it has no white space. It must not equal a form name of the set so far or of an earlier change. Two names that differ only in case are equal.",
  `14. SchemeServe keeps these names for its own use, so a new question or a new table must not have one of them: ${RESERVED_SINGLE}. The joined name of a column must not be one of these: ${RESERVED_JOINED}. Upper case and lower case do not matter. A column can have a name of the first list, because only its joined name counts.`,
  '15. When the natural form name of a question is a reserved name, keep the question, its text, and the control type that fits. Give it another form name: add a word that says what the question is about. For example, use SurveyNotes when Notes is reserved. The same applies to a question about the client. A control type that starts with "Client." saves the answer on the client for any form name. When a control type has parts, such as an address or a contact name, SchemeServe makes the name of each part from the form name of the question. So do not add a question for a part.',
  "16. Use the words of the specification for the text of a question or a column. Choose the control type that fits the answer that the specification asks for.",
  "17. Give options only for a Radio or DropDown question or column, with the answers that the specification lists. Give an empty list of options for any other control type. A Radio or DropDown column must have options, so use Text when the specification lists no answers. Each option has its own key and its own value.",
  '18. "add-option" adds one option to a Radio or DropDown question. Use it only for a question that the set so far has.',
  '19. A new question or column is not required: set "required" to false, unless the specification says that it must be answered.',
  "20. For a new page, a new question, and a new column, set each quote-type flag to true, unless the specification limits it to some quote types. showOnFirstPremiumQuote is for a new business quote. showOnMtaQuote is for a mid-term adjustment. showOnRenewalQuote is for a renewal.",
  "21. Reply with the JSON object only. Do not add text before or after it.",
].join("\n");

// The fixed part of the prompt: the system message.
export function buildPageFixedPart(): string {
  return [TASK, "The JSON schema of the reply:", JSON.stringify(PAGE_REPLY_SCHEMA), RULES].join("\n\n");
}

// The messages for one page. Each value is JSON, so that a title or a text cannot break the list.
export function buildPageMessages(input: BuildPageInput): ChatMessage[] {
  const { index } = input;
  const sections = input.sections.map((section) => JSON.stringify({ id: section.id, title: section.title, text: section.text })).join("\n");
  return [
    { role: "system", content: buildPageFixedPart() },
    {
      role: "user",
      content:
        `The pages of the set so far, in order:\n${JSON.stringify(index.pages)}\n\n` +
        `The form names of the set so far:\n${JSON.stringify(index.formNames)}\n\n` +
        `The page to build:\n${JSON.stringify(input.pageTitle)}\n\n` +
        `The sections of the page:\n${sections}`,
    },
  ];
}

// The model request of one page call: response_format with strict on and the page's section ids in an enum. No effort
// and no token cap, so the model default of GLM 5.3 applies.
export function buildPageRequest(input: BuildPageInput): ModelRequest {
  return {
    task: "build-page",
    messages: buildPageMessages(input),
    output: { method: "response_format", name: BUILD_PAGE_OUTPUT_NAME, schema: pageReplySchema(input.sections.map((section) => section.id)), strict: true },
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactly(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function isTitle(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= limit && !CONTROL.test(value);
}

// A page title of the index may be empty, because a page of the set can have no title.
function isIndexTitle(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_PAGE_TITLE_CHARS && !CONTROL.test(value);
}

function readSections(value: unknown): PageSection[] | string {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_PAGE_SECTIONS) return `sections must be a list of 1 to ${MAX_PAGE_SECTIONS} sections.`;
  const ids = new Set<string>();
  const read: PageSection[] = [];
  for (const section of value) {
    if (!isObject(section) || !hasExactly(section, ["id", "title", "text"])) return "Each section must be an object with only id, title, and text.";
    const { id, title, text } = section;
    if (typeof id !== "string" || !SECTION_ID.test(id) || ids.has(id)) return "Each section id must be an id that code gives, once.";
    if (!isTitle(title, MAX_SECTION_TITLE_CHARS)) return `Each section title must be text of no more than ${MAX_SECTION_TITLE_CHARS} characters.`;
    if (typeof text !== "string" || text.length > MAX_SECTION_TEXT_CHARS) return `Each section text must be text of no more than ${MAX_SECTION_TEXT_CHARS} characters.`;
    ids.add(id);
    read.push({ id, title, text });
  }
  return read;
}

function readIndex(value: unknown): SpecNameIndex | string {
  if (!isObject(value) || !hasExactly(value, ["pages", "formNames"])) return "index must be an object with only pages and formNames.";
  const { pages, formNames } = value;
  if (!Array.isArray(pages) || pages.length > MAX_INDEX_PAGES) return `index.pages must be a list of no more than ${MAX_INDEX_PAGES} pages.`;
  const read: IndexPage[] = [];
  for (const page of pages) {
    if (!isObject(page) || !hasExactly(page, ["id", "title", "postQuote"])) return "Each index page must be an object with only id, title, and postQuote.";
    const { id, title, postQuote } = page;
    if (!isTitle(id, MAX_INDEX_NAME_CHARS) || !isIndexTitle(title) || typeof postQuote !== "boolean")
      return `Each index page must have an id, a title of no more than ${MAX_PAGE_TITLE_CHARS} characters, and postQuote true or false.`;
    read.push({ id, title, postQuote });
  }
  if (!Array.isArray(formNames) || formNames.length > MAX_INDEX_NAMES) return `index.formNames must be a list of no more than ${MAX_INDEX_NAMES} names.`;
  if (!formNames.every((name) => isTitle(name, MAX_INDEX_NAME_CHARS))) return `Each form name must be text of no more than ${MAX_INDEX_NAME_CHARS} characters.`;
  return { pages: read, formNames: [...formNames] as string[] };
}

// The page title, the sections, and the name index of a build-page body, or the text of a 400. The body holds pageTitle,
// sections, index, and the keys of extra only.
// - pageTitle: not blank, at most MAX_PAGE_TITLE_CHARS characters, with no control character.
// - sections: 1 to MAX_PAGE_SECTIONS sections, each with exactly id, title, and text. Each id is an id that
//   spec-sections.ts gives, once. The text can hold line ends and tabs.
// - index: exactly pages and formNames, as specNameIndex gives them. No question text and no option can be in it.
export function readBuildPageInput(body: Record<string, unknown>, extra: readonly string[]): BuildPageInput | string {
  const keys = ["pageTitle", "sections", "index", ...extra];
  if (Object.keys(body).some((key) => !keys.includes(key))) return `The build-page body can hold only ${keys.join(", ")}.`;
  if (!isTitle(body.pageTitle, MAX_PAGE_TITLE_CHARS)) return `pageTitle must be text of no more than ${MAX_PAGE_TITLE_CHARS} characters.`;
  const sections = readSections(body.sections);
  if (typeof sections === "string") return sections;
  const index = readIndex(body.index);
  if (typeof index === "string") return index;
  return { pageTitle: body.pageTitle, sections, index };
}
