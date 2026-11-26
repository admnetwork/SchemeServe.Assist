import { describe, expect, it } from "vitest";
import { readRulesRequestContext, RULES_REQUEST_CONTEXT_KEYS } from "../../domain/rules/request-context";
import type { Rule } from "../../domain/rules/types";
import { rulesRequestContext, schemeIdsInText, testChoices, viewRequestContext } from "./rules-request";

// The curated context of a request in words, and the context of the check. Synthetic rules. No value comes from inputs/.

function rule(ruleId: number, fields: Partial<Rule> = {}): Rule {
  return {
    ruleId,
    schemeId: 55,
    insurerId: 0,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 7,
    conditions: [],
    actions: [],
    ...fields,
  };
}

const scheme = { schemeId: 55, name: "Synthetic cargo", insurerIds: [41, 42], openId: "open-1" };

function data() {
  return {
    scheme,
    rules: [
      rule(101),
      rule(201, { caseRecordType: "Renewal", caseRecordStatus: "On Cover" }),
      rule(301, { insurerId: 41 }),
      rule(401, { insurerId: 43, caseRecordStatus: null, caseRecordType: null }),
    ],
    insurerNames: new Map([
      [41, "Synthetic Mutual"],
      [42, "Synthetic Re"],
    ]),
    questionTexts: new Map([
      ["ShopType", "What type of shop?"],
      ["StockValue", "Stock value"],
    ]),
  };
}

describe("rulesRequestContext", () => {
  it("holds exactly the keys of RULES_REQUEST_CONTEXT_KEYS, in their order", () => {
    expect(Object.keys(rulesRequestContext(data()))).toEqual([...RULES_REQUEST_CONTEXT_KEYS]);
  });

  it("lists any insurer first, then each insurer id of the rules and of the names, with a name or a label", () => {
    expect(rulesRequestContext(data()).insurers).toEqual([
      { id: 0, name: "Any insurer" },
      { id: 41, name: "Synthetic Mutual" },
      { id: 42, name: "Synthetic Re" },
      { id: 43, name: "Insurer 43" },
    ]);
  });

  it("gives the scheme id, the record types and statuses in use, and the form names", () => {
    const context = rulesRequestContext(data());
    expect(context.schemeId).toBe(55);
    expect(context.recordTypes).toEqual(["All", "Renewal"]);
    expect(context.statuses).toEqual(["Quotation", "On Cover"]);
    expect(context.formNames).toEqual(["ShopType", "StockValue"]);
  });

  it("gives no form name when Assist did not read the Published set", () => {
    expect(rulesRequestContext({ ...data(), questionTexts: new Map() }).formNames).toEqual([]);
  });

  it("holds no rule id, no rule body, and no question text", () => {
    const text = JSON.stringify(rulesRequestContext(data()));
    for (const ruleId of ["101", "201", "301", "401"]) expect(text).not.toContain(ruleId);
    expect(text).not.toContain("What type of shop?");
    expect(text).not.toContain("conditions");
  });
});

describe("rulesRequestContext with labels that the act route refuses", () => {
  // The act route refuses a label with a control character or with more than 200 characters.
  function bad() {
    const value = data();
    return {
      ...value,
      rules: [...value.rules, rule(501, { caseRecordType: "Bad\u0007type" }), rule(502, { caseRecordStatus: "S".repeat(201) })],
      insurerNames: new Map([
        [41, "Synthetic\nMutual"],
        [42, "R".repeat(250)],
      ]),
      questionTexts: new Map([
        ["ShopType", "What type of shop?"],
        ["Bad\tName", "x"],
        ["F".repeat(201), "y"],
      ]),
    };
  }

  it("gives a context that the act route reads", () => {
    expect(readRulesRequestContext(rulesRequestContext(bad())).ok).toBe(true);
  });

  it("cleans an insurer name, and keeps its id", () => {
    const insurers = rulesRequestContext(bad()).insurers;
    expect(insurers.map((insurer) => insurer.id)).toEqual([0, 41, 42, 43]);
    expect(insurers[1].name).toBe("Synthetic Mutual");
    expect(insurers[2].name).toBe("R".repeat(200));
  });

  it("leaves out a record type, a status, or a form name with a bad label, because a cleaned value would not match", () => {
    const context = rulesRequestContext(bad());
    expect(context.recordTypes).toEqual(["All", "Renewal"]);
    expect(context.statuses).toEqual(["Quotation", "On Cover"]);
    expect(context.formNames).toEqual(["ShopType"]);
  });
});

describe("schemeIdsInText", () => {
  it("gives each whole number of the request text once, without the open scheme id", () => {
    expect(schemeIdsInText("Compare 55 with scheme 71616, then 71616 and 9", 55)).toEqual([71616, 9]);
  });

  it("gives no id for a request with no number", () => {
    expect(schemeIdsInText("Compare with the other scheme", 55)).toEqual([]);
  });

  it("leaves out a number that is not a safe integer above 0", () => {
    expect(schemeIdsInText("scheme 0 and 99999999999999999999", 55)).toEqual([]);
  });
});

describe("viewRequestContext", () => {
  it("takes the insurer ids from the curated context, the rule ids from the rules, and the other scheme ids from the text", () => {
    const value = data();
    const context = viewRequestContext(value, rulesRequestContext(value), "compare with 71616");
    expect(context).toEqual({
      schemeId: 55,
      otherSchemeIds: [71616],
      insurerIds: [0, 41, 42, 43],
      ruleIds: [101, 201, 301, 401],
      recordTypes: ["All", "Renewal"],
      statuses: ["Quotation", "On Cover"],
    });
  });
});

describe("testChoices", () => {
  it("maps each field of a test request to a choice of the test", () => {
    expect(testChoices({ kind: "test", caseId: 620001, status: "Quotation", insurer: 41, includeOff: true, includeRuleId: 103 })).toEqual({
      status: "Quotation",
      insurerId: 41,
      includeSwitchedOff: true,
      includeRuleId: 103,
    });
  });

  it("gives no choice for a field that the request does not hold", () => {
    expect(testChoices({ kind: "test", caseId: 620001 })).toEqual({});
  });
});
