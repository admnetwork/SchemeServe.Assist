// The Clef decision of one option: the choose-option task of the act route, and the Clef part of E3 (eval/prompt.ts).
// Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, A4: Clef proposes the option for a value that fits no
// option, and the Yes or No of an implicit gate. Code checks that the option is in the list. The person always decides.
//
// Rules (docs/specs/doing/model-analysis.md, "Rules for Clef calls"):
// - Clef gets one fact value and one option list, or one gate with its evidence. The state holds the question text of
//   the set, and the value or the evidence. It holds no other fact, no answer, and no id.
// - An option of a question can hold any text, so each option gets a fixed answer id, "option_<n>", that passes
//   Clef's id pattern. optionOfAnswerId maps an id back to the list's own option.
// - Clef takes 2 to 255 answers. A longer list cannot go in one call, so the person picks with no proposal.
// - Clef has no output cap and no reasoning setting.

import { CLEF, type ClefModel, type DecisionRequest } from "../decision";

export const CHOOSE_OPTION_MIN_OPTIONS = 2;
export const CHOOSE_OPTION_MAX_OPTIONS = 255;

// question is the question text of the set, or null when the set has none.
export type ChooseOptionInput =
  | { kind: "misfit"; question: string | null; value: string; options: string[] }
  | { kind: "gate"; question: string | null; evidence: string; options: string[] };

export const MISFIT_INSTRUCTIONS =
  "The state gives one value from a broker submission for an insurance quote, and the question that the value answers. " +
  "The value fits no option of the question exactly. Which option of the question fits the value best?";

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
    ? { model, state: { question: input.question, value: input.value }, instructions: MISFIT_INSTRUCTIONS, answers }
    : { model, state: { question: input.question, evidence: input.evidence }, instructions: GATE_INSTRUCTIONS, answers };
}
