import { RESERVED_PAGE_IDS } from "../change/one-change";
import { isNumberControl } from "../ingest/check-mapping";
import { isMultiRow, parseControlType } from "../question-set/control-types";
import type { ParseIssue } from "../question-set/parse";
import type { Question, QuestionPage, QuestionSet, QuestionTrigger, Rule, TableColumn } from "../question-set/types";

// The conditions of a specification build (slice 11 Task 31). The model names a question, a table, or a column, the
// question that controls it, and the answers that show it. Code finds the names and the answers in the set, and it makes
// the question triggers. The Acturis build makes no trigger from FOLLOWS (triggers.ts), so it has no code for this.
//
// The contract, from ../SchemeServe.Core at 8274e3ec7. QSA is SchemeServe.QuestionSetsApi and QA is SchemeServe.QuoteApi.
// SER is QSA/BLL/QuestionSetSerializerService.cs, TP is QSA/Models/SchemeServeObjects/TemplateParser.cs, VD is
// QA/DAL/ValidationData.cs, IVS is QA/BLL/InternalValidationServiceDataProcessor.cs, and RES is
// QA/BLL/RuleEvaluationService.cs.
//
// - Place. The save writes a trigger on its page (SER:1270-1290). The read gives a question or a column only the triggers
//   of its own page, by its exact name (TP:114, :485-509, :559-583). So a trigger with a target on another page is lost.
//   The name of a column is "<table>_<column>". The read lists the triggers of the columns before those of their table
//   (SER:727, :731). It drops a trigger with no rule (SER:377) and one with an unknown target (SER:289-316).
// - Type of the value. The save does not write testValueType. The read makes it again from the text of an EQUAL or a
//   GREATER_THAN: a number, a date, a boolean, else a string (SER:455-485, :881-899). A REGEX is always a string.
// - Match. A string match ignores case (RES:421-430). A number match reads no answer as 0 (RES:381-405). A tick box holds
//   "checked" (VD:263, :275).
// - Less than (slice 18 Task 12). A LESS_THAN is true for no answer, because Core reads no answer as 0 (RES:383-387, :406-410).
//   So the trigger also has a NOT_EQUAL with an empty value. Core compares that one as a string (SER:881-899, RES:430-434),
//   and it uses the same test for a required question (VD:738-749). The set can hold an empty value (QSA/Models/QuestionSets/Rule.cs,
//   TestValue is NotNull and not Required). The editor shows LESS_THAN as "Less than or equal to", but Core compares with "<".
// - Is not, and at most (slice 18 Task 13). For a list, "is not A" is "is" each other answer, so an empty answer does not match. For a
//   number, each trigger also has the test for an empty answer. A box with no tick needs another condition in the same trigger, because a
//   new case has no tick. The other conditions are all false for an empty answer.
// - More than one trigger. Show triggers of one target join with "or" (IVS:215-226, :250-261). The rules of one trigger
//   join with "and" (IVS:345-367).
// - Two conditions on the rows of one table (slice 18 Task 12). A column reads its own row for each of them. For a question
//   outside the table, Core looks for a matching row for each condition by itself (RES:42-65), so two rows can match one
//   condition each. Assist does not build that, also not for "less than" with its test for an empty answer.
// - Any page. The quote reads the answers of the whole request, so the controlling question can be on any page
//   (RES:141). When the record of the controlling question or cell is hidden, it shows no other one (RES:111-121). Core
//   does not look at the table of the cell there. A cell has a record at that time only when a trigger names its column.
//   So an old answer in a row of a hidden table can still show a question outside the table. Assist does not build a
//   condition on a column from outside when the table has a condition of its own.
// - Columns. A column that tests a column of its table reads its own row (RES:69-78). A column that tests a question
//   outside a table reads that question (RES:81). A question outside a MultiPage shows when one row matches (RES:47-67).
//   A column that tests another table reads the row with the same number there (RES:75), so Assist does not build it.
//   Core never adds the row "_Row#0" of a TableControl (IVS:84-101), so Assist builds no condition on one from outside. For
//   the same reason, Core works out no condition of a column for that row, and it does not check the row.
// - A name that a column also has. When the test question is not a column, Core takes the first column whose name ends
//   with "_<name>" (VD:797-811). The condition then reads the wrong question.
// - A required question. Core does not validate a question that is not visible (IVS:421). That covers a part of a name or
//   an address (IVS:406-410) and each column of a hidden table (IVS:337-343, :400-404). With no answer, no condition here
//   is true, so a required column that depends on a column of its table does not block a table with no row.
//   With no row, Core tests a column of a TableControl one time with no row number (IVS:231-262). A condition on a question
//   outside the table can then be true, and the required column would stop the quote. So code makes that column optional.
// - A hidden answer. Core sets a hidden question to its default value when "Reset if hidden" is on (IVS:270-276). A
//   question with no default value has no entry there (VD:253-276), so Core keeps the old answer.

