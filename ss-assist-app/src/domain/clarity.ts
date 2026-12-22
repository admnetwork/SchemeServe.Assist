// The Clarity project id of a page (slice 2a Task 22). The UI Worker writes it into the page as a meta tag with this
// name, and the page reads it from there. The API Worker does not know Clarity.
export const CLARITY_META_NAME = "clarity-project-id";

// A Clarity project id is letters and digits. The Clarity package puts it in the URL of its script.
const CLARITY_PROJECT_ID = /^[A-Za-z0-9]{1,32}$/;

export function isClarityProjectId(value: unknown): value is string {
  return typeof value === "string" && CLARITY_PROJECT_ID.test(value);
}
