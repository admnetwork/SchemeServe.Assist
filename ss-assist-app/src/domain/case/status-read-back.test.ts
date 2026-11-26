import { describe, expect, it } from "vitest";
import { compareStatus, READ_BACK_TEXT, type StatusChange, type StatusReadBack } from "./status-read-back";

const change: StatusChange = { target: "User Saved", caseRecordId: 900003, recordIdsBefore: [900003, 900002] };

function readBack(status: string, referred = false, recordIds: number[] = [900003, 900002]): StatusReadBack {
  return { ok: true, record: { caseRecordId: 900003, status, referred }, recordIds };
}

const OK = { ok: true } as const;

describe("compareStatus", () => {
  it("gives done when the record read after the change has the target status", () => {
    expect(compareStatus(change, OK, readBack("User Saved"))).toEqual({
      kind: "done",
      landed: "User Saved",
      referred: false,
      newRecordIds: [],
    });
  });

  // The entry check on dev: a referred record changed to User Saved, and referred stayed true. That is done.
  it("gives done for a record that stays referred", () => {
    expect(compareStatus(change, OK, readBack("User Saved", true))).toEqual({
      kind: "done",
      landed: "User Saved",
      referred: true,
      newRecordIds: [],
    });
  });

  it("gives held when Core answered 200 and the record has another status", () => {
    expect(compareStatus(change, OK, readBack("Quotation", true))).toEqual({
      kind: "held",
      landed: "Quotation",
      referred: true,
      newRecordIds: [],
    });
  });

  it("compares the status as exact text", () => {
    expect(compareStatus(change, OK, readBack("user saved")).kind).toBe("held");
    expect(compareStatus(change, OK, readBack("User Saved ")).kind).toBe("held");
    expect(compareStatus(change, OK, readBack("UserSaved")).kind).toBe("held");
  });

  it("shows a new record in the history as a side effect", () => {
    const after = readBack("User Saved", false, [900004, 900003, 900002]);
    expect(compareStatus(change, OK, after)).toEqual({
      kind: "done",
      landed: "User Saved",
      referred: false,
      newRecordIds: [900004],
    });
    const held = readBack("Quotation", true, [900003, 900002, 900005, 900004]);
    expect(compareStatus(change, OK, held)).toMatchObject({ kind: "held", newRecordIds: [900004, 900005] });
  });

  it("does not show a record that left the history as a side effect", () => {
    const after = readBack("User Saved", false, [900003]);
    expect(compareStatus(change, OK, after)).toMatchObject({ kind: "done", newRecordIds: [] });
  });

  it.each([400, 403, 404, 409, 422])("gives failed when Core refused the change with %i", (status) => {
    expect(compareStatus(change, { ok: false, kind: "http", status }, readBack("User Saved"))).toEqual({
      kind: "failed",
      reason: READ_BACK_TEXT.refused(status),
    });
  });

  it.each(["signed-out", "unknown-base", "bad-path", "auth-route", "read-only", "no-token", "bad-status"])(
    "gives failed when Assist did not send the change (%s)",
    (kind) => {
      expect(compareStatus(change, { ok: false, kind }, readBack("User Saved"))).toEqual({
        kind: "failed",
        reason: READ_BACK_TEXT.notSent,
      });
    },
  );

  // The change may have landed, so Assist does not say failed.
  it.each<[string, { ok: false; kind: string; status?: number }]>([
    ["a 500", { ok: false, kind: "http", status: 500 }],
    ["a 503", { ok: false, kind: "http", status: 503 }],
    ["a network failure", { ok: false, kind: "network" }],
    ["a 401 after the send", { ok: false, kind: "unauthorized-after-send", status: 401 }],
    ["an ended session", { ok: false, kind: "session-ended", status: 401 }],
    ["a 200 reply that does not parse", { ok: false, kind: "bad-json", status: 200 }],
    ["a kind that Assist does not know", { ok: false, kind: "something-new" }],
  ])("gives unknown for %s", (_name, reply) => {
    expect(compareStatus(change, reply, readBack("User Saved"))).toEqual({ kind: "unknown", reason: READ_BACK_TEXT.unclear });
  });

  it("gives unknown with its own reason for a time-out", () => {
    expect(compareStatus(change, { ok: false, kind: "timeout" }, readBack("User Saved"))).toEqual({
      kind: "unknown",
      reason: READ_BACK_TEXT.timeout,
    });
  });

  it("gives unknown when the read after the change failed", () => {
    expect(compareStatus(change, OK, { ok: false })).toEqual({ kind: "unknown", reason: READ_BACK_TEXT.readFailed });
  });

  it("gives unknown when the read gave another record", () => {
    const other: StatusReadBack = { ok: true, record: { caseRecordId: 900004, status: "User Saved", referred: false }, recordIds: [900004, 900003] };
    expect(compareStatus(change, OK, other)).toEqual({ kind: "unknown", reason: READ_BACK_TEXT.otherRecord });
  });

  it("never gives done from the reply alone", () => {
    expect(compareStatus(change, OK, readBack("Quotation")).kind).not.toBe("done");
    expect(compareStatus(change, OK, { ok: false }).kind).not.toBe("done");
  });
});