const TESTS = ["is", "more-than", "at-least"] as const;
export type ConditionTest = (typeof TESTS)[number];
// A section reply cannot give the last three. Only code gives them, for a warning of slice 18, so the schema and the prompt of the section
// call stay the same.
export type TriggerTest = ConditionTest | "less-than" | "is-not" | "at-most";

// A condition as the model gives it. show and question hold form names, or "<table>_<column>".
export type SpecCondition = { show: string[]; question: string; test: ConditionTest; answers: string[] };

// The condition of one target, as a section asked for it. required is what the reply gave the target. A target with a
// condition that is not built always shows, so it is then not required. hasTarget is false when no section so far built the
// target. target is then the name that the model gave, or an empty text when it gave none.
// and holds the other conditions that must also be true. Like "less-than", only code gives it, also as an empty list. So "and" marks each
// condition of code. Such a condition can have the limit 0, because its trigger then also tests for an empty answer.
export type TestedAnswer = { question: string; test: TriggerTest; answers: string[] };
export type AskedCondition = TestedAnswer & { and?: readonly TestedAnswer[]; target: string; hasTarget: boolean; required: boolean };

export type ConditionsOfSection = { sectionId: string; conditions: readonly AskedCondition[] };

type RecordBase = Omit<AskedCondition, "required" | "hasTarget"> & { id: string; sectionId: string };
export type ConditionRecord = RecordBase & ({ state: "built" } | { state: "not-built"; reason: string; hasTarget: boolean });

// Each test of a condition. All of them must be true.
export const testedAnswers = ({ question, test, answers, and = [] }: TestedAnswer & { and?: readonly TestedAnswer[] }): TestedAnswer[] => [{ question, test, answers }, ...and];

// True for a condition that a reply of slice 11 can give.
export const isReplyCondition = <T extends TestedAnswer & { and?: readonly TestedAnswer[] }>(condition: T): condition is T & { test: ConditionTest; and?: undefined } => TESTS.includes(condition.test as ConditionTest) && condition.and === undefined;

// The most triggers of one question with "less than" or more than one condition. The number is our choice, because Core shows no limit. A
// trigger has one answer of each condition, so the number is the product of the answers.
export const MAX_TRIGGERS = 100;

