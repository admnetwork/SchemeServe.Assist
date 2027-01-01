import { isNumberControl } from "../../ingest/check-mapping";
import { isMultiRow, parseControlType } from "../../question-set/control-types";
import type { ParseIssue } from "../../question-set/parse";
import type { DisplayTriggerAction, QuestionSet, Rule } from "../../question-set/types";
import type { RuleOperator } from "../../rules/types";
import type { MeasuredAt } from "../../rules/date-limit";
import { isDateType } from "../spec-answer-types";
import { countWords, hasAllOf } from "../spec-texts";
import { CONDITION_REASON, controlsOf, findControl, isListType, isTickWord, listAnswers, plainNumbers, type Control } from "../spec-conditions";

// The result of the model for one unit of a specification (slice 18 Task 5), and the faults that code refuses. record.ts makes the
// rule records from a checked result. docs/rule-engine.md has the facts about the rule engine that the checks use.
//
// The model names questions and answers only. Each id, each type number, and the insurer come from code.

export const RESULT_KINDS = ["refer", "decline", "warning", "endorsement", "endorsement-trigger", "none"] as const;
export type ResultKind = (typeof RESULT_KINDS)[number];

// What a condition reads: the answer of a question, the number of rows of a table, the total of a column, or the time from a date answer.
// - age: the age in full years, as on a birthday. So "over 70" is 71 or more.
// - years-since, months-since, days-since: the exact time from the date. So "more than 5 years" starts one day after 5 years.
export const DATE_MEASURES = ["age", "years-since", "months-since", "days-since"] as const;
const ANSWER_MEASURES = ["answer", "row-count", "total"] as const;
export const MEASURES = [...ANSWER_MEASURES, ...DATE_MEASURES] as const;
type Measure = (typeof MEASURES)[number];
export const isDateMeasure = (measure: Measure | "premium"): boolean => (DATE_MEASURES as readonly string[]).includes(measure);
// The date up to which a period counts. not-said: the text does not say it, so the person chooses (review.ts).
export const MEASURED_AT = ["start", "today", "not-said"] as const satisfies readonly (MeasuredAt | "not-said")[];
// Why the conditions do not test a part of the text. The review makes one question for the items of a kind (untested-question.ts).
// - exception: an agreement or an arrangement that no question gives. missing-fact: another fact that the rule needs.
// - acceptance: the underwriter accepts a declared answer, with no other term. underwriter-decision: another decision of the underwriter.
// - other-option: another option of the same question could mean the same as the one that the rule tests.
// - all-rows: the text can be about all rows together, and the conditions match one row, so the rule also applies to one such row.
// - process: a step of the policy, such as a renewal. doubt: the text is possibly not a rule, or its action is not clear.
// - remark: a note that changes nothing about the rule. It makes no question.
export const UNTESTED_KINDS = ["exception", "missing-fact", "acceptance", "underwriter-decision", "process", "doubt", "other-option", "all-rows", "remark"] as const;
export type UntestedKind = (typeof UNTESTED_KINDS)[number];
export const RESULT_TESTS = ["is", "is-not", "more-than", "at-least", "less-than", "at-most"] as const;
export type ResultTest = (typeof RESULT_TESTS)[number];

// question is a form name, or "<table>_<column>". More than one answer means "one of these" for "is", and "none of these" for "is-not".
// measuredAt is there for a measure of a date only.
export type RuleResultCondition = { question: string; measure: Measure; test: ResultTest; answers: string[]; measuredAt?: (typeof MEASURED_AT)[number] };

// - anyOf: each entry is a list of conditions that must all be true. One true entry is sufficient, so each one becomes a rule.
// - reason: the reason of a referral or a decline, or the text of a warning.
// - authorityLevel: null when the specification gives none.
// - endorsement: the identifier in the specification. Null for a trigger whose text names no endorsement.
// - untestedKinds: what the parts of untested are (UNTESTED_KINDS). Empty when untested is null, or when the model gave no kind.
// - untested: what the conditions do not test, in words, such as an agreement or a question that the build does not have. A person
//   decides about it.
export type RuleResult = {
  unitId: string;
  kind: ResultKind;
  anyOf: RuleResultCondition[][];
  reason: string | null;
  authorityLevel: number | null;
  endorsement: string | null;
  untested: string | null;
  untestedKinds: UntestedKind[];
};

const RESULT_KEYS = ["unitId", "kind", "anyOf", "reason", "authorityLevel", "endorsement", "untested", "untestedKinds"];
const CONDITION_KEYS = ["question", "measure", "test", "answers"];
// The form of a reply for a number. The other code has the number as the one text of answers.
const NUMBER_KEYS = ["question", "measure", "test", "number"];

