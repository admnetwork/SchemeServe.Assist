import { describe, expect, it } from "vitest";
import type { RuleAction } from "../../rules/types";
import { MUTUAL, RE, rule } from "./test-rules";
import { twoDocumentRules } from "./two-document-rules";

// Synthetic document actions. The action type names and ids come from query B. No value comes from inputs/.
const TYPE_IDS: Readonly<Record<string, number>> = {
  "Generate Document": 23,
  "Generate document and send to agent": 65,
  "Generate document and send to client": 44,
  "Generate document and send to client and agent": 45,
};

function generate(actionTypeName: string, documentName: string, actionId = 1): RuleAction {
  return {
    actionId,
    actionTypeId: TYPE_IDS[actionTypeName],
    actionTypeName,
    parameters: [
      { parameterValueId: actionId * 10, name: "DocumentName", value: documentName },
      { parameterValueId: actionId * 10 + 1, name: "AuthLevel", value: "" },
    ],
  };
}

const TO_CLIENT = "Generate document and send to client";
const TO_AGENT = "Generate document and send to agent";

describe("two-document-rules", () => {
  it("passes when no two rules generate the same document", () => {
    const rules = [rule(1, { actions: [generate(TO_CLIENT, "SYN Schedule")] }), rule(2, { actions: [generate(TO_CLIENT, "SYN Certificate")] })];
    expect(twoDocumentRules.run({ rules })).toEqual({ state: "passed", findings: [] });
  });

  it("fails for two switched-on rules at one status, in overlapping scopes, with the same document and recipient kind", () => {
    const rules = [
      rule(11, { actions: [generate(TO_CLIENT, "SYN Schedule")] }),
      rule(12, { insurerId: MUTUAL, caseRecordType: "First Premium", actions: [generate(TO_CLIENT, "SYN Schedule")] }),
    ];
    expect(twoDocumentRules.run({ rules })).toEqual({
      state: "failed",
      findings: [
        {
          target: "11",
          ruleIds: [11, 12],
          message:
            "Rule 11 and rule 12 can both fire at Quotation, in overlapping scopes. Each has the action Generate document and send to client, with document SYN Schedule. Assist does not compare their conditions.",
        },
        {
          target: "12",
          ruleIds: [12, 11],
          message:
            "Rule 12 and rule 11 can both fire at Quotation, in overlapping scopes. Each has the action Generate document and send to client, with document SYN Schedule. Assist does not compare their conditions.",
        },
      ],
    });
  });

  it("passes when the insurers do not overlap", () => {
    const rules = [
      rule(1, { insurerId: MUTUAL, actions: [generate(TO_CLIENT, "SYN Schedule")] }),
      rule(2, { insurerId: RE, actions: [generate(TO_CLIENT, "SYN Schedule")] }),
    ];
    expect(twoDocumentRules.run({ rules }).state).toBe("passed");
  });

  it("passes when the record types do not overlap", () => {
    const rules = [
      rule(1, { caseRecordType: "First Premium", actions: [generate(TO_CLIENT, "SYN Schedule")] }),
      rule(2, { caseRecordType: "Renewal", actions: [generate(TO_CLIENT, "SYN Schedule")] }),
    ];
    expect(twoDocumentRules.run({ rules }).state).toBe("passed");
  });

  it("passes for two recipient kinds, two statuses, or a switched-off rule", () => {
    const kinds = [rule(1, { actions: [generate(TO_CLIENT, "SYN Schedule")] }), rule(2, { actions: [generate(TO_AGENT, "SYN Schedule")] })];
    expect(twoDocumentRules.run({ rules: kinds }).state).toBe("passed");
    const statuses = [
      rule(1, { actions: [generate(TO_CLIENT, "SYN Schedule")] }),
      rule(2, { caseRecordStatus: "On Cover", actions: [generate(TO_CLIENT, "SYN Schedule")] }),
    ];
    expect(twoDocumentRules.run({ rules: statuses }).state).toBe("passed");
    const off = [rule(1, { actions: [generate(TO_CLIENT, "SYN Schedule")] }), rule(2, { enabled: false, actions: [generate(TO_CLIENT, "SYN Schedule")] })];
    expect(twoDocumentRules.run({ rules: off }).state).toBe("passed");
  });

  it("reads each of the four recipient kinds, including document only", () => {
    for (const kind of Object.keys(TYPE_IDS)) {
      const rules = [rule(1, { actions: [generate(kind, "SYN Schedule")] }), rule(2, { actions: [generate(kind, "SYN Schedule")] })];
      const outcome = twoDocumentRules.run({ rules });
      expect(outcome.state).toBe("failed");
      expect(outcome.findings[0].message).toContain(`Each has the action ${kind}, with document SYN Schedule.`);
    }
  });

  it("names only the other rules whose scope overlaps the rule's scope", () => {
    // Rule 1 under any insurer overlaps rules 2 and 3. Rules 2 and 3 sit under two named insurers, so they do not overlap.
    const rules = [
      rule(1, { actions: [generate(TO_CLIENT, "SYN Schedule")] }),
      rule(2, { insurerId: MUTUAL, actions: [generate(TO_CLIENT, "SYN Schedule")] }),
      rule(3, { insurerId: RE, actions: [generate(TO_CLIENT, "SYN Schedule")] }),
    ];
    const outcome = twoDocumentRules.run({ rules });
    expect(outcome.findings.map((finding) => finding.ruleIds)).toEqual([
      [1, 2, 3],
      [2, 1],
      [3, 1],
    ]);
    expect(outcome.findings[0].message).toMatch(/^Rule 1, rule 2 and rule 3 can all fire at Quotation, in overlapping scopes\./);
    expect(outcome.findings[1].message).toMatch(/^Rule 2 and rule 1 can both fire at Quotation/);
  });

  it("never passes in silence when a document action has no document name", () => {
    const rules = [rule(1, { actions: [generate(TO_CLIENT, "")] }), rule(2, { actions: [generate(TO_AGENT, "SYN Schedule")] })];
    expect(twoDocumentRules.run({ rules })).toEqual({
      state: "failed",
      findings: [
        {
          target: "1",
          ruleIds: [1],
          message:
            "Rule 1 has a Generate document and send to client action with no DocumentName value. Assist cannot compare this action with other document actions. Assist expects the document name in DocumentName. This is an assumption.",
        },
      ],
    });
  });

  it("names each rule with an unnamed document action, beside the findings of two document rules", () => {
    const rules = [
      rule(1, { actions: [generate(TO_CLIENT, "SYN Schedule", 1), generate(TO_AGENT, "", 2)] }),
      rule(2, { actions: [generate(TO_CLIENT, "SYN Schedule")] }),
    ];
    const outcome = twoDocumentRules.run({ rules });
    expect(outcome.findings.map((finding) => finding.ruleIds)).toEqual([[1], [1, 2], [2, 1]]);
    expect(outcome.findings[0].message).toMatch(/^Rule 1 has a Generate document and send to agent action with no DocumentName value\./);
  });

  it("uses the plural when a rule has two unnamed document action types", () => {
    const rules = [rule(1, { actions: [generate(TO_CLIENT, "", 1), generate(TO_AGENT, "", 2)] })];
    expect(twoDocumentRules.run({ rules }).findings.map((finding) => finding.message)).toEqual([
      "Rule 1 has Generate document and send to client and Generate document and send to agent actions with no DocumentName value. Assist cannot compare these actions with other document actions. Assist expects the document name in DocumentName. This is an assumption.",
    ]);
  });

  it("reads only the four document action type names, so a name such as constructor is not a document action", () => {
    const odd = (actionTypeName: string): RuleAction => ({ ...generate(TO_CLIENT, "SYN Schedule"), actionTypeName });
    const rules = [rule(1, { actions: [odd("constructor")] }), rule(2, { actions: [odd("constructor")] }), rule(3, { actions: [odd("toString")] })];
    expect(twoDocumentRules.run({ rules })).toEqual({ state: "passed", findings: [] });
  });

  it("skips a rule with no status", () => {
    const noStatus = [
      rule(1, { caseRecordStatus: null, actions: [generate(TO_CLIENT, "SYN Schedule")] }),
      rule(2, { caseRecordStatus: null, actions: [generate(TO_CLIENT, "SYN Schedule")] }),
    ];
    expect(twoDocumentRules.run({ rules: noStatus }).state).toBe("passed");
  });
});
