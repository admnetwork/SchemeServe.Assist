import { describe, expect, it } from "vitest";
import type { Rule, RuleAction, RuleCondition } from "../rules/types";
import type { CaseRead } from "./case";
import { CONSEQUENCES_TEXT, consequencesOf, type ConsequenceLine } from "./consequences";
import { NO_INSURER_REASON, type RuleTestInputs } from "./run";
import { READINGS, REFERRED_EMAIL, REFERRED_OR_DECLINED_SENDS } from "../rules/readings";

// Slice 4 Task 11: the consequences block of a status proposal. Synthetic rules and a synthetic case only.
// No value comes from inputs/.
let nextId = 1;

function condition(type: string, parameters: Record<string, string>, testValue = ""): RuleCondition {
  return {
    conditionId: nextId++,
    conditionTypeId: 1,
    conditionTypeName: type,
    operator: { known: true, name: "Equal_To" },
    testValue,
    parameters: Object.entries(parameters).map(([name, value], index) => ({ parameterValueId: index + 1, name, value })),
  };
}

const always = () => condition("Always Run", {});
const unsupported = () => condition("Sales Type", {});
const agentGroup = () => condition("Formula", { FormulaOne: '[Agent.Group] = "A"' }, "true");

function action(type: string, parameters: Record<string, string> = {}): RuleAction {
  return {
    actionId: nextId++,
    actionTypeId: 1,
    actionTypeName: type,
    parameters: Object.entries(parameters).map(([name, value], index) => ({ parameterValueId: index + 1, name, value })),
  };
}

function rule(ruleId: number, fields: Partial<Rule> = {}): Rule {
  return {
    ruleId,
    schemeId: 55,
    insurerId: 0,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "User Saved",
    masterAccountId: 1,
    conditions: [always()],
    actions: [],
    ...fields,
  };
}

function read(referred = false): CaseRead {
  return {
    record: {
      caseRecordId: 1,
      schemeId: 55,
      riskGroupIds: [],
      values: { CaseRecordId: 1, SchemeId: 55, Status: "Quotation", Type: "First Premium", Referred: referred },
    },
    answers: [{ questionName: "ShopType", value: "Synthetic grocer" }],
    matrix: null,
    endorsements: [],
  };
}

const INPUTS: RuleTestInputs = { status: "User Saved", insurerId: 42, insurerName: "Synthetic Re", now: new Date("2026-11-27T10:00:00Z") };

const document = () => action("Generate Document", { DocumentName: "Synthetic schedule" });
const email = () => action("Send Email", { EmailTemplate: "Synthetic quote email" });
const evenIfReferred = () => action("Send Email (Even if Referred)", { EmailTemplate: "Synthetic referral email" });

function rules(): Rule[] {
  return [
    rule(301, { priority: 1, actions: [document()] }),
    rule(302, { priority: 2, actions: [email()] }),
    rule(303, { priority: 3, conditions: [unsupported()], actions: [action("Refer", { Reason: "Synthetic referral", AuthLevel: "1" })] }),
    rule(304, { priority: 4, actions: [action("Set Answer", { QuestionName: "ShopType", AnswerValue: "Synthetic florist" })] }),
    rule(305, { priority: 5, actions: [action("Include Endorsement", { EndorsementValue: "SYN3C" })] }),
    rule(306, { priority: 6, actions: [action("Decline", { Reason: "Synthetic decline" })] }),
    rule(307, { caseRecordStatus: "Quotation", actions: [document()] }),
  ];
}

// The rules with no rule that refers or may refer the case.
function plainRules(): Rule[] {
  return rules().filter((item) => item.ruleId !== 303);
}

function line(lines: readonly ConsequenceLine[], ruleId: number): ConsequenceLine {
  const found = lines.find((item) => item.ruleId === ruleId);
  if (!found) throw new Error(`No line of rule ${ruleId}.`);
  return found;
}