export function ruleResultSchema(): Record<string, unknown> {
  const object = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
  const textOrNull = (description: string) => ({ type: ["string", "null"], description });
  // Two forms, so that the schema itself needs a number for a limit. With only a list of texts, the model gave an empty list for each number
  // of some replies (E4, 2026-12-31): it writes a number with no quote marks, and the schema then permits only the end of the list.
  const subject = {
    question: { type: "string", minLength: 1, description: "The form name of a question or a table, or <table>_<column> for a column." },
    measure: { type: "string", enum: [...ANSWER_MEASURES], description: "answer: the answer. row-count: the number of rows of a table. total: the total of a number column over all rows." },
  };
  const dateSubject = {
    question: { type: "string", minLength: 1, description: "The form name of a date question, or <table>_<column> for a date column." },
    measure: { type: "string", enum: [...DATE_MEASURES], description: "age: the age in full years. years-since, months-since, days-since: the time from the date." },
  };
  const condition = {
    anyOf: [
      object({ ...subject, test: { type: "string", enum: [...RESULT_TESTS] }, number: { type: "number", description: "The number of the limit, the count, or the total, as a plain number." } }),
      object({ ...subject, test: { type: "string", enum: ["is", "is-not"] }, answers: { type: "array", items: { type: "string", minLength: 1 }, description: "For is: one of these answers. For is-not: none of these answers." } }),
      object({
        ...dateSubject,
        test: { type: "string", enum: [...RESULT_TESTS] },
        number: { type: "integer", description: "The number of years, months, or days of the measure." },
        measuredAt: { type: "string", enum: [...MEASURED_AT], description: "start: at the start of the policy. today: on the day of the quote. not-said: the text does not say it." },
      }),
    ],
  };
  return object({
    unitId: { type: "string", minLength: 1 },
    kind: { type: "string", enum: [...RESULT_KINDS] },
    anyOf: { type: "array", items: { type: "array", items: condition }, description: "One true entry is sufficient. All conditions of an entry must be true." },
    reason: textOrNull("The reason of a referral or a decline, or the text of a warning."),
    authorityLevel: { type: ["integer", "null"], description: "The authority level of a referral, from 1 to 10. Null when the specification gives none." },
    endorsement: textOrNull("The identifier of the endorsement in the specification. Null when the text names no endorsement."),
    untested: textOrNull("What the conditions do not test, such as an agreement or a question that does not exist. Null when they test all of it."),
    untestedKinds: { type: "array", items: { type: "string", enum: [...UNTESTED_KINDS] }, description: "The kind of each part of untested, one time each. Empty when untested is null." },
  });
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const hasOnly = (value: unknown, keys: readonly string[]): value is Record<string, unknown> => isObject(value) && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const isOneOf = (list: readonly string[], value: unknown) => typeof value === "string" && list.includes(value);

// The date of the measure goes with a measure of a date only.
const keysOf = (value: unknown, keys: readonly string[]) => (isObject(value) && isOneOf(DATE_MEASURES, value.measure) ? [...keys, "measuredAt"] : keys);

// The condition with its number as a text, or the value itself. A date measure with no date is one whose text does not say it.
function withAnswers(given: unknown): unknown {
  const value = isObject(given) && isOneOf(DATE_MEASURES, given.measure) && !Object.hasOwn(given, "measuredAt") ? { ...given, measuredAt: "not-said" } : given;
  if (!hasOnly(value, keysOf(value, NUMBER_KEYS)) || typeof value.number !== "number" || !Number.isFinite(value.number)) return value;
  const { number, ...condition } = value;
  return { ...condition, answers: [String(number)] };
}

// Read one result strictly. Only its form can fail here. A wrong name or answer is a fault of checkResult.
export function readRuleResult(given: unknown, path: string): { ok: true; result: RuleResult } | { ok: false; issues: ParseIssue[] } {
  // A saved reply can be from before untestedKinds, or from before a change of the kinds. Its text then has no kind, and the person gets a
  // question of its own.
  const isKnown = (kinds: unknown) => kinds !== undefined && !(Array.isArray(kinds) && kinds.some((kind) => !isOneOf(UNTESTED_KINDS, kind)));
  const value = isObject(given) && !isKnown(given.untestedKinds) ? { ...given, untestedKinds: [] } : given;
  if (!hasOnly(value, RESULT_KEYS)) return { ok: false, issues: [{ path, message: `expected an object with only ${RESULT_KEYS.join(", ")}` }] };
  const issues: ParseIssue[] = [];
  const need = (isRight: boolean, at: string, message: string) => void (isRight || issues.push({ path: `${path}.${at}`, message }));
  need(typeof value.unitId === "string", "unitId", "expected a text");
  need(isOneOf(RESULT_KINDS, value.kind), "kind", `expected one of: ${RESULT_KINDS.join(", ")}`);
  for (const key of ["reason", "endorsement", "untested"]) need(value[key] === null || typeof value[key] === "string", key, "expected a text or null");
  need(value.authorityLevel === null || Number.isInteger(value.authorityLevel), "authorityLevel", "expected a whole number or null");
  need(Array.isArray(value.untestedKinds), "untestedKinds", `expected a list of: ${UNTESTED_KINDS.join(", ")}`);
  need(Array.isArray(value.anyOf), "anyOf", "expected a list");
  const anyOf = (Array.isArray(value.anyOf) ? (value.anyOf as unknown[]) : []).map((entry) => (Array.isArray(entry) ? entry.map(withAnswers) : entry));
  for (const [index, entry] of anyOf.entries()) {
    need(Array.isArray(entry), `anyOf[${index}]`, "expected a list of conditions");
    for (const [place, condition] of (Array.isArray(entry) ? entry : []).entries()) {
      const at = `anyOf[${index}][${place}]`;
      const keys = keysOf(condition, CONDITION_KEYS);
      if (!hasOnly(condition, keys)) {
        need(false, at, `expected an object with only ${keys.join(", ")}`);
        continue;
      }
      need(typeof condition.question === "string", `${at}.question`, "expected a form name");
      need(isOneOf(MEASURES, condition.measure), `${at}.measure`, `expected one of: ${MEASURES.join(", ")}`);
      need(isOneOf(RESULT_TESTS, condition.test), `${at}.test`, `expected one of: ${RESULT_TESTS.join(", ")}`);
      if (keys.includes("measuredAt")) need(isOneOf(MEASURED_AT, condition.measuredAt), `${at}.measuredAt`, `expected one of: ${MEASURED_AT.join(", ")}`);
      need(Array.isArray(condition.answers) && condition.answers.every((answer) => typeof answer === "string"), `${at}.answers`, "expected a list of texts");
    }
  }
  // Each field has its type now.
  return issues.length > 0 ? { ok: false, issues } : { ok: true, result: { ...value, anyOf } as RuleResult };
}

// The limit of the reason without the reference that record.ts adds, so that nothing cuts off the reference. The number is our choice,
// because no source gives the width of the column. The longest reason that we saw has 218 characters.
export const MAX_REASON_CHARS = 200;

// The effect of a rule on a column, for a text that can be about all rows together. The person reads it.
export const ALL_ROWS_TEXT = "The rule applies when one row of the table matches, also when the other rows do not match. The text can be about all rows together.";

// The words of each fault. The model gets them for its one correction, and a person reads them in the review.
export const RULE_FAULT = {
  question: CONDITION_REASON.missing,
  option: CONDITION_REASON.option,
  tick: (name: string) => `${name} is a tick box. Its only answer is "ticked", with the test "is" or "is-not".`,
  type: (name: string, type: string) => `Assist builds no rule on an answer of ${name}, because its type is ${type}.`,
  notNumber: (name: string, options: readonly string[]) => `${name} does not hold a number, so a rule cannot compare it with a limit.${options.length === 0 ? "" : ` Its answers are: ${options.join(", ")}.`}`,
  number: (name: string, test: ResultTest, count = 0) => (count > 1 ? `The condition on ${name} has the test "${test}" and ${count} numbers. It needs one number.` : `The condition on ${name} has the test "${test}" and no plain number.`),
  unit: (name: string, type: string) => `The value for ${name} has the wrong sign, because its type is ${type}.`,
  noAnswer: (name: string) => `The condition on ${name} has an empty value.`,
  rowCount: (name: string) => `${name} has no rows to count. Only a table has rows.`,
  total: (name: string) => `${name} is not a column of a table that holds a number, so it has no total.`,
  date: (name: string) => `${name} holds a date, and SchemeServe can work out an age or a period from it. Use the measure "age", "years-since", "months-since", or "days-since", with a number and "measuredAt".`,
  notDate: (name: string) => `${name} does not hold a date, so it gives no age and no period.`,
  wholePeriod: (name: string) => `The age or the period of ${name} must be a whole number, and not less than 0. Use a smaller unit, such as "months-since".`,
  sameDate: (name: string) => `${name} is the start of the policy, so the time from it to the start is always 0. Use "measuredAt" "today".`,
  noKey: (table: string) => `The table ${table} has no key column, so SchemeServe can match two conditions with different rows. A test with "is-not", "less-than", or "at-most" counts as two, because code also tests that the answer is not empty. On a date, "at-least", "more-than", and "is" count as two.`,
  twoTables: "The conditions read the rows of two tables, or the rows and a total. SchemeServe can then match the wrong row.",
  hiddenTick: (name: string, controllers: readonly string[]) => `SchemeServe can hide the tick box ${name}, and a hidden box also has no tick. Add a condition on ${controllers.join(controllers.some((names) => names.includes(" and ")) ? ", or " : " or ")} to the same entry, with the answer that shows the box, so that the rule applies only then.`,
  always: (name: string) => `Two entries test ${name} with "is-not" and with different answers, so one of them is true for each answer. Write one condition with "is-not" and all the answers.`,
  never: (name: string) => `The conditions on ${name} in one entry cannot all be true. Use one entry for each answer, or one condition with all the answers.`,
  noCondition: "The rule has no condition, so it would apply to each case.",
  everyCase: 'The trigger has no condition. When the text gives the endorsement for every policy, write one entry with no condition: [[]]. Otherwise write the condition, or name in "untested" the fact that no question gives.',
  reason: "The rule has no reason.",
  canTest: (name: string) => `The question ${name} can possibly test the exception. If it can, write a condition for the cases with no exception. If it cannot, give no entry, and name in "untested" the fact that no question gives, with the kind missing-fact.`,
  longReason: (length: number) => `The reason has ${length} characters. Write it with ${MAX_REASON_CHARS} or less.`,
  warning: "The warning has no text.",
  level: "The authority level must be a whole number from 1 to 10.",
  endorsement: (identifier: string) => `The specification has no endorsement "${identifier}".`,
  noEndorsement: "The result names no endorsement.",
} as const;

// question is the name that the model gave. It is there for a missing question only, so that the review can suggest one.
export type RuleFault = { kind: keyof typeof RULE_FAULT; text: string; question?: string };

// One condition of a rule. question is the form name of the table when column is a column. An empty testValue tests for an empty answer.
// years-since comes here as months-since, so that code compares the two. The operator is the one of the age or the period, and record.ts
// makes the condition on the date from it.
// premium: the net premium of a cover. question is then a formula with the risk groups of the cover (netFormula in record.ts). No model gives this measure.
export type RuleTest = { measure: Measure | "premium"; question: string; column: string | null; operator: RuleOperator; testValue: string; measuredAt?: RuleResultCondition["measuredAt"] };
// True for a test on the answer in one row of a table.
export const isOnRow = ({ measure, column }: RuleTest): boolean => column !== null && measure !== "total";

// A result with no fault. All tests of a rule must be true. rules is empty for a unit that gives no rule. Only an endorsement that the text
// gives for every policy has a rule with no test (isForEach).
// isOneCover: a decline whose conditions say that the client wants a cover, so the text can stop only that cover (one-cover.ts).
export type CheckedResult = Omit<RuleResult, "anyOf"> & { rules: RuleTest[][]; isOneCover?: true };

export const isForEach = ({ rules }: Pick<CheckedResult, "rules">): boolean => rules.some((tests) => tests.length === 0);

// endorsements holds the identifiers of the specification.
export type CheckContext = { set: QuestionSet; endorsements: readonly string[]; isLast?: boolean };

const OPERATORS: Readonly<Record<ResultTest, RuleOperator>> = {
  is: "Equal_To",
  "is-not": "Not_Equal_To",
  "more-than": "Greater_Than",
  "at-least": "Greater_Than_Or_EqualTo",
  "less-than": "Less_Than",
  "at-most": "Less_Than_Or_Equal_To",
};

const isBlank = (text: string | null): boolean => text === null || text.trim() === "";

// Each way to make the condition true, with the tests that must then all be true. Or its fault.
type Ways = { ways: RuleTest[][] } | { fault: RuleFault };

// "GBP 25,000" is the same amount as "£25,000". One number has one form, so "5.0" is "5".
export const withPound = (answer: string) => answer.trim().replace(/^GBP\s*/i, "£");
const oneForm = (number: string) => number.replace(/^0+(?=\d)/, "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");

function valuesOf({ name, field }: Control, { measure, test, answers }: RuleResultCondition): { values: string[] } | { fault: RuleFault } {
  const type = parseControlType(field.controlType);
  if (measure !== "answer" || isNumberControl(field.controlType)) {
    const given = answers.map(withPound);
    const wrongSign = type === "Money" ? "%" : type === "Percentage" || type === "PercentageOfCover" ? "£" : null;
    if (wrongSign !== null && given.some((answer) => answer.includes(wrongSign))) return { fault: { kind: "unit", text: RULE_FAULT.unit(name, field.controlType ?? "") } };
    const numbers = plainNumbers(given);
    const values = numbers === null ? null : [...new Set(numbers.map(oneForm))];
    const isOne = values?.length === 1 || (!isDateMeasure(measure) && (test === "is" || test === "is-not"));
    if (isDateMeasure(measure) && values?.some((value) => !Number.isSafeInteger(Number(value)) || Number(value) < 0)) return { fault: { kind: "wholePeriod", text: RULE_FAULT.wholePeriod(name) } };
    return values === null || !isOne ? { fault: { kind: "number", text: RULE_FAULT.number(name, test, values?.length) } } : { values };
  }
  const isList = isListType(field.controlType);
  if (isDateType(type)) return { fault: { kind: "date", text: RULE_FAULT.date(name) } };
  const { options, found } = isList ? listAnswers(field, answers) : { options: [], found: [] };
  if (test !== "is" && test !== "is-not") return { fault: { kind: "notNumber", text: RULE_FAULT.notNumber(name, options) } };
  // A tick box holds "checked" (see spec-conditions.ts).
  if (type === "CheckBox") return answers.every(isTickWord) ? { values: ["checked"] } : { fault: { kind: "tick", text: RULE_FAULT.tick(name) } };
  if (!isList) return { fault: { kind: "type", text: RULE_FAULT.type(name, field.controlType ?? "") } };
  const wrong = found.indexOf(undefined);
  if (wrong !== -1) return { fault: { kind: "option", text: RULE_FAULT.option(answers[wrong]!, name, options) } };
  return { values: [...new Set(found.flatMap((value) => value ?? []))] };
}

// True for a condition that needs a number and does not have one.
export function hasNoNumber({ measure, test, answers }: RuleResultCondition): boolean {
  const isLimit = measure !== "answer" || (test !== "is" && test !== "is-not");
  return isLimit ? plainNumbers(answers.map(withPound))?.length !== 1 : answers.length === 0;
}

// The condition in the form of a reply, or null for one with no number. The model must not see such a condition as an example.
export function replyCondition(condition: RuleResultCondition): Record<string, unknown> | null {
  const { answers, ...rest } = condition;
  if (hasNoNumber(condition)) return null;
  const isLimit = condition.measure !== "answer" || (condition.test !== "is" && condition.test !== "is-not");
  return isLimit ? { ...rest, number: Number(plainNumbers(answers.map(withPound))![0]) } : { ...condition };
}

// The tests of an age or a period. record.ts turns each operator around, because an older date gives a longer period. An empty answer is no
// date. SchemeServe then compares it as a text, and it is before each date. So a test that a long period passes also needs an answer.
function periodWays({ name, own, table }: Control, { measure, test, measuredAt }: RuleResultCondition, number: number): RuleTest[][] {
  const testOf = (operator: RuleOperator, value: string): RuleTest => ({ measure: measure === "years-since" ? "months-since" : measure, question: table?.formName ?? name, column: table === null ? null : own, operator, testValue: value, measuredAt });
  const [limit, answered] = [String(measure === "years-since" ? number * 12 : number), testOf("Not_Equal_To", "")];
  const long = (operator: RuleOperator) => [testOf(operator, limit), answered];
  if (test === "is") return [[...long("Greater_Than_Or_EqualTo"), testOf("Less_Than_Or_Equal_To", limit)]];
  if (test === "is-not") return [[testOf("Less_Than", limit)], long("Greater_Than")];
  return [test === "more-than" || test === "at-least" ? long(OPERATORS[test]) : [testOf(OPERATORS[test], limit)]];
}

function waysOf(controls: readonly Control[], condition: RuleResultCondition): Ways {
  const { question: asked, measure, test, answers } = condition;
  const control = findControl(controls, asked);
  if (control === undefined) return { fault: { kind: "question", text: RULE_FAULT.question(asked), question: asked } };
  const { name, own, table, field } = control;
  if (measure === "row-count" && !isMultiRow(field.controlType)) return { fault: { kind: "rowCount", text: RULE_FAULT.rowCount(name) } };
  if (measure === "total" && (table === null || !isNumberControl(field.controlType))) return { fault: { kind: "total", text: RULE_FAULT.total(name) } };
  if (answers.length === 0 || answers.some(isBlank)) return measure !== "answer" || isNumberControl(field.controlType) ? { fault: { kind: "number", text: RULE_FAULT.number(name, test) } } : { fault: { kind: "noAnswer", text: RULE_FAULT.noAnswer(name) } };
  if (isDateMeasure(measure) && !isDateType(parseControlType(field.controlType))) return { fault: { kind: "notDate", text: RULE_FAULT.notDate(name) } };
  if (isDateMeasure(measure) && parseControlType(field.controlType) === "InceptionDate" && condition.measuredAt !== "today") return { fault: { kind: "sameDate", text: RULE_FAULT.sameDate(name) } };
  const read = valuesOf(control, condition);
  if ("fault" in read) return read;
  if (isDateMeasure(measure)) return { ways: periodWays(control, condition, Number(read.values[0])) };
  const testOf = (operator: RuleOperator, testValue: string): RuleTest => ({ measure, question: table?.formName ?? name, column: table === null ? null : own, operator, testValue });
  const tests = read.values.map((value) => testOf(OPERATORS[test], value));
  if (test === "is") return { ways: tests.map((item) => [item]) };
  // An empty answer is less than each number, and it is not equal to any answer. A count and a total are never empty. A box with no
  // tick has an empty answer, so its "is-not" must be true for one.
  const passesEmpty = measure === "answer" && ["is-not", "less-than", "at-most"].includes(test) && parseControlType(field.controlType) !== "CheckBox";
  return { ways: [passesEmpty ? [...tests, testOf("Not_Equal_To", "")] : tests] };
}

// The rule engine matches two conditions on rows by the key of the row, and a total marks the first row only. A trigger reads the row of
// its own question, so it needs no key. It cannot read a row of another table (otherTable in spec-conditions.ts).
function rowFault(tests: readonly RuleTest[], set: QuestionSet, isRule: boolean): RuleFault[] {
  const onRows = tests.filter(({ column }) => column !== null);
  if (new Set(onRows.map((test) => `${isOnRow(test)} ${test.question}`)).size > 1) return [{ kind: "twoTables", text: RULE_FAULT.twoTables }];
  const [first, second] = onRows;
  if (first === undefined || second === undefined || !isRule || !isOnRow(first)) return [];
  const table = set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === first.question);
  return table?.columns.some(({ key }) => key === true) ? [] : [{ kind: "noKey", text: RULE_FAULT.noKey(first.question) }];
}

