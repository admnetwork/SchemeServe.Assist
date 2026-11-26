// The prompt of a request in words on the rules view: the rules-request task of the act route, and E5 (eval/prompt.ts).
// It is the one source of the fixed part and of the user message. E5 sends the messages of this module with the worker
// part of the E5 fixture context, so E5 measures the prompt that the act route sends.
// Spec: docs/specs/doing/slice-3-rules-view.md, "Requests in words".
//
// Rules (docs/specs/doing/model-analysis.md, "Rules for GLM 5.3 calls"): the fixed part comes first, so that cached
// input applies (rule 4). The prompt sets no token cap and no reasoning setting.
//
// Order of the text:
// 1. The system message: the task, the JSON schema of one view request, and the rules. It is the same for each request.
// 2. The user message: the curated context of the open scheme, then the request. For one scheme, only the request
//    changes.

import { RULES_REQUEST_CONTEXT_KEYS, type RulesRequestContext } from "../../domain/rules/request-context";
import { NOT_UNDERSTOOD_REASON_MAX } from "../../domain/rules/view-request";
import { VIEW_REQUEST_SCHEMA } from "../../domain/rules/view-request-schema";
import type { ChatMessage } from "../model";

// The name of the schema for the response_format method, and of the tool for the tools method.
export const RULES_REQUEST_OUTPUT_NAME = "view_request";

const TASK = [
  "You help an underwriter read the rules of one insurance scheme in SchemeServe Assist. Assist only reads. It writes nothing.",
  "The underwriter types a request in plain words. You choose exactly one view action as one JSON object.",
  "Code runs the action and makes every list and count. You never give a rule, a count, a list, or a value of a case.",
  "The user message gives the context of the open scheme, and then the request.",
].join("\n");

const RULES = [
  "Rules:",
  '1. "search" sets the search box. Use it to find the rules that name a question, an endorsement, a document, or a word. For a question, use its form name from formNames when one fits the request.',
  '2. "filter" sets the search box and the controls together: text, insurer, recordType, status, show, and groupBy. Give only the fields that the request asks for, and at least one. null clears that control. Each status, record type, or insurer that the request names sets its control, also when the request gives a search word. Give groupBy only when the request asks to group or sort the list.',
  '3. In a filter, show is "on" for the rules that are switched on, "off" for the rules that are switched off, and "both" for the rules that are switched on and off. Give show "both" when the request asks to include the switched-off rules. "All" or "every" alone means all the rules that match the other controls. It does not set show. groupBy is "status", "insurer", or "recordType".',
  '4. "open-rule" opens one rule. Use it only when the request gives the rule id.',
  '5. "compare-insurers" lists the rules of each of two insurers with no match under the other. left and right are two different insurer ids. Never use 0 there.',
  '6. "compare-schemes" compares the open scheme with one other scheme. Use it only when the request gives the id of the other scheme. It is never the id of the open scheme.',
  '7. "insurer-change" lists the rules that a change of insurer touches. mode "run-off" with from: the insurer that stops. mode "add" with from and to: the new insurer to takes the rules of the insurer from.',
  '8. "test" runs the rules on one case. Use it only when the request gives the case id, which is a number. caseId is that number. status, insurer, includeOff, and includeRuleId are optional. includeOff true also runs every switched-off rule. includeRuleId runs one more rule: a rule id that the request gives. When the request names one rule to include, give includeRuleId and not includeOff. Give includeOff only when the request asks for all the switched-off rules.',
  '9. "open-warnings" opens the Warnings tab. The tab shows the results of six checks on the rules. Use it when the request asks for the warnings, or for a problem that one check finds across the rules.',
  '10. Give checkId only when the request asks about one check. Each check id and what it finds:',
  '- "same-rule-two-types" finds the same rule under two named record types, where one rule under All can do the work.',
  '- "include-without-remove" finds a rule that includes an endorsement with no remove of that endorsement earlier in run order.',
  '- "missing-manual-twin" finds an automatic endorsement with no manual twin in the endorsement library.',
  '- "missing-reference" finds a rule that names an endorsement, a document, an insurer, or a question that is not on the scheme.',
  '- "two-document-rules" finds two rules that can both send the same document at one status.',
  '- "insurer-few-rules" finds an insurer of the scheme with far fewer rules than the other insurers.',
  '11. When the request is about one named endorsement, question, or document, use "search" or "filter". The Warnings tab shows the checks of all the rules.',
  '12. An insurer id comes from insurers. Find the insurer by its name in the request. Insurer 0 is any insurer. Use 0 only in a filter.',
  "13. A status comes from statuses, and a record type comes from recordTypes. Write the value exactly as the context spells it, with the same capital letters.",
  "14. Never invent an id. Each id comes from the context or from the request.",
  `15. Use "not-understood" when the request asks to change, add, remove, copy, move, or switch anything, when no other kind fits, or when it names an insurer, a status, or a record type that the context does not have. A question about rules that add or remove something is a read, not a write.`,
  `16. The reason of "not-understood" says in one or two short sentences what Assist cannot do. It has no more than ${NOT_UNDERSTOOD_REASON_MAX} characters.`,
  "17. Reply with the JSON object only. Do not add text before or after it.",
].join("\n");

// The fixed part of the prompt: the system message.
export function rulesRequestFixedPart(): string {
  return [TASK, "The JSON schema of the view action:", JSON.stringify(VIEW_REQUEST_SCHEMA), RULES].join("\n\n");
}

// The context in the fixed key order, so that the same context gives the same text and the same cached prefix.
function contextText(context: RulesRequestContext): string {
  return JSON.stringify(Object.fromEntries(RULES_REQUEST_CONTEXT_KEYS.map((key) => [key, context[key]])));
}

// The messages for one request. context is the curated context that the act route read.
export function rulesRequestMessages(context: RulesRequestContext, request: string): ChatMessage[] {
  return [
    { role: "system", content: rulesRequestFixedPart() },
    { role: "user", content: `The context of the open scheme:\n${contextText(context)}\n\nThe request:\n${request}` },
  ];
}
