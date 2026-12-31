// The prompt of the section call of a specification build: the build-page task of the act route (slice 11 Tasks 21 and
// 28). There is one call for each section of a page of the plan. This module is the one source of the fixed part, the
// user message, and the model request, so that the E4 runner can send the same request. Spec:
// docs/specs/doing/slice-11-build-from-specification.md, "The model build", step 3.
//
// The model sees the name index of the set so far (specNameIndex), the title and the id of one page of the plan, the id and the
// title of each section that the call does not see, and the text of one section of that page. It sees the text of another section only when the
// section names it by number (spec-references.ts). It never sees the text of a question or an option.
//
// Rules (docs/specs/doing/model-analysis.md, "Rules for GLM 5.3 calls"): the fixed part comes first, so that cached
// input applies (rule 4). The request sets no token cap and no reasoning effort, so the model default applies (spec
// "Boundaries": GLM 5.3 at its default for phase 5).
//
// Order of the text:
// 1. The system message: the task, the JSON schema of the reply, the SchemeServe rules of a section
//    (schemeserve-rules.ts), and the numbered rules. It is the same for each section.
// 2. The user message: the pages of the set so far with their form names, the other form names in use, the page to
//    build, the sections that the call does not see, then the section as title and text.

import { promptRules } from "../../domain/build/schemeserve-rules";
import { SECTION_REPLY_SCHEMA, sectionReplySchema, type IndexPage, type IndexTable, type SpecNameIndex } from "../../domain/build/spec-build";
import { MAX_INDEX_NAME_CHARS, MAX_PAGE_TITLE_CHARS, isIndexName, isIndexTitle, MAX_SECTION_TITLE_CHARS } from "../../domain/build/spec-index";
import { MULTI_ROW_TYPES } from "../../domain/question-set/control-types";
import { RESERVED_NAMES } from "../../domain/question-set/reserved-names";
import type { ChatMessage, ModelRequest } from "../model";
import type { SectionReference } from "../../domain/build/spec-references";
import { changesBlock, dividedBlock, generalBlock, readChanges, readDivided, readGeneral, readReferences, referencesBlock } from "./general-sentences";

// The name of the schema for the response_format method.
export const BUILD_PAGE_OUTPUT_NAME = "build_page";

// The limits of a build-page body. The character limit of the section is the limit of a submission (MAX_SUBMISSION_CHARS
// of the act route). MAX_INDEX_NAMES counts the names of all pages, all columns, and otherNames together. The body limit
// and the token estimate of the act route also apply, so a large section gets 413 and nothing is cut.
export const MAX_SECTION_TEXT_CHARS = 200_000;
export const MAX_INDEX_PAGES = 500;
export const MAX_INDEX_NAMES = 50_000;

// The highest count of sections of a plan (MAX_PLAN_SECTIONS in spec-index.ts), and the ids that spec-sections.ts gives.
export const MAX_OTHER_SECTIONS = 300;
const SECTION_ID = /^section-[1-9]\d*$/;

const CONTROL = /[\u0000-\u001f\u007f]/;

export type BuildSection = { title: string; text: string };

// A section that the call does not see. The model gets its id and its title, and never its text.
export type OtherSection = { id: string; title: string };

// pageId is the id of the page when the set has it, or null when this section must add the page (sectionPlace). others
// is absent when the call sees all sections, and in the second call of a section. general has the sentences about more than one subject that
// are not in the section (spec-general.ts). It is absent when there is none.
// changes has the later sentences that change an earlier statement (spec-changes.ts). It is absent when there is none.
// references has the other parts that the section names by number (spec-references.ts). It is absent when there is none.
// divided is true for a specification with no heading, and absent for each other one.
export type BuildPageInput = { pageTitle: string; pageId: string | null; section: BuildSection; index: SpecNameIndex; others?: OtherSection[]; general?: string[]; changes?: string[]; references?: SectionReference[]; divided?: true };

// The reserved form names that the prompt lists. The source is the list of the name-reserved check. The prompt leaves out
// each name that breaks the rule for a form name in the prompt (letters and digits only, a letter first), such as
// "Agent.Name" or "Excess_1_Fire". So the list is complete for each name that follows the rule. A name of the shape
// "<table>_<column>" is refused only as the joined name of a column.
const reservedNames = (shape: RegExp): string =>
  [...new Set(RESERVED_NAMES)]
    .filter((name) => shape.test(name))
    .map((name) => JSON.stringify(name))
    .join(", ");
export const RESERVED_SINGLE = reservedNames(/^[a-z][a-z0-9]*$/i);
export const RESERVED_JOINED = reservedNames(/^[a-z][a-z0-9]*_[a-z][a-z0-9]*$/i);