type Trigger = { action: DisplayTriggerAction; names: string[] };

// The questions that a rule must also test, so that SchemeServe does not hide the box while the rule applies. Each list has alternatives,
// and each alternative has the questions that go together. The result is empty when the rule tests enough.
// - A Show trigger needs all its questions, because all its conditions must be true. A Hide trigger needs one, because one false condition is
//   sufficient to show the box.
// - The triggers of one question or table join in their order: a Show with "or", and a Hide with "and"
//   (SchemeServe.QuoteApi/BLL/InternalValidationServiceDataProcessor.cs:214-223, :248-257). So a tested Show ends the effect of each Hide
//   before it, and each other Hide needs a question. When a Hide is the first trigger, the box shows with no true Show.
// - A page shows only when each of its triggers shows it (:291-316, :325-335).
function missingControllers(controls: readonly Control[], set: QuestionSet, { name, table, page }: Control, tested: ReadonlySet<string | undefined>): string[][][] {
  const read = ({ action, rules }: { action: DisplayTriggerAction; rules: readonly Rule[] }): Trigger => ({ action, names: [...new Set(rules.flatMap(({ testQuestionName: by }) => (by === null ? [] : [findControl(controls, by)?.name ?? by])))] });
  const known = (triggers: Trigger[]) => triggers.filter(({ names }) => names.length > 0);
  const isTested = ({ action, names }: Trigger) => (action === "Hide" ? names.some((by) => tested.has(by)) : names.every((by) => tested.has(by)));
  const listOf = ({ action, names }: Trigger) => (action === "Hide" ? names.map((by) => [by]) : [names]);

  const ofTarget = (target: string | null) => {
    const triggers = known(set.questionPages.flatMap(({ questionTriggers }) => questionTriggers).filter(({ targetQuestion }) => target !== null && targetQuestion === target).map(read));
    const shows = triggers.filter(({ action }) => action !== "Hide");
    const last = triggers.reduce((found, trigger, index) => (trigger.action !== "Hide" && isTested(trigger) ? index : found), -1);
    const hides = triggers.slice(last + 1).filter((trigger) => trigger.action === "Hide" && !isTested(trigger));
    return [...(last === -1 && triggers[0]?.action === "Show" ? [shows.flatMap(listOf)] : []), ...hides.map(listOf)];
  };
  const ofPage = known(set.pageTriggers.filter(({ pageName }) => pageName !== null && pageName === page.questionPageId).map(read)).filter((trigger) => !isTested(trigger));
  return [...ofTarget(name), ...ofTarget(table?.formName ?? null), ...ofPage.map(listOf)].map((entries) => onceBy(entries, (names) => JSON.stringify([...names].sort())));
}

