// Plain words for a rule, from fixed templates in code. The words are for an underwriter.
// They take the rule and the question texts of the Published set only. No case and no answer reaches them.
// Null means "no wording from code". The UI then shows the raw form only. Assist does not guess.
//
// Parameter names come from query D1 on dev, scheme 71616, 2026-11-26 (docs/core-contract-questions.md, Query D).
// A type stores empty rows for the parameters that it does not use, so the words skip an empty parameter.
// A non-empty parameter that a template does not know gives null, because the words would leave out its meaning.
import { parseFormula } from "../formula/parse";
import { readDateLimit } from "./date-limit";
import { documentFlag, SEND_EMAIL } from "./document-actions";
import { documentEmail } from "./document-email";
import { formulaWords, isSingle, isTest } from "./formula-words";
import { meaningParameters } from "./hidden-test-value";
import { withSeparators } from "./number-words";
import type { Rule, RuleAction, RuleCondition, RuleOperator, RuleParameter } from "./types";

// One part of the words.
// - "text": template text.
// - "question": the plain question text from the Published set. The UI shows it in quotes.
// - "name": a form name with no question text. The UI shows it in mono.
// - "value": a value from the rule, such as a test value or an endorsement identifier.
// - "case": a value that the rule test read from the case. Only the trace of the rule test makes this kind
//   (src/jobs/rules/read-words.ts). The UI shows it in mono, in the record style.
export type WordPart = { kind: "text" | "question" | "name" | "value" | "case"; text: string };
export type Words = readonly WordPart[];

// Form name to plain question text, from the Published set. See question-text.ts.
export type QuestionTexts = ReadonlyMap<string, string>;

const text = (value: string): WordPart => ({ kind: "text", text: value });
const value = (value: string): WordPart => ({ kind: "value", text: value });

// A value that is an amount: a limit, a cover, or a fee. An identifier, a code, and a text to match use value, because
// a separator changes them.
const amount = (raw: string): WordPart => value(withSeparators(raw));

// The question text of a form name, or the form name as a name part.
function question(name: string, names: QuestionTexts): WordPart {
  const found = names.get(name);
  return found ? { kind: "question", text: found } : { kind: "name", text: name };
}

// The words as one string. Question text is in curly quotes.
export function wordsText(words: Words): string {
  return words.map((part) => (part.kind === "question" ? `“${part.text}”` : part.text)).join("");
}

function capitalize(words: Words): Words {
  const [first, ...rest] = words;
  if (!first || first.kind !== "text" || first.text === "") return words;
  return [{ ...first, text: first.text[0].toUpperCase() + first.text.slice(1) }, ...rest];
}

// The non-empty parameters by name. Null when one name has two different non-empty values.
function filled(parameters: readonly RuleParameter[]): Map<string, string> | null {
  const map = new Map<string, string>();
  for (const parameter of parameters) {
    if (parameter.name === null || parameter.value === null || parameter.value.trim() === "") continue;
    const before = map.get(parameter.name);
    if (before !== undefined && before !== parameter.value) return null;
    map.set(parameter.name, parameter.value);
  }
  return map;
}

// A template knows the parameter names that it may read. Each other non-empty parameter gives null.
type Template<T> = { known: readonly string[]; words: (p: ReadonlyMap<string, string>, item: T, names: QuestionTexts) => Words | null };

function apply<T>(template: Template<T> | undefined, parameters: readonly RuleParameter[], item: T, names: QuestionTexts): Words | null {
  if (!template) return null;
  const p = filled(parameters);
  if (p === null) return null;
  for (const name of p.keys()) if (!template.known.includes(name)) return null;
  return template.words(p, item, names);
}