// The rule for the text of a question, in the section call and in the correction call. A broker reads each question alone, but a specification speaks to
// the underwriter with "we", "it", and "those". spec-alone.ts finds some of the texts that do not follow the rule. The wording that the specification
// gives as a question stays (Nic).
export const QUESTION_TEXT_RULE = [
  "A broker reads each question alone and does not see the specification.",
  'When the specification gives the text of a question, use that text and do not change a word. It gives the text in a row of a list of questions, in a complete question that ends with a question mark, or in quotation marks as the words to show. Never make a full sentence of a short row: "Mooring fee paid?" stays "Mooring fee paid?".',
  "In each other case, write the text with the words of the specification, and make it clear alone:",
  '(a) Name who or what the question is about, such as "the skipper" or "the boat". Do not use "you", "they", "it", "these", "those", or "the same" for a person or a thing that the same question does not name. In a list of people, name the person of the row. A question that follows another one also says what it is about: "What happened in the collision?", and not "What happened?".',
  '(b) "We", "us", and "our" are the insurer: "our limit for salvage" is a limit of the insurer. Never change them into "you". In a sentence about events of the client, they can mean the client. Then name the client or the business.',
  '(c) Keep the tense, the period, and each limit. "Held a certificate" is about an earlier time. Joined parts keep their own tense: "has been stranded, or has a cracked hull".',
  '(d) Keep the meaning, and add no fact. When the text names the thing to ask for, keep that name: "Give a berth number, so that we can find the boat" asks for the berth number, and not where the boat is.',
].join(" ");

const TASK = [
  "You build one section of a page of an insurance question set in SchemeServe Assist from a specification.",
  "A question set has pages. Each page holds questions. A plan gave this page and the sections of the specification that it reads. Each section has its own call, and calls for other sections can run at the same time. The set so far shows the questions of the sections that this section needs. It does not show each question of the other sections.",
  "The user message gives the pages of the set so far with their form names in order, the other form names in use, the page to build, and then the section with its title and its text.",
  "You give one JSON object: the changes that build the section, the conditions that show a question only for some answers, the reason for each part of the section that gives no change, and the sections that this section needs but that you do not see.",
  "Code applies the changes and checks the set. A person reviews the result and must press Confirm before anything is written.",
].join("\n");

