import { describe, expect, it } from "vitest";
import { validateProposal } from "../validate-proposal";
import { buildStatusProposal, withConsequenceChecks, type StatusRecord } from "./status-proposal";
import { TARGET_STATUSES } from "./statuses";

// A synthetic latest record. No value comes from inputs/.
const RECORD: StatusRecord = { caseId: 910001, caseRecordId: 900101, status: "Quotation", referred: false };
const DEV = { environment: "dev", accountId: 7, readOnly: false, accessGroup: "Administrators" } as const;

describe("buildStatusProposal", () => {
  it.each(TARGET_STATUSES)("gives one step to %s that validateProposal accepts", (target) => {
    const p = buildStatusProposal(RECORD, target, DEV);
    expect(p.change.steps).toEqual([
      {
        n: 1,
        operation: "case.set-status",
        target: "case 910001, case record 900101",
        destination: { environment: "dev", base: "https://api.dev.schemeserve.com", accountId: "7" },
        before: { status: "Quotation" },
        after: { status: target },
        checks: [],
        included: true,
      },
    ]);
    expect(p.environment).toBe("dev");
    expect(p.accountId).toBe("7");
    expect(p.action.method).toEqual({ kind: "code" });
    expect(p.id).toBe(`case-status:900101:${target}`);
    expect(validateProposal(p, { readOnly: false })).toEqual([]);
  });

  it.each(["labs", "beta"] as const)("gives the step on %s with that base", (environment) => {
    const p = buildStatusProposal(RECORD, "User Saved", { environment, accountId: 7, readOnly: false, accessGroup: "Administrators" });
    expect(p.change.steps[0].destination).toEqual({ environment, base: `https://api.${environment}.schemeserve.com`, accountId: "7" });
    expect(validateProposal(p, { readOnly: false })).toEqual([]);
  });

  it("gives the step on live with the live base when the session can write, with the email warning", () => {
    const p = buildStatusProposal(RECORD, "User Saved", { environment: "live", accountId: 7, readOnly: false, accessGroup: "Administrators" });
    expect(p.change.steps).toHaveLength(1);
    expect(p.change.steps[0].destination).toEqual({ environment: "live", base: "https://api.schemeserve.com", accountId: "7" });
    expect(p.change.steps[0].after).toEqual({ status: "User Saved" });
    expect(p.action.issues).toEqual([]);
    expect(p.action.checks?.find((check) => check.id === "emails-are-real")?.state).toBe("failed");
  });

  it("gives no step in a read-only session on live", () => {
    const p = buildStatusProposal(RECORD, "User Saved", { environment: "live", accountId: 7, readOnly: true, accessGroup: "Administrators" });
    expect(p.change.steps).toEqual([]);
    expect(p.action.issues.map((issue) => issue.id)).toContain("case-status:live");
    expect(validateProposal(p, { readOnly: false })).toEqual([]);
  });

  it("gives the seven status warnings as warn checks, and a shown warning does not block", () => {
    const p = buildStatusProposal({ ...RECORD, referred: true }, "On Cover", { environment: "beta", accountId: 7, readOnly: false, accessGroup: "Administrators" });
    const checks = p.action.checks ?? [];
    expect(checks).toHaveLength(7);
    expect(checks.every((check) => check.level === "warn")).toBe(true);
    expect(checks.filter((check) => check.state === "failed").map((check) => check.id)).toEqual(["referred-to-on-cover", "emails-are-real"]);
    expect(validateProposal(p, { readOnly: false })).toEqual([]);
  });

  it("gives rule-test-open as not evaluated, because the proposal has no consequences block yet", () => {
    const p = buildStatusProposal(RECORD, "User Saved", DEV);
    expect(p.action.checks?.find((check) => check.id === "rule-test-open")?.state).toBe("not evaluated");
  });

  it("refuses a target that is not a target status, with no step and a blocking issue", () => {
    for (const target of ["Imminent", "Error", "on cover", "Invited", "Pending (Invited)", ""]) {
      const p = buildStatusProposal(RECORD, target, DEV);
      expect(p.change.steps).toEqual([]);
      const issues = validateProposal(p, { readOnly: false });
      expect(issues.map((issue) => issue.id)).toEqual(["case-status:unknown-target"]);
    }
  });

  it("takes before from the record's status for each target", () => {
    for (const status of ["Draft", "On Cover", "Imminent", "More Info"]) {
      for (const target of TARGET_STATUSES) {
        expect(buildStatusProposal({ ...RECORD, status }, target, DEV).change.steps[0].before).toEqual({ status });
      }
    }
  });

  it("takes no before value from model text: extra fields from a model reply are ignored", () => {
    // A model reply can name a status before the change. The builder reads only the record's fields.
    const fromModel = { kind: "set-status", caseId: 910001, before: "Draft", status: "Draft", target: "User Saved" };
    const record = { ...fromModel, ...RECORD } as StatusRecord;
    const p = buildStatusProposal(record, fromModel.target, DEV);
    expect(p.change.steps[0].before).toEqual({ status: "Quotation" });
    expect(JSON.stringify(p)).not.toContain('"Draft"');
  });

  it("gives another proposal id for another target, so Confirm state of one target never applies to another", () => {
    const ids = TARGET_STATUSES.map((target) => buildStatusProposal(RECORD, target, DEV).id);
    expect(new Set(ids).size).toBe(TARGET_STATUSES.length);
  });

  it("does not change the record", () => {
    const record = Object.freeze({ ...RECORD });
    buildStatusProposal(record, "Draft", DEV);
    expect(record).toEqual(RECORD);
  });
});