// The operator and the test value, after the subject. Null for an unknown operator, and for an empty test value
// with an operator that EMPTY_PHRASES does not word. In_Sanctions_Data words only an empty
// test value, because its phrase has no place for the value.
const OPERATOR_PHRASES: Readonly<Record<RuleOperator, (v: string) => Words>> = {
  Equal_To: (v) => [text(" is "), value(v)],
  Not_Equal_To: (v) => [text(" is not "), value(v)],
  Greater_Than: (v) => [text(" is over "), amount(v)],
  Greater_Than_Or_EqualTo: (v) => [text(" is "), amount(v), text(" or over")],
  Less_Than: (v) => [text(" is under "), amount(v)],
  Less_Than_Or_Equal_To: (v) => [text(" is "), amount(v), text(" or under")],
  Contains: (v) => [text(" contains "), value(v)],
  Not_Contains: (v) => [text(" does not contain "), value(v)],
  Regular_Expression: (v) => [text(" matches the pattern "), value(v)],
  Contained_In_List: (v) => [text(" is in the list "), value(v)],
  In_File: (v) => [text(" is in the file "), value(v)],
  Not_In_File: (v) => [text(" is not in the file "), value(v)],
  In_Sanctions_Data: () => [text(" is in the sanctions data")],
};

// The opposite phrases, for a condition that is false. Each says what the value is not.
const NEGATED_PHRASES: Readonly<Record<RuleOperator, (v: string) => Words>> = {
  Equal_To: OPERATOR_PHRASES.Not_Equal_To,
  Not_Equal_To: OPERATOR_PHRASES.Equal_To,
  Greater_Than: (v) => [text(" is not over "), amount(v)],
  Greater_Than_Or_EqualTo: OPERATOR_PHRASES.Less_Than,
  Less_Than: (v) => [text(" is not under "), amount(v)],
  Less_Than_Or_Equal_To: OPERATOR_PHRASES.Greater_Than,
  Contains: OPERATOR_PHRASES.Not_Contains,
  Not_Contains: OPERATOR_PHRASES.Contains,
  Regular_Expression: (v) => [text(" does not match the pattern "), value(v)],
  Contained_In_List: (v) => [text(" is not in the list "), value(v)],
  In_File: OPERATOR_PHRASES.Not_In_File,
  Not_In_File: OPERATOR_PHRASES.In_File,
  In_Sanctions_Data: () => [text(" is not in the sanctions data")],
};

// The phrases for an empty test value. They state the effect under reading EMPTY_TEST_VALUE: each value is
// after the empty text, except an empty value. The negated phrases say why the outcome is false.
const EMPTY = [text(" is empty")];
const NOT_EMPTY = [text(" is not empty")];
const EMPTY_PHRASES: Partial<Record<RuleOperator, Words>> = {
  Equal_To: EMPTY,
  Not_Equal_To: NOT_EMPTY,
  Greater_Than: NOT_EMPTY,
  Greater_Than_Or_EqualTo: [text(" is any value (always true)")],
  Less_Than: [text(" is never true")],
  Less_Than_Or_Equal_To: EMPTY,
};
const NEGATED_EMPTY_PHRASES: Partial<Record<RuleOperator, Words>> = {
  Equal_To: NOT_EMPTY,
  Not_Equal_To: EMPTY,
  Greater_Than: EMPTY,
  Greater_Than_Or_EqualTo: [text(" is never false")],
  Less_Than: [text(" is any value (always false)")],
  Less_Than_Or_Equal_To: NOT_EMPTY,
};

// The operator and the test value, after the subject. With negated, the phrase says what the value is not.
export function comparisonWords(condition: RuleCondition, negated = false): Words | null {
  if (!condition.operator.known) return null;
  const operator = condition.operator.name;
  const phrases = negated ? NEGATED_PHRASES : OPERATOR_PHRASES;
  const testValue = condition.testValue ?? "";
  if (operator === "In_Sanctions_Data") return testValue.trim() === "" ? phrases.In_Sanctions_Data("") : null;
  // The rule test reads a test value of spaces as that text, not as empty, so these words do not either.
  if (testValue === "") return (negated ? NEGATED_EMPTY_PHRASES : EMPTY_PHRASES)[operator] ?? null;
  // An ordered operator with a test value of spaces has no phrase that states its effect.
  if (testValue.trim() === "" && operator !== "Equal_To" && operator !== "Not_Equal_To") return null;
  return phrases[operator](testValue);
}

const comparison = (condition: RuleCondition) => comparisonWords(condition);

