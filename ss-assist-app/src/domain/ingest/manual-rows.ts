import { parseControlType, type ControlType } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import type { QuoteAnswer, QuoteDraft } from "../quote/quote-answers";
import { questionsInPlay, type InPlayQuestion, type QuoteType } from "./in-play";
import { quoteScope, setBehaviour, type QuestionBehaviour } from "./set-behaviour";

// The "Required" decision rows of the manual form (slice 5 Task 3). A row is a required question in play that has no
// answer in the body, or a required question in play that the person answered. A question in play by a rule that code
// cannot evaluate is a row too, marked "possibly". The check decides it.
// Source: ../SchemeServe.Core. VD is SchemeServe.QuoteApi/DAL/ValidationData.cs.

// The control of a row. Each kind gives an answer as text, as Core reads it.
export type RowControl =
  | { kind: "options"; options: string[] }
  // A FileLookup question. Its options are the first column of its data lookup. lookupId is null when the question
  // names no id that Assist can read.
  | { kind: "lookup"; lookupId: number | null }
  // A CheckBox. A tick sends "checked", the form that Core stores for a ticked box (VD:244-267). No tick sends nothing.
  | { kind: "tick" }
  | { kind: "date" }
  | { kind: "number" }
  | { kind: "text"; multiline: boolean };

// One answer name of a row. part is the composite part, such as "Postcode", or null for a plain question.
export type RowPart = { name: string; part: string | null };

export type ManualRow = {
  // The name in play, with the row suffix.
  name: string;
  formName: string;
  // The row suffix, such as "_Row#0", or null.
  row: string | null;
  // The row as a person counts it, from 1, or null.
  rowNumber: number | null;
  // The multi-row question of a column, or null.
  parent: string | null;
  pageId: string;
  // The question text from the set. It can hold HTML. The UI shows it as plain text only.
  text: string | null;
  controlType: string | null;
  control: RowControl;
  // The answer names that Core's required rule tests.
  parts: RowPart[];
  inPlay: "yes" | "possibly";
  // The names of parts with no answer, or with an empty answer.
  missing: string[];
  // True when the draft holds an answer of the person for a part.
  byPerson: boolean;
};

export type ManualRowsOptions = {
  // The time that a date token stands for, in a trigger.
  now?: Date;
};

// The largest value of a C# int.
const MAX_ID = 2_147_483_647;

// A FileLookup names its lookup as a plain id, such as "1564". A test parameter can name one as "DATALOOKUP_ID_1564".
const LOOKUP_ID = /^(?:DATALOOKUP_ID_)?([1-9]\d*)$/;

// The id of a data lookup, or null when the text is not a whole number from 1 to MAX_ID.
export function lookupIdOf(raw: string): number | null {
  const match = LOOKUP_ID.exec(raw.trim());
  if (match === null) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id <= MAX_ID ? id : null;
}

const DATE_TYPES: readonly ControlType[] = ["DatePicker", "InceptionDate", "ExpiryDate", "Client.DOB"];

const NUMBER_TYPES: readonly ControlType[] = [
  "Money",
  "Number",
  "Percentage",
  "PercentageOfCover",
  "Kilometre",
  "Metre",
  "Mile",
  "InitialPaymentAmount",
  "FreeTrialMonths",
];

// The types whose answer is Yes or No with no option list in the set.
const YES_NO_TYPES: readonly ControlType[] = ["YesNo", "YesNoDropDown"];

const YES_NO = ["Yes", "No"];

// The parts that Core's required rule tests for a composite type. VD:685-720. Core compares the type of the question,
// not of the column, for Client.Email and Client.EmailAndPassword (VD:712, VD:716), so those two apply to a question only.
export function requiredParts(type: ControlType | null, isColumn: boolean): readonly string[] {
  switch (type) {
    case "Address":
    case "Client.Address":
      return ["AddressLine1", "Postcode"];
    case "AddressNoPostCode":
    case "Client.AddressNoPostCode":
      return ["AddressLine1"];
    case "DvlaLookup":
      return ["Registration"];
    case "EmployersReferenceNumber":
      return ["taxOfficeNumber", "employersReferenceNumber"];
    case "Client.ContactName":
    case "Standard.ContactName":
      return ["Title", "Firstname", "Surname"];
    case "Client.Email":
      return isColumn ? [] : ["Email"];
    case "Client.EmailAndPassword":
      return isColumn ? [] : ["Email", "Password"];
    default:
      return [];
  }
}