// A hidden box has an empty answer, so "is-not" is true for it.
function tickFaults(controls: readonly Control[], set: QuestionSet, entry: readonly RuleResultCondition[]): RuleFault[] {
  const found = entry.map(({ question }) => findControl(controls, question));
  const tested = new Set(found.map((control) => control?.name));
  return found.flatMap((control, index) => {
    if (control === undefined || entry[index]!.test !== "is-not" || parseControlType(control.field.controlType) !== "CheckBox") return [];
    return missingControllers(controls, set, control, tested)
      .map((entries): RuleFault => ({ kind: "hiddenTick", text: RULE_FAULT.hiddenTick(control.name, entries.map((names) => names.join(" and "))) }));
  });
}

const subjectOf = ({ measure, question, column, measuredAt }: RuleTest) => JSON.stringify([measure, question, column, measuredAt === "today"]);
const nameOf = ({ question, column }: RuleTest) => (column === null ? question : `${question}_${column}`);
const keyOf = (tests: readonly RuleTest[]) => JSON.stringify(tests.map((test) => JSON.stringify(test)).sort());
const onceBy = <T>(items: readonly T[], key: (item: T) => string): T[] => {
  const keys = items.map(key);
  return items.filter((_, index) => keys.indexOf(keys[index]!) === index);
};

