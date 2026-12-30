import type { CoverField } from "../ingest/facts";
import { characterCount, SUBMISSION_MAX_CHARACTERS } from "../ingest/submission";
import { buildNameIndex, type NameEntry } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { rowName, type QuoteAnswer } from "./quote-answers";

// A quote request (slice 5 Task 21): the JSON body of a POST /quote/ call, such as a body from Postman. Code reads it
// with no model call. The shape is Core's NewQuoteRequest (QA/Models/CaseRecordCreation/NewQuoteRequest.cs:10-20), with
// Answers of {questionName, value} (QA/Models/Answer.cs:15-16). Key names match with no regard to case, as ASP.NET
// binding does.
// Task 25: a body with CaseId and no SchemeId is the body of POST /quote/adjustment (AdjustmentRequest.cs:14-17) or of
// POST /quote/renewal (RenewalRequest.cs:13). The two shapes overlap, so the purpose that the person picked decides. The
// CaseId must be the open case. Assist never opens another case from the body.
// The body and its answers stay in React state only. A refusal holds answer names and ids only, never a value.

// cover holds the cover dates as written. requestIssues checks their form. coverNotText names each cover date that is
// present but not a string, such as a number. Core binds DateTime? (NewQuoteRequest.cs:16-17), so such a date fails in
// Postman. Assist gives it an issue and never sends it. clientId and agentId are the ids as written, when
// they are whole numbers. nullNames are the names of the answers whose value is null. Assist leaves them out.
// kind is the purpose that the person picked. schemeId is the open scheme. caseId is the CaseId of an adjustment or a
// renewal body, which is the open case. ClientId and AgentId are for new business only. Core's adjustment and renewal
// models do not have them, so unusedIds names each one that such a body has, and Assist reads no id from it.
export type QuoteRequest = {
  kind: RequestPurpose;
  schemeId: number;
  caseId?: number;
  answers: QuoteAnswer[];
  nullNames: string[];
  cover: { inceptionDate?: string; expiryDate?: string };
  coverNotText?: CoverField[];
  clientId?: number;
  agentId?: number;
  unusedIds?: IdField[];
};

// The ids of a new business body that an adjustment or a renewal body does not use.
export type IdField = "clientId" | "agentId";

// The refusals of the whole file. position counts the answers from 1. given is the SchemeId or the CaseId of the body
// as an id. A SchemeId or a CaseId that is not an id gives "not-scheme-id" or "not-case-id", which holds no value of the
// body. other-case has no open when no case is open. pick-case-purpose is a body for the open case with New business
// picked. pick-new-business is a body with a SchemeId with Adjustment or Renewal picked.
export type QuoteRequestRefusal =
  | { kind: "not-json" }
  | { kind: "not-object" }
  | { kind: "too-long" }
  | { kind: "both-ids" }
  | { kind: "no-ids" }
  | { kind: "other-scheme"; given: number; open: number }
  | { kind: "not-scheme-id" }
  | { kind: "pick-new-business" }
  | { kind: "other-case"; given: number; open?: number }
  | { kind: "not-case-id" }
  | { kind: "pick-case-purpose"; caseId: number }
  | { kind: "no-answers" }
  | { kind: "no-name"; position: number }
  | { kind: "value"; name: string }
  | { kind: "duplicate"; names: string[] }
  // A .json file in a drop of several files. The drop gives this refusal. A quote request goes on its own.
  | { kind: "with-other-files" };

export type QuoteRequestResult = { ok: true; request: QuoteRequest } | { ok: false; refusal: QuoteRequestRefusal };

// What the body is read against: the open scheme, the open case, and the purpose that the person picked. With no
// purpose, the purpose is new business.
export type QuoteRequestContext = { schemeId: number; caseId?: number; purpose?: RequestPurpose };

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
  const kind = readKind(parsed, context);
  if (!kind.ok) return kind;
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
  const request: QuoteRequest = { kind: kind.purpose, schemeId: context.schemeId, answers, nullNames, cover };
  if (kind.caseId !== undefined) request.caseId = kind.caseId;
  if (coverNotText.length > 0) request.coverNotText = coverNotText;
  const ids = { clientId: field(parsed, "ClientId"), agentId: field(parsed, "AgentId") };
  if (kind.purpose === "new-business") {
    const clientId = idOf(ids.clientId);
    const agentId = idOf(ids.agentId);
    if (clientId !== undefined) request.clientId = clientId;
    if (agentId !== undefined) request.agentId = agentId;
  } else {
    const unused = (["clientId", "agentId"] as const).filter((name) => present(ids[name]));
    if (unused.length > 0) request.unusedIds = unused;
  }
  return { ok: true, request };
}

type Kind = { ok: true; purpose: RequestPurpose; caseId?: number };

