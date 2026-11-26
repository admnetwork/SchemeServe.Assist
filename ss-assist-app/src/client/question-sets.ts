import type { QuestionSet } from "../domain/question-set/types";
import type { ApiClient, ApiResult } from "./api";
import { isId } from "./schemes";

// Write calls for question sets. Each one is an entry in WRITE_ROUTES in allowlist.ts.
// Save: QSA/Controllers/QuestionSetsController.cs:164-184. Publish: QuestionSetsController.cs:192-221.

// One error from Core's validation of a save. The name is a form name, or a field name such as "RiskGroups".
// A reply that Assist cannot read gives one issue with no name and a fixed message.
// This is an exception to the rule that a message a person can see holds fixed text only (docs/coding-standards.md).
// 1. The messages are Core's validation messages for scheme configuration. They hold no case or client data.
// 2. The UI renders them as plain text only.
// 3. They never go to a log.
export type SaveIssue = { name?: string; message: string };

// Core refused the save with 400.
export type SaveRefused = { ok: false; kind: "invalid"; status: 400; issues: SaveIssue[] };

export type SaveResult = ApiResult<unknown> | SaveRefused;

const CANNOT_READ: SaveIssue = { message: "Core refused the save. Its reply holds no list of errors that Assist can read." };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// An object of name to a list of error strings gives one issue for each string.
// Any other shape, an empty object, or an empty list gives undefined.
function issuesOf(value: unknown): SaveIssue[] | undefined {
  if (!isObject(value)) return undefined;
  const issues: SaveIssue[] = [];
  for (const [name, errors] of Object.entries(value)) {
    if (!Array.isArray(errors) || errors.length === 0) return undefined;
    for (const message of errors) {
      if (typeof message !== "string") return undefined;
      issues.push({ name, message });
    }
  }
  return issues.length > 0 ? issues : undefined;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// Two replies of Core hold the errors:
// 1. ValidateQuestionSet throws BadRequestException with the errors serialized as JSON (QSS:341-472, the throw at :470).
//    BadRequestExceptionWriter is the first exception handler (BaseApi/Startup.cs:818). It writes ProblemDetails
//    with the message as "title", and "errors" only when exception.Data has entries (BaseApi/Middleware/BadRequestExceptionWriter.cs:58-73).
// 2. Model validation of [ApiController] gives ValidationProblemDetails, with the same shape in "errors".
//    QuestionSetInput needs at least one page and one risk group (QSA/Models/QuestionSets/QuestionSetInput.cs:17-22).
export function saveIssuesOf(text: string | undefined): SaveIssue[] {
  if (text === undefined) return [CANNOT_READ];
  const body = parseJson(text);
  if (!isObject(body)) return [CANNOT_READ];
  // An "errors" value of another shape falls back to the JSON in "title".
  const fromErrors = issuesOf(body.errors);
  if (fromErrors) return fromErrors;
  if (typeof body.title !== "string") return [CANNOT_READ];
  const title = parseJson(body.title);
  if (title !== undefined) return issuesOf(title) ?? [CANNOT_READ];
  // A title that is not JSON is Core's message as plain text, such as "Duplicate Question Name Detected"
  // (QSA/BLL/QuestionSetSerializerService.cs:956, :1101).
  const plain = body.title.trim();
  return plain === "" ? [CANNOT_READ] : [{ message: plain }];
}

// Save sends the whole set. Core returns the saved set, read again (QSA/DAL/QuestionSetsData.cs:123-131).
export async function saveQuestionSet(api: ApiClient, schemeId: number, set: QuestionSet): Promise<SaveResult> {
  if (!isId(schemeId)) return { ok: false, kind: "bad-path" };
  const result = await api.post(`/questionsets/scheme/${schemeId}/`, set, { errorBody: true });
  if (result.ok) return result;
  if (result.kind === "bad-request") return { ok: false, kind: "invalid", status: 400, issues: saveIssuesOf(result.body) };
  // Another failure is an ApiResult failure, which has no body.
  return result;
}

// Publish takes no body. With no query, Core publishes the saved file (QuestionSetsController.cs:197-205).
export async function publishQuestionSet(api: ApiClient, schemeId: number): Promise<ApiResult<unknown>> {
  if (!isId(schemeId)) return { ok: false, kind: "bad-path" };
  return api.post(`/questionsets/scheme/${schemeId}:publish`);
}
