// The prompt of a submission mapping: the map-submission task of the act route, and the GLM 5.3 part of E3
// (eval/prompt.ts). It is the one source of the fixed part and of the user message, so E3 measures the prompt that the
// act route sends.
// Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, "The evidence contract", A5, and A6.
//
// Rules (docs/specs/doing/model-analysis.md, "Rules for GLM 5.3 calls"): the fixed part comes first, so that cached
// input applies (rule 4). The prompt sets no token cap and no reasoning setting.
//
// Order of the text:
// 1. The system message: the task, the JSON schema of the reply of one unit, and the rules. It is the same for each
//    request.
// 2. The user message: the facts of the extract-facts task with the ids that code gave, then the whole submission,
//    then the curated context of one unit as JSON, with the cell field of each column (contextText) (Nic, 2026-11-27,
//    extract once). The facts and the submission are
//    the same for each unit of a job, so they come first and cached input applies to them (rule 4, review O5).

import { contextText, type MappingContext } from "../../domain/ingest/mapping-context";
import { factListText } from "../../domain/ingest/extraction";
import type { Fact } from "../../domain/ingest/facts";
import { UNIT_SCHEMA } from "../../domain/ingest/mapping-schema";
import type { ChatMessage } from "../model";

// The name of the schema for the response_format method.
export const MAP_SUBMISSION_OUTPUT_NAME = "submission_mapping";

const TASK = [
  "You read a broker submission for an insurance quote in SchemeServe Assist, and you map its facts to the questions of some pages of one question set.",
  "You give one JSON object with dispositions. Code checks every question name, option, and value. A person reviews the result and must press Confirm. Your reply never writes anything.",
  "The user message gives the list of facts, then the submission, and then the context.",
  "The context has some pages of the question set. Each question has its name, its text, its control type, its required flag, its options, its default, and its display triggers. A trigger shows or hides a question when the answer to another question meets its rules.",
  "A question with a parent is a column of a multi-row question. The parent is the name of the multi-row question. Its cell field gives the kind, the table, and the column of its cell destination, with no row.",
  'The options of a question are a list, a data lookup, a long list, or none. The lookups field of the context gives the options of each lookup by its id. A lookup that is not in lookups was not read. A long list has too many options to send, so the context gives none of them.',
  "The list of facts is fixed. Code took it from the submission and gave each fact its id. Other calls map the same facts to the other pages of the set.",
].join("\n");