// The test that makes a rule impossible: another answer of the same question, or an "is-not" with the same answer. Number ranges are
// not checked.
function impossible(tests: readonly RuleTest[]): RuleTest | undefined {
  const equals = tests.filter(({ operator }) => operator === "Equal_To");
  return equals.find((test) => tests.some((other) => subjectOf(other) === subjectOf(test) && (other.operator === "Equal_To" ? other.testValue !== test.testValue : other.operator === "Not_Equal_To" && other.testValue === test.testValue)));
}

// Two rules that differ only in the answers of an "is-not", with no answer in common: one of them is true for each answer.
function alwaysFaults(rules: readonly RuleTest[][]): RuleFault[] {
  const isNot = (test: RuleTest) => test.operator === "Not_Equal_To" && test.testValue !== "";
  // For each question with an "is-not": its answers, and the other tests of the rule.
  const parts = rules.map((tests) =>
    onceBy(tests.filter(isNot), subjectOf).map((test) => {
      const isOwn = (other: RuleTest) => other.operator === "Not_Equal_To" && subjectOf(other) === subjectOf(test);
      return { name: nameOf(test), key: `${subjectOf(test)} ${keyOf(tests.filter((other) => !isOwn(other)))}`, values: tests.filter((other) => isOwn(other) && isNot(other)).map(({ testValue }) => testValue) };
    }),
  );
  return parts.flatMap((own, index) =>
    own.flatMap(({ name, key, values }) => (parts.slice(index + 1).flat().some((other) => other.key === key && !other.values.some((value) => values.includes(value))) ? [{ kind: "always" as const, text: RULE_FAULT.always(name) }] : [])),
  );
}

