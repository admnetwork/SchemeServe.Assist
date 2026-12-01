import type { CoverField } from "../ingest/facts";
import { characterCount, SUBMISSION_MAX_CHARACTERS } from "../ingest/submission";
import { buildNameIndex, type NameEntry } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { rowName, type QuoteAnswer } from "./quote-answers";

// A quote request (slice 5 Task 21): the JSON body of a POST /quote/ call, such as a body from Postman. Code reads it
// with no model call. The shape is Core's NewQuoteRequest (QA/Models/CaseRecordCreation/NewQuoteRequest.cs:10-20), with
// Answers of {questionName, value} (QA/Models/Answer.cs:15-16). Key names match with no regard to case, as ASP.NET
// binding does.
// In this task a body with CaseId is refused. Adjustment and renewal bodies come in Task 25.
// The body and its answers stay in React state only. A refusal holds answer names and ids only, never a value.

// cover holds the cover dates as written. requestIssues checks their form. coverNotText names each cover date that is
// present but not a string, such as a number. Core binds DateTime? (NewQuoteRequest.cs:16-17), so such a date fails in
// Postman. Assist gives it an issue and never sends it. clientId and agentId are the ids as written, when
// they are whole numbers. nullNames are the names of the answers whose value is null. Assist leaves them out.
export type QuoteRequest = {
  kind: "new-business";
  schemeId: number;
  answers: QuoteAnswer[];
  nullNames: string[];
  cover: { inceptionDate?: string; expiryDate?: string };
  coverNotText?: CoverField[];
  clientId?: number;
  agentId?: number;
};

// The refusals of the whole file. position counts the answers from 1. given is the SchemeId of the body as an id. A
// SchemeId that is not an id gives "not-scheme-id", which holds no value of the body.
export type QuoteRequestRefusal =
  | { kind: "not-json" }
  | { kind: "not-object" }
  | { kind: "too-long" }
  | { kind: "case-later" }
  | { kind: "no-scheme" }
  | { kind: "other-scheme"; given: number; open: number }
  | { kind: "not-scheme-id" }
  | { kind: "no-answers" }
  | { kind: "no-name"; position: number }
  | { kind: "value"; name: string }
  | { kind: "duplicate"; names: string[] }
  // A .json file in a drop of several files. The drop gives this refusal. A quote request goes on its own.
  | { kind: "with-other-files" };

export type QuoteRequestResult = { ok: true; request: QuoteRequest } | { ok: false; refusal: QuoteRequestRefusal };

// What the body is read against: the open scheme.
export type QuoteRequestContext = { schemeId: number };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The value of a key with no regard to case. The first key that matches gives the value.
function field(object: Record<string, unknown>, name: string): unknown {
  const wanted = name.toLowerCase();
  for (const key of Object.keys(object)) if (key.toLowerCase() === wanted) return object[key];
  return undefined;
}

function present(value: unknown): boolean {
  return value !== undefined && value !== null;
}

// An id as Core binds it: Newtonsoft reads an int from a number or from a string of digits.
function idOf(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  if (typeof value === "string" && /^\d{1,15}$/.test(value)) return Number(value);
  return undefined;
}

function refuse(refusal: QuoteRequestRefusal): QuoteRequestResult {
  return { ok: false, refusal };
}