// The words of a test on an age or a period, or null for another test. An older date gives a longer period, so the words turn the operator
// around. The words of an age have full years, so an operator that Assist does not write for an age gives null.
function periodWords(subject: Words, condition: RuleCondition): Words | null {
  const limit = readDateLimit(condition.testValue);
  if (limit === null || !condition.operator.known) return null;
  const { unit, count, at, isNextDay } = limit;
  const { name } = condition.operator;
  // "On the next day or later" is "after the day", and "before the next day" is "on the day or earlier".
  const operator = isNextDay ? ({ Greater_Than_Or_EqualTo: "Greater_Than", Less_Than: "Less_Than_Or_Equal_To" } as const)[name as string] : name;
  if (unit === "Years") {
    if (operator !== "Greater_Than" && operator !== "Less_Than_Or_Equal_To") return null;
    const [first, ...rest] = subject;
    const age = first?.kind === "text" && first.text === ANSWER_TO ? [text("the age from "), ...rest] : [text("the age from "), ...subject];
    return [...age, ...(operator === "Greater_Than" ? [text(" is under "), value(String(count))] : [text(" is "), value(String(count)), text(" or over")]), text(at === "today" ? " today" : " at the start of the policy")];
  }
  const [number, period] = unit === "Months" && count > 0 && count % 12 === 0 ? [count / 12, "year"] : [count, unit === "Months" ? "month" : "day"];
  const [lead, tail] = { Less_Than: ["more than ", ""], Less_Than_Or_Equal_To: ["", " or more"], Greater_Than: ["less than ", ""], Greater_Than_Or_EqualTo: ["", " or less"] }[operator as string] ?? [];
  if (lead === undefined) return null;
  return [...subject, text(` is ${lead}`), value(`${number} ${period}${number === 1 ? "" : "s"}`), text(`${tail} before ${at === "today" ? "today" : "the start of the policy"}`)];
}

function withComparison(subject: Words | null, condition: RuleCondition): Words | null {
  const period = subject === null ? null : periodWords(subject, condition);
  if (period !== null) return period;
  const rest = comparison(condition);
  return subject === null || rest === null ? null : [...subject, ...rest];
}

// The subject of a condition: what the condition compares. Null when the parameters give no subject.
type Subject = (p: ReadonlyMap<string, string>, names: QuestionTexts) => Words | null;

const ANSWER_TO = "the answer to ";

// "the answer to <column> in <question>". The column text is the text of "<question>_<column>".
const columnNameSubject: Subject = (p, names) => {
  const parent = p.get("QuestionName");
  const child = p.get("ColumnName");
  if (!parent || !child) return null;
  const column = names.get(`${parent}_${child}`);
  const columnPart: WordPart = column ? { kind: "question", text: column } : { kind: "name", text: child };
  return [text(ANSWER_TO), columnPart, text(" in "), question(parent, names)];
};

// "the answer in column index <n> of <question>". The index base is not known, so the words give the index only.
const columnIndexSubject: Subject = (p, names) => {
  const table = p.get("QuestionName");
  const index = p.get("ColumnIndex");
  if (!table || !index) return null;
  return [text("the answer in column index "), value(index), text(" of "), question(table, names)];
};

const answerSubject: Subject = (p, names) => {
  const name = p.get("QuestionName");
  return name ? [text(ANSWER_TO), question(name, names)] : null;
};

const rowCountSubject: Subject = (p, names) => {
  const name = p.get("QuestionName");
  return name ? [text("the number of rows in "), question(name, names)] : null;
};

// The key of QuestionTexts for the column of a total, because the rule has only the place of the column. A caller that knows the columns
// adds these keys (src/domain/build/rules/review-signs.ts). No form name has a "#".
export const columnTotalName = (table: string, index: string) => `${table}#${index}`;

// "the total of <column> in <question>", or "the total of column index <n> of <question>" with no key for the column.
const columnTotalSubject: Subject = (p, names) => {
  const table = p.get("QuestionName");
  const index = p.get("ColumnIndex");
  if (!table || !index) return null;
  const column = names.get(columnTotalName(table, index));
  if (column !== undefined) return [text("the total of "), { kind: "question", text: column }, text(" in "), question(table, names)];
  return [text("the total of column index "), value(index), text(" of "), question(table, names)];
};

function compared(known: readonly string[], subject: Subject): Template<RuleCondition> {
  return { known, words: (p, condition, names) => withComparison(subject(p, names), condition) };
}

