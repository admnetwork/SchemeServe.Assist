import { isNumberControl } from "../../ingest/check-mapping";
import { parseControlType } from "../../question-set/control-types";
import type { QuestionSet } from "../../question-set/types";
import { controlsOf, findControl, type Control } from "../spec-conditions";
import { ASKS_A_FACT, COVER_WORDS, NOT_A_CHOICE, asksForCover, isYesNo } from "../spec-cover-words";
import { subjectOf } from "../spec-place-words";
import { plainWords } from "../spec-texts";
import { shownWhen } from "./shown-when";
import type { CheckedResult, RuleTest } from "./result";

// A decline that can be about one cover, and not about the case (slice 18).
//
// SchemeServe has no action of a rule that stops one cover. A decline and a referral are about the case (docs/rule-engine.md), and a trigger
// of the question set only shows or hides a question (../SchemeServe.Core/SchemeServe.QuestionSetsApi/Models/QuestionSets/DisplayTrigger.cs).
//
// Code does not read the words of the text. It reads the conditions: when each entry of a decline tests that the client wants a cover, a
// client without that cover can still get a quote. So the text can mean the cover or the case, and the review asks, in each wording. The
// result stays a decline until the person answers, also in the compare. A decline with no such test stays a decline with no question.
//
// A condition says that the client wants a cover when:
// - its question asks for a cover (spec-cover-words.ts, the same check as for the place of a cover), and the answer is not "No" or "None"
// - its question has only yes and no, and a limit or a sum insured with the same name shows only for "Yes"
// - its question is a list of limits, and the answer is an amount
// - its question shows only when one of these is true.
//
// Limits: a cover with a name that does not say so, such as "Legal expenses", and with no limit of its own and no cover beside it, is not
// found. A typed sum insured counts only when it shows for the answer of a cover. The covers of the rating are better, but the call that reads
// them comes after the rules.

const LIMIT_WORDS = /\b(?:limits?|sums? (?:to be )?insured|indemnity|amount (?:insured|of cover|to insure)|cover amount)\b/;
const NO_COVER = /^(?:no|none|nil|not? .*|n a|0|)$/;
// "Do you require legal expenses?" and "Would you like cyber?" ask the same as "Do you want ...?". "Do you need to hold a licence?" is about a fact.
const WANTS = /\bwants?\b|^(?:do|does|would)\b.*?\b(?:require|need|like)\b(?! to\b)/;
const LIMIT_ONLY = new Set(["sum", "limit", "indemnity", "amount", "total"]);

const isAmount = (answer: string) => /[1-9]/.test(answer);
const textOf = ({ field }: Control) => (field.text ?? "").replace(/<[^>]*>/g, " ");
const LISTS = ["DropDown", "Radio"];

// Says if a condition is true only for a client who wants a cover.
export function wantedCoverFinder(set: QuestionSet): (test: RuleTest) => boolean {
  const controls = controlsOf(set);
  const shown = shownWhen(set).filter(({ action }) => action === "show");
  const optionsOf = ({ field }: Control) => (field.options ?? []).flatMap(({ value }) => (value === null || value.trim() === "" ? [] : [value]));
  const isLimit = (control: Control) => LIMIT_WORDS.test(plainWords(textOf(control))) && !/\bclaims?\b/.test(plainWords(textOf(control)));
  const isLimitList = (control: Control) => isLimit(control) && LISTS.includes(parseControlType(control.field.controlType) ?? "") && optionsOf(control).some(isAmount);
  const isYes = (answer: string) => ["yes", "checked", "ticked"].includes(plainWords(answer));

  // A limit or a sum insured that has the name of the question, and that shows only for its "Yes".
  const hasOwnLimit = (control: Control) => {
    const own = subjectOf(textOf(control));
    return own.size > 0 && controls.some((other) => {
      const name = [...subjectOf(textOf(other))].filter((word) => !LIMIT_ONLY.has(word));
      return isLimit(other) && (isNumberControl(other.field.controlType) || isLimitList(other)) && name.length > 0 && name.every((word) => own.has(word)) && shown.some((trigger) => trigger.name === other.name && trigger.anyOf.every((list) => list.some(({ question, test, answer }) => test === "is" && isYes(answer) && findControl(controls, question) === control)));
    });
  };
  const asksFor = (control: Control) => {
    const text = plainWords(textOf(control));
    if (NOT_A_CHOICE.test(text)) return false;
    const beside = controls.filter((other) => other !== control && other.page === control.page && other.table === control.table).map(textOf);
    // "Is a licence required?" beside a cover is about a fact.
    return asksForCover([text], ASKS_A_FACT.test(text) && !WANTS.test(text) ? [] : beside) || (WANTS.test(text) && [text, ...beside.map(plainWords)].some((other) => COVER_WORDS.test(other) && !NOT_A_CHOICE.test(other))) || (isYesNo(control.field) && !ASKS_A_FACT.test(text) && hasOwnLimit(control));
  };
  const known = new Map<Control, boolean>();
  const isCover = (control: Control) => {
    const found = known.get(control) ?? ((isYesNo(control.field) || LISTS.includes(parseControlType(control.field.controlType) ?? "")) && (isLimitList(control) || asksFor(control)));
    known.set(control, found);
    return found;
  };

  function isWanted(control: Control | undefined, test: string, answer: string, seen: readonly Control[]): boolean {
    if (control === undefined || seen.includes(control)) return false;
    if (isCover(control)) {
      const isNone = (option: string) => NO_COVER.test(plainWords(option)) || (isLimitList(control) && !isAmount(option));
      const others = isYesNo(control.field) ? ["Yes", "No"] : optionsOf(control);
      if (test === "is") return !isNone(answer);
      return test === "is-not" && isNone(answer) && others.every((option) => option === answer || !isNone(option));
    }
    const triggers = shown.filter(({ name }) => [control.name, control.table?.formName, control.page.questionPageId].includes(name));
    return triggers.some(({ anyOf }) => anyOf.every((list) => list.some((one) => isWanted(findControl(controls, one.question), one.test, one.answer, [...seen, control]))));
  }

  const TESTS: Readonly<Partial<Record<RuleTest["operator"], string>>> = { Equal_To: "is", Not_Equal_To: "is-not" };
  // An "is-not" is also true for an empty answer. A client with no answer wants no cover, and SchemeServe asks for the answer.
  return ({ question, column, operator, testValue }) => isWanted(findControl(controls, column === null ? question : `${question}_${column}`), TESTS[operator] ?? operator, testValue, []);
}

export function withOneCover(result: CheckedResult, isWanted: (test: RuleTest) => boolean): CheckedResult {
  return result.kind === "decline" && result.rules.length > 0 && result.rules.every((tests) => tests.some(isWanted)) ? { ...result, isOneCover: true } : result;
}
