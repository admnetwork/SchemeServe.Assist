import { NOT_SENT_FAILURES, type ApiClient, type ApiFailureKind } from "../../client/api";
import { coreMessage } from "../../client/core-message";
import { getEndorsement, patchEndorsement } from "../../client/library";
import { saveIssuesOf } from "../../client/write-issues";
import { endorsementLabel } from "../../domain/bundle/endorsement-label";
import { emptyAfterFields, ENDORSEMENT_UPDATE_FIELDS, ENDORSEMENT_UPDATE_TEXT, endorsementPatch, type EndorsementMatch } from "../../domain/bundle/endorsement-update";
import type { ReadBackRow } from "../../domain/proposal";
import type { StepOutcome } from "../useConfirm";

// The step that updates the matched endorsements that the person chose, slice 10 Task 9. Plan: docs/specs/doing/
// slice-10-copy-gaps-plan.md, Task 9. Spec: docs/specs/doing/slice-10-copy-gaps.md, Part A, "Endorsement update".
// For each endorsement, in order:
// 1. Read it by id. Its identifier, insurer, and each field that the update changes must still equal the target read of
//    the proposal. Otherwise the step stops and sends nothing, because the before values are no longer true.
// 2. Send PATCH /endorsements/{id} with replace on the changed fields of title, body, and type only (library.ts).
// 3. Read it again and compare title, body, and type with the bundle, and identifier and insurer with the first read.
//    A difference fails the step.
// A failure stops the step, and Assist never sends an update again. Core answers 400, 403, and 404 before it writes
// (BaseApi/Controllers/CrudController.cs:188-212, EndorsementsApi/BLL/EndorsementLibsService.cs:62-68), so such an
// answer fails the step. Any other failure after the send is "outcome unknown". Nic's first use on a dev test scheme is
// the proof of the route (slice 10 probe 4), so each failure names Core's answer.

export type EndorsementUpdateInput = {
  matches: readonly EndorsementMatch[];
  writes: ApiClient;
  reads: ApiClient;
  // The paced send of a write (import-steps.ts).
  write: <T>(send: () => Promise<T>) => Promise<T>;
  // The write check of the values that the update sends. It gives the reason of a refusal.
  check: (label: string, values: Record<string, unknown>, sourceId: EndorsementMatch["sourceId"]) => string | undefined;
  progress: (done: number, total: number) => void;
};

// The failures that Core gives before it writes the row.
const BEFORE_WRITE_STATUSES: ReadonlySet<number> = new Set([400, 403, 404, 415]);

