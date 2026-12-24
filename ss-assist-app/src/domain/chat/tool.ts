import type { EnvironmentName } from "../environments";
import type { RatingEntry } from "../bundle/rating-lookups";
import type { RiskGroupRecord, SchemeInsurer } from "../change/insurers";
import type { DataLookup } from "../change/lookups";
import type { RuleCheckInput } from "../checks/rules/types";
import type { ParseIssue } from "../question-set/parse";
import type { InsurerNames } from "../rules/insurer-label";
import type { RuleProblem } from "../rules/parse";
import type { Rule } from "../rules/types";
import type { QuestionTexts } from "../rules/words";

// The parts of a chat tool. Spec: docs/specs/doing/slice-13-chat-and-generation.md, "Tools" and "The injection boundary".
// The Worker reads the definitions, and the browser runs the calls. So this folder has no network and no client import.

export type JsonSchema = Readonly<Record<string, unknown>>;

// One tool call of a model reply. arguments is the JSON text that the model gave. Nothing has checked it.
export type ToolCall = Readonly<{ id: string; name: string; arguments: string }>;

// A read that failed. kind is an ApiFailureKind of the client, or "not-opened" for a view that did not open.
export type ToolFailure = Readonly<{ kind: string; status?: number }>;

// The part of the client's ApiResult that a tool reads.
export type ReadResult<T> = Readonly<{ ok: true; data: T }> | (Readonly<{ ok: false }> & ToolFailure);

// full is true when Core gave a whole page, so more schemes can match.
export type FoundSchemes = Readonly<{ items: readonly Readonly<{ schemeId: number; name: string }>[]; full: boolean }>;

export type OpenScheme = Readonly<{ schemeId: number; name: string; version: "saved" | "published" }>;

// The rules of a scheme as the rules view reads them. notRead has one fixed text for each part that Assist did not read.
export type SchemeRules = Readonly<{
  // The number of rules that SchemeServe sent, read or not.
  total: number;
  rules: readonly Rule[];
  problems: readonly RuleProblem[];
  insurerNames: InsurerNames;
  questionTexts: QuestionTexts;
  // The questions with a fixed list of answers, by name (choiceQuestionNames). Absent when Assist did not read the set.
  choiceQuestions?: ReadonlySet<string>;
  checkSources: Omit<RuleCheckInput, "rules">;
  notRead: readonly string[];
}>;

// The records of a list, and the count that SchemeServe reported. The two can differ.
export type CountedRecords = Readonly<{ items: readonly Readonly<Record<string, unknown>>[]; reported: number }>;

// Some rows of a lookup, in the order of the read. rowCount is the count of all its rows.
export type LookupRows = Readonly<{ dataLookupId: number; displayName: string; columns: readonly string[]; rows: readonly (readonly (string | null)[])[]; rowCount: number }>;

// The reads that a tool can use. src/client/read-client.ts and src/ui/chat/chat-ports.ts make them from a client that has
// get only.
export type ChatReads = Readonly<{
  findSchemes(text: string): Promise<ReadResult<FoundSchemes>>;
  getScheme(schemeId: number): Promise<ReadResult<Readonly<Record<string, unknown>>>>;
  // The question set as Core sent it. The tool parses it.
  getQuestionSet(schemeId: number, version: OpenScheme["version"]): Promise<ReadResult<unknown>>;
  loadRules(schemeId: number): Promise<ReadResult<SchemeRules>>;
  listEndorsements(schemeId: number): Promise<ReadResult<CountedRecords>>;
  // Every lookup of the account.
  listLookups(): Promise<ReadResult<readonly DataLookup[]>>;
  getLookupRows(lookupId: number, skip: number, size: number): Promise<ReadResult<LookupRows>>;
  listRatings(schemeId: number): Promise<ReadResult<readonly RatingEntry[]>>;
  // The rating as Core sent it. The tool parses it.
  getRating(ratingId: number): Promise<ReadResult<unknown>>;
  listInsurers(schemeId: number): Promise<ReadResult<readonly SchemeInsurer[]>>;
  listRiskGroups(schemeId: number): Promise<ReadResult<readonly RiskGroupRecord[]>>;
}>;

// The view actions that a tool can use. The UI gives them. They write nothing.
export type ChatViews = Readonly<{
  // True when the view opened the scheme.
  openScheme(scheme: OpenScheme): Promise<boolean>;
}>;

// plainText gives the text of an HTML text. The browser gives it, because this folder has no DOM.
export type ChatPorts = Readonly<{ reads: ChatReads; views: ChatViews; plainText: (html: string) => string }>;

// What the chat knows when a call comes. environment is the environment of the session, never an argument of a call.
// scheme is the open scheme of the page. opening is the scheme that the page opens now, and scheme is then absent. openBlocked says why the chat must not open a scheme now, such as a proposal that
// waits for Confirm. It is a fixed text of code, for the person and the model.
// openId changes with each open and each clear of a scheme, so that a read of an earlier open is not used again.
export type ChatState = Readonly<{ environment: EnvironmentName; scheme?: OpenScheme; opening?: OpenScheme; openBlocked?: string; openId?: number }>;

// text goes to the model. line is the one line that the person sees, as plain text.
// "refused": code did not accept the call. "failed": the call was good, but a read or a view failed.
export type ToolResult = Readonly<
  | { state: "done"; text: string; line: string }
  | { state: "refused"; text: string; line: string }
  | { state: "failed"; text: string; line: string; failure: ToolFailure }
>;

export type ParsedArgs<Args> = { ok: true; args: Args } | { ok: false; issues: ParseIssue[] };

// One chat tool. No class exists for a write, and no port has a write.
// The members are methods, so that a list can hold tools with different arguments. Only runCall calls run, with the
// arguments that parse of the same tool gave.
export type ChatTool<Args> = {
  readonly name: string;
  readonly class: "read" | "view" | "work" | "propose" | "generate";
  // For the model.
  readonly description: string;
  // For the person.
  readonly help: string;
  readonly schema: JsonSchema;
  // Strict: an extra argument, a missing argument, or a wrong type gives an issue. An issue never holds model text.
  parse(value: unknown): ParsedArgs<Args>;
  // An empty text when the tool can run now. Otherwise the reason, for the person and the model.
  blocked(state: ChatState): string;
  run(args: Args, state: ChatState, ports: ChatPorts): Promise<ToolResult>;
};

export type AnyChatTool = ChatTool<unknown>;

// The arguments as an object with no other key than keys. The issue names the keys that the tool takes.
export function readArgs(value: unknown, keys: readonly string[]): { ok: true; fields: Record<string, unknown> } | { ok: false; issues: ParseIssue[] } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, issues: [{ path: "$", message: "expected an object" }] };
  }
  if (Object.keys(value).some((key) => !keys.includes(key))) {
    return { ok: false, issues: [{ path: "$", message: keys.length === 0 ? "expected no argument" : `expected only ${keys.join(", ")}` }] };
  }
  return { ok: true, fields: value as Record<string, unknown> };
}

// A whole number that is not negative, or undefined. GLM 5.3 sometimes sends a number as text (E6), so "123" is 123.
// Digits only, with no sign, space, point, or zero in front. Each other type is refused.
export function wholeNumber(value: unknown): number | undefined {
  if (typeof value === "string") return /^(?:0|[1-9][0-9]{0,14})$/.test(value) ? Number(value) : undefined;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}
