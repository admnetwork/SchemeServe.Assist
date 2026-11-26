import { describe, expect, it } from "vitest";
import type { RulesRequestContext } from "../../domain/rules/request-context";
import { NOT_UNDERSTOOD_REASON_MAX, RULE_CHECK_IDS, VIEW_REQUEST_KINDS } from "../../domain/rules/view-request";
import { VIEW_REQUEST_SCHEMA } from "../../domain/rules/view-request-schema";
import { RULES_REQUEST_OUTPUT_NAME, rulesRequestFixedPart, rulesRequestMessages } from "./rules-request";

// All names and ids are synthetic.
const CONTEXT: RulesRequestContext = {
  schemeId: 101,
  insurers: [
    { id: 0, name: "Any insurer" },
    { id: 501, name: "North Insurer" },
  ],
  recordTypes: ["All", "Renewal"],
  statuses: ["Quotation", "On Cover"],
  formNames: ["SumInsured", "BrokerEmail"],
};

describe("rulesRequestMessages", () => {
  it("puts the fixed part first as the system message, then the context, then the request", () => {
    const messages = rulesRequestMessages(CONTEXT, "Compare North with the rest.");
    expect(messages).toEqual([
      { role: "system", content: rulesRequestFixedPart() },
      { role: "user", content: `The context of the open scheme:\n${JSON.stringify(CONTEXT)}\n\nThe request:\nCompare North with the rest.` },
    ]);
  });

  it("keeps the same prefix for each request on one scheme, so cached input applies", () => {
    const one = rulesRequestMessages(CONTEXT, "Request one.");
    const two = rulesRequestMessages(CONTEXT, "Request two.");
    expect(one[0]).toEqual(two[0]);
    const prefix = (content: string | undefined) => (content ?? "").slice(0, (content ?? "").lastIndexOf("Request"));
    expect(prefix(one[1]?.content)).toBe(prefix(two[1]?.content));
  });

  it("sends only the fields of the context, in a fixed key order", () => {
    const shuffled = { formNames: CONTEXT.formNames, statuses: CONTEXT.statuses, recordTypes: CONTEXT.recordTypes, insurers: CONTEXT.insurers, schemeId: CONTEXT.schemeId };
    expect(rulesRequestMessages(shuffled, "x")).toEqual(rulesRequestMessages(CONTEXT, "x"));
  });
});

describe("rulesRequestFixedPart", () => {
  const fixed = rulesRequestFixedPart();

  it("holds the task, the schema, and the rules, and no context value", () => {
    expect(fixed).toContain(JSON.stringify(VIEW_REQUEST_SCHEMA));
    expect(fixed).toMatch(/exactly one view action/i);
    for (const value of ["North Insurer", "SumInsured", "101"]) expect(fixed).not.toContain(value);
  });

  it("names each kind in the rules", () => {
    const rules = fixed.slice(fixed.indexOf("Rules:"));
    for (const kind of VIEW_REQUEST_KINDS) expect(rules, kind).toContain(`"${kind}"`);
  });

  it("names each rule check id in the rules, with what the check finds", () => {
    const rules = fixed.slice(fixed.indexOf("Rules:"));
    for (const checkId of RULE_CHECK_IDS) expect(rules, checkId).toMatch(new RegExp(`"${checkId}" finds \\S`));
  });

  it("states that the model never invents an id, refuses a write, and keeps the reason short", () => {
    expect(fixed).toMatch(/never invent an id/i);
    expect(fixed).toMatch(/change, add, remove, copy, move, or switch/i);
    expect(fixed).toContain(String(NOT_UNDERSTOOD_REASON_MAX));
    expect(fixed).toMatch(/JSON object only/);
  });

  it("asks for the case id that the SchemeServe case screen shows, not a case record id, for a test", () => {
    const fixed = rulesRequestFixedPart();
    expect(fixed).toContain("the case id");
    expect(fixed).not.toContain("case record id");
    expect(fixed).not.toContain("caseRecordId");
  });

  it("names the output", () => {
    expect(RULES_REQUEST_OUTPUT_NAME).toBe("view_request");
  });
});