// The control of a question. A decision of resolve.ts uses the same control as a row.
export function controlOf(type: ControlType | null, behaviour: QuestionBehaviour | undefined): RowControl {
  const options = behaviour?.options;
  if (type === "CheckBox") return { kind: "tick" };
  if (type === "FileLookup" && options?.kind === "lookup") return { kind: "lookup", lookupId: lookupIdOf(options.lookupId) };
  if (options?.kind === "list") return { kind: "options", options: options.values };
  if (type !== null && YES_NO_TYPES.includes(type)) return { kind: "options", options: [...YES_NO] };
  if (type !== null && DATE_TYPES.includes(type)) return { kind: "date" };
  if (type !== null && NUMBER_TYPES.includes(type)) return { kind: "number" };
  return { kind: "text", multiline: type === "TextArea" };
}

// "_Row#0" gives 1. A row suffix in another form gives null.
function rowNumberOf(row: string | null): number | null {
  const match = row === null ? null : /^_Row#?(\d+)$/i.exec(row);
  return match === null ? null : Number(match[1]) + 1;
}

function behaviourByName(set: QuestionSet, quoteType: QuoteType): Map<string, QuestionBehaviour> {
  const byName = new Map<string, QuestionBehaviour>();
  for (const page of setBehaviour(set, quoteType).pages) {
    for (const question of page.questions) {
      if (!byName.has(question.name)) byName.set(question.name, question);
    }
  }
  return byName;
}

// The rows of the manual form, in set order. answers is the body that quoteAnswers gives, so the defaults count.
// The answer names match with no regard to case, as Core's do (QuoteApi/Models/Answers.cs:60-63).
export function manualRows(
  set: QuestionSet,
  answers: readonly QuoteAnswer[],
  draft: QuoteDraft,
  quoteType: QuoteType,
  options: ManualRowsOptions = {},
): ManualRow[] {
  const values = new Map<string, string>();
  for (const answer of answers) {
    const key = answer.questionName.toLowerCase();
    if (!values.has(key)) values.set(key, answer.value);
  }
  const byPerson = new Set<string>();
  for (const [name, answer] of draft) if (answer.source === "person") byPerson.add(name.toLowerCase());
  const record = Object.fromEntries(answers.map((answer) => [answer.questionName, answer.value]));
  const inPlay = questionsInPlay(set, record, quoteType, { now: options.now });
  const behaviours = behaviourByName(set, quoteType);

  const rows: ManualRow[] = [];
  const add = (question: InPlayQuestion, state: ManualRow["inPlay"]) => {
    if (!question.required) return;
    const type = parseControlType(question.controlType);
    const suffix = question.row ?? "";
    const composite = requiredParts(type, question.parent !== null);
    const parts: RowPart[] =
      composite.length > 0
        ? composite.map((part) => ({ name: `${question.formName}_${part}${suffix}`, part }))
        : [{ name: question.name, part: null }];
    const missing = parts.filter((part) => (values.get(part.name.toLowerCase()) ?? "") === "").map((part) => part.name);
    const answered = parts.some((part) => byPerson.has(part.name.toLowerCase()));
    if (missing.length === 0 && !answered) return;
    const behaviour = behaviours.get(question.formName);
    rows.push({
      name: question.name,
      formName: question.formName,
      row: question.row,
      rowNumber: rowNumberOf(question.row),
      parent: question.parent,
      pageId: question.pageId,
      text: behaviour?.text ?? null,
      controlType: question.controlType,
      control: controlOf(type, behaviour),
      parts,
      inPlay: state,
      missing,
      byPerson: answered,
    });
  };
  // questionsInPlay gives the known and the unknown questions apart, each in the order of the scope. The rows merge
  // them in that order. Array.sort is stable, so the rows of one question keep their order.
  const rank = new Map(quoteScope(set, quoteType).questions.map((scoped, index) => [scoped.name, index]));
  const all = [...inPlay.questions.map((q) => [q, "yes"] as const), ...inPlay.unknown.map((q) => [q, "possibly"] as const)];
  all.sort(([a], [b]) => (rank.get(a.formName) ?? 0) - (rank.get(b.formName) ?? 0));
  for (const [question, state] of all) add(question, state);
  return rows;
}
