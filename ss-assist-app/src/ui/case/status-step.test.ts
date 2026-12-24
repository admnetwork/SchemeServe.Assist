import { describe, expect, it, vi } from "vitest";
import type { ApiClient, ApiResult } from "../../client/api";
import { READ_BACK_TEXT, type StatusChange } from "../../domain/case/status-read-back";
import { emailsAreReal } from "../../domain/checks/case/emails-are-real";
import { REAL_EMAIL_ENVIRONMENTS } from "../../domain/environments";
import { emailWarning } from "../parts/ConfirmBox";
import { EMAIL_OPERATIONS } from "../Proposal";
import { confirmTail, statusStep, STATUS_TEXT, type StatusRunDetail } from "./status-step";

// The step of a status change with a fake ApiClient. Synthetic data only. Plan Task 10, review R1 and R2.

const CASE_ID = 620001;
const RECORD_ID = 790001;
const OTHER_RECORD_ID = 790009;

const CHANGE: StatusChange = { target: "User Saved", before: "Quotation", caseRecordId: RECORD_ID, recordIdsBefore: [RECORD_ID] };

function record(caseRecordId = RECORD_ID, status = "User Saved") {
  return {
    lcid: 2057,
    status,
    type: "First Premium",
    inceptionDate: "2026-01-01T00:00:00",
    expiryDate: "2026-12-31T00:00:00",
    questionSetId: 9,
    caseId: CASE_ID,
    caseRecordRiskGroups: [],
    tags: [],
    caseRecordId,
    clientId: 5,
    schemeId: 55,
    agentId: 6,
    masterAccountId: 7,
    schemeSiteId: 1,
    referred: false,
    totalPremium: 120,
  };
}

function history(ids = [RECORD_ID]) {
  return {
    skip: 0,
    size: 100,
    sortBy: null,
    sortDirection: "DESC",
    totalItemCount: ids.length,
    items: ids.map((caseRecordId) => ({
      caseRecordId,
      caseId: CASE_ID,
      clientId: 5,
      schemeId: 55,
      referred: false,
      status: "User Saved",
      type: "First Premium",
      inceptionDate: "2026-01-01T00:00:00",
      expiryDate: "2026-12-31T00:00:00",
      createdDate: "2026-01-01T00:00:00",
      totalPremium: 120,
      caseRecordRiskGroups: null,
      tags: null,
    })),
  };
}

type PostReply = ApiResult<unknown> | "throw";

// A fake ApiClient. It records each call. post gives the reply, or throws. get gives the record and the history.
// now is the record before the write, and undefined is a read that fails.
function fakeApi(post: PostReply, readRecord: unknown = record(), now: unknown = record(RECORD_ID, "Quotation")) {
  const calls: string[] = [];
  let read = false;
  const ok = (data: unknown): ApiResult<unknown> => ({ ok: true, status: 200, data });
  const api = {
    get: async (path: string) => {
      calls.push(`GET ${path}`);
      if (path === `/cases/caserecords/${RECORD_ID}`) {
        const first = !read;
        read = true;
        if (first) return now === undefined ? { ok: false, kind: "http", status: 500 } : ok(now);
        return ok(readRecord);
      }
      if (path.startsWith(`/cases/${CASE_ID}/history`)) return ok(history());
      return { ok: false, kind: "http", status: 404 };
    },
    post: async (path: string) => {
      calls.push(`POST ${path}`);
      if (post === "throw") throw new Error("synthetic");
      return post;
    },
    put: async () => ({ ok: false, kind: "http", status: 405 }),
    patch: async () => ({ ok: false, kind: "http", status: 405 }),
    delete: async () => ({ ok: false, kind: "http", status: 405 }),
  } as unknown as ApiClient;
  return { api, calls };
}

