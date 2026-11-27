import { parseControlType, type ControlType } from "../question-set/control-types";
import { upper } from "./rule-match";
import type { RuleBehaviour, SetBehaviour, TriggerBehaviour } from "./set-behaviour";

// Never-show questions and pages (Nic, 2026-11-27, slice 5 Task 9b). Code leaves out of the curated context each
// question, column, and page whose Show triggers can never hold. It leaves out only what it can prove from Core. A rule
// that code cannot evaluate keeps its target in the context.
//
// Source: ../SchemeServe.Core. RES is SchemeServe.QuoteApi/BLL/RuleEvaluationService.cs. IVS is
// SchemeServe.QuoteApi/BLL/InternalValidationServiceDataProcessor.cs.
// - A trigger holds only when each of its rules holds: the first rule that does not match stops the loop (IVS:345-365).
//   A Show trigger that does not hold gives "not visible" (IVS:367-376).
// - The Show triggers of one question join with OR, and a Hide trigger joins with AND (IVS:215-225, IVS:245-255). So a
//   question with only Show triggers, none of which can hold, never shows. A Hide trigger shows its target when its
//   rules do not hold, so a target with a Hide trigger stays in the context.
// - Each page trigger sets the visibility of its page (IVS:318-323). A page with only Show triggers, none of which can
//   hold, never shows.
// - A column is not visible when its multi-row question is not visible (IVS:337-343).
// - A String EQUAL rule compares the answer with the test value with no regard to case (RES:420-426). The answer is
//   "" when the request has none (RES:141-143).

export type NeverShown = { pages: string[]; questions: string[] };

// The control types whose valid answer is a date.
const DATE_TYPES: readonly ControlType[] = ["DatePicker", "InceptionDate", "ExpiryDate", "Client.DOB"];

// The date words that Core accepts in place of a date (RES:20).
const DATE_TOKENS: ReadonlySet<string> = new Set(["[NOW]", "TODAY"]);

// The NEVERSHOW convention (Nic, 2026-11-27). Underwriters hide a question or a page for good with a Show trigger such
// as Start_Date EQUAL "NEVERSHOW". Code keeps this rule as a named underwriter convention, backed by Core's date check:
// - Core's trigger compares the raw answer text (RES:141-143, RES:424). A request can send any text to a date question,
//   so the trigger itself does not prove that the text never comes.
// - Core's check refuses text that is not a date in a date question, with "Please enter a valid date value"
//   (QuoteApi/DAL/ValidationData.cs:531-537). So a request that passes the check never holds that text.
// The assumption: the context serves a quote that must pass Core's check. With that assumption the rule never holds.
//
// True when the rule is of that form: a String EQUAL rule on a date question, with a test value that a valid date
// answer can never equal. Such an answer is "" or a date, and each written date holds a digit. So a test value that is
// not empty, holds no digit, and is not a date word never matches. Any other rule may hold.
function neverHolds(rule: RuleBehaviour, dateQuestions: ReadonlySet<string>): boolean {
  if (rule.testValueType !== "String" || rule.testType !== "EQUAL" || rule.testQuestionName === null) return false;
  if (!dateQuestions.has(upper(rule.testQuestionName))) return false;
  const value = (rule.testValue ?? "").trim();
  return value !== "" && !/\d/.test(value) && !DATE_TOKENS.has(upper(value));
}

// True when the target never shows: it has at least one trigger, each trigger is Show, and each has a rule that never
// holds.
function neverShows(triggers: readonly TriggerBehaviour[], dateQuestions: ReadonlySet<string>): boolean {
  return triggers.length > 0 && triggers.every((trigger) => trigger.action === "Show" && trigger.rules.some((rule) => neverHolds(rule, dateQuestions)));
}

// The pages and the questions of the set behaviour that never show, in set order. A column of a multi-row question
// that never shows is named too. The questions of a page that never shows are not named: the page goes out whole.
export function neverShown(behaviour: SetBehaviour): NeverShown {
  const dateQuestions = new Set<string>();
  for (const page of behaviour.pages) {
    for (const question of page.questions) {
      const type = parseControlType(question.controlType);
      if (type !== null && DATE_TYPES.includes(type)) dateQuestions.add(upper(question.name));
    }
  }
  const pages = behaviour.pages.filter((page) => neverShows(page.triggers, dateQuestions)).map((page) => page.pageId);
  const questions: string[] = [];
  const hiddenParents = new Set<string>();
  for (const page of behaviour.pages) {
    if (pages.includes(page.pageId)) continue;
    for (const question of page.questions) {
      const parentHidden = question.parent !== null && hiddenParents.has(upper(question.parent));
      if (parentHidden || neverShows(question.triggers, dateQuestions)) {
        questions.push(question.name);
        if (question.parent === null) hiddenParents.add(upper(question.name));
      }
    }
  }
  return { pages, questions };
}

// The set behaviour with the never-show pages and questions left out, and the names of what code left out.
export function withoutNeverShown(behaviour: SetBehaviour): { behaviour: SetBehaviour; neverShown: NeverShown } {
  const left = neverShown(behaviour);
  if (left.pages.length === 0 && left.questions.length === 0) return { behaviour, neverShown: left };
  const names = new Set(left.questions.map(upper));
  const pages = behaviour.pages
    .filter((page) => !left.pages.includes(page.pageId))
    .map((page) => {
      const questions = page.questions.filter((question) => !names.has(upper(question.name)));
      return questions.length === page.questions.length ? page : { ...page, questions };
    });
  return { behaviour: { pages }, neverShown: left };
}