const RULES = [
  "Rules:",
  '1. Each change has one op: "add-page", "add-question", "add-table", "add-columns", or "add-option". Give the changes in the order that they must apply. A later change can name a page or a question that an earlier change adds.',
  '2. "notBuilt" is null when the changes build all that the section asks for. Otherwise, it names each part of the section that gives no change, with the reason, in short sentences. A part gives no change only when it asks no question of the person, when it asks for something that neither the ops nor "conditions" can build, such as a referral or decline rule, a validation, or a risk group, or when a SchemeServe rule above says to leave it out, such as a value that SchemeServe calculates. Give the changes for each other part of the section. When a part looks odd, such as a type that does not fit its question, build it as the specification asks, and say in "notBuilt" why it is odd. The person decides. When the section gives no change at all, give an empty list of changes and the reason.',
  '3. The page to build has a "title" and an "id". When the "id" is null, the set does not have the page yet: give "add-page" first, with "pageTitle" set to the title. When the "id" is not null, the set has the page: do not give "add-page", and use that id. When the section adds no question and no table to the page, do not give "add-page". A later section then adds the page. When the section builds nothing, give an empty list of changes and the reason in "notBuilt", as rule 2 says. Add each new question and each new table of the section to the page to build.',
  '4. A new page id ("questionPageId") starts with "Page", is PascalCase, has no white space, and must not equal a page id that exists. Never use PageCalculation or PageUnderwriting, also not in another case, and never add a question or a table to them. They are pages of SchemeServe, and the list of pages leaves them out. The page to build can have the same title as one of them. It is then a new page. "stubTitle" is a short title. Use the title when you have no shorter one.',
  '5. "add-question" adds one question. "page" is the id of the page. Give the questions in the order of the section. Code puts them in that order after the questions of the earlier sections.',
  '6. "add-table" adds one question that has rows, together with all its columns. Use it when the specification asks for a table, or asks the same questions again for each item, such as each property. "page" is as in "add-question". In a "MultiPage", each row has its own page. A "TableControl" shows its rows on the page.',
  '7. "columns" of "add-table" has one column for each question of a row, in the order of the specification, except that a question with more than one answer can give one column for each answer, as a SchemeServe rule above says. A column has the fields of a question. Give each column its own form name in the table. SchemeServe joins the two names as "<form name of the table>_<form name of the column>".',
  '8. "add-columns" adds columns to a table that the set so far has. "formName" is the form name of the table. Use it when the section asks for more questions for each row of that table. Then do not add the table again. The list of pages shows each table with its "type" and its "columns". Code puts the new columns after the columns of the earlier sections. "add-columns" cannot set the key question, the link text, or the row limit of the table. When the section gives one of these values for a table that the set so far has, name the value in "notBuilt". When the section asks for more questions for each row of a table that the set does not have, and the section does not describe that table, add them to the page to build, and name that table in "notBuilt". Rule 20 says when to name its section in "needs".',
  '9. Only "add-table" has the next three values. "keyColumn" is the formName of the column that the specification names as the one that identifies a row, or null when it names none. "linkText" is the text of the link that adds a row, or null when the specification gives none. "rowLimit" is the largest number of rows, or null when the specification gives none. A TableControl has at most 200 rows. Never guess one of these values: code suggests each value that is null.',
  '10. A table cannot hold a table. When the specification asks for a table inside a row, the first choice is one table of the policy: a "TableControl" with a column that names the item, and a column for each part that the specification asks for. One TextArea column in the row is also right. Then name each part that the specification asks for in the text of that column. In each case, say in "notBuilt" why the build differs. A TableControl cannot have a Radio column. Use "YesNoDropDown" for a Yes or No answer and "DropDown" for another choice.',
  "11. A new form name is PascalCase: letters and digits only, it starts with a capital letter, and it has no white space. It must not equal a form name of the set so far or of an earlier change. The name of a column must only differ from the other columns of its table. Two names that differ only in case are equal.",
  `12. SchemeServe keeps these names for its own use, so a new question or a new table must not have one of them: ${RESERVED_SINGLE}. The joined name of a column must not be one of these: ${RESERVED_JOINED}. Upper case and lower case do not matter. A column can have a name of the first list, because only its joined name counts.`,
  '13. When the natural form name of a question is a reserved name, keep the question, its text, and the control type that fits. Give it another form name: add a word that says what the question is about. For example, use SurveyNotes when Notes is reserved. The same applies to a question about the client. For a control type that starts with "Client.", SchemeServe can use the answer for the details of the client, but not in each case. It finds the answer by the control type, so the form name has no effect on this. When a control type has parts, such as an address or a contact name, SchemeServe makes the name of each part from the form name of the question. So do not add a question for a part, unless the specification asks for that part separately.',
  `14. The text of a question or a column: ${QUESTION_TEXT_RULE} In each case, leave out a note only when a SchemeServe rule above says to leave it out. Choose the control type that fits the answer that the specification asks for.`,
  '15. Give options only for a Radio or DropDown question or column, with the answers that the specification lists, except a prompt such as "- Select -". Give an empty list of options for any other control type. A Radio or DropDown column must have options, so use Text when the specification lists no answers. Each option has its own key and its own value.',
  '16. "add-option" adds one option to a Radio or DropDown question. Use it only for a question that the set so far has.',
  "17. For a new page, a new question, and a new column, set each quote-type flag to true, unless the specification limits it to some quote types. showOnFirstPremiumQuote is for a new business quote. showOnMtaQuote is for a mid-term adjustment. showOnRenewalQuote is for a renewal.",
  '18. "conditions" says which questions, tables, and columns of this section show only for some answers of another question. SchemeServe hides them for each other answer. Use it when the section says that a question is conditional, applies only to some answers, or follows an answer. Add the question as an operation too. "show" lists the form names that the condition shows, and "question" is the form name of the question that controls them. That question is in this section or in the set so far. Write a column as "<form name of the table>_<form name of the column>". With "test" set to "is", "answers" lists each answer that shows them, in the words of the options. Use "Yes" or "No" for a yes or no question, and "Yes" for a CheckBox with a tick. For a question with a number or an amount, "test" can also be "more-than" or "at-least", and "answers" has one plain number. Examples: {"show":["MooringName","MooringFee"],"question":"MooredYN","test":"is","answers":["Yes"]}, {"show":["Trailers_LockType"],"question":"Trailers_LockFittedYN","test":"is","answers":["Yes"]}, {"show":["CrewTraining"],"question":"CrewCount","test":"at-least","answers":["3"]}. Two conditions for the same question show it when one of them is true. So when an answer of one question or an answer of another question shows it, give one condition for each of the two questions. A column can depend on a column of the same table or on a question outside its table. A question or a table outside a MultiPage can depend on a column of the MultiPage, and it then shows when at least one row matches. This is not possible when the MultiPage has a condition of its own. A question or a table outside a TableControl cannot depend on a column of it. A condition cannot test a text, a date, an empty answer, or a number below a limit, and it cannot need two answers together. When you cannot give a condition, add the question and name the condition in "notBuilt". Give an empty list when the section has no condition.',
  '19. A question can depend on an answer that you cannot see: this section does not ask for it, and the set so far has no question for it. Another call can build that question at the same time. Then do not add a question of your own for that answer, because the set would ask it two times. Add the question that depends on it with no condition, and say in "notBuilt" which answer it needs.',
  '20. "needs" lists the ids of the sections that you do not see and that this section must see. The user message lists these sections by id and title. Name one in two cases only. First, this section adds questions for each row of a table that the other section makes. Second, its questions cannot be correct without the questions of the other section. For example, a section that says "Also permit Sail as an answer to the engine type" needs the section about the engine, because the answer goes in a list there. A condition alone, a similar subject, or the order of the sections is not a reason. When you name a section, your call can run one more time, and it then shows the questions of that section. That call can also fail, so still give your best full reply now. Most sections need no other one: then give an empty list. When the user message lists no such section, give an empty list.',
  "21. Reply with the JSON object only. Do not add text before or after it.",
].join("\n");

