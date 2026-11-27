// A request in words, as one view action. Later the model gives the JSON. Code reads it strictly, checks it against
// the curated context, then runs it. The model never gives a rule, a count, or a value.
// Spec: docs/specs/done/slice-3-rules-view.md, "Requests in words".
import type { ParseIssue } from "../question-set/parse";
import { GROUP_BY_VALUES, SHOW_VALUES, type GroupBy, type RulesViewState, type Show } from "./filter";
import { isReferralRuleStatus } from "./status-groups";

export type SearchRequest = { kind: "search"; text: string };

// Each field is optional, and at least one is present. A selector set to null clears that filter.
export type FilterRequest = {
  kind: "filter";
  // A blank text or null clears the search.
  text?: string | null;
  insurer?: number | null;
  recordType?: string | null;
  status?: string | null;
  show?: Show;
  groupBy?: GroupBy;
};

export type OpenRuleRequest = { kind: "open-rule"; ruleId: number };
export type CompareInsurersRequest = { kind: "compare-insurers"; left: number; right: number };
export type CompareSchemesRequest = { kind: "compare-schemes"; otherSchemeId: number };
export type InsurerChangeRequest =
  | { kind: "insurer-change"; mode: "run-off"; from: number }
  | { kind: "insurer-change"; mode: "add"; from: number; to: number };
export type TestRequest = {
  kind: "test";
  // The case id that the SchemeServe case screen shows. The Test tab reads the latest case record of that case.
  caseId: number;
  status?: string;
  insurer?: number;
  includeOff?: boolean;
  includeRuleId?: number;
};
export type NotUnderstoodRequest = { kind: "not-understood"; reason: string };

// The ids of the six rule checks, in the order of the Warnings tab (RULE_CHECKS in run-rule-checks.ts).
export const RULE_CHECK_IDS = [
  "same-rule-two-types",
  "include-without-remove",
  "missing-manual-twin",
  "missing-reference",
  "two-document-rules",
  "insurer-few-rules",
] as const;

export type RuleCheckId = (typeof RULE_CHECK_IDS)[number];

// Opens the Warnings tab. checkId names the one check that the request asks about. Nic decided on 2026-11-26.
export type OpenWarningsRequest = { kind: "open-warnings"; checkId?: RuleCheckId };

// The longest reason that parseViewRequest accepts. The UI shows the reason as the model's text.
export const NOT_UNDERSTOOD_REASON_MAX = 300;

export type ViewRequest =
  | SearchRequest
  | FilterRequest
  | OpenRuleRequest
  | CompareInsurersRequest
  | CompareSchemesRequest
  | InsurerChangeRequest
  | TestRequest
  | OpenWarningsRequest
  | NotUnderstoodRequest;

export const VIEW_REQUEST_KINDS = [
  "search",
  "filter",
  "open-rule",
  "compare-insurers",
  "compare-schemes",
  "insurer-change",
  "test",
  "open-warnings",
  "not-understood",
] as const satisfies readonly ViewRequest["kind"][];

export type ParseViewRequestResult = { ok: true; request: ViewRequest } | { ok: false; issues: ParseIssue[] };

// The reader. It is strict: an unknown kind, a missing field, an extra field, or a wrong type gives an issue.
// The path starts at "$". A message names the expected shape and never holds a value or a key from the input.
// It never throws.

type Fields = Record<string, unknown>;

function isRecord(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

  // A text that is not blank, with no more than max characters.
  text(key: string, max = Infinity): string {
    const value = this.fields[key];
    if (typeof value === "string" && value.trim() !== "" && value.length <= max) return value;
    this.issue(key, max === Infinity ? "expected a text that is not blank" : `expected a text that is not blank, with no more than ${max} characters`);
    return "";
  }

  // The search text of a filter: "" or null clears the search. A text with only spaces is refused.
  searchText(key: string): string | null {
    const value = this.fields[key];
    if (value === null || value === "") return value;
    return this.text(key);
  }

  // An id: a safe integer from min.
  id(key: string, min = 0): number {
    const value = this.fields[key];
    if (typeof value === "number" && Number.isSafeInteger(value) && value >= min) return value;
    this.issue(key, `expected an integer from ${min}`);
    return 0;
  }

  boolean(key: string): boolean {
    const value = this.fields[key];
    if (typeof value === "boolean") return value;
    this.issue(key, "expected true or false");
    return false;
  }

  oneOf<T extends string>(key: string, values: readonly T[]): T {
    const value = this.fields[key];
    if (typeof value === "string" && (values as readonly string[]).includes(value)) return value as T;
    this.issue(key, `expected one of ${values.join(", ")}`);
    return values[0];
  }

  // The keys of the object must be in the list.
  only(keys: readonly string[]): void {
    const allowed = new Set(["kind", ...keys]);
    if (Object.keys(this.fields).some((key) => !allowed.has(key))) this.issue("", "has a field that the kind does not allow");
  }
}

