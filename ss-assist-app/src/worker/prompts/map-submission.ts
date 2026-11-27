// The prompt of a submission mapping: the map-submission task of the act route, and the GLM 5.3 part of E3
// (eval/prompt.ts). It is the one source of the fixed part and of the user message, so E3 measures the prompt that the
// act route sends.
// Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, "The evidence contract", A5, and A6.
//
// Rules (docs/specs/doing/model-analysis.md, "Rules for GLM 5.3 calls"): the fixed part comes first, so that cached
// input applies (rule 4). The prompt sets no token cap and no reasoning setting.
//
// Order of the text:
// 1. The system message: the task, the JSON schema of one mapping, and the rules. It is the same for each request.
// 2. The user message: the curated context of one unit as JSON, then the whole submission. The submission comes last,
//    so that the context of a job with more than one unit differs only in the pages.

import type { MappingContext } from "../../domain/ingest/mapping-context";
import { MAPPING_SCHEMA } from "../../domain/ingest/mapping-schema";
import type { ChatMessage } from "../model";

// The name of the schema for the response_format method.
export const MAP_SUBMISSION_OUTPUT_NAME = "submission_mapping";

const TASK = [
  "You read a broker submission for an insurance quote in SchemeServe Assist, and you map its facts to the questions of one question set.",
  "You give one JSON object with the facts and their dispositions. Code checks every quote, question name, option, and value. A person reviews the result and must press Confirm. Your reply never writes anything.",
  "The user message gives the context, and then the submission.",
  "The context has the pages of the question set. Each question has its name, its text, its control type, its required flag, its options, its default, and its display triggers. A trigger shows or hides a question when the answer to another question meets its rules.",
  'The options of a question are a list, a data lookup, a long list, or none. The lookups field of the context gives the options of each lookup by its id. A lookup that is not in lookups was not read. A long list has too many options to send, so the context gives none of them.',
  "The context may hold only some pages of the set. Map a fact only to a question of the context.",
].join("\n");

const RULES = [
  "Rules:",
  "1. Give each fact of the submission that can affect the quote: the proposer and the client, the cover dates, the risk, the sums insured, the claims, and the answers to declarations.",
  "2. Each fact has a short id that is unique in the reply, a topic, a label, its value as the submission gives it, and source \"submission\".",
  "3. The quote of a fact is a copy of the exact text of the submission that gives the fact. Do not change a word, a number, or a sign. Keep the quote short.",
  "4. Give exactly one disposition for each fact, with its factId.",
  '5. "mapped": the fact answers a question of the context. Give the destination and the value in the form that the question takes.',
  "6. A date value is yyyy-MM-dd. A number value is plain digits, with an optional minus sign and decimal point, and no currency sign, comma, or unit.",
  "7. A choice value is one of the options of the question, written exactly as the option is written. A Yes or No question takes Yes or No. A question whose options are a long list takes the value as the submission writes it. Code matches it against the full list.",
  "8. Give a conversion in plain words when the value differs from the fact, for example a date in another form, a sum with no currency sign, or a name in its parts.",
  "9. A composite question, such as an address or a contact name, takes a value as a list of its parts, each with the part suffix and its value. Give each part that the fact holds, once. Leave out a part that the fact does not hold.",
  "10. A cell destination names the table question, the column name without the table name, and the row from 0. Give each item of a list in the submission its own row.",
  '11. A client destination takes the Client type of the question, such as CompanyName or Address. A cover destination takes inceptionDate or expiryDate when no question of the context asks the date.',
  '12. When the value of a choice question with a list or a data lookup fits no option, do not pick the nearest option. Give "needs clarification" with the destination of the question and a short question for the person. Code and the person choose the option.',
  '13. When the submission gives the detail of a section, such as a sum insured, but does not answer the question that shows the section, do not answer that gate question for the submission. Map the detail. Code asks the person for the gate.',
  '14. "not mapped": the fact belongs to the quote, but no question of the context takes it. Give the reason.',
  '15. "not relevant": the fact has no effect on the quote, such as a greeting or a broker\'s note to the insurer. Give the reason.',
  '16. "replaced": a later fact of the submission replaces this fact, for example a corrected date. Give the reason and the id of the later fact.',
  "17. Two facts never map to one destination with different values. When the submission gives two values, map the later one and mark the earlier one as replaced, or ask with needs clarification.",
  "18. Do not map a value to a question that a trigger hides for the answers of the submission.",
  "19. Never invent an id. The only ids in the reply are the ids of the facts.",
  "20. Do not invent a fact. Each fact comes from the submission.",
  "21. Reply with the JSON object only. Do not add text before or after it.",
].join("\n");

// The fixed part of the prompt: the system message.
export function mapSubmissionFixedPart(): string {
  return [TASK, "The JSON schema of the mapping:", JSON.stringify(MAPPING_SCHEMA), RULES].join("\n\n");
}

// The messages for one unit. context is the curated context of the unit that the act route read. submission is the
// whole submission.
export function mapSubmissionMessages(context: MappingContext, submission: string): ChatMessage[] {
  return [
    { role: "system", content: mapSubmissionFixedPart() },
    { role: "user", content: `The context:\n${JSON.stringify(context)}\n\nThe submission:\n${submission}` },
  ];
}