// The rules of one entry: one for each combination of the ways of its conditions.
function rulesOfEntry(controls: readonly Control[], set: QuestionSet, entry: readonly RuleResultCondition[], isRule: boolean): { rules: RuleTest[][]; faults: RuleFault[] } {
  if (entry.length === 0) return { rules: [], faults: [{ kind: "noCondition", text: RULE_FAULT.noCondition }] };
  const all = entry.map((condition) => waysOf(controls, condition));
  const faults = all.flatMap((item) => ("fault" in item ? [item.fault] : []));
  if (faults.length > 0) return { rules: [], faults };
  const rules = all.reduce<RuleTest[][]>((sofar, item) => ("ways" in item ? sofar.flatMap((tests) => item.ways.map((way) => [...tests, ...way])) : sofar), [[]]);
  // A warning becomes a trigger of a question. A hidden question shows no other one, so its tick boxes need no check.
  // Each rule of an entry reads the same questions, so one rule shows the row fault of all.
  const own = [...rowFault(rules[0]!, set, isRule), ...(isRule ? tickFaults(controls, set, entry) : [])];
  if (own.length > 0) return { rules: [], faults: own };
  const possible = rules.filter((tests) => impossible(tests) === undefined);
  if (possible.length === 0) return { rules: [], faults: [{ kind: "never", text: RULE_FAULT.never(nameOf(impossible(rules[0]!)!)) }] };
  return { rules: possible.map((tests) => onceBy(tests, (test) => JSON.stringify(test))), faults: [] };
}

