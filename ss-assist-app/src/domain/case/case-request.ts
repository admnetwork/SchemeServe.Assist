// A typed request on cases, as one case action. The model gives the JSON. Code reads it strictly, checks it against
// the curated context, then runs it. The model never gives a status before a change, a record, or a client.
// Spec: docs/specs/done/slice-4-case-status.md, "Requests in words". Plan Task 12.
import { statusAccess } from "./status-access";
import type { EnvironmentName } from "../environments";
import type { ParseIssue } from "../question-set/parse";
import {
  CASE_DATE_TYPES,
  CASE_TYPES,
  READ_ONLY_STATUSES,
  TARGET_STATUSES,
  type CaseDateType,
  type CaseType,
  type ReadOnlyStatus,
  type TargetStatus,
} from "./statuses";

// Sets the filters of the scheme list and reads it. Each field is optional. A date is a calendar date, YYYY-MM-DD.
// A list is a read, so statuses takes all 12 statuses: the 10 targets, then the read-only statuses. Nic decided this
// on 2026-11-26.
export type ListSchemeCasesRequest = {
  kind: "list-scheme-cases";
  statuses?: ListStatus[];
  types?: CaseType[];
  dateType?: CaseDateType;
  from?: string;
  to?: string;
};
export type ListStatus = TargetStatus | ReadOnlyStatus;

// The statuses of a list request: the targets first, then the read-only statuses.
export const LIST_STATUSES: readonly ListStatus[] = [...TARGET_STATUSES, ...READ_ONLY_STATUSES];

export type SearchClientsRequest = { kind: "search-clients"; text: string };
// The case id that the SchemeServe case screen shows.
export type OpenCaseRequest = { kind: "open-case"; caseId: number };
// With no case id, the request is for the open case. It never confirms.
export type ProposeStatusRequest = { kind: "propose-status"; caseId?: number; status: TargetStatus };
export type NoneRequest = { kind: "none"; reason: string };

export type CaseRequest = ListSchemeCasesRequest | SearchClientsRequest | OpenCaseRequest | ProposeStatusRequest | NoneRequest;

export const CASE_REQUEST_KINDS = [
  "list-scheme-cases",
  "search-clients",
  "open-case",
  "propose-status",
  "none",
] as const satisfies readonly CaseRequest["kind"][];

// The longest search text or reason that parseCaseRequest accepts.
export const CASE_REQUEST_TEXT_MAX = 300;

export type ParseCaseRequestResult = { ok: true; request: CaseRequest } | { ok: false; issues: ParseIssue[] };

// The reader. It is strict: an unknown kind, a missing field, an extra field, or a wrong type gives an issue.
// The path starts at "$". A message names the expected shape and never holds a value or a key from the input.
// It never throws.

type Fields = Record<string, unknown>;

