import { describe, expect, it } from "vitest";
import { CASE_REQUEST_CONTEXT_KEYS, readCaseRequestContext } from "./case-request-context";

const CONTEXT = { today: "2026-11-26", schemeId: 9901, caseId: 912345 };

describe("readCaseRequestContext", () => {
  it("reads today, the open scheme id, and the open case id, in the fixed key order", () => {
    expect(CASE_REQUEST_CONTEXT_KEYS).toEqual(["today", "schemeId", "caseId"]);
    const read = readCaseRequestContext({ caseId: 912345, schemeId: 9901, today: "2026-11-26" });
    expect(read).toEqual({ ok: true, context: CONTEXT });
    if (read.ok) expect(Object.keys(read.context)).toEqual(["today", "schemeId", "caseId"]);
  });

  it("takes null for no open scheme and no open case", () => {
    expect(readCaseRequestContext({ today: "2026-11-26", schemeId: null, caseId: null })).toEqual({
      ok: true,
      context: { today: "2026-11-26", schemeId: null, caseId: null },
    });
  });

  // The context holds no answer, no record list, no client name, and no figure. Any other key is refused.
  it.each([
    ["not an object", "scheme 9901"],
    ["a list", [CONTEXT]],
    ["no today", { schemeId: 9901, caseId: null }],
    ["no caseId", { today: "2026-11-26", schemeId: 9901 }],
    ["answers", { ...CONTEXT, answers: [{ formName: "SumInsured", value: "250000" }] }],
    ["a record list", { ...CONTEXT, records: [{ caseRecordId: 1 }] }],
    ["client names", { ...CONTEXT, clients: [{ clientId: 1, name: "Calloway Lettings Ltd" }] }],
    ["a status", { ...CONTEXT, status: "Quotation" }],
    ["an environment", { ...CONTEXT, environment: "dev" }],
    ["today that is not a date", { ...CONTEXT, today: "26/11/2026" }],
    ["today that does not exist", { ...CONTEXT, today: "2026-02-30" }],
    ["a scheme id that is text", { ...CONTEXT, schemeId: "9901" }],
    ["a scheme id of 0", { ...CONTEXT, schemeId: 0 }],
    ["a case id that is not whole", { ...CONTEXT, caseId: 1.5 }],
    ["a case id that is not safe", { ...CONTEXT, caseId: 2 ** 53 }],
  ])("refuses %s with fixed text", (_name, value) => {
    const read = readCaseRequestContext(value);
    expect(read.ok).toBe(false);
    if (!read.ok) {
      for (const part of ["250000", "Calloway", "Quotation", "26/11/2026"]) expect(read.message).not.toContain(part);
    }
  });

  it("never throws on a getter that throws", () => {
    const value = { ...CONTEXT };
    Object.defineProperty(value, "today", { enumerable: true, get: () => { throw new Error("secret"); } });
    expect(readCaseRequestContext(value)).toEqual({ ok: false, message: "context could not be read." });
  });
});