export const CONDITION_REASON = {
  target: (name: string) => `No section so far built one clear question with the form name "${name}".`,
  noTarget: "The condition does not name the question that it shows.",
  // The reason of a section that gives no change and only conditions of unknown questions.
  section: "The section gives only conditions, and Assist does not know the questions that they show.",
  missing: (name: string) => `The question set has no question "${name}" that a person answers in the quote.`,
  self: "The question depends on its own answer, so SchemeServe could keep it hidden.",
  loop: "The questions depend on each other in a loop, so SchemeServe could keep them hidden.",
  noAnswer: "The condition gives no answer.",
  option: (answer: string, name: string, options: readonly string[]) => `"${answer}" is not an answer of ${name}. Its answers are: ${options.join(", ")}.`,
  noOther: (name: string) => `The condition excludes each answer of ${name}.`,
  tick: "Assist can test a tick box only for a tick.",
  fromStart: "An empty tick box has no tick, so the question would show from the start. Add a condition that needs an answer first.",
  type: (name: string, type: string) => `Assist builds no condition on ${name}, because its type is ${type}.`,
  notNumber: (name: string) => `${name} does not hold a number, so Assist cannot compare it with a limit.`,
  number: "The condition needs one plain number.",
  zero: "SchemeServe reads an empty number as 0, so the question would show before a person gives the number.",
  quoteTypes: (name: string) => `${name} does not show on each quote type of the question that it controls.`,
  otherTable: (name: string) => `${name} is a column of another table. SchemeServe would test the row with the same number there.`,
  tableRow: (name: string) => `${name} is a column of a TableControl. SchemeServe does not read each of its rows for a question outside the table.`,
  hiddenTable: (table: string) => `The table ${table} has a condition of its own. When it hides, SchemeServe still tests the old answers in its rows.`,
  rowsTwice: (table: string) => `The condition tests the rows of the table ${table} more than one time, from a question outside it. SchemeServe could match a different row for each test. A test with "less than" counts as two, because code also tests that the answer is not empty.`,
  sameName: (name: string) => `A column of a table also has the form name ${name}. SchemeServe would test that column.`,
  tooMany: (count: number) => `The question needs ${count} triggers, one for each combination of the answers. Assist builds ${MAX_TRIGGERS} or less for one question.`,
  other: (name: string) => `Another condition of ${name} is not built. This condition alone would hide the question too often.`,
} as const;

// The schema of the field "conditions" of a section reply. It is one list beside the operations, so that a question with
// no condition adds nothing to the schema or to the reply. The longest section calls take minutes, and each output token adds time and cost.
export function conditionsSchema(): Record<string, unknown> {
  const names = { type: "array", items: { type: "string", minLength: 1 } };
  const properties = {
    show: { ...names, description: "The form names of the questions, tables, and columns that the condition shows." },
    question: { type: "string", minLength: 1, description: "The form name of the question that controls them." },
    test: { type: "string", enum: [...TESTS] },
    answers: names,
  };
  return {
    type: "array",
    description: "The questions of the section that show only for some answers of another question.",
    items: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
  };
}

const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");

// Read the field "conditions" strictly. Only its form can fail here. A wrong name or answer gives a record with a reason.
export function readConditions(value: unknown, path: string): { conditions: SpecCondition[]; issues: ParseIssue[] } {
  if (!Array.isArray(value)) return { conditions: [], issues: [{ path, message: "expected a list" }] };
  const conditions: SpecCondition[] = [];
  const issues: ParseIssue[] = [];
  for (const [index, item] of value.entries()) {
    const at = `${path}[${index}]`;
    const keys = typeof item === "object" && item !== null && !Array.isArray(item) ? Object.keys(item) : [];
    if (keys.length !== 4 || !["show", "question", "test", "answers"].every((key) => keys.includes(key))) {
      issues.push({ path: at, message: "expected an object with only show, question, test, and answers" });
      continue;
    }
    const { show, question, test, answers } = item as Record<string, unknown>;
    if (!isTexts(show)) issues.push({ path: `${at}.show`, message: "expected a list of form names" });
    if (typeof question !== "string") issues.push({ path: `${at}.question`, message: "expected a form name" });
    if (!TESTS.includes(test as ConditionTest)) issues.push({ path: `${at}.test`, message: `expected one of: ${TESTS.join(", ")}` });
    if (!isTexts(answers)) issues.push({ path: `${at}.answers`, message: "expected a list of texts" });
    if (isTexts(show) && typeof question === "string" && isTexts(answers)) conditions.push({ show: [...show], question, test: test as ConditionTest, answers: [...answers] });
  }
  return { conditions, issues };
}

// A question, a table, or a column that a person sees in the quote. name is the name that Core uses for it. shows holds
// the three quote types.
export type Control = { name: string; own: string; table: Question | null; page: QuestionPage; field: Question | TableColumn; shows: boolean[] };

const showsOf = (field: QuestionPage | Question | TableColumn) => [field.showOnFirstPremiumQuote, field.showOnMtaQuote, field.showOnRenewalQuote];