const byColumnName = compared(["QuestionName", "ColumnName"], columnNameSubject);
const byColumnIndex = compared(["QuestionName", "ColumnIndex"], columnIndexSubject);

// Reading FORMULA_RESULT: the formula gives a value, and the condition compares it with the test value.
// A formula that gives true or false, with Equal_To true, shows the formula words alone. Not_Equal_To true says
// "it is not true that". Each other case names the result and the comparison. A refused formula gives null.
const formula: Template<RuleCondition> = {
  known: ["FormulaOne"],
  words: (p, condition, names) => {
    const source = p.get("FormulaOne");
    if (!source || !condition.operator.known) return null;
    const parsed = parseFormula(source);
    if (!parsed.ok) return null;
    const words = formulaWords(parsed.tree, names);
    if (words === null) return null;
    const testValue = (condition.testValue ?? "").trim().toLowerCase();
    if (isTest(parsed.tree) && testValue === "true") {
      if (condition.operator.name === "Equal_To") return words;
      if (condition.operator.name === "Not_Equal_To") return [text("it is not true that "), ...words];
    }
    const subject = isSingle(parsed.tree) ? words : [text("the result of ("), ...words, text(")")];
    return withComparison(subject, condition);
  },
};

// The supported condition types of the slice 3 spec.
// The words start in lower case, so that the summary can join them. conditionWords adds the capital.
const CONDITIONS: Readonly<Record<string, Template<RuleCondition>>> = {
  // TestValueHidden is not in known. With the text of the test value it is left out, and with another text it gives no words
  // (reading GET_ANSWER).
  "Get Answer": compared(["QuestionName"], answerSubject),
  "Get Multipage Child (by name)": byColumnName,
  "Get Table Column (by name)": byColumnName,
  "Get Table Column": byColumnIndex,
  "Get Multipage": byColumnIndex,
  "Table Row Count": compared(["QuestionName"], rowCountSubject),
  // No saved rule uses this type. The rule engine reads these two parameters (EndorsementGetTableColumnTotalWrapper).
  "Table Column Total": compared(["QuestionName", "ColumnIndex"], columnTotalSubject),
  "Always Run": { known: [], words: () => [text("always true")] },
  Formula: formula,
};

// The subjects of the condition types that compare one value of the case. The trace words the value with them.
const SUBJECTS: Readonly<Record<string, { known: readonly string[]; subject: Subject }>> = {
  "Get Answer": { known: ["QuestionName"], subject: answerSubject },
  "Get Multipage Child (by name)": { known: ["QuestionName", "ColumnName"], subject: columnNameSubject },
  "Get Table Column (by name)": { known: ["QuestionName", "ColumnName"], subject: columnNameSubject },
  "Get Table Column": { known: ["QuestionName", "ColumnIndex"], subject: columnIndexSubject },
  "Get Multipage": { known: ["QuestionName", "ColumnIndex"], subject: columnIndexSubject },
  "Table Row Count": { known: ["QuestionName"], subject: rowCountSubject },
};

// The subject of a condition with a capital, such as "The answer to “Shop type”". Null for a type with no subject.
export function conditionSubject(condition: RuleCondition, names: QuestionTexts): Words | null {
  const type = condition.conditionTypeName;
  const entry = type !== null && Object.hasOwn(SUBJECTS, type) ? SUBJECTS[type] : undefined;
  if (!entry) return null;
  const words = apply({ known: entry.known, words: (p) => entry.subject(p, names) }, meaningParameters(condition), condition, names);
  return words === null ? null : capitalize(words);
}

const ALWAYS_RUN = "Always Run";

function lowerConditionWords(condition: RuleCondition, names: QuestionTexts): Words | null {
  if (condition.conditionTypeName === null) return null;
  return apply(CONDITIONS[condition.conditionTypeName], meaningParameters(condition), condition, names);
}

export function conditionWords(condition: RuleCondition, names: QuestionTexts): Words | null {
  const words = lowerConditionWords(condition, names);
  return words === null ? null : capitalize(words);
}

// An action template gives the full words for the open rule and a short form for the summary.
type ActionPhrases = { full: Words; short: Words };

function authority(p: ReadonlyMap<string, string>): Words {
  const level = p.get("AuthLevel");
  return level ? [text(", at authority level "), value(level)] : [];
}