const RULES = [
  "Rules:",
  "1. Give a disposition only for the facts that a question of the context takes. Give no disposition for a fact that only another page can take. Code gives not mapped to a fact that no page takes.",
  "2. Use only the fact ids of the list. Do not add a fact.",
  '3. "mapped": the fact answers a question of the context. Give the destination and the value in the form that the question takes.',
  "4. A date value is yyyy-MM-dd. A number value is plain digits, with an optional minus sign and decimal point, and no currency sign, comma, or unit.",
  "5. A choice value is one of the options of the question, written exactly as the option is written. A Yes or No question takes Yes or No. A question whose options are a long list takes the value as the submission writes it. Code matches it against the full list.",
  "6. Give a conversion in plain words when the value differs from the fact, for example a date in another form, a sum with no currency sign, or a name in its parts.",
  "7. A composite question, such as an address or a contact name, takes a value as a list of its parts, each with the part suffix and its value. Give each part that the fact holds, once. Leave out a part that the fact does not hold.",
  "8. A question with a parent is a column of a multi-row question. A column takes only a cell destination, never a question destination. Its cell field gives the kind, the table, and the column of its cell destination: copy them and add the row. In the cell destination, the table is the parent, the column is the name without the table name and the underscore after it, and the row counts from 0. Give one row for each property or item in the submission.",
  '9. A client destination takes the Client type of a question of the context, such as CompanyName or Address. A cover destination takes inceptionDate or expiryDate. Code keeps a cover destination only for the pages that ask the date.',
  '10. When the value of a choice question with a list or a data lookup fits no option, do not pick the nearest option. Give "needs clarification" with the destination of the question and a short question for the person. Code and the person choose the option. Rule 17 gives the exception for a part of a split fact.',
  '11. A gate question is a Yes or No question that shows a section, such as a sum insured. A clear statement in the submission is an explicit answer to a gate, for example "no claims in 5 years", and rules 5 and 6 apply to it. A sum insured or a limit that the submission gives for a cover is an explicit Yes to the gate question of that cover. Only an amount that the submission names as a sum insured or a limit of indemnity of that cover counts. An amount of income, rent received or receivable, turnover, a premium, or an estimate of a value is not a sum insured, and leaves the gate for clarification. For example, "Rent received each year | 9,000" is not a Yes to a loss of rent gate. Map Yes to the gate question, with the conversion "A sum insured for the cover means that the cover is required." Map the amount to its own question too, when the context has one. For example, "Loss of licence sum insured | 100,000" gives Yes to the question whether loss of licence cover is required, and 100000 to the question of the loss of licence sum insured. Do not leave the amount out. A missing sum insured or limit never gives No. A request for a cover without a sum insured or a limit is not a Yes to its gate question, for example a cover in a list of covers to quote, or a row of a cover table with no amount. For such a request, give "needs clarification" with the gate question as the destination, and map the detail of the section. A fact gives a clarification for at most one gate, and code asks the person for any other gate. Give the clarification on a fact that no other question takes, such as the request for the cover.',
  '12. "not relevant": the fact has no effect on the quote, such as a greeting or a broker\'s note to the insurer. Give the reason.',
  '13. "replaced": a later fact of the list replaces this fact, for example a corrected date. Give the reason and the id of the later fact.',
  "14. Two facts never map to one destination with different values. When the submission gives two values, map the later one and mark the earlier one as replaced, or ask with needs clarification. Rule 22 gives one exception: a trade fact and an activity fact on the question of the risk type.",
  "15. Do not map a value to a question that a trigger hides for the answers of the submission. A gate with no answer does not hide its section.",
  "16. Never invent an id. The only ids in the reply are the fact ids of the list.",
  '17. One fact can give values for two or more questions, each by its position or by its label. Examples: "Number of years claim free on buildings and contents | 3 & 9+", or "X / Y" for two named covers. Then give one "mapped" disposition for each question, all with the same fact id. Each value is the part of the fact for that question, as the fact writes it, or with only these changes: a different case, a trailing % left out, or a currency sign and the thousands commas left out of a number. When the part fits no option of a choice question, give the part as the fact writes it, and code asks the person. Each conversion starts with Part «<the part>» of the fact, with the part copied exactly from the fact value, and then says why the part belongs to the question. Each disposition names a different part. Code checks that each part is in the fact value. Code compares each value with its part, and a value that is not its part does not pass.',
  '18. A fact sometimes answers a question only after a calculation, such as an age from a date of birth for a question of ages or age bands, or a number of years from a date or a year for a question of years. Do not calculate. For such a fact, give "needs clarification" with the destination of the question, and a conversion that names the calculation: "age at inception" for an age from a date of birth, or "years since" for a number of years from a date or a year. Code makes the calculation from the fact value as the fact writes it, and code and the person choose the answer. A question about a previous or former address, premises, or location takes an answer only from an explicit statement of the submission, or as a condition answer of rule 22. Do not give "years since" for it from a date or a year of this address or of the business.',
  '19. A question about the risk address or the premises address takes a fact of the premises or risk address before a fact of the client address or the correspondence address. Use the client address only when the submission gives no premises address. Sometimes the submission gives a client address and a premises address with the same text. When the client address comes before the premises address in the list of facts, and no question of the context takes the client address or the correspondence address, mark the client address as "replaced" by the premises address, with the reason that the two addresses are the same. When the two addresses differ, or the premises address comes first, map each fact as rules 1 and 19 say.',

  '20. A person\'s name followed by "t/a", "t/as", or "trading as" and a trade name shows a sole trader. A question of business status or legal status then takes the option for a sole trader, written exactly as the option is written. When no option is for a sole trader, rule 10 applies. A question that asks for the proposer\'s name and trading name in full takes both facts. Only when the context has no separate question for the trading name, map the proposer name fact and the trading name fact to that question, each with the value "<proposer name> t/as <trading name>", with each name exactly as its fact gives it. Give each the conversion "The proposer name and the trading name joined with t/as." Code checks the join, and refuses any other form.',
  '21. Sometimes the submission gives an amount and then "of which" a part of it, for example contents 40,000 of which electronic equipment 12,000. This rule applies when one fact holds both the amount and its "of which" part, and also when two facts hold them: a fact whose quote starts with "of which" right after the fact of the amount, such as "Contents (£) 40,000" and, on the next line, "Of which electronic equipment (£) 12,000". When the context has a separate question for the part, the question of the whole takes the amount less the part, and the question of the part takes the part. Give a conversion that says so, for example "40000 less the electronic equipment of 12000". Code checks the subtraction with the amounts of the facts. Code refuses the whole amount on the question of the whole. This subtraction is an exception to rule 18.',
  '22. A question can ask about a condition, such as whether the walls are built of brick, stone, or concrete. When a fact states the thing that a Yes or No question or a choice question asks about, so that one answer follows with no assumption, map that answer. Give a conversion that names the step, for example "100% brick, so the walls are built of brick". Examples: "Wall construction: 100% brick" answers Yes to a question whether the walls are built of brick, stone, or concrete. "Location: High Street" answers No to a question whether the premises are in a mill complex. "Activity: disco, 1 per week" answers a question of the risk type with the option for activities. A fact about an activity or entertainment also maps to the question of the risk type, beside the fact of the trade, when an option of that question is the same risk type with the activity, such as "With Activities". When the two facts give different options, map both. Code shows the conflict to the person, and rule 14 does not apply. When the submission shows that the business started at this address in the same year as the business itself, a question of the years at a previous address takes 0, or the option for 0, because the business traded at no previous address. "Occupancy: business hours" answers No to a question whether the premises are occupied overnight, because a submission states an overnight occupation, such as a hotel or staff who live in, as 24 hours. The rule does not apply when the fact only makes an answer likely. For example, "Heating: radiators" does not answer a question whether the premises have an open fire. "Year built: 2015" makes a good state of repair likely, but does not answer a question of the state of repair. A missing fact never gives an answer. This rule does not apply to a gate question. Rule 11 applies to a gate question. A condition answer can stand beside a direct answer of the same fact, such as the roof material and whether any part of the roof is flat. The conversion of a condition answer does not use the part marker of rule 17.',
  '23. Two or more facts can give the same answer to one question, for example a year built that the submission gives in two places, or a wall material and a tick for a standard construction. Then map each of them to that question, with the same value, each with its own conversion when its value differs from its fact. Do not leave a fact with no disposition because another fact already answers its question. Code accepts two facts on one question only when their values are equal. When the values differ, rule 14 applies.',
  "24. Reply with the JSON object only. Do not add text before or after it.",
].join("\n");

// The fixed part of the prompt: the system message.
export function mapSubmissionFixedPart(): string {
  return [TASK, "The JSON schema of the reply:", JSON.stringify(UNIT_SCHEMA), RULES].join("\n\n");
}

// The messages for one unit. context is the curated context of the unit that the act route read. facts are the facts of
// the extract-facts task with their ids. submission is the whole submission.
export function mapSubmissionMessages(context: MappingContext, facts: readonly Pick<Fact, "id" | "label" | "value" | "quote">[], submission: string): ChatMessage[] {
  return [
    { role: "system", content: mapSubmissionFixedPart() },
    { role: "user", content: `The facts:\n${factListText(facts)}\n\nThe submission:\n${submission}\n\nThe context:\n${contextText(context)}` },
  ];
}