// The controls in the order of the set, without those of Core's own pages. The editor does not offer them either
// (../SchemeServe.Frontend.Mono/apps/questionseteditor/src/components/MainEditor/Questions/EditQuestionModal/TriggersTab/TriggersTab.jsx:129-150).
export function controlsOf(set: QuestionSet): Control[] {
  const both = (a: boolean[], b: boolean[]) => a.map((shows, index) => shows && b[index]!);
  return set.questionPages
    .filter(({ questionPageId }) => !RESERVED_PAGE_IDS.includes(questionPageId ?? ""))
    .flatMap((page) =>
      page.questions.flatMap((question): Control[] => {
        if (question.formName === null) return [];
        const name = question.formName;
        const shows = both(showsOf(page), showsOf(question));
        const columns = question.columns.flatMap((column) =>
          column.formName === null ? [] : [{ name: `${name}_${column.formName}`, own: column.formName, table: question, page, field: column, shows: both(shows, showsOf(column)) }],
        );
        return [{ name, own: name, table: null, page, field: question, shows }, ...columns];
      }),
    );
}

const plain = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

const onlyOne = <T>(items: readonly T[]): T | undefined => (items.length === 1 ? items[0] : undefined);

// The control with the name, else the only one that differs just in case.
export function findControl(controls: readonly Control[], name: string): Control | undefined {
  return controls.find((control) => control.name === name) ?? onlyOne(controls.filter((control) => plain(control.name) === plain(name)));
}

// The control that the condition shows. The model can give the bare name of a column.
function findTarget(controls: readonly Control[], built: ReadonlySet<string>, name: string): Control | undefined {
  const items = controls.filter((control) => built.has(control.name));
  return findControl(items, name) ?? onlyOne(items.filter((control) => control.table !== null && plain(control.own) === plain(name)));
}

// The conditions of a reply, one for each target. set is the set after the section, before its conditions. own holds the
// names that the section built, and earlier the names of the other sections so far. A name of the section comes first.
export function askedConditions(conditions: readonly SpecCondition[], own: ReadonlySet<string>, earlier: ReadonlySet<string>, set: QuestionSet): AskedCondition[] {
  const controls = controlsOf(set);
  return conditions.flatMap(({ show, ...condition }) =>
    (show.length === 0 ? [""] : show).map((name) => {
      const target = findTarget(controls, own, name) ?? findTarget(controls, earlier, name);
      return { target: target?.name ?? name, hasTarget: target !== undefined, ...condition, required: target?.field.required ?? false };
    }),
  );
}

// True for a text that Core cannot read as a number, a date, or a boolean, so EQUAL compares it as a string.
function isPlainText(text: string): boolean {
  return !/\d|\b(true|false|jan|january|feb|february|mar|march|apr|april|may|june?|july?|aug|august|sept?|september|oct|october|nov|november|dec|december|mon|monday|tue|tuesday|wed|wednesday|thu|thursday|fri|friday|sat|saturday|sun|sunday)\b/i.test(text);
}

type Test = Pick<Rule, "testType" | "testValueType" | "testValue">;

// The test of one text. A text that Core would read as a number, a date, or a boolean needs a REGEX. If not, "3" matches
// the answer "3+", and "0" matches no answer.
function textTest(value: string): Test {
  if (isPlainText(value)) return { testType: "EQUAL", testValueType: "String", testValue: value };
  return { testType: "REGEX", testValueType: "String", testValue: `^${value.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}$` };
}

// The answers with the words of the set, and the ways to be true. All tests of a way must be true. Or the reason why there is none.
type Tests = { answers: string[]; ways: Test[][] } | { reason: string };

const NOT_EMPTY: Test = { testType: "NOT_EQUAL", testValueType: "String", testValue: "" };
const NO_TICK: Test = { testType: "NOT_EQUAL", testValueType: "String", testValue: "checked" };
// True for the only test that an empty answer passes.
const passesEmpty = ({ testType, testValue }: Test) => testType === NO_TICK.testType && testValue === NO_TICK.testValue;

// The answers as plain numbers, or null when one of them is not a number.
export function plainNumbers(answers: readonly string[]): string[] | null {
  // A comma is only a thousands separator, so "1,2" is not a number.
  const numbers = answers.map((answer) => answer.trim().replace(/^£\s*|\s*%$/g, "")).map((text) => (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(text) ? text.replaceAll(",", "") : text));
  return numbers.some((text) => !/^\d{1,15}(\.\d{1,6})?$/.test(text)) ? null : numbers;
}

