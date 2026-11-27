import { describe, expect, it } from "vitest";
import { compareStatus, READ_BACK_TEXT, type StatusChange, type StatusReadBack } from "./status-read-back";

const change: StatusChange = { target: "User Saved", before: "Quotation", caseRecordId: 900003, recordIdsBefore: [900003, 900002] };

// The target equals the status before the change. The same-status warning only warns, so this can be sent.
const sameStatus: StatusChange = { ...change, before: "User Saved" };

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

  const REFUSALS = [400, 403, 404, 409, 422];

  // A 4xx can come after the status changed: the legacy write calls other services
  // (QA/BLL/CaseRecordCreationService.cs:2481-2485), and ExceptionWriter.cs:137-139 keeps their status.
  it.each(REFUSALS)("gives failed for %i when the read shows another status", (status) => {
    expect(compareStatus(change, { ok: false, kind: "http", status }, readBack("Quotation"))).toEqual({
      kind: "failed",
      reason: READ_BACK_TEXT.refusedNoChange(status),
    });
  });

  it.each(REFUSALS)("gives unknown for %i when the read shows the target status", (status) => {
    expect(compareStatus(change, { ok: false, kind: "http", status }, readBack("User Saved"))).toEqual({
      kind: "unknown",
      reason: READ_BACK_TEXT.refusedButChanged(status),
    });
  });

  it.each(REFUSALS)("gives failed for %i with no read, and does not say the status did not change", (status) => {
    const result = compareStatus(change, { ok: false, kind: "http", status }, { ok: false });
    expect(result).toEqual({ kind: "failed", reason: READ_BACK_TEXT.refusedNoRead(status) });
    expect(READ_BACK_TEXT.refusedNoRead(status)).not.toContain("did not change");
  });

  it("gives failed with no claim of no change for a 4xx when the read gave another record", () => {
    const other: StatusReadBack = { ok: true, record: { caseRecordId: 900004, status: "User Saved", referred: false }, recordIds: [900004] };
    expect(compareStatus(change, { ok: false, kind: "http", status: 400 }, other)).toEqual({
      kind: "failed",
      reason: READ_BACK_TEXT.refusedNoRead(400),
    });
  });

  it("starts each refusal text with the fixed sentence", () => {
    expect(READ_BACK_TEXT.refusedNoRead(400)).toMatch(/^SchemeServe refused the change\. /);
    expect(READ_BACK_TEXT.refusedNoChange(400)).toMatch(/^SchemeServe refused the change\. .*The status did not change\.$/);
    expect(READ_BACK_TEXT.refusedButChanged(400)).toContain("Documents and emails may have gone out.");
  });

  it.each(["signed-out", "unknown-base", "bad-path", "auth-route", "read-only", "no-token", "bad-status"])(
    "gives failed when Assist did not send the change (%s)",
    (kind) => {
      expect(compareStatus(change, { ok: false, kind }, { ok: false })).toEqual({
        kind: "failed",
        reason: READ_BACK_TEXT.notSent,
      });
      expect(READ_BACK_TEXT.notSent).toBe("Assist did not send the change. The status did not change.");
    },
  );

  it.each([500, 502, 503])("gives unknown with its own text for %i when the read shows the target status", (status) => {
    expect(compareStatus(change, { ok: false, kind: "http", status }, readBack("User Saved"))).toEqual({
      kind: "unknown",
      reason: READ_BACK_TEXT.errorButChanged(status),
    });
    expect(READ_BACK_TEXT.errorButChanged(status)).toContain("Documents and emails may be incomplete.");
  });

  it.each<[string, StatusReadBack]>([
    ["no read", { ok: false }],
    ["another record", { ok: true, record: { caseRecordId: 900004, status: "User Saved", referred: false }, recordIds: [900004] }],
  ])("gives unknown for a 500 and %s", (_name, back) => {
    expect(compareStatus(change, { ok: false, kind: "http", status: 500 }, back)).toEqual({ kind: "unknown", reason: READ_BACK_TEXT.unclear });
  });

  // A 2xx reply that does not parse: the read decides, as for a parsed 2xx.
  describe("with a 2xx reply that does not parse", () => {
    const badJson = { ok: false, kind: "bad-json", status: 200 } as const;

    it("gives done when the read shows the target status", () => {
      expect(compareStatus(change, badJson, readBack("User Saved", true))).toEqual({
        kind: "done",
        landed: "User Saved",
        referred: true,
        newRecordIds: [],
      });
    });

    it("gives held when the read shows another status", () => {
      expect(compareStatus(change, badJson, readBack("Quotation"))).toMatchObject({ kind: "held", landed: "Quotation" });
    });

    it("gives unknown when the read failed or gave another record", () => {
      expect(compareStatus(change, badJson, { ok: false })).toEqual({ kind: "unknown", reason: READ_BACK_TEXT.readFailed });
      const other: StatusReadBack = { ok: true, record: { caseRecordId: 900004, status: "User Saved", referred: false }, recordIds: [900004] };
      expect(compareStatus(change, badJson, other)).toEqual({ kind: "unknown", reason: READ_BACK_TEXT.otherRecord });
    });

    it("gives unknown for bad-json with no 2xx status", () => {
      expect(compareStatus(change, { ok: false, kind: "bad-json" }, readBack("User Saved"))).toEqual({ kind: "unknown", reason: READ_BACK_TEXT.unclear });
    });
  });

  // The change may have landed, so Assist does not say failed. The read does not change these.
  it.each<[string, { ok: false; kind: string; status?: number }]>([
    ["a network failure", { ok: false, kind: "network" }],
    ["a 401 after the send", { ok: false, kind: "unauthorized-after-send", status: 401 }],
    ["an ended session", { ok: false, kind: "session-ended", status: 401 }],
    ["a kind that Assist does not know", { ok: false, kind: "something-new" }],
  ])("gives unknown for %s", (_name, reply) => {
    for (const back of [readBack("User Saved"), readBack("Quotation"), { ok: false } as const]) {
      expect(compareStatus(change, reply, back)).toEqual({ kind: "unknown", reason: READ_BACK_TEXT.unclear });
    }
  });

  it("gives unknown with its own reason for a time-out, whatever the read shows", () => {
    for (const back of [readBack("User Saved"), readBack("Quotation"), { ok: false } as const]) {
      expect(compareStatus(change, { ok: false, kind: "timeout" }, back)).toEqual({ kind: "unknown", reason: READ_BACK_TEXT.timeout });
    }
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

// After a 4xx or a 5xx, the read is judged against the status before the change and the target.
describe("compareStatus after a 4xx or a 5xx", () => {
  it("gives unknown with the 5xx text that the status did not change, when the read shows the status before", () => {
    expect(compareStatus(change, { ok: false, kind: "http", status: 500 }, readBack("Quotation"))).toEqual({
      kind: "unknown",
      reason: READ_BACK_TEXT.errorNoChange(500),
    });
    expect(READ_BACK_TEXT.errorNoChange(500)).toBe(
      "SchemeServe reported an error. The reply status was 500. The record read after the change has the status from before. The status did not change, but SchemeServe may have sent documents or emails. Open the case again to check them.",
    );
  });

  it.each([400, 500])("gives unknown with no claim for %i when the target equals the status before", (status) => {
    const reason = status === 400 ? READ_BACK_TEXT.refusedNoClaim(status) : READ_BACK_TEXT.errorNoClaim(status);
    expect(compareStatus(sameStatus, { ok: false, kind: "http", status }, readBack("User Saved"))).toEqual({ kind: "unknown", reason });
  });

  it.each([400, 500])("gives unknown with no claim for %i when the read shows a third status", (status) => {
    const reason = status === 400 ? READ_BACK_TEXT.refusedNoClaim(status) : READ_BACK_TEXT.errorNoClaim(status);
    expect(compareStatus(change, { ok: false, kind: "http", status }, readBack("Declined"))).toEqual({ kind: "unknown", reason });
  });

  it.each([400, 500])("gives unknown with no claim for %i when the target equals the status before and the read shows another", (status) => {
    const reason = status === 400 ? READ_BACK_TEXT.refusedNoClaim(status) : READ_BACK_TEXT.errorNoClaim(status);
    expect(compareStatus(sameStatus, { ok: false, kind: "http", status }, readBack("Quotation"))).toEqual({ kind: "unknown", reason });
  });

  it("makes no claim about a change in the no-claim texts, and says to open the case again", () => {
    for (const text of [READ_BACK_TEXT.refusedNoClaim(400), READ_BACK_TEXT.errorNoClaim(500)]) {
      expect(text).not.toContain("did not change");
      expect(text).not.toContain("now has the new status");
      expect(text).toContain("Open the case again");
    }
  });

  it("gives done after a 2xx when the target equals the status before and the read shows it", () => {
    expect(compareStatus(sameStatus, { ok: true }, readBack("User Saved"))).toMatchObject({ kind: "done" });
  });
});
