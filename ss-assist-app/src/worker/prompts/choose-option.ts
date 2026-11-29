// The Clef decision of one option: the choose-option task of the act route, and the Clef part of E3 (eval/prompt.ts).
// Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, A4: Clef proposes the option for a value that fits no
// option, and the Yes or No of an implicit gate. Code checks that the option is in the list. The person always decides.
//
// Rules (docs/specs/doing/model-analysis.md, "Rules for Clef calls", rule 7):
// - Clef gets one value with its quote, or one gate with its evidence, the option list of its question, and the
//   question text. The state of a misfit holds the fact value and the quote of its fact as evidence (Nic, 2026-11-27,
//   T9e), and the state of a gate holds the evidence. Code takes each quote from a fact that the submission proves,
//   never from model text. The state never holds other case data or client data, no other fact, no answer, and no id.
// - An option of a question can hold any text, so each option gets a fixed answer id, "option_<n>", that passes
//   Clef's id pattern. optionOfAnswerId maps an id back to the list's own option.
// - Clef takes 2 to 255 answers. A longer list cannot go in one call, so the person picks with no proposal.
// - Clef has no output cap and no reasoning setting.

import { foldWhiteSpace } from "../../domain/ingest/facts";
import { MAX_LISTED_OPTIONS } from "../../domain/ingest/long-lists";
import { CLEF, type ClefModel, type DecisionRequest } from "../decision";

export const CHOOSE_OPTION_MIN_OPTIONS = 2;
// The domain holds the limit, because the curated context and the decisions also use it (long-lists.ts).
export const CHOOSE_OPTION_MAX_OPTIONS = MAX_LISTED_OPTIONS;
// The character limit of the value, the evidence, and the question: the message limit of the act route.
// The evidence of a misfit is the quote of its fact.
export const CHOOSE_OPTION_MAX_TEXT = 20_000;
const MAX_OPTION_CHARS = 1000;

// question is the question text of the set, or null when the set has none.
export type ChooseOptionInput =
  | { kind: "misfit"; question: string | null; value: string; evidence: string; options: string[] }
  | { kind: "gate"; question: string | null; evidence: string; options: string[] };

export const MISFIT_INSTRUCTIONS =
  "The state gives one value from a broker submission for an insurance quote, the part of the submission that the value comes from as evidence, and the question that the value answers. " +
  "The evidence can give values for more than one question. The value is the one for this question. " +
  "The value fits no option of the question exactly. " +
  'A person\'s name followed by "t/a", "t/as", or "trading as" and a trade name shows a sole trader. For a question of business status or legal status, the option for a sole trader then fits. ' +
  "Which option of the question fits the value best?";

export const GATE_INSTRUCTIONS =
  "The state gives a part of a broker submission for an insurance quote, and one question of the quote that the submission does not answer directly. " +
  "The part of the submission gives detail that the question controls. Which answer to the question does the part of the submission support?";

// The answer id of the option at index, from 0.
export function optionAnswerId(index: number): string {
  return `option_${index + 1}`;
}

const ANSWER_ID = /^option_([1-9]\d{0,2})$/;

// The list's own option of an answer id, or undefined for any other text.
export function optionOfAnswerId(options: readonly string[], id: string): string | undefined {
  const match = ANSWER_ID.exec(id);
  if (match === null) return undefined;
  return options[Number(match[1]) - 1];
}

// The Clef decision for one misfit or one gate.
export function chooseOptionDecision(input: ChooseOptionInput, model: ClefModel = CLEF): DecisionRequest {
  const answers = Object.fromEntries(input.options.map((option, index) => [optionAnswerId(index), `The option ${JSON.stringify(option)}.`]));
  return input.kind === "misfit"
    ? { model, state: { question: input.question, value: input.value, evidence: input.evidence }, instructions: MISFIT_INSTRUCTIONS, answers }
    : { model, state: { question: input.question, evidence: input.evidence }, instructions: GATE_INSTRUCTIONS, answers };
}

// Read the input of one decision from a body: kind, question, value and evidence for a misfit or evidence for a gate,
// and options, beside the extra keys of the caller, such as task. Return the input, or a fixed text that says why the
// body is not valid. The text never holds a value from the body.
export function readChooseOptionInput(body: Record<string, unknown>, extraKeys: readonly string[]): ChooseOptionInput | string {
  const kind = body.kind;
  if (kind !== "misfit" && kind !== "gate") return "kind must be misfit or gate.";
  const fields = kind === "misfit" ? ["value", "evidence"] : ["evidence"];
  const keys = [...extraKeys, "kind", "question", ...fields, "options"];
  const own = Object.keys(body);
  if (own.length !== keys.length || !keys.every((key) => Object.hasOwn(body, key)))
    return `The body of a ${kind} holds exactly ${keys.join(", ")}.`;
  const { question, options } = body;
  for (const field of fields) {
    const text = body[field];
    if (typeof text !== "string" || !text.trim()) return `${field} must be text that is not empty.`;
    if (text.length > CHOOSE_OPTION_MAX_TEXT) return `${field} can hold no more than ${CHOOSE_OPTION_MAX_TEXT} characters.`;
  }
  if (question !== null && (typeof question !== "string" || question.length > CHOOSE_OPTION_MAX_TEXT))
    return `question must be null or text of no more than ${CHOOSE_OPTION_MAX_TEXT} characters.`;
  if (!Array.isArray(options) || options.length < CHOOSE_OPTION_MIN_OPTIONS || options.length > CHOOSE_OPTION_MAX_OPTIONS)
    return `options must be a list of ${CHOOSE_OPTION_MIN_OPTIONS} to ${CHOOSE_OPTION_MAX_OPTIONS} options.`;
  const seen = new Set<string>();
  for (const option of options) {
    if (typeof option !== "string" || !option.trim() || option.length > MAX_OPTION_CHARS)
      return `Each option must be text that is not empty, of no more than ${MAX_OPTION_CHARS} characters.`;
    // Code compares an option with no regard to case or to runs of white space (resolve.ts), so two such options are one.
    const folded = foldWhiteSpace(option).toUpperCase();
    if (seen.has(folded)) return "options must not repeat an option.";
    seen.add(folded);
  }
  const list = [...(options as string[])];
  const evidence = body.evidence as string;
  return kind === "misfit" ? { kind, question, value: body.value as string, evidence, options: list } : { kind, question, evidence, options: list };
}