function isRecord(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// A calendar date as YYYY-MM-DD that exists, such as 2028-02-29 and not 2026-02-30.
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

class Reader {
  readonly issues: ParseIssue[] = [];

  constructor(private readonly fields: Fields) {}

  issue(key: string, message: string): void {
    this.issues.push({ path: key === "" ? "$" : `$.${key}`, message });
  }

  has(key: string): boolean {
    return this.fields[key] !== undefined;
  }

  // A text that is not blank, with no more than CASE_REQUEST_TEXT_MAX characters.
  text(key: string): string {
    const value = this.fields[key];
    if (typeof value === "string" && value.trim() !== "" && value.length <= CASE_REQUEST_TEXT_MAX) return value;
    this.issue(key, `expected a text that is not blank, with no more than ${CASE_REQUEST_TEXT_MAX} characters`);
    return "";
  }

  // A case id: a safe integer from 1.
  caseId(key: string): number {
    const value = this.fields[key];
    if (typeof value === "number" && Number.isSafeInteger(value) && value >= 1) return value;
    this.issue(key, "expected an integer from 1");
    return 0;
  }

  date(key: string): string {
    const value = this.fields[key];
    if (isCalendarDate(value)) return value;
    this.issue(key, "expected a date as YYYY-MM-DD");
    return "";
  }

  oneOf<T extends string>(key: string, values: readonly T[]): T {
    const value = this.fields[key];
    if (typeof value === "string" && (values as readonly string[]).includes(value)) return value as T;
    this.issue(key, `expected one of ${values.join(", ")}`);
    return values[0];
  }

  // A list of at least one item, each from values, with no repeated item.
  someOf<T extends string>(key: string, values: readonly T[]): T[] {
    const value = this.fields[key];
    const known = (item: unknown) => typeof item === "string" && (values as readonly string[]).includes(item);
    if (Array.isArray(value) && value.length > 0 && value.every(known) && new Set(value).size === value.length) return [...value] as T[];
    this.issue(key, `expected a list of one or more of ${values.join(", ")}, with no repeated item`);
    return [];
  }

  // The keys of the object must be in the list.
  only(keys: readonly string[]): void {
    const allowed = new Set(["kind", ...keys]);
    if (Object.keys(this.fields).some((key) => !allowed.has(key))) this.issue("", "has a field that the kind does not allow");
  }
}

function readList(r: Reader): ListSchemeCasesRequest {
  r.only(["statuses", "types", "dateType", "from", "to"]);
  const request: ListSchemeCasesRequest = { kind: "list-scheme-cases" };
  if (r.has("statuses")) request.statuses = r.someOf("statuses", LIST_STATUSES);
  if (r.has("types")) request.types = r.someOf("types", CASE_TYPES);
  if (r.has("dateType")) request.dateType = r.oneOf("dateType", CASE_DATE_TYPES);
  if (r.has("from")) request.from = r.date("from");
  if (r.has("to")) request.to = r.date("to");
  return request;
}

function readProposeStatus(r: Reader): ProposeStatusRequest {
  r.only(["caseId", "status"]);
  const status = r.oneOf("status", TARGET_STATUSES);
  return r.has("caseId") ? { kind: "propose-status", caseId: r.caseId("caseId"), status } : { kind: "propose-status", status };
}

function read(r: Reader, kind: CaseRequest["kind"]): CaseRequest {
  switch (kind) {
    case "list-scheme-cases":
      return readList(r);
    case "search-clients":
      r.only(["text"]);
      return { kind, text: r.text("text") };
    case "open-case":
      r.only(["caseId"]);
      return { kind, caseId: r.caseId("caseId") };
    case "propose-status":
      return readProposeStatus(r);
    case "none":
      r.only(["reason"]);
      return { kind, reason: r.text("reason") };
  }
}

function parseValue(value: unknown): ParseCaseRequestResult {
  if (!isRecord(value)) return { ok: false, issues: [{ path: "$", message: "expected an object" }] };
  const kind = value.kind;
  if (typeof kind !== "string" || !(CASE_REQUEST_KINDS as readonly string[]).includes(kind)) {
    return { ok: false, issues: [{ path: "$.kind", message: `expected one of ${CASE_REQUEST_KINDS.join(", ")}` }] };
  }
  const reader = new Reader(value);
  const request = read(reader, kind as CaseRequest["kind"]);
  return reader.issues.length === 0 ? { ok: true, request } : { ok: false, issues: reader.issues };
}

// Read one CaseRequest from untrusted input: a parsed JSON value, or JSON text. It never throws.
export function parseCaseRequest(input: unknown): ParseCaseRequestResult {
  let value = input;
  if (typeof input === "string") {
    try {
      value = JSON.parse(input);
    } catch {
      return { ok: false, issues: [{ path: "$", message: "expected JSON text" }] };
    }
  }
  try {
    return parseValue(value);
  } catch {
    // A getter or a proxy in the input can throw.
    // The issue holds fixed text only.
    return { ok: false, issues: [{ path: "$", message: "could not be read" }] };
  }
}

// The context that a CaseRequest must agree with. The browser builds it from its own state.
export type CaseRequestContext = {
  environment: EnvironmentName;
  // False for a read-only session, which is the own login on live (session.ts, openSession). Only this field decides
  // whether a status change can go on. The environment does not.
  canWrite: boolean;
  // The access group of the session. It decides which status the user can ask for (status-access.ts).
  accessGroup: string | undefined;
  // The open scheme, or null when no scheme is open.
  schemeId: number | null;
  // The open case, or null when no case is open.
  caseId: number | null;
};

export type CheckCaseRequestResult = { ok: true; request: CaseRequest } | { ok: false; request: NoneRequest };

// Fixed texts. A text holds no value from the request.
const REFUSAL = {
  readOnly: "This session cannot write. Assist does not change a status.",
  noCase: "No case is open. Name the case id.",
  noScheme: "No scheme is open. Open a scheme first.",
  dates: "The date range ends before it starts.",
} as const;

// A refusal text, or null.
function refusal(request: CaseRequest, context: CaseRequestContext): string | null {
  switch (request.kind) {
    case "search-clients":
    case "open-case":
    case "none":
      return null;
    case "list-scheme-cases":
      if (context.schemeId === null) return REFUSAL.noScheme;
      // A YYYY-MM-DD date sorts as text in date order.
      return request.from !== undefined && request.to !== undefined && request.to < request.from ? REFUSAL.dates : null;
    case "propose-status": {
      if (!context.canWrite) return REFUSAL.readOnly;
      // No record is read yet, so this checks the group only.
      const access = statusAccess(context.accessGroup, null, request.status);
      if (!access.ok) return access.reason;
      return request.caseId === undefined && context.caseId === null ? REFUSAL.noCase : null;
    }
  }
}

// Check a parsed request against the context. A request that the context refuses becomes none, with a reason from a
// fixed text, or the reason of the access rule.
export function checkCaseRequest(request: CaseRequest, context: CaseRequestContext): CheckCaseRequestResult {
  const reason = refusal(request, context);
  return reason === null ? { ok: true, request } : { ok: false, request: { kind: "none", reason } };
}
