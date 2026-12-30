import { describe, expect, it } from "vitest";
import { CASE_DATE_TYPES } from "./statuses";
import {
  CASE_REQUEST_KINDS,
  CASE_REQUEST_TEXT_MAX,
  checkCaseRequest,
  parseCaseRequest,
  type CaseRequest,
  type CaseRequestContext,
} from "./case-request";

// A synthetic curated context. No value comes from inputs/.
const context: CaseRequestContext = { environment: "dev", canWrite: true, accessGroup: "Administrators", schemeId: 55, caseId: 900001 };

// One valid request of each kind, with every field.
const VALID: Record<CaseRequest["kind"], Record<string, unknown>> = {
  "list-scheme-cases": {
    kind: "list-scheme-cases",
    statuses: ["Quotation", "On Cover"],
    types: ["First Premium"],
    dateType: "CreatedDate",
    from: "2026-11-16",
    to: "2026-11-22",
  },
  "search-clients": { kind: "search-clients", text: "Synthclient" },
  "open-case": { kind: "open-case", caseId: 900002 },
  "propose-status": { kind: "propose-status", caseId: 900002, status: "On Cover" },
  none: { kind: "none", reason: "Quotes come in slice 5." },
};

// A required field of each kind, to leave out.
const REQUIRED: Record<CaseRequest["kind"], string> = {
  "list-scheme-cases": "kind",
  "search-clients": "text",
  "open-case": "caseId",
  "propose-status": "status",
  none: "reason",
};

function without(value: Record<string, unknown>, key: string): Record<string, unknown> {
  const copy = { ...value };
  delete copy[key];
  return copy;
}

function parsed(input: unknown): CaseRequest {
  const result = parseCaseRequest(input);
  if (!result.ok) throw new Error(`expected a request: ${JSON.stringify(result.issues)}`);
  return result.request;
}