// The identifier as the specification writes it.
function identifierOf(given: string, endorsements: readonly string[]): string | undefined {
  const same = endorsements.filter((item) => item.trim().toLowerCase() === given.trim().toLowerCase());
  return endorsements.find((item) => item === given) ?? (same.length === 1 ? same[0] : undefined);
}

// The question that can test an exception, such as "Is there an alarm?" for "The policy has an alarm". The words of its text or of its name are
// all in the exception. Its answer can still be about another thing, so the model reads the text again, and code makes no condition.
function questionAbout(exception: string, controls: readonly Control[]): Control | undefined {
  const has = countWords(exception);
  const isIn = (text: string) => hasAllOf(countWords(text), has) && [...countWords(text)].every((word) => has.has(word));
  const nameWords = (name: string) => name.replace(/YN$/, "").replace(/([a-z\d])([A-Z])/g, "$1 $2");
  return controls.find(({ page, field, own }) => !page.isPostQuote && !isMultiRow(field.controlType) && (isIn((field.text ?? "").replace(/<[^>]*>/g, " ")) || isIn(nameWords(own))));
}

// isLast: no call comes after this check. An exception that a question can possibly test is then a question for the person, and not a fault.
export function checkResult(result: RuleResult, { set, endorsements, isLast = false }: CheckContext): { ok: true; result: CheckedResult } | { ok: false; faults: RuleFault[] } {
  const { unitId, kind, anyOf } = result;
  const [hasNoText, isAllRows] = [isBlank(result.untested), result.untestedKinds.includes("all-rows")];
  // The kind all-rows has the same effect each time, so it can stay with no text of the model.
  const untested = hasNoText ? (isAllRows ? ALL_ROWS_TEXT : null) : result.untested;
  const checked: CheckedResult = { unitId, kind, rules: [], reason: null, authorityLevel: null, endorsement: null, untested, untestedKinds: UNTESTED_KINDS.filter((one) => (hasNoText ? one === "all-rows" && isAllRows : result.untestedKinds.includes(one))) };
  const faults: RuleFault[] = [];

  if (kind === "refer" || kind === "decline" || kind === "warning") {
    checked.reason = result.reason?.trim() ?? "";
    if (checked.reason === "") faults.push(kind === "warning" ? { kind: "warning", text: RULE_FAULT.warning } : { kind: "reason", text: RULE_FAULT.reason });
    else if (kind !== "warning" && checked.reason.length > MAX_REASON_CHARS) faults.push({ kind: "longReason", text: RULE_FAULT.longReason(checked.reason.length) });
  }
  if (kind === "refer") {
    checked.authorityLevel = result.authorityLevel;
    if (result.authorityLevel !== null && !(Number.isInteger(result.authorityLevel) && result.authorityLevel >= 1 && result.authorityLevel <= 10)) faults.push({ kind: "level", text: RULE_FAULT.level });
  }
  if (kind === "endorsement" || kind === "endorsement-trigger") {
    const given = result.endorsement ?? "";
    const known = identifierOf(given, endorsements);
    checked.endorsement = known ?? given;
    // The text of a trigger can say only "endorsement". The person then chooses the endorsement (review.ts).
    if (isBlank(given) && kind === "endorsement-trigger") checked.endorsement = null;
    else if (isBlank(given)) faults.push({ kind: "noEndorsement", text: RULE_FAULT.noEndorsement });
    else if (known === undefined) faults.push({ kind: "endorsement", text: RULE_FAULT.endorsement(given) });
  }
  // A list with no entry and no word about it can be a lost condition, so the model must say it again.
  const isOnlyRemark = hasNoText ? anyOf.length > 0 : result.untestedKinds.length > 0 && result.untestedKinds.every((one) => one === "remark");
  // An entry with no condition and only an exception is "every policy, unless somebody agreed". The person decides about the exception.
  const isWithException = anyOf.length > 0 && result.untestedKinds.includes("exception") && result.untestedKinds.every((one) => one === "exception" || one === "remark");
  const isEach = anyOf.every((entry) => entry.length === 0);
  const asked = !isLast && kind === "endorsement-trigger" && !hasNoText && isWithException && isEach ? questionAbout(result.untested ?? "", controlsOf(set)) : undefined;
  if (asked !== undefined) faults.push({ kind: "canTest", text: RULE_FAULT.canTest(asked.name) });
  else if (kind === "endorsement-trigger" && (isOnlyRemark || (!hasNoText && isWithException)) && isEach) checked.rules = [[]];
  else if (kind !== "none" && kind !== "endorsement") {
    const controls = controlsOf(set).filter(({ page }) => !page.isPostQuote);
    const entries = anyOf.map((entry) => rulesOfEntry(controls, set, entry, kind !== "warning"));
    checked.rules = onceBy(entries.flatMap(({ rules }) => rules), keyOf);
    const none: RuleFault = kind === "endorsement-trigger" ? { kind: "everyCase", text: RULE_FAULT.everyCase } : { kind: "noCondition", text: RULE_FAULT.noCondition };
    faults.push(...entries.flatMap((entry) => entry.faults.map((fault) => (fault.kind === "noCondition" ? none : fault))), ...alwaysFaults(checked.rules));
    // With words about what no question can test, a person decides.
    if (anyOf.length === 0 && hasNoText) faults.push(none);
  }
  const once = faults.filter(({ text }, index) => faults.findIndex((fault) => fault.text === text) === index);
  return once.length > 0 ? { ok: false, faults: once } : { ok: true, result: checked };
}