function setTo(subject: Words, to: string | undefined): ActionPhrases | null {
  if (!to) return null;
  const words = [text("sets "), ...subject, text(" to "), value(to)];
  return { full: words, short: words };
}

// "<lead><value>, question <question>". It states the stored values and gives the question no role.
function storedValues(lead: string, stored: string | undefined, name: string | undefined, names: QuestionTexts): ActionPhrases | null {
  if (!stored || !name) return null;
  const words = [text(lead), amount(stored), text(", question "), question(name, names)];
  return { full: words, short: words };
}

// The flag of a document action as yes or no. Another value gives undefined. The engine takes only the text "True" as yes (documentFlag),
// so "true" is no, and the words also name the stored value.
function yesNo(raw: string | undefined): string | null | undefined {
  if (raw === undefined) return null;
  if (documentFlag(raw)) return "yes";
  const lower = raw.toLowerCase();
  if (lower === "false") return "no";
  return lower === "true" ? `no (the rule has “${raw}”)` : undefined;
}

// The action types that query D lists, with their parameters. Set Rate, Set Excess, and Send Email are not
// in this list: scheme 71616 does not use them, so their parameter names are not known.
// The Reason of Refer and Decline shows in the raw form only.
const ACTIONS: Readonly<Record<string, { known: readonly string[]; phrases: (p: ReadonlyMap<string, string>, names: QuestionTexts, action: RuleAction) => ActionPhrases | null }>> = {
  Refer: {
    known: ["Reason", "AuthLevel"],
    phrases: (p) => ({ full: [text("refers the case to an underwriter"), ...authority(p)], short: [text("refers")] }),
  },
  Decline: {
    known: ["Reason", "AuthLevel"],
    phrases: (p) => ({ full: [text("declines the case"), ...authority(p)], short: [text("declines")] }),
  },
  "Set Answer": {
    known: ["QuestionName", "AnswerValue"],
    phrases: (p, names) => {
      const name = p.get("QuestionName");
      return name ? setTo([question(name, names)], p.get("AnswerValue")) : null;
    },
  },
  "Include Endorsement": {
    known: ["EndorsementValue"],
    phrases: (p) => {
      const id = p.get("EndorsementValue");
      if (!id) return null;
      const words = [text("adds endorsement "), value(id)];
      return { full: words, short: words };
    },
  },
  "Remove Endorsement": {
    known: ["EndorsementValue"],
    phrases: (p) => {
      const id = p.get("EndorsementValue");
      if (!id) return null;
      const words = [text("removes endorsement "), value(id)];
      return { full: words, short: words };
    },
  },
  // QuestionName1 has a value on 9 of 13 uses. Its purpose is not known, so it is not in known.
  // No source says what QuestionName does in Set Cover or Set Fee, so the words state the stored values only.
  "Set Cover": {
    known: ["QuestionName", "Cover"],
    phrases: (p, names) => storedValues("sets cover to ", p.get("Cover"), p.get("QuestionName"), names),
  },
  "Set Fee": {
    known: ["QuestionName", "Fee"],
    phrases: (p, names) => storedValues("sets a fee of ", p.get("Fee"), p.get("QuestionName"), names),
  },
  "Set Risk Group Commission": {
    known: ["RiskGroup", "Commission"],
    phrases: (p) => {
      const group = p.get("RiskGroup");
      return group ? setTo([text("the commission of risk group "), value(group)], p.get("Commission")) : null;
    },
  },
  "Set Risk Group Insurer Commission": {
    known: ["RiskGroup", "Commission"],
    phrases: (p) => {
      const group = p.get("RiskGroup");
      return group ? setTo([text("the insurer commission of risk group "), value(group)], p.get("Commission")) : null;
    },
  },
  "Generate Document": {
    known: ["DocumentName", "EmailTemplateSystemName", "SendEmail", "Visible"],
    phrases: (p, _names, action) => {
      const name = p.get("DocumentName");
      const send = yesNo(p.get("SendEmail"));
      const visible = yesNo(p.get("Visible"));
      if (!name || send === undefined || visible === undefined) return null;
      const document = [text("generates document "), value(name)];
      // The map has no empty value. With an empty SendEmail the engine sends no email, and with no value it sends one.
      const isEmpty = send === null && action.parameters.some((item) => item.name === SEND_EMAIL && item.value !== null);
      const email = documentEmail([...(isEmpty ? [{ name: SEND_EMAIL, value: "" }] : []), ...[...p].map(([key, stored]) => ({ name: key, value: stored }))]);
      const short = email.sends ? [...document, text(", sends email")] : document;
      const template = send === null ? undefined : p.get("EmailTemplateSystemName");
      const full = [
        ...document,
        ...(template ? [text(", with email template "), value(template)] : []),
        ...(send === null ? [text(", "), ...email.words] : [text(`, send email ${send}`)]),
        ...(visible ? [text(`, visible ${visible}`)] : []),
      ];
      return { full, short };
    },
  },
};