describe("parseCaseRequest", () => {
  it("lists the five kinds of the spec", () => {
    expect([...CASE_REQUEST_KINDS]).toEqual(["list-scheme-cases", "search-clients", "open-case", "propose-status", "none"]);
    expect(Object.keys(VALID).sort()).toEqual([...CASE_REQUEST_KINDS].sort());
  });

  it("gives the four date types of Core", () => {
    expect([...CASE_DATE_TYPES]).toEqual(["CreatedDate", "ModifiedLastDate", "InceptionDate", "RenewalDate"]);
  });

  for (const kind of CASE_REQUEST_KINDS) {
    it(`parses a ${kind} request`, () => {
      expect(parsed(VALID[kind])).toEqual(VALID[kind]);
    });

    it(`parses a ${kind} request from JSON text`, () => {
      expect(parsed(JSON.stringify(VALID[kind]))).toEqual(VALID[kind]);
    });

    it(`refuses an extra field on ${kind}`, () => {
      const result = parseCaseRequest({ ...VALID[kind], extra: 1 });
      expect(result.ok).toBe(false);
    });

    it(`refuses ${kind} without ${REQUIRED[kind]}`, () => {
      expect(parseCaseRequest(without(VALID[kind], REQUIRED[kind])).ok).toBe(false);
    });
  }

  it("parses a list-scheme-cases request with no filter, and a propose-status request with no case id", () => {
    expect(parsed({ kind: "list-scheme-cases" })).toEqual({ kind: "list-scheme-cases" });
    expect(parsed({ kind: "propose-status", status: "Pending" })).toEqual({ kind: "propose-status", status: "Pending" });
  });

  it("refuses a status that is not a target in propose-status", () => {
    for (const status of ["Imminent", "Error", "on cover", "OnCover", "Pending (Invited)", "", 3, null]) {
      expect(parseCaseRequest({ kind: "propose-status", status }).ok).toBe(false);
    }
  });

  it("accepts the read-only statuses in a list request, because a list is a read", () => {
    const request = { kind: "list-scheme-cases", statuses: ["Quotation", "Error", "Imminent"] };
    expect(parsed(request)).toEqual(request);
  });

  it("refuses a status that Core does not have in a list request", () => {
    for (const status of ["on cover", "OnCover", "Pending (Invited)", "", 3, null]) {
      expect(parseCaseRequest({ kind: "list-scheme-cases", statuses: [status] }).ok).toBe(false);
    }
  });

  it("refuses a type or a date type that Core does not have", () => {
    expect(parseCaseRequest({ kind: "list-scheme-cases", types: ["FirstPremium"] }).ok).toBe(false);
    expect(parseCaseRequest({ kind: "list-scheme-cases", dateType: "QuoteDate" }).ok).toBe(false);
  });

  it("refuses an empty list and a list with a repeated item", () => {
    expect(parseCaseRequest({ kind: "list-scheme-cases", statuses: [] }).ok).toBe(false);
    expect(parseCaseRequest({ kind: "list-scheme-cases", types: ["Renewal", "Renewal"] }).ok).toBe(false);
    expect(parseCaseRequest({ kind: "list-scheme-cases", statuses: "Quotation" }).ok).toBe(false);
  });

  it("refuses a date that is not a date", () => {
    for (const date of ["2026-02-30", "2026-13-01", "2026-1-5", "26-11-2026", "2026-11-26T00:00:00Z", "last week", "", 20261126, null]) {
      expect(parseCaseRequest({ kind: "list-scheme-cases", from: date }).ok).toBe(false);
      expect(parseCaseRequest({ kind: "list-scheme-cases", to: date }).ok).toBe(false);
    }
    expect(parsed({ kind: "list-scheme-cases", from: "2028-02-29" })).toEqual({ kind: "list-scheme-cases", from: "2028-02-29" });
  });

  it("refuses a case id that is not a whole number from 1", () => {
    for (const caseId of [0, -1, 1.5, "900002", null, Number.MAX_SAFE_INTEGER + 1]) {
      expect(parseCaseRequest({ kind: "open-case", caseId }).ok).toBe(false);
      expect(parseCaseRequest({ kind: "propose-status", caseId, status: "Draft" }).ok).toBe(false);
    }
  });

  it("refuses a blank text and a text or reason that is too long", () => {
    expect(parseCaseRequest({ kind: "search-clients", text: "   " }).ok).toBe(false);
    expect(parseCaseRequest({ kind: "search-clients", text: "a".repeat(CASE_REQUEST_TEXT_MAX + 1) }).ok).toBe(false);
    expect(parseCaseRequest({ kind: "none", reason: "" }).ok).toBe(false);
    expect(parseCaseRequest({ kind: "none", reason: "a".repeat(CASE_REQUEST_TEXT_MAX + 1) }).ok).toBe(false);
  });

  it("refuses an unknown kind, a value that is not an object, and text that is not JSON", () => {
    for (const input of [{ kind: "quote" }, {}, [], null, 7, "not json", "[1]"]) {
      expect(parseCaseRequest(input).ok).toBe(false);
    }
  });

  it("never throws, and puts no value or key from the input in an issue", () => {
    const hostile = new Proxy(
      {},
      {
        get() {
          throw new Error("boom");
        },
        ownKeys() {
          throw new Error("boom");
        },
      },
    );
    expect(() => parseCaseRequest(hostile)).not.toThrow();
    expect(parseCaseRequest(hostile).ok).toBe(false);

    const result = parseCaseRequest({ kind: "search-clients", text: "", Synthsecret: "Synthclient Ltd" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(JSON.stringify(result.issues)).not.toMatch(/Synth/);
  });
});

describe("checkCaseRequest", () => {
  it("accepts each kind in a context with an open scheme and an open case on dev", () => {
    for (const kind of CASE_REQUEST_KINDS) {
      const request = parsed(VALID[kind]);
      expect(checkCaseRequest(request, context)).toEqual({ ok: true, request });
    }
  });

  it("accepts each kind on live when the session can write", () => {
    for (const kind of CASE_REQUEST_KINDS) {
      const request = parsed(VALID[kind]);
      expect(checkCaseRequest(request, { ...context, environment: "live" })).toEqual({ ok: true, request });
    }
  });

  it("refuses a propose-status on live when the session cannot write, and accepts the other kinds", () => {
    const live: CaseRequestContext = { ...context, environment: "live", canWrite: false };
    const result = checkCaseRequest(parsed(VALID["propose-status"]), live);
    expect(result).toEqual({ ok: false, request: { kind: "none", reason: "This session cannot write. Assist does not change a status." } });
    for (const kind of CASE_REQUEST_KINDS.filter((item) => item !== "propose-status")) {
      expect(checkCaseRequest(parsed(VALID[kind]), live).ok).toBe(true);
    }
  });

  it("refuses a propose-status when the session cannot write, and accepts the other kinds", () => {
    const readOnly: CaseRequestContext = { ...context, canWrite: false };
    const result = checkCaseRequest(parsed(VALID["propose-status"]), readOnly);
    expect(result.ok).toBe(false);
    expect(result.request.kind).toBe("none");
    for (const kind of CASE_REQUEST_KINDS.filter((item) => item !== "propose-status")) {
      expect(checkCaseRequest(parsed(VALID[kind]), readOnly).ok).toBe(true);
    }
  });

  it("refuses a propose-status with no case id when no case is open", () => {
    const request = parsed({ kind: "propose-status", status: "Draft" });
    expect(checkCaseRequest(request, context).ok).toBe(true);
    expect(checkCaseRequest(request, { ...context, caseId: null }).ok).toBe(false);
    expect(checkCaseRequest(parsed(VALID["propose-status"]), { ...context, caseId: null }).ok).toBe(true);
  });

  it("refuses a list-scheme-cases request when no scheme is open", () => {
    expect(checkCaseRequest(parsed(VALID["list-scheme-cases"]), { ...context, schemeId: null }).ok).toBe(false);
  });

  it("refuses a date range that ends before it starts", () => {
    const request = parsed({ kind: "list-scheme-cases", from: "2026-11-22", to: "2026-11-16" });
    expect(checkCaseRequest(request, context).ok).toBe(false);
    expect(checkCaseRequest(parsed({ kind: "list-scheme-cases", from: "2026-11-22", to: "2026-11-22" }), context).ok).toBe(true);
  });

  it("gives a fixed reason with no value from the request", () => {
    const result = checkCaseRequest(parsed({ kind: "propose-status", caseId: 987654, status: "NTU" }), { ...context, environment: "live", canWrite: false });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.request.reason).not.toMatch(/987654|NTU/);
      expect(parseCaseRequest(result.request).ok).toBe(true);
    }
  });
});
