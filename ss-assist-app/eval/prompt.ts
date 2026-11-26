// The E1 prompt: the messages for one case.
// The fixed part and the user message come from src/worker/prompts/one-change.ts, the prompt of the scheme-edit act
// task. So E1 measures the task that the act route sends.
//
// Rules (docs/specs/doing/model-analysis.md, "Rules for GLM 5.3 calls"): the fixed part comes first, so that cached
// input applies. The prompt sets no token cap and no reasoning setting.
//
// Order of the text:
// 1. The system message: the task, the JSON schema of one change, and the rules. It is the same for each case.
// 2. The user message: the curated context of the E1 set, which is the same for each case, then the shortlist of the
//    data lookups for the request, then the request. The shortlist comes from shortlistLookups, as the act route
//    sends it (docs/specs/doing/slice-2-scheme-edit.md, "Lookup questions (decided)", point 2).
// The prompt is the same for each output method, so all five configurations have one prompt hash.
//
// The E1 context has fewer fields for each question than the curated context of the act route
// (src/domain/change/context.ts). It stays as it was in the accepted run, so that the prompt hash stays the same.

import { contextLookups, type ContextLookup } from "../src/domain/change/context";
import { shortlistLookups, type DataLookup } from "../src/domain/change/lookups";
import type { QuestionSet } from "../src/domain/question-set/types";
import type { ChatMessage } from "../src/worker/model";
import { ONE_CHANGE_OUTPUT_NAME, oneChangeFixedPart, oneChangeMessages } from "../src/worker/prompts/one-change";

// The name of the tool for the tools method, and of the schema for the response_format method.
export const E1_OUTPUT_NAME = ONE_CHANGE_OUTPUT_NAME;

export type ContextOption = { key: string | null; value: string | null };

export type ContextQuestion = {
  formName: string | null;
  controlType: string;
  text: string | null;
  required: boolean;
  options?: ContextOption[];
};

export type ContextPage = { id: string | null; title: string | null; questions: ContextQuestion[] };

export type { ContextLookup };

// The fixed part of the prompt: the system message.
export const fixedPart = oneChangeFixedPart;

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
export const lookupContext = contextLookups;

// The messages for one request. lookups is the full loaded list. Only its shortlist for the request goes to the model.
export function e1Messages(set: QuestionSet, lookups: readonly DataLookup[], request: string): ChatMessage[] {
  return oneChangeMessages(e1Context(set), lookupContext(shortlistLookups(lookups, request).lookups), request);
}

// The SHA-256, as hex, of the fixed part (which holds the schema), the context, and the full list of lookups. The
// shortlist of each request comes from that list, so a change to the list changes the hash. A run records it, so that
// two runs with different prompts are never compared as one.
export async function e1PromptHash(set: QuestionSet, lookups: readonly DataLookup[]): Promise<string> {
  const bytes = new TextEncoder().encode(`${fixedPart()}\n${contextText(set)}\n${JSON.stringify(lookupContext(lookups))}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