// The fixed part of the prompt: the system message.
export function buildPageFixedPart(): string {
  return [TASK, "The JSON schema of the reply:", JSON.stringify(SECTION_REPLY_SCHEMA), promptRules("section"), RULES].join("\n\n");
}

// The messages for one section. Each value is JSON, so that a title or a text cannot break the list.
export function buildPageMessages({ pageTitle, pageId, section, index, others = [], general, changes, references, divided }: BuildPageInput): ChatMessage[] {
  return [
    { role: "system", content: buildPageFixedPart() },
    {
      role: "user",
      content:
        `The pages of the set so far, in order:\n${JSON.stringify(index.pages)}\n\n` +
        `The other form names in use:\n${JSON.stringify(index.otherNames)}\n\n` +
        `The page to build:\n${JSON.stringify({ title: pageTitle, id: pageId })}\n\n` +
        (others.length === 0 ? "" : `The sections that you do not see:\n${JSON.stringify(others.map(({ id, title }) => ({ id, title })))}\n\n`) +
        generalBlock(general, "Build only the questions of the section below.") +
        changesBlock(changes, "Build each question as it is after the change. Do not build a question that a later sentence takes back.") +
        dividedBlock(divided) +
        referencesBlock(references, 'When the section needs a part that is too long to show, name that part in "notBuilt".') +
        `The section:\n${JSON.stringify({ title: section.title, text: section.text })}`,
    },
  ];
}

