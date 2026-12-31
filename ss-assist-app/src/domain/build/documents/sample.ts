import { COMPOSITE_SUFFIXES, DATE_TYPES, parseControlType, type ControlType } from "../../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../../question-set/types";
import type { RowValue } from "./layout";
import type { CaseItem } from "./tokens";

// Made-up answers for the preview of a document: one client, two properties, and one row in each other table. No value is of a client. The
// preview shows a new policy, so nothing that prints on an adjustment only is in it.

export const SAMPLE_ROWS = 2;

// An answer is as SchemeServe holds it. The name of a part of an address is "<question>_<part>". An answer in a table question is as
// SchemeServe prints it.
type Answers = Readonly<Record<string, string>>;
export type SampleAnswers = { single: Answers; rows: Readonly<Record<string, readonly Answers[]>>; facts: Readonly<Record<CaseItem | "row-endorsements", string>> };

const FACTS: SampleAnswers["facts"] = {
  scheme: "Example scheme",
  reference: "EX-0001",
  insurer: "Example Insurance",
  broker: "Example Brokers",
  "broker-reference": "EB-01",
  start: "01 February 2027",
  effective: "01 May 2027",
  end: "31 January 2028",
  today: "15 January 2027",
  "net-premium": "£1,000.00",
  fee: "£50.00",
  tax: "£120.00",
  "total-premium": "£1,170.00",
  commission: "£100.00",
  "policy-endorsements": "An example endorsement of the policy.",
  "referral-notes": "An example referral note.",
  "row-endorsements": "An example endorsement of this row.",
};

const PARTS: Readonly<Record<string, readonly [string, string]>> = {
  AddressLine1: ["1 Example Street", "2 Sample Road"],
  AddressLine2: ["Example Park", "Sample Park"],
  TownCity: ["Exampleton", "Sampleford"],
  County: ["Exampleshire", "Sampleshire"],
  Postcode: ["AB1 2CD", "EF3 4GH"],
  Title: ["Ms", "Mr"],
  Firstname: ["Alex", "Sam"],
  Surname: ["Example", "Sample"],
};
const VALUES: Readonly<Partial<Record<ControlType, readonly [string, string]>>> = {
  Money: ["250000", "400000"],
  Percentage: ["25", "10"],
  Number: ["10", "20"],
  Kilometre: ["10", "20"],
  Metre: ["10", "20"],
  Mile: ["10", "20"],
  YesNo: ["Yes", "No"],
  YesNoDropDown: ["Yes", "No"],
  CheckBox: ["checked", "checked"],
  Postcode: ["AB1 2CD", "EF3 4GH"],
  TermChoice: ["12-Months", "12-Months"],
  "Client.CompanyName": ["Example Properties Ltd", "Sample Properties Ltd"],
  "Client.BusinessDescription": ["Property owner", "Property owner"],
  "Client.Phone": ["01632 960001", "01632 960002"],
  "Client.MobilePhone": ["07700 900001", "07700 900002"],
  "Client.Email": ["alex@example.com", "sam@example.com"],
};
const DATES = ["2026-06-15", "2025-09-30"] as const;

function valueOf(type: ControlType, options: readonly string[], row: number): string {
  const at = row % 2 === 0 ? 0 : 1;
  const own = VALUES[type];
  if (DATE_TYPES.includes(type)) return DATES[at];
  return (type === "YesNo" || type === "YesNoDropDown" || options.length === 0 ? own?.[at] : options[at % options.length]) ?? own?.[at] ?? "Example answer";
}

// The parts that a document prints. SchemeServe prints an email as one text.
const partsOf = (type: ControlType) => (type === "Client.Email" ? [] : (COMPOSITE_SUFFIXES[type] ?? []).filter((part) => PARTS[part] !== undefined));

function answersOf(item: Question | TableColumn, row: number): [string, string][] {
  const type = parseControlType(item.controlType);
  const name = item.formName ?? "";
  if (type === null) return [[name, "Example answer"]];
  const options = (item.options ?? []).flatMap(({ value }) => (value === null || value.trim() === "" ? [] : [value]));
  const parts = partsOf(type);
  return parts.length === 0 ? [[name, valueOf(type, options, row)]] : parts.map((part) => [`${name}_${part}`, PARTS[part]?.[row % 2 === 0 ? 0 : 1] ?? ""]);
}

const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
const date = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" });

function printed(type: ControlType | null, name: string, answers: Answers): string {
  const parts = type === null ? [] : partsOf(type);
  if (parts.length > 0) return parts.flatMap((part) => answers[`${name}_${part}`] ?? []).join(parts.includes("Surname") ? " " : "\n");
  const answer = answers[name] ?? "";
  if (type === "Money") return money.format(Number(answer));
  if (type === "Percentage") return `${answer}%`;
  if (type === "CheckBox") return answer === "checked" ? "Yes" : answer;
  if (type === "TermChoice") return answer.replace("-", " ");
  return type !== null && DATE_TYPES.includes(type) ? date.format(new Date(`${answer}T00:00:00Z`)) : answer;
}

export function sampleAnswers(set: QuestionSet): SampleAnswers {
  const single: Record<string, string> = {};
  const rows: Record<string, Answers[]> = {};
  for (const question of set.questionPages.flatMap(({ questions }) => questions)) {
    const type = parseControlType(question.controlType);
    const name = question.formName ?? "";
    if (type === "MultiPage") rows[name] = Array.from({ length: SAMPLE_ROWS }, (_, row) => Object.fromEntries(question.columns.flatMap((column) => answersOf(column, row))));
    else if (type === "TableControl") {
      const answers = Object.fromEntries(question.columns.flatMap((column) => answersOf(column, 0)));
      rows[name] = [Object.fromEntries(question.columns.map((column) => [column.formName ?? "", printed(parseControlType(column.controlType), column.formName ?? "", answers)]))];
    } else Object.assign(single, Object.fromEntries(answersOf(question, 0)));
  }
  return { single, rows, facts: FACTS };
}

// The text that a row of a document shows. row is the number of the property, from 0.
export function sampleText(value: RowValue, { single, rows, facts }: SampleAnswers, row = 0): string {
  if (value.kind === "text") return value.text;
  if (value.kind === "case") return facts[value.item];
  return printed(value.controlType, value.name, value.table === null ? single : (rows[value.table]?.[row] ?? {}));
}

export type SampleTable = { headings: string[]; rows: string[][] };
// A table question. SchemeServe leaves out only an excluded column.
export function sampleTable(set: QuestionSet, name: string, answers: SampleAnswers): SampleTable {
  const columns = (set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === name)?.columns ?? []).filter(({ excludeOnDocuments }) => excludeOnDocuments !== true);
  return { headings: columns.map(({ text }) => text ?? ""), rows: (answers.rows[name] ?? []).map((row) => columns.map(({ formName }) => row[formName ?? ""] ?? "")) };
}
