import type { QuestionSet } from "../domain/question-set/types";
import type { ApiClient, ApiResult } from "./api";
import { isId } from "./schemes";
import { saveIssuesOf, type SaveRefused } from "./write-issues";

// Write calls for question sets. Each one is an entry in WRITE_ROUTES in allowlist.ts.
// Save: QSA/Controllers/QuestionSetsController.cs:164-184. Publish: QuestionSetsController.cs:192-221.

// The issue types and saveIssuesOf moved to write-issues.ts, so that the create routes can use them with no import
// cycle. This module gives them again for its callers.
export { saveIssuesOf, type SaveIssue, type SaveRefused } from "./write-issues";

export type SaveResult = ApiResult<unknown> | SaveRefused;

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
