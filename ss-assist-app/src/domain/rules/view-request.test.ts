import { describe, expect, it } from "vitest";
import { DEFAULT_RULES_VIEW_STATE } from "./filter";
import { RULE_CHECKS } from "../checks/rules/run-rule-checks";
import {
  applyFilter,
  checkViewRequest,
  NOT_UNDERSTOOD_REASON_MAX,
  parseViewRequest,
  RULE_CHECK_IDS,
  VIEW_REQUEST_KINDS,
  type ViewRequest,
  type ViewRequestContext,
} from "./view-request";

// A synthetic curated context. No value comes from inputs/.
const context: ViewRequestContext = {
  schemeId: 55,
  otherSchemeIds: [56, 57],
  insurerIds: [0, 41, 42],
  ruleIds: [1, 2, 3],
  recordTypes: ["All", "Renewal"],
  statuses: ["Quotation", "Pending"],
};

// One valid request of each kind.
const VALID: Record<ViewRequest["kind"], unknown> = {
  search: { kind: "search", text: "SynthBuildingSI" },
  filter: { kind: "filter", text: "SynthBuildingSI", insurer: 41, recordType: "Renewal", status: "Pending", show: "both", groupBy: "insurer" },
  "open-rule": { kind: "open-rule", ruleId: 2 },
  "compare-insurers": { kind: "compare-insurers", left: 41, right: 42 },
  "compare-schemes": { kind: "compare-schemes", otherSchemeId: 56 },
  "insurer-change": { kind: "insurer-change", from: 41, mode: "run-off" },
  test: { kind: "test", caseId: 900001, status: "Quotation", insurer: 42, includeOff: true, includeRuleId: 3 },
  "open-warnings": { kind: "open-warnings", checkId: "include-without-remove" },
  "not-understood": { kind: "not-understood", reason: "The request asks for a write." },
};

// A required field of each kind, to leave out.
const REQUIRED: Record<ViewRequest["kind"], string> = {
  search: "text",
  filter: "kind",
  "open-rule": "ruleId",
  "compare-insurers": "right",
  "compare-schemes": "otherSchemeId",
  "insurer-change": "mode",
  test: "caseId",
  "open-warnings": "kind",
  "not-understood": "reason",
};

function without(value: unknown, key: string): unknown {
  const copy = { ...(value as Record<string, unknown>) };
  delete copy[key];
  return copy;
}

