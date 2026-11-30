// The prompt of the fact extraction of a submission: the extract-facts task of the act route, and the extract call of
// E3 (eval/prompt.ts). Nic decided on 2026-11-27 to extract once: the model gets the submission alone, with no
// question set, and gives the list of facts. Code gives each fact its id. Each unit of the map-submission task then
// gets the fixed list of facts.
//
// Rules (docs/specs/doing/model-analysis.md, "Rules for GLM 5.3 calls"): the fixed part comes first, so that cached
// input applies (rule 4). The prompt sets no token cap and no reasoning setting.

import { EXTRACTION_SCHEMA } from "../../domain/ingest/mapping-schema";
import type { ChatMessage } from "../model";

// The name of the schema for the response_format method.
export const EXTRACT_FACTS_OUTPUT_NAME = "submission_facts";

const TASK = [
  "You read a broker submission for an insurance quote in SchemeServe Assist, and you list its facts.",
  "You give one JSON object with the list of facts. You get no question set. Later steps map each fact to the questions of a question set. Code checks every quote. A person reviews the result and must press Confirm. Your reply never writes anything.",
  "The user message gives the submission.",
].join("\n");

const RULES = [
  "Rules:",
  "1. Give each fact of the submission that can affect the quote: the proposer and the client, the cover dates, the risk, the sums insured, the claims, and the answers to declarations. Give one fact for each value.",
  "2. The quote of a fact is a copy of the exact text of the submission that gives the fact. Do not change a word, a number, or a sign. Keep the quote short.",
  "3. A value can run over several lines, and its label can stand between those lines. Then give the quote in pieces: quote is the first piece, and quoteMore holds the next pieces. Each piece is exact text of the submission, in the order of the submission. Do not quote the label between the pieces.",
  "4. The value of a fact is the value as the submission gives it. Do not convert it.",
  "5. The label is optional. When you give it, keep it short, such as Start date.",
  "6. When the submission gives one value twice, for example a corrected date, give each one as a fact.",
  "7. Give each item of a list in the submission as its own fact.",
  "8. Do not give an id. Code gives each fact its id.",
  "9. Do not invent a fact. Each fact comes from the submission.",
  "10. When the value is a short word or number that also occurs at other places of the submission, such as Yes, No, or 1, include its label in the quote, so that code can find the place of the fact. When the label and the value stand on the same line, give one quote from the label to the value, and copy the text between them exactly, for example \"Any claims in 5 years | No\". Only when the label stands on another line than the value, give the label as quote and the value in quoteMore. Each piece is exact text of the submission, in the order of the submission.",
  '11. A value, such as an amount or tick marks, can stand in the middle of a label that runs on to the next line. The transcript of a PDF writes each tick box as "[x]" or "[ ]". Copy the value exactly where the transcript writes it. When the label goes on after the value, give the text up to and including the value as quote, and the rest of the label as a piece in quoteMore. Rule 11 is the one exception to rule 3: here a quoteMore piece holds the rest of the label. Never move the value to the end of the label.',
  "12. For a tick box, the value is the option word that the marked box stands for, such as Yes or No from the column header above the box, or the word beside the box. Never give the tick marks as the value. Keep the marks in the quote. When you cannot tell which word the marked box stands for, give the marks as the value. Rule 12 is the one exception to rule 4. Rule 12 also changes rules 10 and 11 for a tick box: the quote holds the label and the marks, and the value is the option word.",
  "13. Reply with the JSON object only. Do not add text before or after it.",
].join("\n");

// The fixed part of the prompt: the system message.
export function extractFactsFixedPart(): string {
  return [TASK, "The JSON schema of the facts:", JSON.stringify(EXTRACTION_SCHEMA), RULES].join("\n\n");
}

// The messages of the extract-facts task: the fixed part, and the submission alone.
export function extractFactsMessages(submission: string): ChatMessage[] {
  return [
    { role: "system", content: extractFactsFixedPart() },
    { role: "user", content: `The submission:\n${submission}` },
  ];
}