// The kind of the body from its ids and the purpose that the person picked (spec, Kind and purpose). A body with
// SchemeId and no CaseId is new business. A body with CaseId and no SchemeId is an adjustment or a renewal of the open
// case. A body with both ids, or with neither, is refused.
function readKind(body: Record<string, unknown>, context: QuoteRequestContext): Kind | { ok: false; refusal: QuoteRequestRefusal } {
  const purpose = context.purpose ?? "new-business";
  const schemeValue = field(body, "SchemeId");
  const caseValue = field(body, "CaseId");
  if (present(schemeValue) && present(caseValue)) return { ok: false, refusal: { kind: "both-ids" } };
  if (present(schemeValue)) {
    const given = idOf(schemeValue);
    if (given === undefined) return { ok: false, refusal: { kind: "not-scheme-id" } };
    if (given !== context.schemeId) return { ok: false, refusal: { kind: "other-scheme", given, open: context.schemeId } };
    if (purpose !== "new-business") return { ok: false, refusal: { kind: "pick-new-business" } };
    return { ok: true, purpose };
  }
  if (present(caseValue)) {
    const given = idOf(caseValue);
    if (given === undefined) return { ok: false, refusal: { kind: "not-case-id" } };
    if (given !== context.caseId) {
      return { ok: false, refusal: context.caseId === undefined ? { kind: "other-case", given } : { kind: "other-case", given, open: context.caseId } };
    }
    if (purpose === "new-business") return { ok: false, refusal: { kind: "pick-case-purpose", caseId: given } };
    return { ok: true, purpose, caseId: given };
  }
  return { ok: false, refusal: { kind: "no-ids" } };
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

// The purpose of the open submission.
export type RequestPurpose = "new-business" | "adjustment" | "renewal";

// unknown-name: the set has no such name. cover-date: a cover date that Assist cannot read, or that is not a string. same-cell: one body names the
// same cell as <name>_Row<n> and as <name>_Row#<n>. names holds the _Row<n> name first.
// Task 25: renewal-date: a cover date on a renewal body, of any type. Core's renewal model has no date, so the date has
// no effect (RenewalRequest.cs:13). unused-id: a ClientId or an AgentId on an adjustment or a renewal body. Core's
// models for these have no such field (AdjustmentRequest.cs:14-17, RenewalRequest.cs:13).
export type RequestIssue =
  | { key: string; kind: "unknown-name"; name: string }
  | { key: string; kind: "cover-date"; field: CoverField }
  | { key: string; kind: "same-cell"; names: [string, string] }
  | { key: string; kind: "renewal-date"; field: CoverField }
  | { key: string; kind: "expiry-order"; expiry: string; from: string }
  | { key: string; kind: "unused-id"; field: IdField; purpose: "adjustment" | "renewal" };

// The body key of each id that an adjustment or a renewal does not use, for the issue text.
export const ID_KEYS: Readonly<Record<IdField, string>> = { clientId: "ClientId", agentId: "AgentId" };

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

// The names that the set does not have, in the order given.
export function namesNotIn(set: QuestionSet, names: Iterable<string>): string[] {
  const known = knownNames(set);
  return [...names].filter((name) => !isKnown(name, known));
}

// The issues of a read body against the published set, in the order of the body: the names, then the cover dates, then
// the ids that Core does not use. purpose is the purpose of the load.
// today (yyyy-MM-dd) gives the issue expiry-order of an adjustment: a readable ExpiryDate on or before the readable
// InceptionDate, or on or before today when the body has no InceptionDate. Core writes the expiry with no check
// (CaseRecordCreationService.cs:2301-2304). With no today, Assist does not give this issue.
export function requestIssues(request: QuoteRequest, set: QuestionSet, purpose: RequestPurpose, today?: string): RequestIssue[] {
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
    if (purpose === "renewal") {
      if (notText || value !== undefined) issues.push({ key: `renewal-date:${field}`, kind: "renewal-date", field });
    } else if (notText || (value !== undefined && readCoverDate(value) === null)) {
      issues.push({ key: `date:${field}`, kind: "cover-date", field });
    }
  }
  if (purpose === "adjustment") {
    const { inceptionDate, expiryDate } = requestCover(request);
    const from = inceptionDate ?? today;
    if (expiryDate !== undefined && from !== undefined && expiryDate <= from) issues.push({ key: "expiry-order:expiryDate", kind: "expiry-order", expiry: expiryDate, from });
  }
  if (purpose !== "new-business") {
    for (const field of request.unusedIds ?? []) issues.push({ key: `unused:${field}`, kind: "unused-id", field, purpose });
  }
  return issues;
}

// True when the read body fits the start: its kind is the purpose, and its CaseId is the case of the adjustment or the
// renewal. useIngest checks this before the load, so Assist never switches the case from the body.
export function requestFitsStart(request: QuoteRequest, start: { purpose: RequestPurpose; caseId?: number }): boolean {
  return request.kind === start.purpose && request.caseId === start.caseId;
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
// Core drops that form on the write. A cover-date, renewal-date, expiry-order, or unused-id issue leaves out no answer.
// Leave out on expiry-order sends no ExpiryDate (expiryLeftOut).
// True when the person left out the ExpiryDate of an adjustment body for its expiry-order issue.
export function expiryLeftOut(leftOut: ReadonlySet<string>): boolean {
  return leftOut.has("expiry-order:expiryDate");
}

export function leftOutNames(issues: readonly RequestIssue[], leftOut: ReadonlySet<string>): string[] {
  return issues.flatMap((issue) => {
    if (!leftOut.has(issue.key)) return [];
    if (issue.kind === "unknown-name") return [issue.name];
    if (issue.kind === "same-cell") return [issue.names[0]];
    return [];
  });
}
