import { MAX_ID } from "./allowlist";
import type { ApiClient, ApiResult } from "./api";

// The errors of a refused write, and the create call that reads them. question-sets.ts and the create routes of
// slice 7 Task 9 use them. This module imports only allowlist.ts and the types of api.ts, so schemes.ts can import it
// with no import cycle.

// One error from Core's validation of a save or a create. The name is a form name, or a field name such as "RiskGroups".
// A reply that Assist cannot read gives one issue with no name and a fixed message.
// This is an exception to the rule that a message a person can see holds fixed text only (docs/coding-standards.md).
// 1. The messages are Core's validation messages for scheme configuration. They hold no case or client data.
// 2. The UI renders them as plain text only.
// 3. They never go to a log.
export type SaveIssue = { name?: string; message: string };

// Core refused the save or the create with 400.
export type SaveRefused = { ok: false; kind: "invalid"; status: 400; issues: SaveIssue[] };

const CANNOT_READ: SaveIssue = { message: "Core refused the write. Its reply holds no list of errors that Assist can read." };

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

// The record that a create gives: the new id, and the whole record that Core read again after the create.
export type Created = { id: number; record: Record<string, unknown> };

export type CreateResult = ApiResult<Created> | SaveRefused;

function isNewId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= MAX_ID;
}

// POST a create body to the root route of a service. Each create route is CrudController.Post
// (SchemeServe.BaseApi/Controllers/CrudController.cs:150-183). It answers 200 with the record that the service reads
// again after the create. The service gives the new id in idKey. The route is the root route of its service, so the
// collection option adds the slash (BaseApi/Middleware/CourtesyRedirect.cs:29-32).
// Model validation of [ApiController] gives 400 with ValidationProblemDetails. Core sets no other response for invalid
// model state: no SuppressModelStateInvalidFilter or InvalidModelStateResponseFactory is in BaseApi or SchemeServe.Libs.
// A BadRequestException gives 400 with ProblemDetails (see saveIssuesOf).
// A 200 with no valid id in idKey gives "bad-json". The record may exist on the target all the same. The caller reads
// back and reports it.
// A route below the root, such as POST /datalookups/fromfile, sets collection to false, so that the client adds no slash.
export async function postCreate(api: ApiClient, route: string, body: unknown, idKey: string, { collection = true }: { collection?: boolean } = {}): Promise<CreateResult> {
  const result = await api.post(route, body, { errorBody: true, collection });
  if (result.ok) {
    const record = result.data;
    const id = isObject(record) ? record[idKey] : undefined;
    if (!isObject(record) || !isNewId(id)) return { ok: false, kind: "bad-json", status: result.status };
    return { ok: true, status: result.status, data: { id, record } };
  }
  if (result.kind === "bad-request") return { ok: false, kind: "invalid", status: 400, issues: saveIssuesOf(result.body) };
  // Another failure is an ApiResult failure, which has no body.
  return result;
}

// True for an insurer id in a create body: 0, which means any insurer, or an id from 1 to MAX_ID.
export function isInsurerIdOrAny(value: unknown): value is number {
  return value === 0 || isNewId(value);
}
