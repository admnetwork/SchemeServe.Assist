// The E1 prompt: the messages for one case.
// Rules (docs/specs/doing/model-analysis.md, "Rules for GLM 5.3 calls"): the fixed part comes first, so that cached
// input applies. The prompt sets no token cap and no reasoning setting.
//
// Order of the text:
// 1. The system message: the task, the JSON schema of one change, and the rules. It is the same for each case.
// 2. The user message: the curated context of the E1 set, which is the same for each case, then the shortlist of the
//    data lookups for the request, then the request. The shortlist comes from shortlistLookups, as the act route
//    will send it (docs/specs/doing/slice-2-scheme-edit.md, "Lookup questions (decided)", point 2).
// The prompt is the same for each output method, so all five configurations have one prompt hash.

import { shortlistLookups, type DataLookup } from "../src/domain/change/lookups";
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

// One data lookup as the model sees it. id is the text that fileLookup takes.
export type ContextLookup = { id: string; name: string };

const TASK = [
  "You edit the question set of an insurance scheme in SchemeServe.",
  "A staff member asks for one change in plain words. You propose exactly one change as one JSON object.",
  "The user message gives the question set, the shortlist of data lookups, and then the request.",
].join("\n");

const RULES = [
  "Rules:",
  "1. Propose exactly one change. Use the op that matches the request.",
  '2. If the request asks for a question that already exists in the set, reply with op "duplicate" and the formName of that question. Make no other change.',
  "3. A new form name is PascalCase: letters and digits only, it starts with a capital letter, and it has no white space.",
  "4. A new form name must not equal a form name that exists in the set.",
  '5. "add-question" adds one question. "page" is the id of a page. "after" is the formName of the question before the new question on that page, or null for the start of the page.',
  "6. Give options only for a Radio or DropDown question. Give an empty list of options for any other control type.",
  '7. "update-question" changes one field of one question: text, helpText, infoText, required, controlType, fileLookup, or one quote-type flag. helpText and infoText are two different texts. Use the field that the request names.',
  '8. "remove-question" removes one question. Do not remove a question on the page PageCalculation.',
  '9. "add-option" adds one option to a Radio or DropDown question.',
  '10. "update-option" changes the value of one option. "key" is the key of that option as the set gives it. The key does not change.',
  "11. Each question has three quote-type flags. showOnFirstPremiumQuote is for a new business quote. showOnMtaQuote is for a mid-term adjustment (MTA). showOnRenewalQuote is for a renewal. true shows the question on that quote type. false skips it.",
  "12. For a new question, set each flag to true, unless the request limits the question to some quote types.",
  '13. FileLookup, DataLookupCascade, and TextValidationFromLookup are the lookup types. A question of a lookup type needs "fileLookup": the id of a data lookup. Only a lookup type takes fileLookup.',
  "14. The user message lists the data lookups whose names share a word with the request. Use only an id from that list. Never invent a lookup id.",
  '15. To change a question to a lookup type, give the type and the fileLookup in the same change. To change only the lookup of a lookup question, update the field "fileLookup".',
  "16. Use only the form names, page ids, option keys, lookup ids, and control types that the set, the lookups, and the schema give.",
  "17. Reply with the JSON object only. Do not add text before or after it.",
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

// The lookups for the model: the id as text and the name of each lookup. No row and no column goes to the model.
export function lookupContext(lookups: readonly DataLookup[]): ContextLookup[] {
  return lookups.map((lookup) => ({ id: String(lookup.dataLookupId), name: lookup.displayName }));
}

// The messages for one request. lookups is the full loaded list. Only its shortlist for the request goes to the model.
export function e1Messages(set: QuestionSet, lookups: readonly DataLookup[], request: string): ChatMessage[] {
  const shortlist = JSON.stringify(lookupContext(shortlistLookups(lookups, request).lookups));
  return [
    { role: "system", content: fixedPart() },
    {
      role: "user",
      content: `The question set:\n${contextText(set)}\n\nThe data lookups whose names share a word with the request:\n${shortlist}\n\nThe request:\n${request}`,
    },
  ];
}

// The SHA-256, as hex, of the fixed part (which holds the schema), the context, and the full list of lookups. The
// shortlist of each request comes from that list, so a change to the list changes the hash. A run records it, so that
// two runs with different prompts are never compared as one.
export async function e1PromptHash(set: QuestionSet, lookups: readonly DataLookup[]): Promise<string> {
  const bytes = new TextEncoder().encode(`${fixedPart()}\n${contextText(set)}\n${JSON.stringify(lookupContext(lookups))}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
