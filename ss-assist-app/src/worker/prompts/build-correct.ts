// The prompt of the correction call of a specification build: the build-correct task of the act route (slice 11 Task 33).
// There is one call for each section that has a fault, in each round (src/domain/build/spec-correct-loop.ts). This module is
// the one source of the fixed part, the user message, and the model request, so that E4 sends the same request.
//
// The task has its own prompt, and it is not a mode of build-page. The input and the reply are different, and the prompt of
// a section stays the same, so its cached input and its saved E4 runs stay valid.
//
// The model sees the text of one section, its faults, the questions that have them, the questions that a condition can need,
// and the form names in use (correctionInput). The request sets no token cap and no reasoning effort, as build-page.

import { promptRules } from "../../domain/build/schemeserve-rules";
import type { ControlQuestion, CorrectionInput, FaultyQuestion } from "../../domain/build/spec-correct-input";
import { CORRECTION_REPLY_SCHEMA, correctionReplySchema } from "../../domain/build/spec-correct";
import { MAX_PAGE_TITLE_CHARS, MAX_SECTION_TITLE_CHARS } from "../../domain/build/spec-index";
import type { ChatMessage, ModelRequest } from "../model";
import { changesBlock, dividedBlock, generalBlock, readChanges, readDivided, readGeneral, readReferences, referencesBlock } from "./general-sentences";
import { QUESTION_TEXT_RULE, RESERVED_JOINED, RESERVED_SINGLE, hasExactly, isTitle, readIndex, readSection } from "./build-page";

// The name of the schema for the response_format method.
export const BUILD_CORRECT_OUTPUT_NAME = "build_correct";

const TASK = [
  "You correct one section of an insurance question set in SchemeServe Assist. An earlier call built the section from a specification. Code compared the build with the specification and found faults.",
  "The user message gives the section, its faults, the questions that have a fault, the questions that a condition can need, the pages of the set with their form names, and the page of the section.",
  "You give one JSON object: a correction for each fault, or the reason why you do not correct it.",
  "Code found the faults, and code can be wrong. Read the section again for each fault. When the build is right, do not change it, and say so in \"reasons\".",
  "Code applies the changes and compares the build again. An underwriter reads the result and each reason.",
].join("\n");

const EXAMPLE = {
  questions: [{ name: "Trailers_LockType", text: "Type of lock", controlType: "DropDown", options: [{ key: "Chain", value: "Chain" }, { key: "Clamp", value: "Clamp" }] }],
  remove: [],
  operations: [],
  conditions: [{ show: ["MooringFee"], question: "MooredYN", test: "is", answers: ["Yes"] }],
  reasons: [{ fault: "missing:section-2/item:4", reason: "The section gives the total as a value that SchemeServe calculates." }],
};

