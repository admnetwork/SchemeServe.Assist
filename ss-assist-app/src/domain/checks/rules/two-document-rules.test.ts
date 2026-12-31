import { describe, expect, it } from "vitest";
import type { RuleAction, RuleCondition } from "../../rules/types";
import { MUTUAL, RE, getAnswer, refer, rule } from "./test-rules";
import type { Rule } from "../../rules/types";
import { rulesToConfirm, twoDocumentRules } from "./two-document-rules";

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

// A synthetic Formula condition. The formula is in FormulaOne (query D1).
function formula(text: string, testValue = "true", conditionId = 5): RuleCondition {
  return {
    conditionId,
    conditionTypeId: 903,
    conditionTypeName: "Formula",
    operator: { known: true, name: "Equal_To" },
    testValue,
    parameters: [
      { parameterValueId: conditionId * 10, name: "FormulaOne", value: text },
      { parameterValueId: conditionId * 10 + 1, name: "QuestionName", value: "" },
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
            "Rule 11 and rule 12 can both fire at Quotation, in overlapping scopes. Each has the action Generate document and send to client, with document SYN Schedule. No answer has an Equal_To test with a different fixed value in each rule. Assist does not compare other conditions.",
        },
        {
          target: "12",
          ruleIds: [12, 11],
          message:
            "Rule 12 and rule 11 can both fire at Quotation, in overlapping scopes. Each has the action Generate document and send to client, with document SYN Schedule. No answer has an Equal_To test with a different fixed value in each rule. Assist does not compare other conditions.",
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

  describe("conditions", () => {
    const schedule = [generate(TO_CLIENT, "SYN Policy Schedule")];
    const onCover = (ruleId: number, conditions: RuleCondition[]) =>
      rule(ruleId, { caseRecordStatus: "On Cover", conditions, actions: schedule });
    // The rules as GET /rules/{id} confirms them: here the same rules, with every condition live.
    const confirmed = (rules: readonly Rule[]) => new Map(rules.map((item) => [item.ruleId, item]));
    const run = (rules: Rule[]) => twoDocumentRules.run({ rules, liveRules: confirmed(rules) });
    const pair = (a: RuleCondition[], b: RuleCondition[]) => run([onCover(1, a), onCover(2, b)]);

    it("passes James's case: three On Cover rules, each for another document version, with a renewal transfer test", () => {
      // Synthetic equivalent of the case in docs/specs/doing/slice-2a-feedback-from-user.md, Phase C item 1.
      const rules = [
        onCover(1, [getAnswer("SYN_DocVersion", "1", 1), getAnswer("SYN_RenewalTransfer", "No", 2)]),
        onCover(2, [getAnswer("SYN_DocVersion", "2", 1), getAnswer("SYN_RenewalTransfer", "No", 2)]),
        onCover(3, [formula('[SYN_DocVersion_Value] = 3', "True", 1), getAnswer("SYN_RenewalTransfer", "No", 2)]),
      ];
      expect(run(rules)).toEqual({ state: "passed", findings: [] });
    });

    it("passes when two rules of one version differ in the renewal transfer answer", () => {
      const outcome = pair(
        [getAnswer("SYN_DocVersion", "1", 1), getAnswer("SYN_RenewalTransfer", "Yes", 2)],
        [getAnswer("SYN_DocVersion", "1", 1), getAnswer("SYN_RenewalTransfer", "No", 2)],
      );
      expect(outcome.state).toBe("passed");
    });

    it("passes for a formula with the answer on the right and a text value", () => {
      expect(pair([formula('"Gold" = [SYN_Tier_Value]')], [getAnswer("SYN_Tier", "Silver")]).state).toBe("passed");
    });

    it("warns when the rules test the same value, or different questions", () => {
      expect(pair([getAnswer("SYN_DocVersion", "1")], [getAnswer("SYN_DocVersion", "1")]).state).toBe("failed");
      expect(pair([getAnswer("SYN_DocVersion", "1")], [getAnswer("SYN_OtherVersion", "2")]).state).toBe("failed");
    });

    it("warns when the values can be equal under another reading of case, spaces, numbers, or dates", () => {
      expect(pair([getAnswer("SYN_Tier", "Gold")], [getAnswer("SYN_Tier", "gold")]).state).toBe("failed");
      expect(pair([getAnswer("SYN_Tier", "Gold")], [getAnswer("SYN_Tier", " Gold ")]).state).toBe("failed");
      expect(pair([getAnswer("SYN_DocVersion", "1")], [getAnswer("SYN_DocVersion", "1.0")]).state).toBe("failed");
      expect(pair([getAnswer("SYN_DocVersion", "1")], [getAnswer("SYN_DocVersion", "1,0")]).state).toBe("failed");
      expect(pair([getAnswer("SYN_Start", "2026-01-01")], [getAnswer("SYN_Start", "2026-1-1")]).state).toBe("failed");
    });

    it("warns when a value is empty or missing", () => {
      expect(pair([getAnswer("SYN_DocVersion", "")], [getAnswer("SYN_DocVersion", "1")]).state).toBe("failed");
      const missing: RuleCondition = { ...getAnswer("SYN_DocVersion", "1"), testValue: null };
      expect(pair([missing], [getAnswer("SYN_DocVersion", "2")]).state).toBe("failed");
    });

    it("warns for an operator other than Equal_To, or an unknown operator", () => {
      const notEqual: RuleCondition = { ...getAnswer("SYN_DocVersion", "1"), operator: { known: true, name: "Not_Equal_To" } };
      expect(pair([notEqual], [getAnswer("SYN_DocVersion", "2")]).state).toBe("failed");
      const unknown: RuleCondition = { ...getAnswer("SYN_DocVersion", "1"), operator: { known: false, text: "99" } };
      expect(pair([unknown], [getAnswer("SYN_DocVersion", "2")]).state).toBe("failed");
    });

    it("warns when a Get Answer condition has no question name, another TestValueHidden value, or another type name", () => {
      const noName: RuleCondition = { ...getAnswer("", "1"), parameters: [] };
      expect(pair([noName], [getAnswer("SYN_DocVersion", "2")]).state).toBe("failed");
      const hidden: RuleCondition = {
        ...getAnswer("SYN_DocVersion", "1"),
        parameters: [...getAnswer("SYN_DocVersion", "1").parameters, { parameterValueId: 99, name: "TestValueHidden", value: "x" }],
      };
      expect(pair([hidden], [getAnswer("SYN_DocVersion", "2")]).state).toBe("failed");
      // The same text as the test value has no effect.
      const same: RuleCondition = { ...hidden, parameters: hidden.parameters.map((item) => (item.name === "TestValueHidden" ? { ...item, value: "1" } : item)) };
      expect(pair([same], [getAnswer("SYN_DocVersion", "2")]).state).toBe(pair([getAnswer("SYN_DocVersion", "1")], [getAnswer("SYN_DocVersion", "2")]).state);
      const twoNames: RuleCondition = {
        ...getAnswer("SYN_DocVersion", "1"),
        parameters: [...getAnswer("SYN_DocVersion", "1").parameters, { parameterValueId: 99, name: "QuestionName", value: "SYN_Other" }],
      };
      expect(pair([twoNames], [getAnswer("SYN_DocVersion", "2")]).state).toBe("failed");
      const cover: RuleCondition = { ...getAnswer("SYN_DocVersion", "1"), conditionTypeName: "Get Cover" };
      expect(pair([cover], [getAnswer("SYN_DocVersion", "2")]).state).toBe("failed");
    });

    it("warns for a formula that is not a plain equal test of an answer", () => {
      const other = [getAnswer("SYN_DocVersion", "2")];
      expect(pair([formula('[SYN_DocVersion_Value] = "1"', "false")], other).state).toBe("failed");
      expect(pair([formula('[SYN_DocVersion_Value] <> "1"')], other).state).toBe("failed");
      expect(pair([formula("[SYN_DocVersion] = 1")], other).state).toBe("failed");
      expect(pair([formula('[SYN_DocVersion_Value] = "1" AND [SYN_RenewalTransfer_Value] = "No"')], other).state).toBe("failed");
      expect(pair([formula("[SYN_DocVersion_Value] = [SYN_Other_Value]")], other).state).toBe("failed");
      expect(pair([formula("[SYN_DocVersion_Value] = (")], other).state).toBe("failed");
    });

    it("names only the rules that have no such difference", () => {
      // Rules 1 and 2 test different versions. Rule 3 has no version test, so it can fire with either.
      const rules = [
        onCover(1, [getAnswer("SYN_DocVersion", "1")]),
        onCover(2, [getAnswer("SYN_DocVersion", "2")]),
        onCover(3, [getAnswer("SYN_RenewalTransfer", "Yes")]),
      ];
      expect(run(rules).findings.map((finding) => finding.ruleIds)).toEqual([
        [1, 3],
        [2, 3],
        [3, 1, 2],
      ]);
    });

    const versions = () => [onCover(1, [getAnswer("SYN_DocVersion", "1")]), onCover(2, [getAnswer("SYN_DocVersion", "2")])];
    const head = "Rule 1 and rule 2 can both fire at On Cover, in overlapping scopes. Each has the action Generate document and send to client, with document SYN Policy Schedule.";
    const unconfirmed = `${head} Assist could not confirm the conditions of rule 1 and rule 2 with GET /rules/{id}, so the warning stays. Assist does not compare other conditions.`;

    it("keeps the warning when Assist did not read the rules by id, and says why", () => {
      const outcome = twoDocumentRules.run({ rules: versions() });
      expect(outcome.state).toBe("failed");
      expect(outcome.findings[0].message).toBe(unconfirmed);
    });

    it("keeps the warning when the read by id of one rule is missing", () => {
      const rules = versions();
      const outcome = twoDocumentRules.run({ rules, liveRules: new Map([[1, rules[0]]]) });
      expect(outcome.findings.map((finding) => finding.message)).toEqual([
        `${head} Assist could not confirm the conditions of rule 2 with GET /rules/{id}, so the warning stays. Assist does not compare other conditions.`,
        "Rule 2 and rule 1 can both fire at On Cover, in overlapping scopes. Each has the action Generate document and send to client, with document SYN Policy Schedule. Assist could not confirm the conditions of rule 2 with GET /rules/{id}, so the warning stays. Assist does not compare other conditions.",
      ]);
      expect(twoDocumentRules.run({ rules, liveRules: null }).state).toBe("failed");
    });

    it("keeps the warning when the read by id has no live deciding condition", () => {
      // GET /rules/{id} leaves the deleted condition out, so the live rule 2 has no version test.
      const rules = versions();
      const live = confirmed(rules);
      live.set(2, { ...rules[1], conditions: [] });
      const outcome = twoDocumentRules.run({ rules, liveRules: live });
      expect(outcome.findings[0].message).toBe(
        `${head} Assist could not confirm the conditions of rule 2 with GET /rules/{id}, so the warning stays. Assist does not compare other conditions.`,
      );
    });

    it("keeps the warning when a read by id is for another rule", () => {
      const rules = versions();
      const live = new Map([[1, rules[0]], [2, rules[0]]]);
      expect(twoDocumentRules.run({ rules, liveRules: live }).state).toBe("failed");
    });

    it("asks to confirm only the rules of a pair whose conditions differ, each id once, from low to high", () => {
      const rules = [
        onCover(3, [getAnswer("SYN_DocVersion", "3")]),
        ...versions(),
        onCover(4, [getAnswer("SYN_RenewalTransfer", "Yes")]),
        rule(5, { caseRecordStatus: "Quotation", conditions: [getAnswer("SYN_DocVersion", "5")], actions: schedule }),
        onCover(6, [getAnswer("SYN_DocVersion", "6")]),
      ];
      rules[5] = { ...rules[5], enabled: false };
      expect(rulesToConfirm(rules)).toEqual([1, 2, 3]);
      expect(rulesToConfirm([onCover(1, [getAnswer("SYN_DocVersion", "1")]), onCover(2, [getAnswer("SYN_DocVersion", "1")])])).toEqual([]);
    });

    // A synthetic Set Answer action. Query B gives the type id 42, and query D1 the parameters.
    const setAnswer = (question: string, value: string, actionId = 7) => ({
      actionId,
      actionTypeId: 42,
      actionTypeName: "Set Answer",
      parameters: [
        { parameterValueId: actionId * 10, name: "QuestionName", value: question },
        { parameterValueId: actionId * 10 + 1, name: "AnswerValue", value },
      ],
    });
    const changed = (n: string) =>
      `${head} ${n} an action that can change SYN_DocVersion, so the warning stays. Assist does not compare other conditions.`;

    it("keeps the warning when any rule of the scheme has an action that names the question, at any status or scope, also switched off", () => {
      const other = rule(7, { caseRecordStatus: "Quotation", insurerId: MUTUAL, enabled: false, conditions: [], actions: [setAnswer("SYN_DocVersion", "")] });
      const outcome = run([...versions(), other]);
      expect(outcome.state).toBe("failed");
      expect(outcome.findings[0].message).toBe(changed("Rule 7 has"));
    });

    it("keeps the warning when an action of an allowed type names the question in any parameter, in any case", () => {
      const other = rule(7, { conditions: [], actions: [refer("Check syn_docversion first")] });
      expect(run([...versions(), other]).findings[0].message).toBe(changed("Rule 7 has"));
    });

    it("keeps the warning for an action type that Assist cannot rule out, or with no type name", () => {
      const script = rule(7, { conditions: [], actions: [{ actionId: 1, actionTypeId: 99, actionTypeName: "Run Script", parameters: [] }] });
      const noName = rule(8, { conditions: [], actions: [{ actionId: 1, actionTypeId: 98, actionTypeName: null, parameters: [] }] });
      expect(run([...versions(), script, noName]).findings[0].message).toBe(changed("Rule 7 and rule 8 have"));
    });

    it("keeps the warning when only the live rule read by id has such an action", () => {
      const rules = versions();
      const live = confirmed(rules);
      live.set(2, { ...rules[1], actions: [...rules[1].actions, setAnswer("SYN_DocVersion", "1", 9)] });
      expect(twoDocumentRules.run({ rules, liveRules: live }).findings[0].message).toBe(changed("Rule 2 has"));
    });

    it("passes when the actions change other answers only", () => {
      const other = rule(7, { conditions: [], actions: [setAnswer("SYN_RenewalTransfer", "No"), refer("Synthetic reason", 2)] });
      expect(run([...versions(), other]).state).toBe("passed");
    });

    it("asks to confirm no rule when every deciding question can change", () => {
      const other = rule(7, { conditions: [], actions: [setAnswer("SYN_DocVersion", "")] });
      expect(rulesToConfirm([...versions(), other])).toEqual([]);
    });

    it("keeps the warning, and reads no rule by id, when a rule of the scheme was not read", () => {
      const rules = versions();
      const outcome = twoDocumentRules.run({ rules, liveRules: confirmed(rules), rulesNotRead: 2 });
      expect(outcome.findings[0].message).toBe(
        `${head} 2 rules of the scheme were not read, so Assist cannot rule out an action that changes SYN_DocVersion. Assist does not compare other conditions.`,
      );
      expect(twoDocumentRules.run({ rules, liveRules: confirmed(rules), rulesNotRead: 1 }).findings[0].message).toContain(
        "1 rule of the scheme was not read, so Assist cannot rule out an action that changes SYN_DocVersion.",
      );
      expect(rulesToConfirm(rules, 1)).toEqual([]);
      expect(rulesToConfirm(rules, 0)).toEqual([1, 2]);
    });

    it("keeps the warning for Set Rate, Set Excess, and the email types, because no D1 row shows their parameters", () => {
      for (const actionTypeName of ["Set Rate", "Set Excess", "Send Email", "Send Email (Even if Referred)", "Send Email Template (Even if Referred)"]) {
        const other = rule(7, { conditions: [], actions: [{ actionId: 1, actionTypeId: 10, actionTypeName, parameters: [] }] });
        expect(run([...versions(), other]).findings[0]?.message).toBe(changed("Rule 7 has"));
      }
    });

    it("keeps the warning when an action names the parent of a row cell question", () => {
      const cell = (ruleId: number, version: string) => onCover(ruleId, [getAnswer("SYN_Table_Version", version)]);
      const other = rule(7, { conditions: [], actions: [setAnswer("SYN_Table", "")] });
      expect(run([cell(1, "1"), cell(2, "2"), other]).findings[0]?.message).toContain("Rule 7 has an action that can change SYN_Table_Version");
      expect(run([cell(1, "1"), cell(2, "2"), rule(7, { conditions: [], actions: [setAnswer("SYN_Tab", "")] })]).state).toBe("passed");
    });
  });
});