function numberTests(answers: readonly string[], test: TriggerTest, isReply: boolean): Tests {
  const numbers = plainNumbers(answers);
  if (numbers === null || (test !== "is" && test !== "is-not" && numbers.length > 1)) return { reason: CONDITION_REASON.number };
  const testOf = (testType: Rule["testType"], testValue: string): Test => ({ testType, testValueType: "Decimal", testValue });
  if (test === "less-than") return { answers: numbers, ways: numbers.map((limit) => [testOf("LESS_THAN", limit), NOT_EMPTY]) };
  if (test === "at-most") return { answers: numbers, ways: numbers.flatMap((limit) => (["LESS_THAN", "EQUAL"] as const).map((type) => [testOf(type, limit), NOT_EMPTY])) };
  if (test === "is-not") return { answers: numbers, ways: [[...numbers.map((value) => testOf("NOT_EQUAL", value)), NOT_EMPTY]] };
  const isZero = (text: string) => Number(text) === 0;
  if (isReply && test !== "more-than" && numbers.some(isZero)) return { reason: CONDITION_REASON.zero };
  const types: Rule["testType"][] = test === "is" ? ["EQUAL"] : test === "more-than" ? ["GREATER_THAN"] : ["GREATER_THAN", "EQUAL"];
  return { answers: numbers, ways: numbers.flatMap((value) => types.map((type) => [testOf(type, value), ...(type === "EQUAL" && isZero(value) ? [NOT_EMPTY] : [])])) };
}

// True for a question with one answer from a list.
export const isListType = (controlType: string | null) => ["YesNo", "YesNoDropDown", "Radio", "DropDown"].includes(parseControlType(controlType) ?? "");

// True for the words that mean a tick.
export const isTickWord = (answer: string) => ["yes", "checked", "ticked"].includes(plain(answer));

// The answers of a list, and for each given answer the one that it names, or undefined.
export function listAnswers(field: Question | TableColumn, answers: readonly string[]): { options: string[]; found: (string | undefined)[] } {
  const type = parseControlType(field.controlType);
  // An option with no value is a prompt. Its value equals no answer, so a test of it would show the question too soon.
  const pairs = type === "Radio" || type === "DropDown" ? (field.options ?? []).flatMap(({ key, value }) => (value === null || plain(value) === "" ? [] : [{ key: key ?? "", value }])) : ["Yes", "No"].map((value) => ({ key: value, value }));
  const options = pairs.map(({ value }) => value);
  const found = answers.map((answer) => options.find((option) => option === answer) ?? options.find((option) => plain(option) === plain(answer)) ?? onlyOne(pairs.filter(({ key }) => plain(key) === plain(answer)))?.value);
  return { options, found };
}

function testsOf({ name, field }: Control, { test, answers }: TestedAnswer, isReply: boolean): Tests {
  const type = parseControlType(field.controlType);
  if (answers.length === 0) return { reason: CONDITION_REASON.noAnswer };
  if (isNumberControl(field.controlType)) return numberTests(answers, test, isReply);
  if (!isListType(field.controlType) && type !== "CheckBox") return { reason: CONDITION_REASON.type(name, field.controlType ?? "") };
  if (test !== "is" && test !== "is-not") return { reason: CONDITION_REASON.notNumber(name) };
  if (type === "CheckBox") {
    if (!answers.every(isTickWord)) return { reason: CONDITION_REASON.tick };
    return { answers: ["ticked"], ways: [[test === "is" ? textTest("checked") : NO_TICK]] };
  }
  const { options, found } = listAnswers(field, answers);
  const wrong = found.indexOf(undefined);
  if (wrong !== -1) return { reason: CONDITION_REASON.option(answers[wrong]!, name, options) };
  const values = [...new Set(found.flatMap((value) => value ?? []))];
  const matches = test === "is" ? values : options.filter((option) => !values.includes(option));
  return matches.length === 0 ? { reason: CONDITION_REASON.noOther(name) } : { answers: values, ways: matches.map((value) => [textTest(value)]) };
}

