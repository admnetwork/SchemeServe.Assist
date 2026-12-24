import { parseControlType } from "../question-set/control-types";
import type { QuestionBehaviour } from "./set-behaviour";

// The one stored form of a tick box. Core sets a ticked default as "checked" (QuoteApi/DAL/ValidationData.cs:263 and
// :275), and the Acturis mapper sends "checked" (ActurisApi/BLL/ActurisRequestInputMapper.cs:760). A trigger compares
// the text of the answer (QuoteApi/BLL/RuleEvaluationService.cs:418-482), so "Yes" does not match a rule on "checked".
// Core does not check the text of a CheckBox (ValidationData.cs:320-359), so it stores "Yes" with no error.

export const TICKED = "checked";

// An unticked box is an empty value (dev, request 10b of 2026-11-27). Assist sends it and does not leave it out: for an
// answer that is not sent, Core takes the answer of the record and then the default (QuoteApi/BLL/
// CaseRecordCreationService.cs:505-516), and that answer can be a tick.
export const NOT_TICKED = "";

const YES: ReadonlySet<string> = new Set(["yes", "y", "true", "ticked", "checked"]);
const NO: ReadonlySet<string> = new Set(["no", "n", "false", "unticked", "not ticked", "unchecked", "not checked"]);

// The stored form of a clear yes or a clear no, or null for any other text. A mark alone, such as "X" or "[x]", is not
// clear, as isTickMarks says (tick-column.ts).
export function tickAnswer(text: string): typeof TICKED | typeof NOT_TICKED | null {
  const word = text.trim().replace(/\s+/gu, " ").toLowerCase();
  if (YES.has(word)) return TICKED;
  return NO.has(word) ? NOT_TICKED : null;
}

// True for a CheckBox with no options of its own. Core has no rule for a CheckBox with options: it stores the text that
// it gets. So Assist does not change the answer of such a question.
export function isPlainTick(question: Pick<QuestionBehaviour, "controlType" | "options"> | undefined): boolean {
  return question !== undefined && parseControlType(question.controlType) === "CheckBox" && question.options.kind === "none";
}