export function parseQuoteRequest(text: string, context: QuoteRequestContext): QuoteRequestResult {
  if (characterCount(text) > SUBMISSION_MAX_CHARACTERS) return refuse({ kind: "too-long" });
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return refuse({ kind: "not-json" });
  }
  if (!isObject(parsed)) return refuse({ kind: "not-object" });
  if (present(field(parsed, "CaseId"))) return refuse({ kind: "case-later" });
  const schemeId = field(parsed, "SchemeId");
  if (!present(schemeId)) return refuse({ kind: "no-scheme" });
  const given = idOf(schemeId);
  if (given === undefined) return refuse({ kind: "not-scheme-id" });
  if (given !== context.schemeId) return refuse({ kind: "other-scheme", given, open: context.schemeId });
  const list = field(parsed, "Answers");
  if (!Array.isArray(list)) return refuse({ kind: "no-answers" });

  const answers: QuoteAnswer[] = [];
  const nullNames: string[] = [];
  const seen = new Map<string, string>();
  for (const [index, item] of list.entries()) {
    const name = isObject(item) ? field(item, "questionName") : undefined;
    if (!isObject(item) || typeof name !== "string" || name === "") return refuse({ kind: "no-name", position: index + 1 });
    const earlier = seen.get(name.toLowerCase());
    if (earlier !== undefined) return refuse({ kind: "duplicate", names: [earlier, name] });
    seen.set(name.toLowerCase(), name);
    // A missing value binds as null in Core.
    const value = field(item, "value");
    if (value === undefined || value === null) nullNames.push(name);
    else if (typeof value === "string") answers.push({ questionName: name, value });
    else return refuse({ kind: "value", name });
  }

  const cover: QuoteRequest["cover"] = {};
  const inception = field(parsed, "InceptionDate");
  const expiry = field(parsed, "ExpiryDate");
  const coverNotText: CoverField[] = [];
  for (const [name, value] of [["inceptionDate", inception], ["expiryDate", expiry]] as const) {
    if (typeof value === "string") cover[name] = value;
    else if (present(value)) coverNotText.push(name);
  }
  const request: QuoteRequest = { kind: "new-business", schemeId: context.schemeId, answers, nullNames, cover };
  if (coverNotText.length > 0) request.coverNotText = coverNotText;
  const clientId = idOf(field(parsed, "ClientId"));
  const agentId = idOf(field(parsed, "AgentId"));
  if (clientId !== undefined) request.clientId = clientId;
  if (agentId !== undefined) request.agentId = agentId;
  return { ok: true, request };
}

// The note of a read body: the count of answers read, and the names of the answers left out with a null value.
export function requestNote(request: QuoteRequest): string {
  const count = request.answers.length;
  const read = `${count} ${count === 1 ? "answer" : "answers"} read.`;
  if (request.nullNames.length === 0) return read;
  return `${read} Left out, because the value is null: ${request.nullNames.join(", ")}.`;
}

// Slice 5 Task 22: the issues that block Confirm. requestIssues runs after the load, because the unknown-name check
// needs the published set. Each issue has a key. The person can leave out each issue, and undo it, in React state only.
// An issue holds answer names only, never a value.

// The purpose of the open submission. Task 25 adds the issue of a cover date on a renewal body.
export type RequestPurpose = "new-business" | "adjustment" | "renewal";

// unknown-name: the set has no such name. cover-date: a cover date that Assist cannot read, or that is not a string. same-cell: one body names the
// same cell as <name>_Row<n> and as <name>_Row#<n>. names holds the _Row<n> name first.
export type RequestIssue =
  | { key: string; kind: "unknown-name"; name: string }
  | { key: string; kind: "cover-date"; field: CoverField }
  | { key: string; kind: "same-cell"; names: [string, string] };

// The body key of each cover date, for the issue text.
export const COVER_KEYS: Readonly<Record<CoverField, string>> = { inceptionDate: "InceptionDate", expiryDate: "ExpiryDate" };

const ROW_SUFFIX = /_Row#?\d+$/i;
const PLAIN_ROW_SUFFIX = /_Row\d+$/i;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MIDNIGHT = /^(\d{4}-\d{2}-\d{2})T00:00:00(?:\.\d+)?Z?$/;

// True when the date is in the calendar.
function inCalendar(date: string): boolean {
  const match = DATE.exec(date);
  if (match === null) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const value = new Date(Date.UTC(year, month - 1, day));
  return value.getUTCFullYear() === year && value.getUTCMonth() === month - 1 && value.getUTCDate() === day;
}