// Each optional field of a filter.
const FILTER_KEYS = ["text", "insurer", "recordType", "status", "show", "groupBy"] as const;
const TEST_KEYS = ["caseId", "status", "insurer", "includeOff", "includeRuleId"] as const;

function readFilter(r: Reader, fields: Fields): FilterRequest {
  r.only(FILTER_KEYS);
  const request: FilterRequest = { kind: "filter" };
  if (!FILTER_KEYS.some((key) => r.has(key))) r.issue("", "expected at least one filter field");
  if (r.has("text")) request.text = r.searchText("text");
  if (r.has("insurer")) request.insurer = fields.insurer === null ? null : r.id("insurer");
  if (r.has("recordType")) request.recordType = fields.recordType === null ? null : r.text("recordType");
  if (r.has("status")) request.status = fields.status === null ? null : r.text("status");
  if (r.has("show")) request.show = r.oneOf("show", SHOW_VALUES);
  if (r.has("groupBy")) request.groupBy = r.oneOf("groupBy", GROUP_BY_VALUES);
  return request;
}

function readTest(r: Reader): TestRequest {
  r.only(TEST_KEYS);
  const request: TestRequest = { kind: "test", caseId: r.id("caseId", 1) };
  if (r.has("status")) request.status = r.text("status");
  if (r.has("insurer")) request.insurer = r.id("insurer");
  if (r.has("includeOff")) request.includeOff = r.boolean("includeOff");
  if (r.has("includeRuleId")) request.includeRuleId = r.id("includeRuleId");
  return request;
}

function readInsurerChange(r: Reader): InsurerChangeRequest {
  const mode = r.oneOf("mode", ["run-off", "add"] as const);
  if (mode === "run-off") {
    r.only(["mode", "from"]);
    return { kind: "insurer-change", mode, from: r.id("from") };
  }
  r.only(["mode", "from", "to"]);
  return { kind: "insurer-change", mode, from: r.id("from"), to: r.id("to") };
}

function read(r: Reader, fields: Fields, kind: ViewRequest["kind"]): ViewRequest {
  switch (kind) {
    case "search":
      r.only(["text"]);
      return { kind, text: r.text("text") };
    case "filter":
      return readFilter(r, fields);
    case "open-rule":
      r.only(["ruleId"]);
      return { kind, ruleId: r.id("ruleId") };
    case "compare-insurers":
      r.only(["left", "right"]);
      return { kind, left: r.id("left"), right: r.id("right") };
    case "compare-schemes":
      r.only(["otherSchemeId"]);
      return { kind, otherSchemeId: r.id("otherSchemeId") };
    case "insurer-change":
      return readInsurerChange(r);
    case "test":
      return readTest(r);
    case "open-warnings":
      r.only(["checkId"]);
      return r.has("checkId") ? { kind, checkId: r.oneOf("checkId", RULE_CHECK_IDS) } : { kind };
    case "not-understood":
      r.only(["reason"]);
      return { kind, reason: r.text("reason", NOT_UNDERSTOOD_REASON_MAX) };
  }
}

// Read one ViewRequest from untrusted input: a parsed JSON value, or JSON text. It never throws.
export function parseViewRequest(input: unknown): ParseViewRequestResult {
  let value = input;
  if (typeof input === "string") {
    try {
      value = JSON.parse(input);
    } catch {
      return { ok: false, issues: [{ path: "$", message: "expected JSON text" }] };
    }
  }
  if (!isRecord(value)) return { ok: false, issues: [{ path: "$", message: "expected an object" }] };
  const kind = value.kind;
  if (typeof kind !== "string" || !(VIEW_REQUEST_KINDS as readonly string[]).includes(kind)) {
    return { ok: false, issues: [{ path: "$.kind", message: `expected one of ${VIEW_REQUEST_KINDS.join(", ")}` }] };
  }
  const reader = new Reader(value);
  const request = read(reader, value, kind as ViewRequest["kind"]);
  return reader.issues.length === 0 ? { ok: true, request } : { ok: false, issues: reader.issues };
}