// The question that controls the target, or why it cannot. The model can give the bare name of a column in the table of
// the target.
function controllerOf(controls: readonly Control[], columnNames: readonly string[], target: Control, name: string): Control | { reason: string } {
  const inTable = target.table === null ? undefined : findControl(controls, `${target.table.formName ?? ""}_${name}`);
  const found = findControl(controls, name) ?? inTable;
  if (found === undefined || found.page.isPostQuote !== target.page.isPostQuote) return { reason: CONDITION_REASON.missing(name) };
  if (found === target) return { reason: CONDITION_REASON.self };
  if (found.table !== null && target.table !== null && found.table !== target.table) return { reason: CONDITION_REASON.otherTable(found.name) };
  if (found.table !== null && target.table === null && parseControlType(found.table.controlType) !== "MultiPage") return { reason: CONDITION_REASON.tableRow(found.name) };
  if (found.table === null && !isMultiRow(found.field.controlType) && columnNames.some((column) => column.endsWith(`_${found.name}`))) return { reason: CONDITION_REASON.sameName(found.name) };
  if (target.shows.some((shows, index) => shows && !found.shows[index])) return { reason: CONDITION_REASON.quoteTypes(found.name) };
  return found;
}

// The names of the columns of all pages, also of Core's own pages, because Core looks at each page of the quote (VD:66,
// :797-811).
function columnNamesOf(set: QuestionSet): string[] {
  return set.questionPages.flatMap((page) => page.questions).flatMap((question) => question.columns.map(({ formName }) => `${question.formName ?? ""}_${formName ?? ""}`));
}

// controllers are the questions of its conditions. Each trigger has the tests that must all be true.
type Resolved = { record: RecordBase; required: boolean; target?: Control; controllers: Control[]; triggers: (Test & { question: string })[][]; reason?: string };

// The table outside the target whose rows the tests of a trigger read more than one time.
function tableReadTwice(target: Control, controllers: readonly Control[], [tests = []]: Resolved["triggers"]): string | undefined {
  if (target.table !== null) return undefined;
  const tables = tests.flatMap(({ question }) => controllers.find(({ name }) => name === question)?.table?.formName ?? []);
  return tables.find((table, index) => tables.indexOf(table) !== index);
}

// One test of a condition with the names and the answers of the set, or why Assist cannot build it.
function readTest(controls: readonly Control[], columnNames: readonly string[], target: Control, tested: TestedAnswer, isReply: boolean): { tested: TestedAnswer; controller: Control; ways: Test[][] } | { tested: TestedAnswer; reason: string } {
  const controller = controllerOf(controls, columnNames, target, tested.question);
  if ("reason" in controller) return { tested, reason: controller.reason };
  const named = { ...tested, question: controller.name };
  const read = testsOf(controller, tested, isReply);
  return "reason" in read ? { tested: named, reason: read.reason } : { tested: { ...named, answers: read.answers }, controller, ways: read.ways };
}

function resolveOne(controls: readonly Control[], columnNames: readonly string[], record: RecordBase, { hasTarget, required }: AskedCondition): Resolved {
  const target = hasTarget ? controls.find(({ name }) => name === record.target) : undefined;
  const none = { required, controllers: [], triggers: [] };
  if (target === undefined) return { ...none, record, reason: record.target === "" ? CONDITION_REASON.noTarget : CONDITION_REASON.target(record.target) };
  const read = testedAnswers(record).map((tested) => readTest(controls, columnNames, target, tested, isReplyCondition(record)));
  const [first, ...and] = read.map(({ tested }) => tested);
  const named: RecordBase = { ...record, ...first!, ...(record.and === undefined ? {} : { and }) };
  const wrong = read.find((one) => "reason" in one);
  if (wrong !== undefined && "reason" in wrong) return { ...none, record: named, target, reason: wrong.reason };
  const good = read.flatMap((one) => ("reason" in one ? [] : [one]));
  const controllers = good.map(({ controller }) => controller);
  const count = good.reduce((total, { ways }) => total * ways.length, 1);
  if (count > MAX_TRIGGERS && !isReplyCondition(record)) return { ...none, record: named, target, reason: CONDITION_REASON.tooMany(count) };
  const triggers = good.reduce<Resolved["triggers"]>((sofar, { controller, ways }) => sofar.flatMap((tests) => ways.map((way) => [...tests, ...way.map((test) => ({ ...test, question: controller.name }))])), [[]]);
  if (triggers.some((tests) => tests.every(passesEmpty))) return { ...none, record: named, target, reason: CONDITION_REASON.fromStart };
  const twice = tableReadTwice(target, controllers, triggers);
  return twice === undefined ? { record: named, required, target, controllers, triggers } : { ...none, record: named, target, reason: CONDITION_REASON.rowsTwice(twice) };
}

