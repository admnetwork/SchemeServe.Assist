import type { TargetStatus } from "./statuses";

// The read-back of a status change. Spec: docs/specs/doing/slice-4-case-status.md, "Module structure" and "Code
// style". Plan Task 9.
// Done only when the record that Core returns on a new read has the target status. A 200 alone is not success:
// rules can refer the case and leave the status (../ss-intent-assistant/docs/api-shape.md:1059-1062).
// A referred record is not held by itself. On dev, a referred record changed to User Saved and stayed referred.

// The change that the person confirmed. before is the status of the record before the change, from the record.
// recordIdsBefore holds the case record ids of the history before the change.
export type StatusChange = Readonly<{
  target: TargetStatus;
  before: string;
  caseRecordId: number;
  recordIdsBefore: readonly number[];
}>;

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
  notSent: "Assist did not send the change. The status did not change.",
  refusedNoRead: (status: number) =>
    `SchemeServe refused the change. The reply status was ${status}. Assist could not read the record again. Open the case again to see its status.`,
  refusedNoChange: (status: number) =>
    `SchemeServe refused the change. The reply status was ${status}. The record read after the change does not have the new status. The status did not change.`,
  refusedButChanged: (status: number) =>
    `SchemeServe refused the change, but the record now has the new status. The reply status was ${status}. Documents and emails may have gone out. Open the case again to check them.`,
  refusedNoClaim: (status: number) =>
    `SchemeServe refused the change. The reply status was ${status}. Assist cannot tell from the record what the change did. Open the case again to see its status.`,
  errorNoChange: (status: number) =>
    `SchemeServe reported an error. The reply status was ${status}. The record read after the change has the status from before. The status did not change, but SchemeServe may have sent documents or emails. Open the case again to check them.`,
  errorNoClaim: (status: number) =>
    `SchemeServe reported an error. The reply status was ${status}. Assist cannot tell from the record what the change did. Open the case again to see its status.`,
  errorButChanged: (status: number) =>
    `The record has the new status, but SchemeServe reported an error. The reply status was ${status}. Documents and emails may be incomplete. Open the case again to check them.`,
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
// refusal of setStatus for a label that is not a target. The other kinds are NOT_SENT_FAILURES in src/client/api.ts.
// src/client/quote.test.ts checks that the two lists match.
export const NOT_SENT_KINDS: readonly string[] = Object.freeze([
  "signed-out",
  "unknown-base",
  "bad-path",
  "auth-route",
  "read-only",
  "no-token",
  "bad-status",
]);

const NOT_SENT: ReadonlySet<string> = new Set(NOT_SENT_KINDS);

type Failure = { kind: string; status?: number };

function inRange(reply: Failure, low: number, high: number): reply is { kind: string; status: number } {
  return reply.status !== undefined && reply.status >= low && reply.status <= high;
}

function newIds(before: readonly number[], after: readonly number[]): number[] {
  const seen = new Set(before);
  return after.filter((id) => !seen.has(id)).sort((a, b) => a - b);
}

// The record read after the change, or why there is none. A read of another record is not a read of this one.
type Read =
  | { kind: "none" }
  | { kind: "other-record" }
  | { kind: "record"; status: string; referred: boolean; recordIds: readonly number[] };

function readOf(change: StatusChange, readBack: StatusReadBack): Read {
  if (!readBack.ok) return { kind: "none" };
  const { record } = readBack;
  if (record.caseRecordId !== change.caseRecordId) return { kind: "other-record" };
  return { kind: "record", status: record.status, referred: record.referred, recordIds: readBack.recordIds };
}

// After a 2xx reply, parsed or not, the read decides.
function fromRead(change: StatusChange, read: Read): StatusResult {
  if (read.kind === "none") return { kind: "unknown", reason: READ_BACK_TEXT.readFailed };
  if (read.kind === "other-record") return { kind: "unknown", reason: READ_BACK_TEXT.otherRecord };
  const newRecordIds = newIds(change.recordIdsBefore, read.recordIds);
  const kind = read.status === change.target ? "done" : "held";
  return { kind, landed: read.status, referred: read.referred, newRecordIds };
}

// After a 4xx or a 5xx, the read is judged against the status before the change and the target.
// A 4xx can come after the status changed. The legacy write calls other services
// (QA/BLL/CaseRecordCreationService.cs:2481-2485), and BaseApi/Middleware/ExceptionWriter.cs:137-139 keeps the status of any
// ISchemeServeException. So "did not change" needs a read that shows the status before, and "changed" needs a read
// that shows the target. When the target equals the status before, or the read shows a third status, Assist makes
// no claim.
type ErrorRead = "no-read" | "unchanged" | "changed" | "no-claim";

function judge(change: StatusChange, read: Read): ErrorRead {
  if (read.kind !== "record") return "no-read";
  if (change.target === change.before) return "no-claim";
  if (read.status === change.before) return "unchanged";
  if (read.status === change.target) return "changed";
  return "no-claim";
}

function fromRefusal(change: StatusChange, status: number, read: Read): StatusResult {
  switch (judge(change, read)) {
    case "no-read":
      return { kind: "failed", reason: READ_BACK_TEXT.refusedNoRead(status) };
    case "unchanged":
      return { kind: "failed", reason: READ_BACK_TEXT.refusedNoChange(status) };
    case "changed":
      return { kind: "unknown", reason: READ_BACK_TEXT.refusedButChanged(status) };
    case "no-claim":
      return { kind: "unknown", reason: READ_BACK_TEXT.refusedNoClaim(status) };
  }
}

function fromServerError(change: StatusChange, status: number, read: Read): StatusResult {
  switch (judge(change, read)) {
    case "no-read":
      return { kind: "unknown", reason: READ_BACK_TEXT.unclear };
    case "unchanged":
      return { kind: "unknown", reason: READ_BACK_TEXT.errorNoChange(status) };
    case "changed":
      return { kind: "unknown", reason: READ_BACK_TEXT.errorButChanged(status) };
    case "no-claim":
      return { kind: "unknown", reason: READ_BACK_TEXT.errorNoClaim(status) };
  }
}

// 1. A call that was not sent is failed.
// 2. A 2xx reply, parsed or not: the read decides. The target status is done. Another status is held. No read, or a
//    read of another record, is unknown.
// 3. A 4xx: a read with the status before is failed. A read with the target is unknown. No read is failed, with no
//    claim about the status. Any other read, or a target equal to the status before, is unknown with no claim.
// 4. A 5xx: always unknown. The text says what the read shows, as for a 4xx. No read gives the unclear text.
// 5. A time-out, a network failure, a 401 after the send, an ended session, or a kind that Assist does not know is
//    unknown, whatever the read shows. The change may have landed, so Assist stops, as in slice 2.
// The status compares as exact text.
export function compareStatus(change: StatusChange, reply: StatusReply, readBack: StatusReadBack): StatusResult {
  const read = readOf(change, readBack);
  if (reply.ok) return fromRead(change, read);
  if (NOT_SENT.has(reply.kind)) return { kind: "failed", reason: READ_BACK_TEXT.notSent };
  if (reply.kind === "bad-json" && inRange(reply, 200, 299)) return fromRead(change, read);
  if (reply.kind === "http" && inRange(reply, 400, 499)) return fromRefusal(change, reply.status, read);
  if (reply.kind === "http" && inRange(reply, 500, 599)) return fromServerError(change, reply.status, read);
  if (reply.kind === "timeout") return { kind: "unknown", reason: READ_BACK_TEXT.timeout };
  return { kind: "unknown", reason: READ_BACK_TEXT.unclear };
}
