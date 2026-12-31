import { DATE_TYPES, parseControlType, type ControlType } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import type { QuoteAnswer, QuoteDraft } from "../quote/quote-answers";
import { questionsInPlay, type InPlayQuestion, type QuoteType } from "./in-play";
import { PLAIN_NUMBER } from "./rule-match";
import { isPlaceholder, quoteScope, setBehaviour, type QuestionBehaviour } from "./set-behaviour";

// The decision rows of the manual form (slice 5 Tasks 3 and 4). A "Required" row is a required question in play that
// has no answer in the body, or a required question in play that the person answered. A question in play by a rule that
// code cannot evaluate is a row too, marked "possibly". The check decides it.
// An "Invalid" row is a question in play that the latest check names, or that an earlier check named and the person
// answered. It is open until the person answers it.
// Source: ../SchemeServe.Core. VD is SchemeServe.QuoteApi/DAL/ValidationData.cs.

// The control of a row. Each kind gives an answer as text, as Core reads it.
export type RowControl =
  | { kind: "options"; options: string[] }
  // A FileLookup question. Its options are the first column of its data lookup. lookupId is null when the question
  // names no id that Assist can read.
  | { kind: "lookup"; lookupId: number | null }
  // A CheckBox. A tick sends "checked", the form that Core stores for a ticked box (VD:244-267). A box that the person did
  // not touch sends nothing. A tick that the person takes off sends an empty value (tick-box.ts).
  | { kind: "tick" }
  | { kind: "date" }
  | { kind: "number" }
  | { kind: "text"; multiline: boolean };

// One answer name of a row. part is the composite part, such as "Postcode", or null for a plain question. label is the
// visible label of a composite part, or null. required is true when Core's required rule tests the part. control is
// the control of this part. A plain question has the row's.
// copies names the other answer names that get the same value: the email confirmation, which the person does not type.
export type RowPart = { name: string; part: string | null; label: string | null; required: boolean; control: RowControl; copies?: string[] };

// The visible label of each composite part.
const PART_LABELS: Readonly<Record<string, string>> = {
  AddressLine1: "Address line 1",
  AddressLine2: "Address line 2",
  TownCity: "Town or city",
  County: "County",
  Postcode: "Postcode",
  Registration: "Registration",
  taxOfficeNumber: "Tax office number",
  employersReferenceNumber: "Employer's reference number",
  Title: "Title",
  Firstname: "First name",
  Surname: "Surname",
  Email: "Email",
  Password: "Password",
};

// The label at the box of a part whose form the label does not show. The reference is written 123/AB12345. The examples are
// those of the question editor of SchemeServe. Core checks only that each part has a value (QuoteApi/DAL/ValidationData.cs:706-710).
const BOX_LABELS: Readonly<Record<string, string>> = {
  taxOfficeNumber: "Tax office number, before the slash, such as 123",
  employersReferenceNumber: "Employer's reference number, after the slash, such as AB12345",
};