describe("parseViewRequest", () => {
  it("lists nine kinds", () => {
    expect([...VIEW_REQUEST_KINDS].sort()).toEqual(Object.keys(VALID).sort());
  });

  for (const kind of Object.keys(VALID) as ViewRequest["kind"][]) {
    it(`parses a ${kind} request`, () => {
      const result = parseViewRequest(VALID[kind]);
      expect(result).toEqual({ ok: true, request: VALID[kind] });
    });

    it(`refuses a ${kind} request with an extra field`, () => {
      const result = parseViewRequest({ ...(VALID[kind] as object), extra: 1 });
      expect(result.ok).toBe(false);
    });

    it(`refuses a ${kind} request with a missing field`, () => {
      expect(parseViewRequest(without(VALID[kind], REQUIRED[kind])).ok).toBe(false);
    });
  }

  it("parses an add request with to, and refuses to on a run-off and no to on an add", () => {
    expect(parseViewRequest({ kind: "insurer-change", from: 41, to: 42, mode: "add" })).toEqual({
      ok: true,
      request: { kind: "insurer-change", from: 41, to: 42, mode: "add" },
    });
    expect(parseViewRequest({ kind: "insurer-change", from: 41, to: 42, mode: "run-off" }).ok).toBe(false);
    expect(parseViewRequest({ kind: "insurer-change", from: 41, mode: "add" }).ok).toBe(false);
    expect(parseViewRequest({ kind: "insurer-change", from: 41, mode: "merge" }).ok).toBe(false);
  });

  it("parses a filter with one field, and a filter that clears a selector with null", () => {
    expect(parseViewRequest({ kind: "filter", show: "off" })).toEqual({ ok: true, request: { kind: "filter", show: "off" } });
    expect(parseViewRequest({ kind: "filter", insurer: null })).toEqual({ ok: true, request: { kind: "filter", insurer: null } });
  });

  it("parses a filter that clears the search with an empty text or null, and refuses a text of spaces only", () => {
    expect(parseViewRequest({ kind: "filter", text: "" })).toEqual({ ok: true, request: { kind: "filter", text: "" } });
    expect(parseViewRequest({ kind: "filter", text: null })).toEqual({ ok: true, request: { kind: "filter", text: null } });
    expect(parseViewRequest({ kind: "filter", text: "   " }).ok).toBe(false);
  });

  it("refuses an id that is not a safe integer, and a case id of 0", () => {
    expect(parseViewRequest({ kind: "open-rule", ruleId: 2 ** 53 }).ok).toBe(false);
    expect(parseViewRequest({ kind: "open-rule", ruleId: -1 }).ok).toBe(false);
    expect(parseViewRequest({ kind: "test", caseId: 0 }).ok).toBe(false);
    expect(parseViewRequest({ kind: "test", caseId: 1 }).ok).toBe(true);
  });

  it("accepts a not-understood reason of 300 characters and refuses a longer one", () => {
    expect(parseViewRequest({ kind: "not-understood", reason: "a".repeat(NOT_UNDERSTOOD_REASON_MAX) }).ok).toBe(true);
    expect(parseViewRequest({ kind: "not-understood", reason: "a".repeat(NOT_UNDERSTOOD_REASON_MAX + 1) }).ok).toBe(false);
    expect(NOT_UNDERSTOOD_REASON_MAX).toBe(300);
  });

  it("parses an open-warnings request with no check id, and refuses a check id that is not a rule check", () => {
    expect(parseViewRequest({ kind: "open-warnings" })).toEqual({ ok: true, request: { kind: "open-warnings" } });
    for (const checkId of RULE_CHECK_IDS) {
      expect(parseViewRequest({ kind: "open-warnings", checkId })).toEqual({ ok: true, request: { kind: "open-warnings", checkId } });
    }
    expect(parseViewRequest({ kind: "open-warnings", checkId: "history" }).ok).toBe(false);
    expect(parseViewRequest({ kind: "open-warnings", checkId: null }).ok).toBe(false);
    expect(parseViewRequest({ kind: "open-warnings", checkId: "include-without-remove", ruleId: 2 }).ok).toBe(false);
  });

  it("names the six rule checks of the Warnings tab as the check ids, in their order", () => {
    expect([...RULE_CHECK_IDS]).toEqual(RULE_CHECKS.map((check) => check.id));
  });

  it("refuses a filter with no field to set", () => {
    expect(parseViewRequest({ kind: "filter" }).ok).toBe(false);
  });

  it("refuses wrong types, an unknown kind, and a value that is not an object", () => {
    expect(parseViewRequest({ kind: "open-rule", ruleId: "2" }).ok).toBe(false);
    expect(parseViewRequest({ kind: "open-rule", ruleId: 2.5 }).ok).toBe(false);
    expect(parseViewRequest({ kind: "filter", show: "all" }).ok).toBe(false);
    expect(parseViewRequest({ kind: "filter", groupBy: "priority" }).ok).toBe(false);
    expect(parseViewRequest({ kind: "search", text: "" }).ok).toBe(false);
    expect(parseViewRequest({ kind: "not-understood", reason: "" }).ok).toBe(false);
    expect(parseViewRequest({ kind: "write-rule" }).ok).toBe(false);
    expect(parseViewRequest(null).ok).toBe(false);
    expect(parseViewRequest([]).ok).toBe(false);
    expect(parseViewRequest(undefined).ok).toBe(false);
  });

  it("reads JSON text, and refuses text that does not parse, with no throw", () => {
    expect(parseViewRequest('{"kind":"open-rule","ruleId":2}')).toEqual({ ok: true, request: { kind: "open-rule", ruleId: 2 } });
    const result = parseViewRequest("{not json");
    expect(result.ok).toBe(false);
  });

  it("gives issues that hold no value from the input", () => {
    const result = parseViewRequest({ kind: "open-rule", ruleId: "SynthSecret", SynthKey: 1 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.length).toBeGreaterThan(0);
    expect(JSON.stringify(result.issues)).not.toMatch(/SynthSecret|SynthKey/);
  });
});

describe("checkViewRequest", () => {
  function parsed(value: unknown): ViewRequest {
    const result = parseViewRequest(value);
    if (!result.ok) throw new Error("the fixture does not parse");
    return result.request;
  }

  it("accepts each valid request against the context", () => {
    for (const value of Object.values(VALID)) {
      const request = parsed(value);
      expect(checkViewRequest(request, context)).toEqual({ ok: true, request });
    }
  });

  it.each([
    ["an insurer that is not in the context", { kind: "filter", insurer: 99 }],
    ["a record type that is not in the context", { kind: "filter", recordType: "First Premium" }],
    ["a status with another case", { kind: "filter", status: "quotation" }],
    ["a rule id that is not in the context", { kind: "open-rule", ruleId: 99 }],
    ["a left insurer that is not in the context", { kind: "compare-insurers", left: 99, right: 42 }],
    ["the same insurer on both sides", { kind: "compare-insurers", left: 41, right: 41 }],
    ["any insurer in a comparison", { kind: "compare-insurers", left: 0, right: 42 }],
    ["a scheme id that is not in the context", { kind: "compare-schemes", otherSchemeId: 99 }],
    ["the open scheme as the other scheme", { kind: "compare-schemes", otherSchemeId: 55 }],
    ["a run-off of an insurer that is not in the context", { kind: "insurer-change", from: 99, mode: "run-off" }],
    ["a run-off of any insurer", { kind: "insurer-change", from: 0, mode: "run-off" }],
    ["an add to an insurer that is not in the context", { kind: "insurer-change", from: 41, to: 99, mode: "add" }],
    ["an add from and to one insurer", { kind: "insurer-change", from: 41, to: 41, mode: "add" }],
    ["a test status that is not in the context", { kind: "test", caseId: 900001, status: "Lapsed" }],
    ["a test insurer that is not in the context", { kind: "test", caseId: 900001, insurer: 99 }],
    ["a test rule id that is not in the context", { kind: "test", caseId: 900001, includeRuleId: 99 }],
  ])("refuses %s, and gives a not-understood request with a reason", (_name, value) => {
    const result = checkViewRequest(parsed(value), context);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.request.kind).toBe("not-understood");
    expect(result.request.reason.length).toBeGreaterThan(0);
  });

  // Readings REFERRAL_NOT_TESTED and ON_SAVE_QUESTIONS_TESTED. A rule uses each status, so the context has it.
  // The filter accepts each one.
  it("refuses a test at Referral, and accepts a filter at it", () => {
    const withRuleOnly: ViewRequestContext = { ...context, statuses: [...context.statuses, "Referral", "referral "] };
    for (const status of ["Referral", "referral "]) {
      const result = checkViewRequest(parsed({ kind: "test", caseId: 900001, status }), withRuleOnly);
      expect(result).toEqual({
        ok: false,
        request: {
          kind: "not-understood",
          reason: "The request names Referral. Referral is a status that the rules apply. A change to it does not run the rules.",
        },
      });
      expect(checkViewRequest(parsed({ kind: "filter", status }), withRuleOnly).ok).toBe(true);
    }
  });

  it("accepts a test and a filter at On Save Questions", () => {
    const withRuleOnly: ViewRequestContext = { ...context, statuses: [...context.statuses, "On Save Questions", "on save questions "] };
    for (const status of ["On Save Questions", "on save questions "]) {
      const request = parsed({ kind: "test", caseId: 900001, status });
      expect(checkViewRequest(request, withRuleOnly)).toEqual({ ok: true, request });
      expect(checkViewRequest(parsed({ kind: "filter", status }), withRuleOnly).ok).toBe(true);
    }
  });

  it("accepts an open-warnings request with and with no check id", () => {
    for (const value of [{ kind: "open-warnings" }, { kind: "open-warnings", checkId: "insurer-few-rules" }]) {
      const request = parsed(value);
      expect(checkViewRequest(request, context)).toEqual({ ok: true, request });
    }
  });

  it("accepts a filter that clears a selector with null", () => {
    const request = parsed({ kind: "filter", insurer: null, status: null, recordType: null });
    expect(checkViewRequest(request, context).ok).toBe(true);
  });
});

describe("applyFilter", () => {
  it("sets the fields of the filter on RulesViewState and keeps the other fields", () => {
    const start = { ...DEFAULT_RULES_VIEW_STATE, text: "old", showRaw: true, status: "Pending" };
    const request = parsed({ kind: "filter", insurer: 41, show: "both", groupBy: "insurer" });
    expect(applyFilter(start, request)).toEqual({ ...start, insurer: 41, show: "both", groupBy: "insurer" });
  });

  it("clears the search with null or an empty text", () => {
    const start = { ...DEFAULT_RULES_VIEW_STATE, text: "old" };
    expect(applyFilter(start, parsed({ kind: "filter", text: null })).text).toBe("");
    expect(applyFilter(start, parsed({ kind: "filter", text: "" })).text).toBe("");
  });

  it("clears a selector with null", () => {
    const start = { ...DEFAULT_RULES_VIEW_STATE, status: "Pending" };
    expect(applyFilter(start, parsed({ kind: "filter", status: null })).status).toBeNull();
  });

  function parsed(value: unknown) {
    const result = parseViewRequest(value);
    if (!result.ok || result.request.kind !== "filter") throw new Error("the fixture is not a filter");
    return result.request;
  }
});