// Text that says Core refused the request body or its media type. Not the bare word "body": the endorsement has a
// field named Body, and a 400 about that field is not about the content type (review of Task 9).
const BODY_OR_MEDIA = /media type|content.?type|request body|json.?patch/i;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// A text field: null, undefined, and "" are the same value.
function textValue(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function failureText(kind: ApiFailureKind, status: number | undefined): string {
  if (kind === "http" && status !== undefined) return `SchemeServe returned status ${status}.`;
  if (kind === "network") return "Assist could not connect to SchemeServe.";
  if (kind === "timeout") return "SchemeServe did not answer in time.";
  if (kind === "bad-json") return "The answer is not JSON that Assist can read.";
  if (kind === "session-ended" || kind === "signed-out") return "The session ended.";
  return `The call failed (${kind}).`;
}

// Core's answer to a refused update: the messages of a 400, or the title or message of another status.
function coreAnswer(status: number, body: string | undefined): string | undefined {
  if (status === 400) return saveIssuesOf(body).map(({ name, message }) => (name ? `${name}: ${message}` : message)).join(" ");
  return coreMessage(body) ?? undefined;
}

export async function runEndorsementUpdates({ matches, writes, reads, write, check, progress }: EndorsementUpdateInput): Promise<StepOutcome> {
  const rows: ReadBackRow[] = [];
  const updated: string[] = [];
  const differ: string[] = [];
  const outcome = (stop?: { state: StepOutcome["state"]; reason: string }): StepOutcome => {
    const done = updated.length > 0 ? `Updated: ${updated.join(", ")}.` : "";
    const differs = rows.some(({ matches: same }) => !same);
    if (stop) return { state: stop.state, message: [stop.reason, done].filter(Boolean).join(" "), readBack: rows, ...(differs ? { check: "differs" as const } : {}) };
    if (differs) return { state: "failed", message: [ENDORSEMENT_UPDATE_TEXT.differs(differ), done].filter(Boolean).join(" "), readBack: rows, check: "differs" };
    return { state: "done", ...(done ? { message: done } : {}), readBack: rows, check: "matches" };
  };
  progress(0, matches.length);
  for (const [at, match] of matches.entries()) {
    const id = match.target.id;
    const name = `endorsement ${match.identifier} (id ${id})`;
    // 1. The read before the send.
    const before = await getEndorsement(reads, id);
    if (!before.ok) {
      const gone = before.kind === "http" && before.status === 404;
      return outcome({ state: "failed", reason: `Assist could not read ${name}${gone ? ": it is not on the target" : ""}. ${gone ? "" : failureText(before.kind, before.status)} Assist sent no update.`.replace(/\s+/g, " ").trim() });
    }
    const current = before.data;
    const moved = current.identifier !== match.identifier || current.insurerId !== match.insurerId || match.changes.some(({ field, before: value }) => textValue(current[field]) !== value);
    if (moved) return outcome({ state: "failed", reason: ENDORSEMENT_UPDATE_TEXT.changedOnTarget(match.identifier, id) });
    // 2. The send. The plan blocks an update with an empty field. The step checks it again and sends nothing.
    const empty = emptyAfterFields(match);
    if (empty.length > 0) return outcome({ state: "failed", reason: ENDORSEMENT_UPDATE_TEXT.emptyField(match.identifier, empty) });
    const ops = endorsementPatch(match.changes);
    const values = Object.fromEntries(ops.map(({ path, value }) => [path.slice(1), value]));
    const refused = check(name, values, match.sourceId);
    if (refused) return outcome({ state: "failed", reason: refused });
    const result = await write(() => patchEndorsement(writes, id, ops));
    if (!result.ok) {
      if (NOT_SENT_FAILURES.has(result.kind)) return outcome({ state: "failed", reason: `Assist did not send the update of ${name}. ${failureText(result.kind, result.status)}` });
      if (result.kind === "http" && result.status !== undefined && BEFORE_WRITE_STATUSES.has(result.status)) {
        const answer = "body" in result ? coreAnswer(result.status, result.body) : undefined;
        const media = result.status === 415 || (answer !== undefined && BODY_OR_MEDIA.test(answer));
        const reason = `SchemeServe refused the update of ${name} with status ${result.status}${answer ? `: ${answer}` : "."}`;
        return outcome({ state: "failed", reason: `${reason}${media ? ` ${ENDORSEMENT_UPDATE_TEXT.contentType}` : " SchemeServe did not change it. Assist sent nothing again."}` });
      }
      const answer = result.kind === "http" && "body" in result && result.status !== undefined ? coreMessage(result.body) : null;
      return outcome({
        state: "outcome unknown",
        reason: `SchemeServe did not confirm the update of ${name}. ${failureText(result.kind, result.status)}${answer ? ` ${answer}` : ""} SchemeServe may have changed it. Assist sent nothing again. Check the endorsement on the target.`,
      });
    }
    // 3. The read-back.
    const after = await getEndorsement(reads, id);
    if (!after.ok) {
      return outcome({ state: "outcome unknown", reason: `SchemeServe confirmed the update of ${name}, and Assist could not read it back. ${failureText(after.kind, after.status)} Check the endorsement on the target.` });
    }
    const label = `Endorsement ${match.identifier}`;
    let same = true;
    for (const field of ENDORSEMENT_UPDATE_FIELDS) {
      const change = match.changes.find((item) => item.field === field);
      const intended = change ? change.after : textValue(current[field]);
      const back = textValue(after.data[field]);
      if (intended !== back) same = false;
      rows.push({ field: `${label}: ${field}`, intended, readBack: back, matches: intended === back });
    }
    for (const field of ["identifier", "insurerId"] as const) {
      const ok = after.data[field] === current[field];
      if (!ok) same = false;
      rows.push({ field: `${label}: ${field}`, intended: current[field], readBack: after.data[field], matches: ok });
    }
    if (!same) differ.push(match.identifier);
    updated.push(`${endorsementLabel(match.identifier, isObject(after.data) ? after.data.title : undefined)} (id ${id})`);
    progress(at + 1, matches.length);
  }
  return outcome();
}