// The cover date as yyyy-MM-dd, or null when Assist cannot read it. Assist reads yyyy-MM-dd, and yyyy-MM-ddT00:00:00
// with an optional fraction and an optional Z. The second form goes out as its date part.
export function readCoverDate(value: string): string | null {
  const date = MIDNIGHT.exec(value)?.[1] ?? value;
  return inCalendar(date) ? date : null;
}

// True when the entry is a cell of a multi-row question: a column, or a generated name of a column. Such a name is
// known only with a row suffix, and a row suffix is known only on such a name.
function isCell(entry: NameEntry): boolean {
  return entry.multiRow && entry.columnIndex !== null && (entry.kind === "column" || entry.kind === "composite");
}

// The names of a set in lower case, from buildNameIndex and the names that Core's serializer adds. cells holds the
// names that take a row suffix. names holds the other names.
function knownNames(set: QuestionSet): { names: Set<string>; cells: Set<string> } {
  const index = buildNameIndex(set);
  const names = new Set<string>();
  const cells = new Set<string>();
  for (const entry of [...index.entries, ...index.addedByCore]) (isCell(entry) ? cells : names).add(entry.name.toLowerCase());
  return { names, cells };
}

// True when the set has the name: a cell with a row suffix, or another name with none.
function isKnown(name: string, known: { names: Set<string>; cells: Set<string> }): boolean {
  const lower = name.toLowerCase();
  const base = lower.replace(ROW_SUFFIX, "");
  return base === lower ? known.names.has(lower) : known.cells.has(base);
}

// The issues of a read body against the published set, in the order of the body: the names, then the cover dates.
// purpose is not read yet. Task 25 uses it for the date on a renewal.
export function requestIssues(request: QuoteRequest, set: QuestionSet, purpose: RequestPurpose): RequestIssue[] {
  void purpose;
  const known = knownNames(set);
  const issues: RequestIssue[] = [];
  // The _Row<n> name of each cell, by its _Row#<n> form in lower case.
  const plainRows = new Map<string, string>();
  for (const { questionName } of request.answers) {
    if (PLAIN_ROW_SUFFIX.test(questionName)) plainRows.set(rowName(questionName).toLowerCase(), questionName);
  }
  for (const { questionName } of request.answers) {
    if (!isKnown(questionName, known)) {
      issues.push({ key: `name:${questionName.toLowerCase()}`, kind: "unknown-name", name: questionName });
    }
    const cell = questionName.toLowerCase();
    const plain = plainRows.get(cell);
    if (plain !== undefined && plain.toLowerCase() !== cell) issues.push({ key: `row:${cell}`, kind: "same-cell", names: [plain, questionName] });
  }
  for (const field of ["inceptionDate", "expiryDate"] as const) {
    const value = request.cover[field];
    const notText = request.coverNotText?.includes(field) ?? false;
    if (notText || (value !== undefined && readCoverDate(value) === null)) issues.push({ key: `date:${field}`, kind: "cover-date", field });
  }
  return issues;
}

// The cover dates to send, as yyyy-MM-dd. A date that Assist cannot read is never sent.
export function requestCover(request: QuoteRequest): Partial<Record<CoverField, string>> {
  const cover: Partial<Record<CoverField, string>> = {};
  for (const field of ["inceptionDate", "expiryDate"] as const) {
    const value = request.cover[field];
    const date = value === undefined ? null : readCoverDate(value);
    if (date !== null) cover[field] = date;
  }
  return cover;
}

// The answer names that leave the draft for the left-out issues. A same-cell issue leaves out the _Row<n> name, because
// Core drops that form on the write. A cover-date issue leaves out no answer.
export function leftOutNames(issues: readonly RequestIssue[], leftOut: ReadonlySet<string>): string[] {
  return issues.flatMap((issue) => {
    if (!leftOut.has(issue.key)) return [];
    if (issue.kind === "unknown-name") return [issue.name];
    if (issue.kind === "same-cell") return [issue.names[0]];
    return [];
  });
}