// Core joins the conditions of one target with "or". So when one of them is not built, the others alone would hide the
// question also for an answer that must show it.
function withoutPartial(all: readonly Resolved[]): Resolved[] {
  const wrong = new Set(all.flatMap(({ target, reason }) => (target !== undefined && reason !== undefined ? [target.name] : [])));
  return all.map((item) => (item.reason === undefined && wrong.has(item.target?.name ?? "") ? { ...item, reason: CONDITION_REASON.other(item.record.target) } : item));
}

// The limit is for all triggers of a target. A target with only conditions of slice 11 has none.
function withoutTooMany(all: readonly Resolved[]): Resolved[] {
  const counts = new Map<string, number>();
  const limited = new Set(all.flatMap(({ target, record }) => (target === undefined || isReplyCondition(record) ? [] : [target.name])));
  for (const { target, triggers } of all) if (target !== undefined) counts.set(target.name, (counts.get(target.name) ?? 0) + triggers.length);
  return all.map((item) => {
    const count = counts.get(item.target?.name ?? "") ?? 0;
    return item.reason === undefined && limited.has(item.target?.name ?? "") && count > MAX_TRIGGERS ? { ...item, reason: CONDITION_REASON.tooMany(count) } : item;
  });
}

// Core starts each target as hidden, and a hidden question shows no other one. So a question of a loop shows only when
// another condition shows one question of the loop. A column also depends on its table.
function withoutLoops(all: readonly Resolved[]): Resolved[] {
  const next = new Map<string, Set<string>>();
  const link = (from: string, to: string) => next.set(from, (next.get(from) ?? new Set()).add(to));
  for (const { target, controllers, reason } of all) {
    if (reason !== undefined || target === undefined) continue;
    for (const { name } of controllers) link(target.name, name);
    for (const { name, table } of [target, ...controllers]) if (table !== null) link(name, table.formName ?? "");
  }
  const leadsTo = (from: string, to: string): boolean => {
    const seen = new Set<string>();
    const open = [from];
    for (let name = open.pop(); name !== undefined; name = open.pop()) {
      if (name === to) return true;
      if (seen.has(name)) continue;
      seen.add(name);
      open.push(...(next.get(name) ?? []));
    }
    return false;
  };
  return all.map((item) => (item.reason === undefined && item.controllers.some(({ name }) => leadsTo(name, item.target?.name ?? "")) ? { ...item, reason: CONDITION_REASON.loop } : item));
}

// Core tests the old row answers of a hidden table, so a question outside the table would still show and stop the quote. The
// condition of the table can come from the build, or from a trigger of the base set.
function withoutHiddenTables(all: readonly Resolved[], set: QuestionSet): Resolved[] {
  const asked = new Set(all.flatMap(({ target }) => target?.name ?? []));
  const inBase = set.questionPages.flatMap((page) => page.questionTriggers).flatMap(({ targetQuestion }) => (targetQuestion === null || asked.has(targetQuestion) ? [] : [targetQuestion]));
  const hides = new Set([...inBase, ...all.flatMap(({ target, reason }) => (target !== undefined && reason === undefined ? [target.name] : []))]);
  return all.map((item) => {
    const table = item.controllers.flatMap((controller) => controller.table?.formName ?? []).find((name) => hides.has(name));
    return item.reason === undefined && table !== undefined && item.target?.table === null ? { ...item, reason: CONDITION_REASON.hiddenTable(table) } : item;
  });
}

