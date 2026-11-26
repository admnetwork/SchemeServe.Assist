// The curated context of a request in words on cases. The browser builds it from its own state. The act route reads it
// with readCaseRequestContext and sends it to the model with the request text.
// Spec: docs/specs/doing/slice-4-case-status.md, "Requests in words": the request text, the open scheme id, the open
// case id, and today's date. The status, type, and date type labels are fixed, so they are in the fixed part of the
// prompt. The context holds no answer, no client name from a search result, no record list, and no figure.
// The environment and canWrite stay in the browser. checkCaseRequest uses them there.
import { isCalendarDate } from "./case-request";

export type CaseRequestModelContext = {
  // Today's date as YYYY-MM-DD, in the browser's time zone. The relative dates of a list request come from it.
  today: string;
  // The open scheme, or null when no scheme is open.
  schemeId: number | null;
  // The open case, or null when no case is open.
  caseId: number | null;
};

// The keys in the order that the prompt sends them.
export const CASE_REQUEST_CONTEXT_KEYS = ["today", "schemeId", "caseId"] as const;

export type ReadCaseRequestContextResult = { ok: true; context: CaseRequestModelContext } | { ok: false; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIdOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 1);
}

// Read the context of a case request. It is strict: the object must have exactly the three keys, and each value its
// type. The result is a new object with only the known keys, in their order. A message is fixed text, and never holds
// a value or a key from the input. It never throws.
export function readCaseRequestContext(value: unknown): ReadCaseRequestContextResult {
  try {
    if (!isRecord(value)) return { ok: false, message: "context must be an object." };
    const keys = Object.keys(value);
    if (keys.length !== CASE_REQUEST_CONTEXT_KEYS.length || !CASE_REQUEST_CONTEXT_KEYS.every((key) => Object.hasOwn(value, key)))
      return { ok: false, message: `context must hold exactly these keys: ${CASE_REQUEST_CONTEXT_KEYS.join(", ")}.` };
    const { today, schemeId, caseId } = value;
    if (!isCalendarDate(today)) return { ok: false, message: "context today must be a date as YYYY-MM-DD." };
    if (!isIdOrNull(schemeId)) return { ok: false, message: "context schemeId must be a whole number from 1, or null." };
    if (!isIdOrNull(caseId)) return { ok: false, message: "context caseId must be a whole number from 1, or null." };
    return { ok: true, context: { today, schemeId, caseId } };
  } catch {
    // A getter or a proxy in the input can throw. Fixed text only.
    return { ok: false, message: "context could not be read." };
  }
}