// The curated context that a ViewRequest must agree with. The browser builds it from the data that it read.
export type ViewRequestContext = {
  // The open scheme.
  schemeId: number;
  // The other schemes that the person can open, for compare-schemes.
  otherSchemeIds: readonly number[];
  // The named insurers of the scheme and the insurer ids in use on the rules. 0 is any insurer.
  insurerIds: readonly number[];
  ruleIds: readonly number[];
  // The record types and statuses in use, with the exact case (reading EXACT_CASE_SELECTORS).
  recordTypes: readonly string[];
  statuses: readonly string[];
};

export type CheckViewRequestResult = { ok: true; request: ViewRequest } | { ok: false; request: NotUnderstoodRequest };

// Fixed texts. A text holds no value from the request.
const REFUSAL = {
  insurer: "The request names an insurer that is not on this scheme.",
  anyInsurer: "The request names any insurer where it must name one insurer.",
  sameInsurer: "The request names the same insurer on both sides.",
  recordType: "The request names a record type that no rule of this scheme uses.",
  status: "The request names a status that no rule of this scheme uses.",
  referral: "The request names Referral. Referral is a status that the rules apply. A change to it does not run the rules.",
  rule: "The request names a rule that is not on this scheme.",
  scheme: "The request names a scheme that Assist cannot open.",
  sameScheme: "The request names the open scheme as the other scheme.",
} as const;

// A refusal text, or null. Each id and each status must be in the context. A comparison and an insurer change name
// two different named insurers (reading COMPARE_READS_ON_RULES).
function refusal(request: ViewRequest, context: ViewRequestContext): string | null {
  const insurerOk = (id: number) => context.insurerIds.includes(id);
  const named = (id: number) => (!insurerOk(id) ? REFUSAL.insurer : id === 0 ? REFUSAL.anyInsurer : null);
  const statusOk = (status: string | null | undefined) => status === null || status === undefined || context.statuses.includes(status);
  switch (request.kind) {
    case "search":
    case "open-warnings":
    case "not-understood":
      return null;
    case "filter":
      if (request.insurer !== undefined && request.insurer !== null && !insurerOk(request.insurer)) return REFUSAL.insurer;
      if (request.recordType !== undefined && request.recordType !== null && !context.recordTypes.includes(request.recordType)) return REFUSAL.recordType;
      return statusOk(request.status) ? null : REFUSAL.status;
    case "open-rule":
      return context.ruleIds.includes(request.ruleId) ? null : REFUSAL.rule;
    case "compare-insurers":
      return named(request.left) ?? named(request.right) ?? (request.left === request.right ? REFUSAL.sameInsurer : null);
    case "compare-schemes":
      if (request.otherSchemeId === context.schemeId) return REFUSAL.sameScheme;
      return context.otherSchemeIds.includes(request.otherSchemeId) ? null : REFUSAL.scheme;
    case "insurer-change":
      if (request.mode === "run-off") return named(request.from);
      return named(request.from) ?? named(request.to) ?? (request.from === request.to ? REFUSAL.sameInsurer : null);
    case "test":
      if (!statusOk(request.status)) return REFUSAL.status;
      // Reading REFERRAL_NOT_TESTED. A test at On Save Questions is accepted (reading ON_SAVE_QUESTIONS_TESTED).
      if (request.status !== undefined && isReferralRuleStatus(request.status)) return REFUSAL.referral;
      if (request.insurer !== undefined && named(request.insurer) !== null) return named(request.insurer);
      if (request.includeRuleId !== undefined && !context.ruleIds.includes(request.includeRuleId)) return REFUSAL.rule;
      return null;
  }
}

// Check a parsed request against the curated context. A request that the context refuses becomes not-understood,
// with a reason from a fixed text.
export function checkViewRequest(request: ViewRequest, context: ViewRequestContext): CheckViewRequestResult {
  const reason = refusal(request, context);
  return reason === null ? { ok: true, request } : { ok: false, request: { kind: "not-understood", reason } };
}

// The view state after a filter request. Each field of the request sets the same field of RulesViewState. Each other
// field keeps its value.
export function applyFilter(state: RulesViewState, request: FilterRequest): RulesViewState {
  return {
    ...state,
    text: request.text === undefined ? state.text : (request.text ?? ""),
    insurer: request.insurer !== undefined ? request.insurer : state.insurer,
    recordType: request.recordType !== undefined ? request.recordType : state.recordType,
    status: request.status !== undefined ? request.status : state.status,
    show: request.show ?? state.show,
    groupBy: request.groupBy ?? state.groupBy,
  };
}