const RULES = [
  "Rules:",
  '1. Do not change a question that has no fault, or a part of a question that its fault is not about. Code refuses such a change.',
  '2. "questions" gives a new version of a question in its place. "name" is its form name, and it does not change. A column has the name "<form name of the table>_<form name of the column>". Give the text, the control type, and all the options of the new version, also the parts that do not change. Code uses only the parts that the fault is about: the options for wrong answers, and the type with its options for a wrong type. Give options only for a Radio or DropDown, with the answers of the specification in its words. Do not give a version when only the condition is wrong. A question cannot become a table here, and a table cannot become a question: give a reason.',
  '3. When you change the options of a question, look at its "controls". These are the conditions of other questions that need its answers. Keep each answer that a condition names, or give that condition again in "conditions" with the new answer. "otherConditions" also show the same question. Code keeps them, so do not give them again.',
  '4. "operations" adds each missing question to the page of the section, or as a column of the table that has the other questions of the same item. Add only a question that a fault says is missing, and write its text as rule 12 says. Code refuses each other one. When the "id" of the page is null, give "add-page" first. "add-table" adds a table with all its columns. "keyColumn", "linkText", and "rowLimit" are null when the specification does not give them. A table cannot hold a table: use one TextArea column in the row, or one table of the policy with a column that names the item. A TableControl cannot have a Radio column.',
  '5. "remove" names a question to remove. Use it only when the section and the other parts of the user message do not ask for it. A missing question and a question that the specification does not ask for can be one question in two wordings. Then add nothing and remove nothing: give a reason for both faults that names the two wordings, so that the underwriter can choose. When you are not sure, do the same.',
  '6. "conditions" shows a question only for some answers of another question. "show" lists form names, and "question" is the form name of the question that controls them. "test" is "is", "more-than", or "at-least". "answers" has the words of the options, "Yes" or "No" for a yes or no question, "Yes" for a CheckBox with a tick, or one plain number. For a question with a condition fault, the conditions that you give replace all its conditions. Two conditions for one question show it when one of them is true. So when an answer of one question or an answer of another question shows it, give one condition for each of the two questions. The question that controls can be in a later section or on another page. A column can depend on a column of its own table or on a question outside a table, but not on a column of another table. A question or a table outside a MultiPage can depend on a column of the MultiPage, and it then shows when at least one row matches. This is not possible when the MultiPage has a condition of its own. A question or a table outside a TableControl cannot depend on a column of it. A condition cannot test a text or a date, and it cannot need two answers together: give a reason.',
  '7. A question with more than one answer has one tick box for each answer: a CheckBox with the words of the answer in its text. Add each tick box that is missing with "operations".',
  "8. A new form name is PascalCase: letters and digits only, it starts with a capital letter, and it has no white space. It must not equal a form name in use. Upper case and lower case do not matter.",
  `9. SchemeServe keeps these names, so a new question or table must not have one of them: ${RESERVED_SINGLE}. The joined name of a column must not be one of these: ${RESERVED_JOINED}.`,
  '10. For each new page, question, and column, set each quote-type flag to true, unless the specification limits it to some quote types. Code sets "required" from the specification.',
  '11. "reasons" has one entry for each fault that you do not correct. "fault" is the "id" of the fault. A reason is a good answer: say in one or two short sentences why the build is right, or why SchemeServe cannot do it. Use the words of the questions, not the form names. Do not also give a change for that fault, because code refuses it. Never correct a fault with a guess.',
  `12. This rule is for the text of a new version and of a new question. It is no reason to change the text of a question that has no fault. ${QUESTION_TEXT_RULE}`,
  "13. Each list is empty when you have nothing for it. Reply with the JSON object only.",
].join("\n");

// The fixed part of the prompt: the system message.
export function buildCorrectFixedPart(): string {
  return [TASK, "The JSON schema of the reply:", JSON.stringify(CORRECTION_REPLY_SCHEMA), promptRules("correction"), RULES, `Example: ${JSON.stringify(EXAMPLE)}`].join("\n\n");
}

// The part of the user message for the faults of a question that a model read in the text. It is not in the fixed part, so the other calls
// keep their prompt.
const FROM_TEXT = [
  "Some faults are about a question that a model read in the text of the section, and they can be wrong. So your reply has two more keys, and one more rule applies:",
  '- "same" has one entry for each missing question that a question of the set already asks for, also when it uses other words. "fault" is the id of the fault, and "question" is the form name of that question. Then add nothing for that fault, and give no reason. A question about another person, thing, or time does not ask for the same fact. A question for two facts is not the same as a question for one of them.',
  '- When the specification asks for a fact by itself, a part of another question or control does not count as that question, also when the person gives the fact there. Then add the question. Such a part is not a reason to keep the build.',
  '- "settings" has the id of each fault about required or optional that you correct. Code then gives the question the setting of the fault. Do it only when the words of the section say it about this question. If not, give a reason, and the question keeps its setting.',
  'For a question that you add, set "required" from the words of the section. Code does not set it here.',
  "The questions that the set has now. When the set is large, the list has only those of this section:",
].join("\n");

// The messages for one section. Each value is JSON, so that a title or a text cannot break the list.
export function buildCorrectMessages({ pageTitle, pageId, section, faults, questions, controls, index, asked, general, changes, references, divided }: CorrectionInput): ChatMessage[] {
  return [
    { role: "system", content: buildCorrectFixedPart() },
    {
      role: "user",
      content:
        `The pages of the set, in order:\n${JSON.stringify(index.pages)}\n\n` +
        `The other form names in use:\n${JSON.stringify(index.otherNames)}\n\n` +
        `The page of the section:\n${JSON.stringify({ title: pageTitle, id: pageId })}\n\n` +
        generalBlock(general, "Use them to correct the faults of the section below. They are no fault themselves.") +
        changesBlock(changes, "Correct each question to what it is after the change.") +
        dividedBlock(divided) +
        referencesBlock(references, "Use them to correct the faults of the section below.") +
        `The section:\n${JSON.stringify({ title: section.title, text: section.text })}\n\n` +
        `The questions that a condition can need:\n${JSON.stringify(controls)}\n\n` +
        `The questions that have a fault:\n${JSON.stringify(questions)}\n\n` +
        (asked === undefined ? "" : `${FROM_TEXT}\n${JSON.stringify(asked)}\n\n`) +
        `The faults:\n${JSON.stringify(faults)}`,
    },
  ];
}