async function run(api: ApiClient, change: StatusChange = CHANGE, accessGroup: string | undefined = "Administrators") {
  let detail: StatusRunDetail | undefined;
  const onChanged = vi.fn();
  const outcome = await statusStep({
    api,
    caseId: CASE_ID,
    change,
    accessGroup,
    laterQuote: false,
    referredBefore: false,
    historyBefore: true,
    onChanged,
    onDetail: (value) => {
      detail = value;
    },
  });
  return { outcome, detail, onChanged };
}

function reads(calls: string[]) {
  return calls.filter((call) => call.startsWith("GET"));
}

const FIRST_READ = `GET /cases/caserecords/${RECORD_ID}`;

// Review of Task 17: the record can change between the pick and Confirm.
describe("the read directly before the send", () => {
  const PENDING: StatusChange = { ...CHANGE, target: "Pending" };
  const posts = (calls: string[]) => calls.filter((call) => call.startsWith("POST"));

  it.each(["Administrators", "AdmSuperUsers", "Users", "Clients"])("sends nothing for %s when the status changed, and says what changed", async (group) => {
    const { api, calls } = fakeApi({ ok: true, status: 200, data: {} }, record(), record(RECORD_ID, "On Cover"));
    const { outcome, onChanged } = await run(api, PENDING, group);
    expect(outcome).toEqual({ state: "failed", message: STATUS_TEXT.changed("Quotation", "On Cover") });
    expect(posts(calls)).toEqual([]);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("sends nothing when the record is now referred", async () => {
    const { api, calls } = fakeApi({ ok: true, status: 200, data: {} }, record(), { ...record(RECORD_ID, "Quotation"), referred: true });
    const { outcome, onChanged } = await run(api);
    expect(outcome).toEqual({ state: "failed", message: STATUS_TEXT.referredChanged(true) });
    expect(posts(calls)).toEqual([]);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it.each(["Administrators", "Users"])("sends nothing for %s when the read fails", async (group) => {
    const { api, calls } = fakeApi({ ok: true, status: 200, data: {} }, record(), undefined);
    const { outcome, onChanged } = await run(api, PENDING, group);
    expect(outcome).toEqual({ state: "failed", message: STATUS_TEXT.notRead });
    expect(posts(calls)).toEqual([]);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("reads the history too before :setoncover, and sends once when nothing changed", async () => {
    const { api, calls } = fakeApi({ ok: true, status: 200, data: {} }, record(RECORD_ID, "On Cover"));
    expect((await run(api, { ...CHANGE, target: "On Cover" }, "Users")).outcome.state).toBe("done");
    expect(calls.slice(0, 2).sort()).toEqual([`GET /cases/${CASE_ID}/history?Skip=0&Size=100`, FIRST_READ].sort());
    expect(calls[2]).toMatch(/^POST .*:setoncover$/);
    expect(posts(calls)).toHaveLength(1);
  });
});

describe("statusStep", () => {
  it("gives failed with no read when the client refused the label before the send", async () => {
    const { api, calls } = fakeApi({ ok: true, status: 200, data: {} });
    const { outcome, detail } = await run(api, { ...CHANGE, target: "Error" as StatusChange["target"] });
    expect(outcome).toEqual({ state: "failed", message: READ_BACK_TEXT.notSent });
    expect(calls).toEqual([FIRST_READ]);
    expect(detail?.sent).toBe(false);
  });

  it("gives failed with no read after a read-only refusal", async () => {
    const { api, calls } = fakeApi({ ok: false, kind: "read-only" });
    const { outcome, detail } = await run(api);
    expect(outcome.state).toBe("failed");
    expect(outcome.message).toBe(READ_BACK_TEXT.notSent);
    expect(reads(calls)).toEqual([FIRST_READ]);
    expect(detail?.sent).toBe(false);
    expect(detail?.after).toBeNull();
  });

  it("reads the record and the history once after a time-out, and gives unknown with a new load", async () => {
    const { api, calls } = fakeApi({ ok: false, kind: "timeout" });
    const { outcome, detail } = await run(api);
    expect(outcome).toEqual({ state: "outcome unknown", message: READ_BACK_TEXT.timeout, loadAgain: true });
    expect(reads(calls).sort()).toEqual([FIRST_READ, `GET /cases/${CASE_ID}/history?Skip=0&Size=100`, `GET /cases/caserecords/${RECORD_ID}`].sort());
    expect(detail?.sent).toBe(true);
  });

  it("reads the record and the history once after a write that throws, and gives unknown with a new load", async () => {
    const { api, calls } = fakeApi("throw");
    const { outcome } = await run(api);
    expect(outcome).toEqual({ state: "outcome unknown", message: READ_BACK_TEXT.unclear, loadAgain: true });
    expect(reads(calls)).toHaveLength(3);
  });

  it("gives unknown when the read gives another case record", async () => {
    // getCaseRecord refuses a record with another id, so the read counts as no read of this record.
    const { api } = fakeApi({ ok: true, status: 200, data: {} }, record(OTHER_RECORD_ID));
    const { outcome } = await run(api);
    expect(outcome.state).toBe("outcome unknown");
    expect(outcome.loadAgain).toBe(true);
  });

  it("gives done after a 200 and a read with the target", async () => {
    const { api } = fakeApi({ ok: true, status: 200, data: {} });
    const { outcome } = await run(api);
    expect(outcome).toEqual({ state: "done", message: STATUS_TEXT.done("User Saved"), check: "matches" });
  });

  it("adds Core's message after the status sentence of a refusal", async () => {
    const { api } = fakeApi({ ok: false, kind: "http", status: 400, message: "Synthetic refusal" } as ApiResult<unknown>, record(RECORD_ID, "Quotation"));
    const { outcome } = await run(api);
    expect(outcome.state).toBe("failed");
    expect(outcome.message).toBe(`${READ_BACK_TEXT.refusedNoChange(400)}\nSchemeServe said: Synthetic refusal`);
  });

  it("adds Core's message after the status sentence of a server error", async () => {
    const { api } = fakeApi({ ok: false, kind: "http", status: 500, message: "Synthetic failure" } as ApiResult<unknown>, record(RECORD_ID, "Quotation"));
    const { outcome } = await run(api);
    expect(outcome.state).toBe("outcome unknown");
    expect(outcome.message).toBe(`${READ_BACK_TEXT.errorNoChange(500)}\nSchemeServe said: Synthetic failure`);
  });
});

// Review of slice 5 Task 13: the Confirm text of a status change and the email warning come from two places. On each
// environment the box must hold exactly one sentence about the recipients of the emails.
describe("confirmTail and the email warning", () => {
  it("names the recipients once on each environment, with the warning that EMAIL_OPERATIONS adds", () => {
    expect(EMAIL_OPERATIONS.has("case.set-status")).toBe(true);
    for (const environment of ["dev", "labs", "beta", "live"] as const) {
      const warning = EMAIL_OPERATIONS.has("case.set-status") ? emailWarning(environment) : null;
      const text = `${STATUS_TEXT.confirmLead} ${environment}${confirmTail(environment)}${warning === null ? "" : ` ${warning}`}`;
      const sentences = text.split(/(?<=\.)\s+/).filter((sentence) => /recipients/.test(sentence));
      expect(sentences).toHaveLength(1);
    }
  });

  it("uses one list of the environments where the emails are real", () => {
    expect([...REAL_EMAIL_ENVIRONMENTS].sort()).toEqual(["beta", "labs", "live"]);
    for (const environment of ["dev", "labs", "beta", "live"] as const) {
      expect(emailWarning(environment) !== null).toBe(REAL_EMAIL_ENVIRONMENTS.has(environment));
      const check = emailsAreReal.run({ caseRecordId: 1, status: "Quotation", referred: false, target: "On Cover", environment });
      expect(check.state !== "passed").toBe(REAL_EMAIL_ENVIRONMENTS.has(environment));
    }
  });
});
