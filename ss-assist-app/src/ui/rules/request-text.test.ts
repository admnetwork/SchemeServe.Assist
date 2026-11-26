import { describe, expect, it } from "vitest";
import type { Rule } from "../../domain/rules/types";
import {
  filterReply,
  insurerChangeComparison,
  insurerComparison,
  notUnderstoodReply,
  openRuleReply,
  schemeComparison,
  searchReply,
  testReplyStart,
  warningsReply,
} from "./request-text";

// The replies of a request in words, and the comparison lists. Code fills each template. Synthetic rules only.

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
    conditions: [
      {
        conditionId: ruleId * 10,
        conditionTypeId: 3,
        conditionTypeName: "Get Answer",
        operator: { known: true, name: "Equal_To" },
        testValue: "Yes",
        parameters: [{ parameterValueId: ruleId * 100, name: "QuestionName", value: "ShopType" }],
      },
    ],
    actions: [],
    ...fields,
  };
}

function testValue(value: string): Partial<Rule> {
  return { conditions: [{ ...rule(0).conditions[0], testValue: value }] };
}

const MUTUAL = 41;
const RE = 42;
const names = new Map([
  [MUTUAL, "Synthetic Mutual"],
  [RE, "Synthetic Re"],
]);

// 301 and 401 match. 302 is only under Mutual. 402 is only under Re. 403 is off under Re.
const rules: Rule[] = [
  rule(101),
  rule(301, { insurerId: MUTUAL }),
  rule(302, { insurerId: MUTUAL, ...testValue("No") }),
  rule(401, { insurerId: RE }),
  rule(402, { insurerId: RE, caseRecordStatus: "On Cover", caseRecordType: "Renewal" }),
  rule(403, { insurerId: RE, enabled: false }),
];

describe("searchReply", () => {
  it("names the search text and the count of matches, as in the spec", () => {
    expect(searchReply("MP_BuildingSI", 9)).toBe("I searched the rules for `MP_BuildingSI`. 9 rules match.");
    expect(searchReply("MP_BuildingSI", 1)).toBe("I searched the rules for `MP_BuildingSI`. 1 rule matches.");
    expect(searchReply("MP_BuildingSI", 0)).toBe("I searched the rules for `MP_BuildingSI`. No rule matches.");
  });
});

describe("filterReply", () => {
  it("names each control that the request set, and the count that the view shows", () => {
    const text = filterReply({ kind: "filter", text: "Refer", insurer: MUTUAL, recordType: null, status: "Quotation", show: "both", groupBy: "insurer" }, 3, names);
    expect(text).toBe(
      "I set the rules view: search `Refer`, insurer Synthetic Mutual, all record types, status Quotation, show on and off, group by insurer. The view shows 3 rules.",
    );
  });

  it("names a cleared search and any insurer", () => {
    expect(filterReply({ kind: "filter", text: null, insurer: 0 }, 1, names)).toBe("I set the rules view: no search, insurer Any insurer. The view shows 1 rule.");
  });
});

describe("the other replies", () => {
  it("opens a rule", () => {
    expect(openRuleReply(301)).toBe("I opened rule 301 on the Rules tab.");
  });

  it("starts a test", () => {
    expect(testReplyStart({ kind: "test", caseId: 620001 })).toBe("I set the test inputs on the Test on a case tab and started the read of case 620001.");
  });

  it("opens the Warnings tab, and names the check when the request names one", () => {
    expect(warningsReply()).toBe("I opened the Warnings tab.");
    expect(warningsReply("same-rule-two-types")).toBe("I opened the Warnings tab at the check “The same rule under two record types”.");
  });

  it("marks the reason of the model as the model's text, and says that Assist only reads rules now", () => {
    expect(notUnderstoodReply("The request asks to delete a rule.", "model")).toBe(
      "I did not run the request. The model gave this reason, in its own words: “The request asks to delete a rule.” Assist only reads rules now. A change to a rule comes in a later slice.",
    );
  });

  it("gives the fixed reason of the check as Assist's own text, with no word about a later slice", () => {
    expect(notUnderstoodReply("The request names an insurer that is not on this scheme.", "check")).toBe(
      "I did not run the request. The request names an insurer that is not on this scheme. Nothing changed.",
    );
  });
});