// The model request of one correction call: response_format with strict on, with no effort and no token cap.
export function buildCorrectRequest(input: CorrectionInput): ModelRequest {
  return {
    task: "build-correct",
    messages: buildCorrectMessages(input),
    output: { method: "response_format", name: BUILD_CORRECT_OUTPUT_NAME, schema: correctionReplySchema(input.pageId, input.asked !== undefined), strict: true },
  };
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string";
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);
const has = (value: unknown, keys: readonly string[]): value is Json => isObject(value) && hasExactly(value, keys);

const CONTROL_KEYS = ["name", "text", "type", "options"] as const;
const isControl = (value: Json) => isText(value.name) && isText(value.text) && isText(value.type) && isTexts(value.options);
const isTest = (value: unknown, key: string) => has(value, [key, "test", "answers"]) && isText(value[key]) && ["is", "more-than", "at-least"].includes(String(value.test)) && isTexts(value.answers);
const isTestList = (value: unknown, key: string) => Array.isArray(value) && value.every((item) => isTest(item, key));
const isDependent = (value: unknown) => {
  if (!has(value, ["show", "test", "answers", "otherConditions"])) return false;
  const { otherConditions, ...own } = value;
  return isTest(own, "show") && isTestList(otherConditions, "question");
};
const isFaulty = (value: unknown): value is FaultyQuestion => has(value, [...CONTROL_KEYS, "conditions", "controls"]) && isControl(value) && isTestList(value.conditions, "question") && Array.isArray(value.controls) && value.controls.every(isDependent);
const isControlQuestion = (value: unknown): value is ControlQuestion => has(value, CONTROL_KEYS) && isControl(value);
const isFault = (value: unknown): value is CorrectionInput["faults"][number] => has(value, ["id", "question", "text"]) && isText(value.id) && (value.question === null || isText(value.question)) && isText(value.text);

const isAsked = (value: unknown): value is { name: string; text: string } => has(value, ["name", "text"]) && isText(value.name) && isText(value.text);

// The input of a build-correct body, or the text of a 400. The body holds the fields of CorrectionInput and the keys of
// extra only. The limits of the section and the index are those of build-page. The faults and the questions have no limit of
// their own, because the body limit and the token estimate of the act route apply to them.
export function readBuildCorrectInput(body: Json, extra: readonly string[]): CorrectionInput | string {
  const keys = ["pageTitle", "pageId", "section", "faults", "questions", "controls", "index", "asked", "general", "changes", "references", "divided", ...extra];
  if (Object.keys(body).some((key) => !keys.includes(key))) return `The build-correct body can hold only ${keys.join(", ")}.`;
  const { pageTitle, pageId, faults, questions, controls, asked } = body;
  if (!isTitle(pageTitle, MAX_PAGE_TITLE_CHARS)) return `pageTitle must be text of no more than ${MAX_PAGE_TITLE_CHARS} characters.`;
  const section = readSection(body.section);
  if (typeof section === "string") return section;
  const index = readIndex(body.index);
  if (typeof index === "string") return index;
  if (pageId !== null && !index.pages.some(({ id }) => id === pageId)) return "pageId must be the id of a page of the index, or null.";
  if (!Array.isArray(faults) || faults.length === 0 || !faults.every(isFault)) return "faults must be a list of at least one fault, each with only id, question, and text.";
  if (!Array.isArray(questions) || !questions.every(isFaulty)) return "Each item of questions must have only name, text, type, options, conditions, and controls.";
  if (!Array.isArray(controls) || !controls.every(isControlQuestion)) return "Each item of controls must have only name, text, type, and options.";
  if (asked !== undefined && !(Array.isArray(asked) && asked.every(isAsked))) return "Each item of asked must have only name and text.";
  const general = readGeneral(body.general);
  if (typeof general === "string") return general;
  const divided = readDivided(body.divided);
  if (typeof divided === "string") return divided;
  const changes = readChanges(body.changes);
  if (typeof changes === "string") return changes;
  const references = readReferences(body.references, MAX_SECTION_TITLE_CHARS);
  if (typeof references === "string") return references;
  return { pageTitle, pageId: pageId as string | null, section, faults, questions, controls, index, ...(asked === undefined ? {} : { asked }), ...general, ...changes, ...references, ...divided };
}