// The label of the part that an answer name ends with, such as "Postcode" for "Home_Postcode_Row#0", or null.
export function partLabelOf(name: string): string | null {
  return PART_LABELS[/_([A-Za-z0-9]+)(?:_Row#?\d+)?$/.exec(name)?.[1] ?? ""] ?? null;
}

const TEXT: RowControl = { kind: "text", multiline: false };

// The control of a composite part. Only the Title part of a contact name has options: Core gives the question the
// titles as its options (QuestionSetsApi/BLL/QuestionSetSerializerService.cs:605-620). Core stores each other part as
// text (QuoteApi/BLL/CaseRecordCreationService.cs:1161-1166 copies Title, Firstname, and Surname to the client).
function partControl(part: string, rowControl: RowControl): RowControl {
  if (part === "Title" && rowControl.kind === "options") return rowControl;
  return TEXT;
}

export type ManualRow = {
  // "required" when code finds the row by Core's required rule. "invalid" when only the check names it.
  kind: "required" | "invalid";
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
  // Core's message for the row from the latest check, or null. The UI shows it as plain text only.
  message: string | null;
  // True while the row needs the person: a part is missing, or the latest check names it and the person did not answer.
  open: boolean;
};

export type ManualRowsOptions = {
  // The time that a date token stands for, in a trigger.
  now?: Date;
  // The questions that the latest check names, with Core's message. The names match with no regard to case.
  invalid?: ReadonlyMap<string, string>;
  // Every name that a check named since the load, the latest check included.
  named?: Iterable<string>;
  // True when the latest check is for the current answers. Then a row that it names stays open, answered or not.
  current?: boolean;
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

// Every part of an address or name composite, in the order of Core's template. QCT is
// SchemeServe.QuoteApi/Models/SchemeServeObjects/QuestionControlTypes.cs: Address QCT:193-204, Client.Address
// QCT:222-233, AddressNoPostCode QCT:236-246, Client.AddressNoPostCode QCT:248-257, Client.ContactName QCT:260-269,
// Standard.ContactName QCT:272-281. Another composite type shows the parts that the required rule tests only.
// An email composite shows the Email part, and Password for Client.EmailAndPassword. ConfirmEmail is a copy of Email.
function templateParts(type: ControlType | null): readonly string[] {
  switch (type) {
    case "Client.Email":
      return ["Email"];
    case "Client.EmailAndPassword":
      return ["Email", "Password"];
    case "Address":
    case "Client.Address":
      return ["AddressLine1", "AddressLine2", "TownCity", "County", "Postcode"];
    case "AddressNoPostCode":
    case "Client.AddressNoPostCode":
      return ["AddressLine1", "AddressLine2", "TownCity", "County"];
    case "Client.ContactName":
    case "Standard.ContactName":
      return ["Title", "Firstname", "Surname"];
    default:
      return [];
  }
}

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
  // A placeholder, such as "-select-", is a select prompt. It is never offered as an option.
  if (options?.kind === "list") return { kind: "options", options: options.values.filter((value) => !isPlaceholder(value)) };
  if (type !== null && YES_NO_TYPES.includes(type)) return { kind: "options", options: [...YES_NO] };
  if (type !== null && DATE_TYPES.includes(type)) return { kind: "date" };
  if (type !== null && NUMBER_TYPES.includes(type)) return { kind: "number" };
  return { kind: "text", multiline: type === "TextArea" };
}

// Why the check of SchemeServe would refuse a typed answer of a number or a date control, or null (P24 of slice 19). Core reads
// a number with NumberStyles.Any and the invariant culture (QuoteApi/BLL/RuleEvaluationService.cs:380-384), so commas are
// right and a pound sign is not. A date input gives a year such as 0002 while the person types it.
export function answerFormProblem(control: RowControl, value: string): "number" | "date" | null {
  const text = value.trim();
  if (text === "") return null;
  if (control.kind === "number") return PLAIN_NUMBER.test(text) ? null : "number";
  if (control.kind !== "date") return null;
  const [, year, month, day] = (/^([1-9]\d{3})-(\d{2})-(\d{2})$/.exec(text) ?? []).map(Number);
  const date = new Date(Date.UTC(year ?? NaN, (month ?? NaN) - 1, day));
  return date.getUTCMonth() === month! - 1 && date.getUTCDate() === day ? null : "date";
}

// True when more text can still give the value the right form, such as "-". The row then waits before it shows the problem.
export function canBecomeForm(control: RowControl, value: string): boolean {
  const text = value.trim();
  if (control.kind === "number") return /^[+-]?\.?$/.test(text);
  // The browser gives a date only when each part has a digit. The year is then 0002 for the first digit of 2026.
  return control.kind === "date" && /^0\d{3}-\d{2}-\d{2}$/.test(text);
}

// True when an answer of the person has a form that the check would refuse. Its decision stays open.
export function hasFormProblem(draft: QuoteDraft, parts: readonly RowPart[]): boolean {
  const names = new Map(parts.map((part) => [part.name.toLowerCase(), part]));
  return [...draft].some(([name, answer]) => answer.source === "person" && names.has(name.toLowerCase()) && answerFormProblem(names.get(name.toLowerCase())!.control, answer.value) !== null);
}

// The question of a row or a decision. name is the answer name with the row suffix. row is the suffix, or null.
export type PartSource = { formName: string; name: string; row: string | null; type: ControlType | null; required: boolean; isColumn: boolean };

// The answer names of a row or a decision, with the label, the required flag, and the control of each part. A plain
// question has one part with the given control. A decision of resolve.ts uses the same parts as a row.
export function rowParts(source: PartSource, control: RowControl): RowPart[] {
  const { formName, name, row, type, required, isColumn } = source;
  const suffix = row ?? "";
  const tested = requiredParts(type, isColumn);
  const template = templateParts(type);
  const composite = template.length > 0 ? template : tested;
  if (composite.length === 0) return [{ name, part: null, label: null, required, control }];
  return composite.map((part) => ({
    name: `${formName}_${part}${suffix}`,
    part,
    label: BOX_LABELS[part] ?? PART_LABELS[part] ?? part,
    required: required && tested.includes(part),
    control: partControl(part, control),
    // Core compares <name>_Email with <name>_ConfirmEmail (ValidationData.cs:466-488). For a column it compares
    // <table>_<column>_Email_Row#n with <table>_<column>_ConfirmEmail, which has no row (RuleEvaluationService.cs:171-178).
    // So Core refuses each email in a column, and the copy does not help there.
    ...(part === "Email" ? { copies: [`${formName}_ConfirmEmail${suffix}`] } : {}),
  }));
}

// "_Row#0" gives 1. A row suffix in another form gives null.
export function rowNumberOf(row: string | null): number | null {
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
  const messages = new Map<string, string>();
  for (const [name, message] of options.invalid ?? []) messages.set(name.toLowerCase(), message);
  const named = new Set<string>([...(options.named ?? [])].map((name) => name.toLowerCase()));
  for (const name of messages.keys()) named.add(name);

  const rows: ManualRow[] = [];
  const add = (question: InPlayQuestion, state: ManualRow["inPlay"]) => {
    const type = parseControlType(question.controlType);
    const behaviour = behaviours.get(question.formName);
    const control = controlOf(type, behaviour);
    const parts = rowParts({ formName: question.formName, name: question.name, row: question.row, type, required: question.required, isColumn: question.parent !== null }, control);
    const keys = [question.name, ...parts.map((part) => part.name)].map((name) => name.toLowerCase());
    // Only a part that Core requires can be missing. An empty optional part leaves the row closed.
    const missing = parts.filter((part) => part.required && (values.get(part.name.toLowerCase()) ?? "") === "").map((part) => part.name);
    const answered = parts.some((part) => byPerson.has(part.name.toLowerCase()));
    const required = question.required && (missing.length > 0 || answered);
    const message = keys.map((key) => messages.get(key)).find((item) => item !== undefined) ?? null;
    const wasNamed = keys.some((key) => named.has(key));
    // A named question with no message now stays only when the person answered it, so that the row does not go away.
    const invalid = message !== null || (wasNamed && answered);
    if (!required && !invalid) return;
    rows.push({
      kind: required ? "required" : "invalid",
      name: question.name,
      formName: question.formName,
      row: question.row,
      rowNumber: rowNumberOf(question.row),
      parent: question.parent,
      pageId: question.pageId,
      text: behaviour?.text ?? null,
      controlType: question.controlType,
      control,
      parts,
      inPlay: state,
      missing,
      byPerson: answered,
      message,
      open: missing.length > 0 || hasFormProblem(draft, parts) || (message !== null && (!answered || options.current === true)),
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
