// The E1 prompt: the messages for one case.
// Rules (docs/specs/doing/model-analysis.md, "Rules for GLM 5.3 calls"): the fixed part comes first, so that cached
// input applies. The prompt sets no token cap and no reasoning setting.
//
// Order of the text:
// 1. The system message: the task, the JSON schema of one change, and the rules. It is the same for each case.
// 2. The user message: the curated context of the E1 set, which is the same for each case, then the request.
// The prompt is the same for each output method, so all five configurations have one prompt hash.

import { ONE_CHANGE_SCHEMA } from "../src/domain/change/one-change-schema";
import type { QuestionSet } from "../src/domain/question-set/types";
import type { ChatMessage } from "../src/worker/model";

// The name of the tool for the tools method, and of the schema for the response_format method.
export const E1_OUTPUT_NAME = "one_change";

export type ContextOption = { key: string | null; value: string | null };

export type ContextQuestion = {
  formName: string | null;
  controlType: string;
  text: string | null;
  required: boolean;
  options?: ContextOption[];
};

export type ContextPage = { id: string | null; title: string | null; questions: ContextQuestion[] };

const TASK = [
  "You edit the question set of an insurance scheme in SchemeServe.",
  "A staff member asks for one change in plain words. You propose exactly one change as one JSON object.",
  "The user message gives the question set and then the request.",
].join("\n");

const RULES = [
  "Rules:",
  "1. Propose exactly one change. Use the op that matches the request.",
  '2. If the request asks for a question that already exists in the set, reply with op "duplicate" and the formName of that question. Make no other change.',
  "3. A new form name is PascalCase: letters and digits only, it starts with a capital letter, and it has no white space.",
  "4. A new form name must not equal a form name that exists in the set.",
  '5. "page" is the id of a page. "after" is the formName of the question before the new question on that page, or null for the start of the page.',
  "6. Give options only for a Radio or DropDown question. Give an empty list of options for any other control type.",
  "7. Use only the form names, page ids, and control types that the set and the schema give.",
  "8. Reply with the JSON object only. Do not add text before or after it.",
].join("\n");

// The fixed part of the prompt: the system message.
export function fixedPart(): string {
  return [TASK, "The JSON schema of the change:", JSON.stringify(ONE_CHANGE_SCHEMA), RULES].join("\n\n");
}

// The curated context, built by code: each page with its id and title, and each question with its form name,
// control type, text, required flag, and the key and value of each option. No other field goes to the model.
export function e1Context(set: QuestionSet): ContextPage[] {
  return set.questionPages.map((page) => ({
    id: page.questionPageId,
    title: page.pageTitle,
    questions: page.questions.map((question) => {
      const item: ContextQuestion = {
        formName: question.formName,
        controlType: question.controlType,
        text: question.text,
        required: question.required,
      };
      if (question.options !== undefined && question.options.length > 0) {
        item.options = question.options.map((option) => ({ key: option.key, value: option.value }));
      }
      return item;
    }),
  }));
}

function contextText(set: QuestionSet): string {
  return JSON.stringify(e1Context(set));
}

export function e1Messages(set: QuestionSet, request: string): ChatMessage[] {
  return [
    { role: "system", content: fixedPart() },
    { role: "user", content: `The question set:\n${contextText(set)}\n\nThe request:\n${request}` },
  ];
}

// The SHA-256, as hex, of the fixed part (which holds the schema) and of the context. A run records it, so that two
// runs with different prompts are never compared as one.
export async function e1PromptHash(set: QuestionSet): Promise<string> {
  const bytes = new TextEncoder().encode(`${fixedPart()}\n${contextText(set)}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