// Each condition of the sections, compared with the set as it is now. A later section can add the question that an earlier
// condition needs, or a column that makes it wrong. So the result is made again after each section.
function resolve(set: QuestionSet, sections: readonly ConditionsOfSection[]): Resolved[] {
  const controls = controlsOf(set);
  const columnNames = columnNamesOf(set);
  const all = sections.flatMap(({ sectionId, conditions }) =>
    conditions.map((asked, index) => {
      const { required: _required, hasTarget: _hasTarget, ...condition } = asked;
      return resolveOne(controls, columnNames, { id: `${sectionId}/condition:${index + 1}`, sectionId, ...condition }, asked);
    }),
  );
  return withoutPartial(withoutHiddenTables(withoutLoops(withoutPartial(withoutTooMany(all))), set));
}

export function recordsOf(set: QuestionSet, sections: readonly ConditionsOfSection[]): ConditionRecord[] {
  return resolve(set, sections).map(({ record, target, reason }) => (reason === undefined ? { ...record, state: "built" } : { ...record, state: "not-built", reason, hasTarget: target !== undefined }));
}

// A Show trigger in the form that Core reads back, so that the read-back after the save matches it. The save writes no
// parameter as an empty attribute, and it writes no warning text of a trigger (SER:1277-1286).
function triggerOf(target: string, tests: Resolved["triggers"][number]): QuestionTrigger {
  return { action: "Show", targetQuestion: target, rules: tests.map(({ question, ...test }) => ({ testQuestionName: question, warningText: null, testParameter: "", testParameterColumnIndex: 1, actionType: "DisplayTrigger", ...test })) };
}

// The set with the triggers of the conditions. It replaces the triggers of each target, and it keeps each other trigger.
// A target with all its conditions gets the required flag of the reply, but not a column of a TableControl that a question
// outside the table controls, unless its trigger also tests its own row, because that test is not true with no row. The test for no tick is true with no row, so it does not count. It also gets
// "Reset if hidden" (resetIfHidden). A target with a condition that is not built
// always shows, so it is optional. It never changes the input.
export function withConditions(set: QuestionSet, sections: readonly ConditionsOfSection[]): QuestionSet {
  const byTarget = new Map<string, Resolved[]>();
  for (const item of resolve(set, sections)) if (item.target !== undefined) byTarget.set(item.target.name, [...(byTarget.get(item.target.name) ?? []), item]);
  if (byTarget.size === 0) return set;
  const flags = <T extends Question | TableColumn>(field: T, name: string): T => {
    const items = byTarget.get(name);
    if (items === undefined) return field;
    const isBuilt = items.every(({ reason }) => reason === undefined);
    const blocksNoRow = items.some(({ target, controllers, triggers }) => {
      const isOutside = (name: string) => controllers.find((one) => one.name === name)?.table === null;
      return parseControlType(target?.table?.controlType ?? null) === "TableControl" && triggers.some((tests) => tests.every((test) => isOutside(test.question) || passesEmpty(test)));
    });
    return { ...field, required: isBuilt && !blocksNoRow && items.some(({ required }) => required), resetIfHidden: isBuilt };
  };
  const questionPages = set.questionPages.map((page) => {
    // The names in the order in which Core reads the triggers.
    const names = page.questions.flatMap(({ formName, columns }) => [...columns.map((column) => `${formName ?? ""}_${column.formName ?? ""}`), formName ?? ""]);
    if (!names.some((name) => byTarget.has(name))) return page;
    const place = (name: string | null) => (names.includes(name ?? "") ? names.indexOf(name ?? "") : names.length);
    const own = names.flatMap((name) => (byTarget.get(name) ?? []).flatMap(({ reason, triggers }) => (reason === undefined ? triggers.map((tests) => triggerOf(name, tests)) : [])));
    const kept = page.questionTriggers.filter(({ targetQuestion }) => !byTarget.has(targetQuestion ?? ""));
    const questionTriggers = [...own, ...kept].sort((a, b) => place(a.targetQuestion) - place(b.targetQuestion));
    const questions = page.questions.map((question) => ({
      ...flags(question, question.formName ?? ""),
      columns: question.columns.map((column) => flags(column, `${question.formName ?? ""}_${column.formName ?? ""}`)),
    }));
    return { ...page, questions, questionTriggers };
  });
  return { ...set, questionPages };
}