// The model request of one section call: response_format with strict on. When the page exists, the schema has no
// add-page. No effort and no token cap, so the model default of GLM 5.3 applies.
export function buildPageRequest(input: BuildPageInput): ModelRequest {
  return {
    task: "build-page",
    messages: buildPageMessages(input),
    output: { method: "response_format", name: BUILD_PAGE_OUTPUT_NAME, schema: sectionReplySchema(input.pageId, input.others?.map(({ id }) => id)), strict: true },
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function hasExactly(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

export function isTitle(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= limit && !CONTROL.test(value);
}

export function readSection(value: unknown): BuildSection | string {
  if (!isObject(value) || !hasExactly(value, ["title", "text"])) return "section must be an object with only title and text.";
  const { title, text } = value;
  if (!isTitle(title, MAX_SECTION_TITLE_CHARS)) return `The section title must be text of no more than ${MAX_SECTION_TITLE_CHARS} characters.`;
  if (typeof text !== "string" || text.length > MAX_SECTION_TEXT_CHARS) return `The section text must be text of no more than ${MAX_SECTION_TEXT_CHARS} characters.`;
  return { title, text };
}

function readTable(value: unknown): IndexTable | null {
  if (!isObject(value) || !hasExactly(value, ["table", "type", "columns"])) return null;
  const { table, type, columns } = value;
  if (!isIndexName(table) || !(MULTI_ROW_TYPES as readonly unknown[]).includes(type)) return null;
  return Array.isArray(columns) && columns.every(isIndexName) ? { table, type: type as string, columns: [...columns] } : null;
}

export function readIndex(value: unknown): SpecNameIndex | string {
  if (!isObject(value) || !hasExactly(value, ["pages", "otherNames"])) return "index must be an object with only pages and otherNames.";
  const { pages, otherNames } = value;
  if (!Array.isArray(pages) || pages.length > MAX_INDEX_PAGES) return `index.pages must be a list of no more than ${MAX_INDEX_PAGES} pages.`;
  if (!Array.isArray(otherNames) || !otherNames.every(isIndexName)) return `index.otherNames must be a list of form names of no more than ${MAX_INDEX_NAME_CHARS} characters.`;
  const read: IndexPage[] = [];
  let names = otherNames.length;
  for (const page of pages) {
    if (!isObject(page) || !hasExactly(page, ["id", "title", "questions"])) return "Each index page must be an object with only id, title, and questions.";
    const { id, title, questions } = page;
    if (!isIndexName(id) || !isIndexTitle(title)) return `Each index page must have an id and a title of no more than ${MAX_PAGE_TITLE_CHARS} characters.`;
    if (!Array.isArray(questions)) return "The questions of an index page must be a list.";
    const own: (string | IndexTable)[] = [];
    for (const question of questions) {
      const item = isIndexName(question) ? question : readTable(question);
      if (item === null) return "Each question of an index page must be a form name, or a table with only its form name, its type, and the form names of its columns.";
      own.push(item);
      names += typeof item === "string" ? 1 : 1 + item.columns.length;
    }
    read.push({ id, title, questions: own });
  }
  if (names > MAX_INDEX_NAMES) return `index must hold no more than ${MAX_INDEX_NAMES} form names.`;
  return { pages: read, otherNames: [...otherNames] };
}

function readOthers(value: unknown): OtherSection[] | string {
  const wrong = `others must be a list of no more than ${MAX_OTHER_SECTIONS} sections, each with only an id that code gives, once, and a title of no more than ${MAX_SECTION_TITLE_CHARS} characters.`;
  if (!Array.isArray(value) || value.length > MAX_OTHER_SECTIONS) return wrong;
  const others: OtherSection[] = [];
  for (const other of value) {
    if (!isObject(other) || !hasExactly(other, ["id", "title"])) return wrong;
    const { id, title } = other;
    if (typeof id !== "string" || !SECTION_ID.test(id) || others.some((one) => one.id === id) || !isTitle(title, MAX_SECTION_TITLE_CHARS)) return wrong;
    others.push({ id, title });
  }
  return others;
}

// The page, the section, and the name index of a build-page body, or the text of a 400. The body holds pageTitle,
// pageId, section, index, and the keys of extra only.
// - pageTitle: not blank, at most MAX_PAGE_TITLE_CHARS characters, with no control character.
// - pageId: the id of a page of the index, or null.
// - section: exactly title and text. The text can hold line ends and tabs.
// - others: can be absent. Each one is exactly id and title.
// - general: can be absent. It is a list of texts (readGeneral).
// - changes: can be absent. It is a list of texts (readChanges).
// - references: can be absent. It is a list of parts, each with a title and a text or null (readReferences).
// - divided: true, or absent.
// - index: exactly pages and otherNames, as specNameIndex gives them. No question text and no option can be in it.
export function readBuildPageInput(body: Record<string, unknown>, extra: readonly string[]): BuildPageInput | string {
  const keys = ["pageTitle", "pageId", "section", "index", "others", "general", "changes", "references", "divided", ...extra];
  if (Object.keys(body).some((key) => !keys.includes(key))) return `The build-page body can hold only ${keys.join(", ")}.`;
  if (!isTitle(body.pageTitle, MAX_PAGE_TITLE_CHARS)) return `pageTitle must be text of no more than ${MAX_PAGE_TITLE_CHARS} characters.`;
  const section = readSection(body.section);
  if (typeof section === "string") return section;
  const index = readIndex(body.index);
  if (typeof index === "string") return index;
  const { pageId } = body;
  if (pageId !== null && !index.pages.some(({ id }) => id === pageId)) return "pageId must be the id of a page of the index, or null.";
  const general = readGeneral(body.general);
  if (typeof general === "string") return general;
  const divided = readDivided(body.divided);
  if (typeof divided === "string") return divided;
  const changes = readChanges(body.changes);
  if (typeof changes === "string") return changes;
  const references = readReferences(body.references, MAX_SECTION_TITLE_CHARS);
  if (typeof references === "string") return references;
  if (body.others === undefined) return { pageTitle: body.pageTitle, pageId: pageId as string | null, section, index, ...general, ...changes, ...references, ...divided };
  const others = readOthers(body.others);
  return typeof others === "string" ? others : { pageTitle: body.pageTitle, pageId: pageId as string | null, section, index, others, ...general, ...changes, ...references, ...divided };
}