function actionPhrases(action: RuleAction, names: QuestionTexts): ActionPhrases | null {
  if (action.actionTypeName === null) return null;
  const template = ACTIONS[action.actionTypeName];
  if (!template) return null;
  const p = filled(action.parameters);
  if (p === null) return null;
  for (const name of p.keys()) if (!template.known.includes(name)) return null;
  return template.phrases(p, names, action);
}

export function actionWords(action: RuleAction, names: QuestionTexts): Words | null {
  const phrases = actionPhrases(action, names);
  return phrases === null ? null : capitalize(phrases.full);
}

// "a", "a and b", "a, b and c".
function joinList(items: readonly Words[]): Words {
  const out: WordPart[] = [];
  items.forEach((item, index) => {
    if (index > 0) out.push(text(index === items.length - 1 ? " and " : ", "));
    out.push(...item);
  });
  return out;
}

// The rule in one line: the actions, then "when" and the conditions.
// Reading ALL_CONDITIONS: the conditions join with "and". An Always Run condition adds nothing beside another condition.
// Null when one condition or one action has no words, so the summary never leaves a part out.
export function ruleSummary(rule: Rule, names: QuestionTexts): Words | null {
  const actions: Words[] = [];
  for (const action of rule.actions) {
    const phrases = actionPhrases(action, names);
    if (phrases === null) return null;
    actions.push(phrases.short);
  }
  const clauses: Words[] = [];
  let alwaysRun = false;
  for (const condition of rule.conditions) {
    const words = lowerConditionWords(condition, names);
    if (words === null) return null;
    if (condition.conditionTypeName === ALWAYS_RUN) alwaysRun = true;
    else clauses.push(words);
  }
  const did = actions.length === 0 ? [text("takes no action")] : joinList(actions);
  if (clauses.length > 0) return capitalize([...did, text(" when "), ...joinList(clauses)]);
  if (alwaysRun) return capitalize([text("always "), ...did]);
  return capitalize([...did, text(", with no condition")]);
}

// The raw form: the type, each non-empty parameter value in the order of the response, the operator, and the test value. Parts are three spaces apart. It is for mono text.
export const RAW_GAP = "   ";

function rawValues(parameters: readonly RuleParameter[]): string[] {
  return parameters.flatMap((p) => (p.value === null || p.value.trim() === "" ? [] : [p.value]));
}

export function conditionRaw(condition: RuleCondition): string {
  const type = condition.conditionTypeName ?? `Type ${condition.conditionTypeId}`;
  const operator = condition.operator.known ? condition.operator.name : condition.operator.text;
  const test = condition.testValue === null || condition.testValue.trim() === "" ? [] : [condition.testValue];
  return [type, ...rawValues(condition.parameters), operator, ...test].join(RAW_GAP);
}

export function actionRaw(action: RuleAction): string {
  const type = action.actionTypeName ?? `Type ${action.actionTypeId}`;
  return [type, ...rawValues(action.parameters)].join(RAW_GAP);
}

// The raw values of an action for the open rule, one line for each, with the name of the parameter in SchemeServe:
// "Reason: Two claims". An action with no value gives its type.
export function actionValues(action: RuleAction): string {
  const lines = action.parameters.flatMap(({ name, value: stored }) => (stored === null || stored.trim() === "" ? [] : [name === null ? stored : `${name}: ${stored}`]));
  return lines.length === 0 ? actionRaw(action) : lines.join("\n");
}
