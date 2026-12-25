import { describe, expect, it } from "vitest";
import replyRaw from "../../../test/fixtures/case/setstatus-reply.json?raw";
import { parseCaseRecordReply } from "./record-reply";

type Node = Record<string, unknown>;

// A new copy of the synthetic fixture. It has the shape of a saved reply to POST /quote/{id}:setstatus.
function fixture(): Node {
  return JSON.parse(replyRaw) as Node;
}

const FIELDS: [string, unknown, string][] = [
  ["siteId", "400001", "expected a whole number"],
  ["agentId", null, "expected a whole number"],
  ["clientId", 1.5, "expected a whole number"],
  ["schemeId", "800001", "expected a whole number"],
  ["caseId", null, "expected a whole number"],
  ["caseRecordId", "900003", "expected a whole number"],
  ["recordType", 1, "expected a string"],
  ["recordStatus", 9, "expected a string"],
  ["inceptionDate", null, "expected a string"],
  ["expiryDate", 20310131, "expected a string"],
  ["totalPremium", "1033.00", "expected a number"],
  ["policyFee", null, "expected a number"],
  ["commissionToAgent", "90", "expected a number"],
  ["tax", false, "expected a number"],
  ["currency", null, "expected a string"],
  ["referred", "true", "expected true or false"],
];

describe("parseCaseRecordReply", () => {
  it("reads the synthetic reply with no issues", () => {
    expect(parseCaseRecordReply(fixture())).toEqual({
      record: {
        siteId: 400001,
        agentId: 600001,
        clientId: 700001,
        schemeId: 800001,
        caseId: 910002,
        caseRecordId: 900003,
        recordType: "First Premium",
        recordStatus: "User Saved",
        inceptionDate: "2030-02-01T00:00:00",
        expiryDate: "2031-01-31T23:59:59",
        // Core sends 0 for the four figures of a referred record (CaseRecordCreationService.cs:2462-2470).
        totalPremium: 0,
        policyFee: 0,
        commissionToAgent: 0,
        tax: 0,
        currency: "GBP",
        referred: true,
      },
      issues: [],
    });
  });

  it("keeps a status that is not a known label as text", () => {
    const json = fixture();
    json.recordStatus = "Imminent";
    expect(parseCaseRecordReply(json).record?.recordStatus).toBe("Imminent");
  });

  it("leaves out a field that it does not know", () => {
    const json = fixture();
    json.validationErrors = [];
    const { record, issues } = parseCaseRecordReply(json);
    expect(issues).toEqual([]);
    expect(record).not.toHaveProperty("validationErrors");
  });

  it.each(FIELDS)("gives no record and one issue when %s has the wrong type", (key, value, message) => {
    const json = fixture();
    json[key] = value;
    expect(parseCaseRecordReply(json)).toEqual({ record: null, issues: [{ path: `$.${key}`, message }] });
  });

  it.each(FIELDS.map(([key]) => key))("gives no record and one issue when %s is missing", (key) => {
    const json = fixture();
    delete json[key];
    expect(parseCaseRecordReply(json)).toEqual({ record: null, issues: [{ path: `$.${key}`, message: "missing" }] });
  });

  it.each<[string, unknown]>([
    ["null", null],
    ["undefined", undefined],
    ["a list", []],
    ["a string", "User Saved"],
    ["a number", 900003],
  ])("gives no record for %s and never throws", (_name, json) => {
    expect(parseCaseRecordReply(json)).toEqual({ record: null, issues: [{ path: "$", message: "expected an object" }] });
  });

  it("puts no value from the input in an issue", () => {
    const json = fixture();
    json.recordStatus = { secret: "a value from the input" };
    const { issues } = parseCaseRecordReply(json);
    expect(JSON.stringify(issues)).not.toContain("a value from the input");
  });
});
