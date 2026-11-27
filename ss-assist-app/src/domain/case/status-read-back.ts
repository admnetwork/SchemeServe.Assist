import type { TargetStatus } from "./statuses";

// The read-back of a status change. Spec: docs/specs/doing/slice-4-case-status.md, "Module structure" and "Code
// style". Plan Task 9.
// Done only when the record that Core returns on a new read has the target status. A 200 alone is not success:
// rules can refer the case and leave the status (../ss-intent-assistant/docs/api-shape.md:1059-1062).
// A referred record is not held by itself. On dev, a referred record changed to User Saved and stayed referred.

// The change that the person confirmed. recordIdsBefore holds the case record ids of the history before the change.
export type StatusChange = Readonly<{ target: TargetStatus; caseRecordId: number; recordIdsBefore: readonly number[] }>;

// The result of setStatus. An ApiResult of src/client/api.ts has this shape. The domain does not import the client,
// so kind is text here.
export type StatusReply = Readonly<{ ok: true }> | Readonly<{ ok: false; kind: string; status?: number }>;

// The read after the change: the record that was changed, and the case record ids of the history.
// ok is false when either read failed or did not parse.
export type StatusReadBack =
  | Readonly<{
      ok: true;
      record: Readonly<{ caseRecordId: number; status: string; referred: boolean }>;
      recordIds: readonly number[];
    }>
  | Readonly<{ ok: false }>;

// newRecordIds holds each record of the history after the change that was not in it before. It is a side effect.
export type StatusResult =
  | { kind: "done"; landed: string; referred: boolean; newRecordIds: number[] }
  | { kind: "held"; landed: string; referred: boolean; newRecordIds: number[] }
  | { kind: "failed"; reason: string }
  | { kind: "unknown"; reason: string };

export const READ_BACK_TEXT = {
  notSent: "Assist did not send the change, because this session cannot write now. The status did not change.",
  refused: (status: number) => `SchemeServe refused the change (status ${status}). The status did not change.`,
  unclear:
    "Assist did not get a clear answer from SchemeServe. SchemeServe may have changed the status. Open the case again to see its status.",
  timeout:
    "SchemeServe did not answer within 2 minutes. SchemeServe may have changed the status. Open the case again to see its status.",
  readFailed:
    "SchemeServe answered, but Assist could not read the record again. SchemeServe may have changed the status. Open the case again to see its status.",
  otherRecord:
    "SchemeServe answered, but the read gave another record. Assist cannot tell if the status changed. Open the case again to see its status.",
} as const;

// The client refuses these before it sends the call, so SchemeServe did not get the change. "bad-status" is the
// refusal of setStatus for a label that is not a target. The list matches NOT_SENT in src/ui/save-step.ts.
// A kind that is not here and is not a 4xx reply gives unknown, because the change may have landed.
const NOT_SENT: ReadonlySet<string> = new Set([
  "signed-out",
  "unknown-base",
  "bad-path",
  "auth-route",
  "read-only",
  "no-token",
  "bad-status",
]);

function isRefusal(reply: { kind: string; status?: number }): reply is { kind: "http"; status: number } {
  return reply.kind === "http" && reply.status !== undefined && reply.status >= 400 && reply.status < 500;
}

function newIds(before: readonly number[], after: readonly number[]): number[] {
  const seen = new Set(before);
  return after.filter((id) => !seen.has(id)).sort((a, b) => a - b);
}

// 1. A call that was not sent, or a 4xx reply, is failed.
// 2. Any other failure of the call is unknown: a 5xx, a time-out, a network failure, a 401 after the send, or a 200
//    that does not parse. The change may have landed, so Assist stops, as in slice 2.
// 3. After a 2xx reply, a failed read, or a read of another record, is unknown.
// 4. The status of the record read after the change decides done or held, as exact text.
export function compareStatus(change: StatusChange, reply: StatusReply, readBack: StatusReadBack): StatusResult {
  if (!reply.ok) {
    if (NOT_SENT.has(reply.kind)) return { kind: "failed", reason: READ_BACK_TEXT.notSent };
    if (isRefusal(reply)) return { kind: "failed", reason: READ_BACK_TEXT.refused(reply.status) };
    if (reply.kind === "timeout") return { kind: "unknown", reason: READ_BACK_TEXT.timeout };
    return { kind: "unknown", reason: READ_BACK_TEXT.unclear };
  }
  if (!readBack.ok) return { kind: "unknown", reason: READ_BACK_TEXT.readFailed };
  const { record } = readBack;
  if (record.caseRecordId !== change.caseRecordId) return { kind: "unknown", reason: READ_BACK_TEXT.otherRecord };
  const newRecordIds = newIds(change.recordIdsBefore, readBack.recordIds);
  const kind = record.status === change.target ? "done" : "held";
  return { kind, landed: record.status, referred: record.referred, newRecordIds };
}