// Plan Task 11: the counts of the consequences block replace the status warnings of part 2, and nothing else.
describe("withConsequenceChecks", () => {
  const INPUT = { caseRecordId: 900101, status: "Quotation", referred: false, target: "User Saved", environment: "dev" } as const;
  const ruleTestOpen = (checks: ReturnType<typeof buildStatusProposal>["action"]["checks"]) => checks?.find((check) => check.id === "rule-test-open");

  it("shows rule-test-open when a line may run or a question has no answer", () => {
    const p = buildStatusProposal(RECORD, "User Saved", DEV);
    expect(ruleTestOpen(p.action.checks)?.state).toBe("not evaluated");
    expect(ruleTestOpen(withConsequenceChecks(p, INPUT, { mayRun: 1, unanswered: 0 }).action.checks)?.state).toBe("failed");
    expect(ruleTestOpen(withConsequenceChecks(p, INPUT, { mayRun: 0, unanswered: 1 }).action.checks)?.state).toBe("failed");
    expect(ruleTestOpen(withConsequenceChecks(p, INPUT, { mayRun: 0, unanswered: 0 }).action.checks)?.state).toBe("passed");
  });

  it("never changes the steps, before, after, or any other part of the proposal", () => {
    const p = buildStatusProposal(RECORD, "User Saved", DEV);
    const snapshot = JSON.parse(JSON.stringify(p));
    const next = withConsequenceChecks(p, INPUT, { mayRun: 2, unanswered: 1 });
    expect(next.change).toEqual(snapshot.change);
    expect(next.change.steps[0].before).toEqual({ status: "Quotation" });
    expect(next.change.steps[0].after).toEqual({ status: "User Saved" });
    const { checks: _new, ...actionRest } = next.action;
    const { checks: _old, ...snapshotRest } = snapshot.action;
    expect(actionRest).toEqual(snapshotRest);
    expect({ ...next, action: undefined }).toEqual({ ...snapshot, action: undefined });
    // The input proposal stays as it was.
    expect(JSON.parse(JSON.stringify(p))).toEqual(snapshot);
    expect(validateProposal(next, { readOnly: false })).toEqual([]);
  });

  it("gives the proposal back unchanged when Assist has no counts", () => {
    const p = buildStatusProposal(RECORD, "User Saved", DEV);
    expect(withConsequenceChecks(p, INPUT, null)).toBe(p);
  });
});

// Slice 13 Task 17.
describe("the access group", () => {
  const as = (accessGroup: string | undefined) => ({ ...DEV, accessGroup });

  it("gives no step and a blocking reason for a status that the user cannot set", () => {
    for (const [group, target, record] of [["Users", "Lapsed", RECORD], [undefined, "Pending", RECORD], ["Users", "On Cover", { ...RECORD, referred: true }], ["Users", "On Cover", { ...RECORD, laterQuote: true }]] as const) {
      const p = buildStatusProposal(record, target, as(group));
      expect(p.change.steps).toEqual([]);
      expect(p.action.issues).toMatchObject([{ id: "case-status:access", blocking: true }]);
      expect(p.action.checks).toHaveLength(7);
    }
  });

  it("says that SchemeServe decides, for On Cover below Administrators only", () => {
    const decides = (group: string, target: string) => buildStatusProposal(RECORD, target, as(group)).action.issues.map(({ reason, blocking }) => ({ reason, blocking }));
    expect(decides("AgentPowerUsers", "On Cover")).toEqual([
      { reason: "SchemeServe decides if you can put this case on cover, for example because of the scheme settings or an unpaid premium.", blocking: false },
    ]);
    expect(decides("AgentPowerUsers", "Pending")).toEqual([]);
    expect(decides("Administrators", "On Cover")).toEqual([]);
  });
});
