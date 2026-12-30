import { NOT_SENT_FAILURES, type ApiFailureKind } from "../client/api";
import type { SaveIssue } from "../client/write-issues";

// The failure text and the not-sent rule that the step runners share: the import (bundle/import-steps.ts), the
// endorsement update (bundle/endorsement-update-step.ts), and the endorsement load (build/endorsement-steps.ts).
// Each runner keeps its own messages and adds this text to them.

// The kinds of failure that a step runner names. "invalid" is a 400 with the messages of Core (write-issues.ts).
// "bad-id", "incomplete", "stopped", and "dropped" come from the reads of the runners.
export type StepFailureKind = ApiFailureKind | "invalid" | "bad-id" | "incomplete" | "stopped" | "dropped";

export function failureText(kind: StepFailureKind, status: number | undefined, issues?: readonly SaveIssue[]): string {
  if (kind === "invalid") return `SchemeServe refused it: ${(issues ?? []).map(({ name, message }) => (name ? `${name}: ${message}` : message)).join(" ")}`;
  if (kind === "http" && status !== undefined) return `SchemeServe returned status ${status}.`;
  if (kind === "network") return "Assist could not connect to SchemeServe.";
  if (kind === "timeout") return "SchemeServe did not answer in time.";
  if (kind === "bad-json") return "The answer is not JSON that Assist can read.";
  if (kind === "incomplete") return "SchemeServe sent the list in parts that do not agree.";
  if (kind === "session-ended" || kind === "signed-out") return "The session ended.";
  if (kind === "read-only") return "This session cannot write on this environment.";
  // The session has a new token at this point (client/api.ts). The session log has the line of the call.
  if (kind === "unauthorized-after-send") return "The sign-in expired during the call. It is valid again now, so a new Confirm continues the run.";
  // The caller gives its own reason for a dropped read.
  if (kind === "dropped") return "";
  return `The call failed (${kind}).`;
}

// True when the client refused the call before the send (NOT_SENT_FAILURES, client/api.ts). SchemeServe did not get
// it, so it changed nothing. A 400 ("invalid") is not here: Core got the call.
export function notSent(kind: StepFailureKind): boolean {
  return NOT_SENT_FAILURES.has(kind as ApiFailureKind);
}