describe("consequencesOf", () => {
  it("gives the referrals, declines, endorsements, documents, and emails of the rules at the target status, each with its rule", () => {
    const result = consequencesOf(rules(), read(), INPUTS);
    expect(result.lines.map((item) => [item.ruleId, item.kind])).toEqual([
      [301, "document"],
      [302, "email"],
      [303, "referral"],
      [305, "endorsement-add"],
      [306, "decline"],
    ]);
    expect(line(result.lines, 301).parameters).toEqual([{ name: "DocumentName", value: "Synthetic schedule" }]);
    expect(line(result.lines, 306).state).toBe("would run");
  });

  it("gives would run to the documents and emails when no rule refers the case and the record is not referred", () => {
    const result = consequencesOf(plainRules(), read(), INPUTS);
    expect(line(result.lines, 301).state).toBe("would run");
    expect(line(result.lines, 302).state).toBe("would run");
    expect(line(result.lines, 301).reason).toBeUndefined();
    expect(result.counts).toEqual({ mayRun: 0, unanswered: 0 });
  });

  it("gives a line that the test cannot evaluate as may run, with the reason, and counts it", () => {
    const result = consequencesOf(rules(), read(), INPUTS);
    const referral = line(result.lines, 303);
    expect(referral.state).toBe("may run");
    expect(referral.reason).toMatch(/^Assist cannot say if rule 303 fires\. /);
    expect(result.counts).toEqual({ mayRun: 1, unanswered: 0 });
  });

  it("stops at a question with no answer, gives no line after it, and counts the question", () => {
    const list = [rule(310, { priority: 0, conditions: [agentGroup()], actions: [document()] }), ...rules()];
    const result = consequencesOf(list, read(), INPUTS);
    expect(result.result.questions).toEqual(["Group"]);
    expect(result.result.stoppedAt).toBe(310);
    expect(result.lines).toEqual([]);
    expect(result.counts).toEqual({ mayRun: 0, unanswered: 1 });
  });

  it("uses the answer of the person to the question", () => {
    const list = [rule(310, { priority: 0, conditions: [agentGroup()], actions: [document()] }), ...plainRules()];
    const result = consequencesOf(list, read(), { ...INPUTS, agentAnswers: new Map([["Group", "A"]]) });
    expect(result.result.questions).toEqual([]);
    expect(line(result.lines, 310).state).toBe("would run");
    expect(result.counts).toEqual({ mayRun: 0, unanswered: 0 });
  });

  it("gives may not send to the documents and the emails without (Even if Referred) of a referred record, with the reason", () => {
    const list = [...plainRules(), rule(308, { priority: 7, actions: [evenIfReferred()] })];
    const result = consequencesOf(list, read(true), INPUTS);
    for (const ruleId of [301, 302]) {
      expect(line(result.lines, ruleId).state).toBe("may not send");
      expect(line(result.lines, ruleId).reason).toBe(CONSEQUENCES_TEXT.mayNotSend(["The record is referred."]));
    }
    expect(line(result.lines, 308).state).toBe("would run");
    expect(line(result.lines, 306).state).toBe("would run");
  });

  it("does not state as a fact that SchemeServe sends nothing", () => {
    const result = consequencesOf(plainRules(), read(true), INPUTS);
    expect(line(result.lines, 301).reason).not.toMatch(/SchemeServe sends no/);
    expect(line(result.lines, 301).reason).toMatch(/may not send/);
  });

  it("gives may not send when a Refer of this test would run", () => {
    const list = [...plainRules(), rule(309, { priority: 8, actions: [action("Refer", { Reason: "Synthetic referral", AuthLevel: "1" })] })];
    const result = consequencesOf(list, read(), INPUTS);
    expect(line(result.lines, 301).state).toBe("may not send");
    expect(line(result.lines, 301).reason).toBe(CONSEQUENCES_TEXT.mayNotSend(["Rule 309 of this test refers the case."]));
    expect(line(result.lines, 302).state).toBe("may not send");
  });

  it("gives may not send when a rule that is not evaluated may refer the case", () => {
    const list = [...rules(), rule(308, { priority: 7, actions: [evenIfReferred()] })];
    const result = consequencesOf(list, read(), INPUTS);
    expect(line(result.lines, 301).state).toBe("may not send");
    expect(line(result.lines, 301).reason).toBe(CONSEQUENCES_TEXT.mayNotSend(["Rule 303 may refer the case, and Assist did not decide it."]));
    expect(line(result.lines, 308).state).toBe("would run");
  });

  it("gives may not send at the target Declined, with the reason that the record is declined", () => {
    const list = plainRules().map((item) => ({ ...item, caseRecordStatus: item.caseRecordStatus === "User Saved" ? "Declined" : item.caseRecordStatus }));
    list.push(rule(308, { caseRecordStatus: "Declined", priority: 7, actions: [evenIfReferred()] }));
    const result = consequencesOf(list, read(), { ...INPUTS, status: "Declined" });
    expect(line(result.lines, 301).state).toBe("may not send");
    expect(line(result.lines, 301).reason).toBe(CONSEQUENCES_TEXT.mayNotSend(["The target status is Declined, so the record is declined."]));
    expect(line(result.lines, 302).state).toBe("may not send");
    expect(line(result.lines, 308).state).toBe("would run");
  });

  it("keeps counting a line of a rule that is not evaluated when it may not send", () => {
    const list = [rule(320, { conditions: [unsupported()], actions: [document(), email()] })];
    const result = consequencesOf(list, read(true), INPUTS);
    expect(result.lines.map((item) => item.state)).toEqual(["may not send", "may not send"]);
    expect(result.lines[0].reason).toMatch(/^Assist cannot say if rule 320 fires\. /);
    expect(result.counts).toEqual({ mayRun: 2, unanswered: 0 });
  });

  it("records the reading for documents and emails on a referred or declined record, and Nic's statement on REFERRED_EMAIL", () => {
    expect(READINGS).toContain(REFERRED_OR_DECLINED_SENDS);
    expect(REFERRED_OR_DECLINED_SENDS.basis).toBe("assumption");
    expect(REFERRED_OR_DECLINED_SENDS.source).toContain("SetStatusNoDocumentsIfReferredOrDeclined");
    expect(REFERRED_OR_DECLINED_SENDS.source).toContain("QuoteApi/BLL/CaseRecordCreationService.cs:2481");
    expect(REFERRED_OR_DECLINED_SENDS.source).toContain("not in Core");
    expect(REFERRED_OR_DECLINED_SENDS.source).toContain("2026-11-27");
    expect(REFERRED_EMAIL.source).toContain("Nic stated on 2026-11-27");
  });

  it("never runs a rule at Referral or On Save Questions, which are not case statuses", () => {
    const list = [
      rule(330, { caseRecordStatus: "Referral", actions: [document()] }),
      rule(331, { caseRecordStatus: "On Save Questions", actions: [email()] }),
    ];
    for (const status of ["Referral", "On Save Questions"]) {
      const result = consequencesOf(list, read(), { ...INPUTS, status });
      expect(result.lines).toEqual([]);
      expect(result.result.coverage.rules).toBe(0);
    }
  });

  it("gives no counts when the test is refused, so the warning says that Assist did not run the test", () => {
    const list = [rule(340, { insurerId: 41, actions: [document()] })];
    const result = consequencesOf(list, read(), { ...INPUTS, insurerId: null, insurerName: null });
    expect(result.result.refused).toBe(NO_INSURER_REASON);
    expect(result.lines).toEqual([]);
    expect(result.counts).toBeNull();
  });

  it("does not change the rules or the case read", () => {
    const list = rules();
    const before = JSON.stringify(list);
    const caseRead = read();
    const readBefore = JSON.stringify(caseRead);
    consequencesOf(list, caseRead, INPUTS);
    expect(JSON.stringify(list)).toBe(before);
    expect(JSON.stringify(caseRead)).toBe(readBefore);
  });
});