describe("insurerComparison", () => {
  const comparison = insurerComparison(rules, MUTUAL, RE, names);

  it("lists the switched-on rules of each insurer with no match under the other, with counts", () => {
    expect(comparison.title).toBe("Compare Synthetic Mutual and Synthetic Re");
    expect(comparison.sides.map((side) => [side.heading, side.lines.map((line) => line.ruleId)])).toEqual([
      ["Under Synthetic Mutual, with no match under Synthetic Re", [302]],
      ["Under Synthetic Re, with no match under Synthetic Mutual", [402]],
    ]);
  });

  it("gives each line its rule and its reason, and an open-rule control", () => {
    expect(comparison.sides[1].lines[0]).toEqual({
      ruleId: 402,
      canOpen: true,
      reason: "Rule 402 at status On Cover, record type Renewal. No switched-on rule under Synthetic Mutual has the same status, record type, conditions, and actions.",
    });
  });

  it("counts the switched-off rules that it leaves out, and gives the reply from code", () => {
    expect(comparison.notes).toEqual([
      "The comparison reads the switched-on rules only. It leaves out 0 switched-off rules under Synthetic Mutual and 1 under Synthetic Re.",
      "Reading only. Nothing changes on the scheme.",
    ]);
    expect(comparison.reply).toBe(
      "I compared the switched-on rules of Synthetic Mutual and Synthetic Re. 1 rule under Synthetic Mutual has no match under Synthetic Re. 1 rule under Synthetic Re has no match under Synthetic Mutual.",
    );
  });
});

describe("schemeComparison", () => {
  const other = [rule(901, { schemeId: 77 }), rule(902, { schemeId: 77, ...testValue("Maybe") })];
  const comparison = schemeComparison("Synthetic cargo", rules, 77, other, 1);

  it("lists the rules of each scheme with no match in the other", () => {
    expect(comparison.sides.map((side) => [side.heading, side.lines.map((line) => line.ruleId)])).toEqual([
      ["In Synthetic cargo, with no match in scheme 77", [302, 402]],
      ["In scheme 77, with no match in Synthetic cargo", [902]],
    ]);
  });

  it("gives an open-rule control only to the rules of the open scheme", () => {
    expect(comparison.sides[0].lines.every((line) => line.canOpen)).toBe(true);
    expect(comparison.sides[1].lines.every((line) => !line.canOpen)).toBe(true);
    expect(comparison.sides[1].lines[0].reason).toBe(
      "Rule 902 at status Quotation, record type All. No rule of Synthetic cargo has the same status, record type, conditions, and actions.",
    );
  });

  it("counts the rules of the other scheme that Assist could not read, and gives the reply from code", () => {
    expect(comparison.notes).toContain("1 rule of scheme 77 not read: its fields do not match the rule list that Assist expects.");
    expect(comparison.reply).toBe(
      "I compared the rules of Synthetic cargo with the rules of scheme 77. 2 rules of Synthetic cargo have no match in scheme 77. 1 rule of scheme 77 has no match in Synthetic cargo.",
    );
  });
});

describe("schemeComparison with no rule read from the other scheme", () => {
  it("says in the notes and in the reply that Assist read 0 rules of the other scheme", () => {
    const comparison = schemeComparison("Synthetic cargo", rules, 77, [], 0);
    const note = "Assist read 0 rules of scheme 77, so each rule of Synthetic cargo shows as no match.";
    expect(comparison.notes).toContain(note);
    expect(comparison.reply).toBe(
      `I compared the rules of Synthetic cargo with the rules of scheme 77. 6 rules of Synthetic cargo have no match in scheme 77. 0 rules of scheme 77 have no match in Synthetic cargo. ${note}`,
    );
  });
});

describe("insurerChangeComparison", () => {
  it("lists each switched-on rule of a run-off with its reason", () => {
    const comparison = insurerChangeComparison(rules, { mode: "run-off", from: RE }, names);
    expect(comparison.title).toBe("Run-off of Synthetic Re");
    expect(comparison.sides).toHaveLength(1);
    const lines = comparison.sides[0].lines;
    expect(lines.map((line) => line.ruleId)).toEqual([401, 402]);
    expect(lines[0].reason).toBe(
      "Rule 401 is under Synthetic Re at status Quotation, record type All. A run-off of Synthetic Re touches each switched-on rule under it.",
    );
    expect(lines.every((line) => line.canOpen)).toBe(true);
    expect(comparison.reply).toBe("I listed the rules that a run-off of Synthetic Re touches: 2 switched-on rules. Nothing changes on the scheme.");
    expect(comparison.notes).toContain("The list leaves out 1 switched-off rule under Synthetic Re.");
  });

  it("lists the rules of the old insurer that the new insurer lacks", () => {
    const comparison = insurerChangeComparison(rules, { mode: "add", from: RE, to: MUTUAL }, names);
    expect(comparison.title).toBe("Synthetic Mutual takes the rules of Synthetic Re");
    expect(comparison.sides[0].heading).toBe("Under Synthetic Re, with no match under Synthetic Mutual or under any insurer");
    expect(comparison.sides[0].lines.map((line) => line.ruleId)).toEqual([402]);
    expect(comparison.reply).toBe(
      "I listed the rules under Synthetic Re that Synthetic Mutual does not have: 1 switched-on rule. Nothing changes on the scheme.",
    );
  });
});
