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

// The first word of a text that starts with a yes or a no. "Not", as in "Not yet", is a no.
const FIRST_WORD = /^(?:yes|not|no|y|n)(?![\p{L}\p{N}])/u;
// "Y/N", "Yes or no", "N/A", "Not applicable", "TBC", and "Unknown" say no answer.
const NO_ANSWER = /^(?:(?:yes|no|y|n)\s*(?:\/|or(?![\p{L}\p{N}]))\s*(?:yes|no|y|n|a)|not applicable|not known|unknown|tbc|tba|to be confirmed)(?![\p{L}\p{N}])/u;
// "None" can say that the thing does not exist, or that the broker gives no answer.
const NONE = /^(?:none|nil)(?![\p{L}\p{N}])/u;

// The words that limit a yes or a no, as in "Yes, except the roof" (2026-12-24).
const LIMIT_WORDS = "except|but|apart from|other than|excluding|bar|unless|only|partly|in part|part|some|mostly|not all|although|though|however|subject to|pending|until|if|" +
  "save for|with the exception of|not the|without|partially|mainly|during|when|awaiting|to be fitted|being installed|on order|expired|not working";
const LIMIT = new RegExp(`(?<![\\p{L}\\p{N}])(?:${LIMIT_WORDS})(?![\\p{L}\\p{N}])`, "u");
// A limit directly after a text, in the same sentence.
const LIMIT_NEXT = new RegExp(`^[\\s,;:()\\u2010-\\u2015-]*(?:${LIMIT_WORDS})(?![\\p{L}\\p{N}])`, "u");

// True when a quote piece has the text as whole words, with a limit directly after it. The extraction can shorten "Yes, except
// the roof" to "Yes".
function isLimitedIn(piece: string, text: string): boolean {
  const [long, short] = [piece.replace(/\s+/gu, " ").toLowerCase(), wordsOf(text)];
  if (short === "") return false;
  for (let at = long.indexOf(short); at >= 0; at = long.indexOf(short, at + 1)) {
    if (!/[\p{L}\p{N}]$/u.test(long.slice(0, at)) && LIMIT_NEXT.test(long.slice(at + short.length)) && !/^[\p{L}\p{N}]/u.test(long.slice(at + short.length))) return true;
  }
  return false;
}

export type UnsureYesNo = "opposite" | "no-answer" | "limit";

// Why the text of a fact does not clearly say the model's answer to a tick box or a Yes or No question, or null. The person
// then accepts that answer or gives another one, because a wrong answer about a risk gives a wrong price.
// - opposite: the text says the opposite.
// - no-answer: the text says no answer.
// - limit: the text gives the same answer with a limit, or the quote has a limit directly after it.
// More words with the same answer and no limit are clear, such as "Yes, one". A text with no yes or no is clear too, because a
// condition can give the answer, such as "100% brick" for a question about brick walls (rule 22 of the prompt).
export function unsureYesNo(question: Pick<QuestionBehaviour, "controlType" | "options"> | undefined, text: string, quote: readonly string[], value: string): UnsureYesNo | null {
  if (question === undefined) return null;
  const isTick = isPlainTick(question);
  const type = parseControlType(question.controlType);
  const isChoice = type === "YesNo" || type === "YesNoDropDown" || ((type === "Radio" || type === "DropDown") && isYesNoList(question.options));
  if (!isTick && !isChoice) return null;
  const words = wordsOf(text);
  if (NO_ANSWER.test(words) || (isTick && NONE.test(words))) return "no-answer";
  const first = FIRST_WORD.exec(words)?.[0] ?? "";
  const said = tickAnswer(text) ?? tickAnswer(first === "not" ? "no" : first);
  if (said === null) return null;
  if (said !== tickAnswer(value)) return "opposite";
  return LIMIT.test(words) || quote.some((piece) => isLimitedIn(piece, text)) ? "limit" : null;
}
