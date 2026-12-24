import { parseControlType } from "../question-set/control-types";
import { isPlaceholder, type OptionsBehaviour, type QuestionBehaviour } from "./set-behaviour";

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

// The words of a text, in lower case, with no white space or punctuation at the end.
const wordsOf = (text: string) => text.trim().replace(/\s+/gu, " ").replace(/[\s.,;:!]+$/u, "").toLowerCase();

// The stored form of a clear yes or a clear no, or null for any other text. A mark alone, such as "X" or "[x]", is not
// clear, as isTickMarks says (tick-column.ts).
export function tickAnswer(text: string): typeof TICKED | typeof NOT_TICKED | null {
  const word = wordsOf(text);
  if (YES.has(word)) return TICKED;
  return NO.has(word) ? NOT_TICKED : null;
}

// True when the options are Yes and No only, in any order and any case. A select prompt is not an option.
function isYesNoList(options: OptionsBehaviour): boolean {
  if (options.kind !== "list") return false;
  const values = options.values.filter((value) => !isPlaceholder(value)).map((value) => value.trim().toLowerCase());
  return values.length === 2 && values.includes("yes") && values.includes("no");
}

// True for a CheckBox with no options of its own. A Radio or a DropDown that became a CheckBox keeps its Yes and No options.
// Core does not read them, because it checks the options of a DropDown and a Radio only (QuoteApi/DAL/ValidationData.cs:347).
// So such a box is a plain one too. For a CheckBox with other options, Core stores the text that it gets. Then Assist does
// not change the answer.
export function isPlainTick(question: Pick<QuestionBehaviour, "controlType" | "options"> | undefined): boolean {
  return question !== undefined && parseControlType(question.controlType) === "CheckBox" && (question.options.kind === "none" || isYesNoList(question.options));
}

// A yes or no with more words, such as "Yes, except the roof" or "No known issues", and also "Y/N" and "N/A".
const MORE_WORDS = /^(?:yes|no|y|n)(?![\p{L}\p{N}]).*[^\s]/u;
const NOT_APPLICABLE = /^not applicable(?![\p{L}\p{N}])/u;
// "None" can say that the thing does not exist, or that the broker gives no answer.
const NONE = /^(?:none|nil)(?![\p{L}\p{N}])/u;

// True for a tick box or a Yes or No question, when the text of a fact does not clearly say the answer of the model. The
// person then accepts that answer or gives another one. A wrong no to a question about a risk gives a wrong price. False when
// the text has no such word. Then a condition can give the answer, such as "100% brick" for a question about brick walls (rule
// 22 of the prompt).
export function isUnsureYesNo(question: Pick<QuestionBehaviour, "controlType" | "options"> | undefined, text: string, value: string): boolean {
  if (question === undefined) return false;
  const isTick = isPlainTick(question);
  const type = parseControlType(question.controlType);
  const isChoice = type === "YesNo" || type === "YesNoDropDown" || ((type === "Radio" || type === "DropDown") && isYesNoList(question.options));
  if (!isTick && !isChoice) return false;
  const said = tickAnswer(text);
  if (said !== null) return said !== tickAnswer(value);
  const words = wordsOf(text);
  return MORE_WORDS.test(words) || NOT_APPLICABLE.test(words) || (isTick && NONE.test(words));
}
