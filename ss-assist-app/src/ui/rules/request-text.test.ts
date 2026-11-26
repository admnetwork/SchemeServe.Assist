import { describe, expect, it } from "vitest";
import type { Rule, RuleOperator, RuleParameter } from "../../domain/rules/types";
import { wordsText, type Words } from "../../domain/rules/words";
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

// The words of a line or a pair as one string.
function text(words: Words): string {
  return wordsText(words);
}

const questions = new Map([["ShopType", "Shop type"]]);

// 301 and 401 are the same. 302 under Mutual and 404 under Re differ in the test value. 305 is only under Mutual.
// 402 is only under Re. 403 is off under Re.
const compared: Rule[] = [
  ...rules,
  rule(404, { insurerId: RE, ...testValue("Maybe") }),
  rule(305, { insurerId: MUTUAL, caseRecordStatus: "Pending", actions: [refer(3050, "Synthetic reason A")] }),
];

function refer(actionId: number, reason: string): Rule["actions"][number] {
  return { actionId, actionTypeId: 911, actionTypeName: "Refer", parameters: [{ parameterValueId: actionId, name: "Reason", value: reason }] };
}

describe("insurerComparison", () => {
  const comparison = insurerComparison(compared, MUTUAL, RE, names, questions);

  it("gives the counts of each insurer: the same, the pairs that differ in a value, and the rules under one insurer only", () => {
    expect(comparison.title).toBe("Compare Synthetic Mutual and Synthetic Re");
    expect(comparison.summary).toEqual([
      "Synthetic Mutual: 1 the same, 1 that differs in a value, 1 only under Synthetic Mutual.",
      "Synthetic Re: 1 the same, 1 that differs in a value, 1 only under Synthetic Re.",
    ]);
    expect(comparison.sideNames).toEqual(["Synthetic Mutual", "Synthetic Re"]);
  });

  it("shows each pair with the rule in words and only the value that differs, in words, under the two insurer names", () => {
    expect(comparison.pairs).toHaveLength(1);
    const [pair] = comparison.pairs;
    expect(pair.left).toEqual({ ruleId: 302, canOpen: true });
    expect(pair.right).toEqual({ ruleId: 404, canOpen: true });
    expect(text(pair.words)).toBe("No action, on the answer to “Shop type”");
    expect(pair.differences).toHaveLength(1);
    expect(pair.differences[0].label).toBe("Condition");
    expect(pair.differences[0].left.lines.map(text)).toEqual(["The answer to “Shop type” is No"]);
    expect(pair.differences[0].right.lines.map(text)).toEqual(["The answer to “Shop type” is Maybe"]);
    expect(pair.differences[0].left.raw).toBe("Get Answer   ShopType   Equal_To   No");
    expect(pair.differences[0].left.literal).toBe(false);
  });

  it("names the pair without the values that differ", () => {
    const set = [rule(801, { insurerId: MUTUAL, actions: [refer(8010, "Synthetic reason A")] }), rule(802, { insurerId: RE, ...testValue("No"), actions: [refer(8020, "Synthetic reason A")] })];
    const [pair] = insurerComparison(set, MUTUAL, RE, names, questions).pairs;
    expect(text(pair.words)).toBe("Refer, on the answer to “Shop type”");
  });

  it("shows the value itself when the words of both sides read the same", () => {
    const set = [rule(701, { insurerId: MUTUAL }), rule(702, { insurerId: RE, ...testValue("Yes  ") })];
    const [difference] = insurerComparison(set, MUTUAL, RE, names, questions).pairs[0].differences;
    expect(difference.left.lines.map(text)).toEqual(['Test value: "Yes"']);
    expect(difference.right.lines.map(text)).toEqual(['Test value: "Yes  "']);
    expect(difference.left.literal).toBe(true);
    expect(difference.right.literal).toBe(true);
  });

  it("shows an action parameter of spaces, and a parameter with no name, by its value", () => {
    const action = (actionId: number, parameters: RuleParameter[]): Partial<Rule> => ({
      actions: [{ actionId, actionTypeId: 911, actionTypeName: "Refer", parameters }],
    });
    const spaces = [
      rule(711, { insurerId: MUTUAL, ...action(7110, [{ parameterValueId: 1, name: "Reason", value: " " }]) }),
      rule(712, { insurerId: RE, ...action(7120, [{ parameterValueId: 2, name: "Reason", value: "" }]) }),
    ];
    const [blank] = insurerComparison(spaces, MUTUAL, RE, names, questions).pairs[0].differences;
    expect(blank.left.lines.map(text)).toEqual(['Reason: " "']);
    expect(blank.right.lines.map(text)).toEqual(["Reason: no value"]);
    const noName = [
      rule(721, { insurerId: MUTUAL, ...action(7210, [{ parameterValueId: 3, name: null, value: "Synthetic x" }]) }),
      rule(722, { insurerId: RE, ...action(7220, [{ parameterValueId: 4, name: null, value: "Synthetic y" }]) }),
    ];
    const [unnamed] = insurerComparison(noName, MUTUAL, RE, names, questions).pairs[0].differences;
    expect(unnamed.left.lines.map(text)).toEqual(['Parameter with no name: "Synthetic x"']);
    expect(unnamed.right.lines.map(text)).toEqual(['Parameter with no name: "Synthetic y"']);
  });

  it("gives the operator in words when code has no words for the condition", () => {
    const typed = (id: number, operator: RuleOperator): Partial<Rule> => ({
      conditions: [{ conditionId: id, conditionTypeId: 905, conditionTypeName: "Synthetic type", operator: { known: true, name: operator }, testValue: "3", parameters: [] }],
    });
    const set = [rule(731, { insurerId: MUTUAL, ...typed(7310, "Equal_To") }), rule(732, { insurerId: RE, ...typed(7320, "Greater_Than") })];
    const [difference] = insurerComparison(set, MUTUAL, RE, names, questions).pairs[0].differences;
    expect(difference.left.lines.map(text)).toEqual(["Operator: is"]);
    expect(difference.right.lines.map(text)).toEqual(["Operator: is over"]);
  });

  it("lists the rules under one insurer only by status, each in words with its id, and no fixed reason", () => {
    expect(comparison.lists.map((list) => [list.heading, list.count, list.statuses.map((group) => [group.status, group.lines.map((l) => l.ruleId)])])).toEqual([
      ["Only under Synthetic Mutual", 1, [["Pending", [305]]]],
      ["Only under Synthetic Re", 1, [["On Cover", [402]]]],
    ]);
    const line = comparison.lists[0].statuses[0].lines[0];
    expect(text(line.words)).toBe("Refers when the answer to “Shop type” is Yes");
    expect(line).toMatchObject({ ruleId: 305, canOpen: true, recordType: "All", reason: null });
    expect(line.raw).toEqual(["Get Answer   ShopType   Equal_To   Yes", "Refer   Synthetic reason A"]);
  });

  it("lists the rules that are the same, in words", () => {
    expect(comparison.same?.heading).toBe("The same under both");
    expect(comparison.same?.lines.map((l) => l.ruleId)).toEqual([301]);
  });

  it("counts the switched-off rules that it leaves out, and gives the reply from code with the new counts", () => {
    expect(comparison.notes).toEqual([
      "The comparison reads the switched-on rules only. It leaves out 0 switched-off rules under Synthetic Mutual and 1 under Synthetic Re.",
      "Reading only. Nothing changes on the scheme.",
    ]);
    expect(comparison.reply).toBe(
      "I compared the switched-on rules of Synthetic Mutual and Synthetic Re: 1 the same, 1 pair that differs in a value, 1 rule only under Synthetic Mutual, and 1 rule only under Synthetic Re.",
    );
  });

  it("names an action parameter that differs with its name and its value", () => {
    const set = [rule(501, { insurerId: MUTUAL, actions: [refer(5010, "Synthetic reason A")] }), rule(502, { insurerId: RE, actions: [refer(5020, "Synthetic reason B")] })];
    const [pair] = insurerComparison(set, MUTUAL, RE, names, questions).pairs;
    expect(pair.differences[0].label).toBe("Action Refer");
    expect(pair.differences[0].left.lines.map(text)).toEqual(["Reason: Synthetic reason A"]);
    expect(pair.differences[0].right.lines.map(text)).toEqual(["Reason: Synthetic reason B"]);
  });

  it("names each condition field that differs when code has no words for the condition", () => {
    const formula = (id: number, source: string): Partial<Rule> => ({
      conditions: [
        { conditionId: id, conditionTypeId: 905, conditionTypeName: "Synthetic type", operator: { known: true, name: "Equal_To" }, testValue: "True", parameters: [{ parameterValueId: id, name: "Synth", value: source }] },
      ],
    });
    const set = [rule(601, { insurerId: MUTUAL, ...formula(6010, "A") }), rule(602, { insurerId: RE, ...formula(6020, "B") })];
    const [pair] = insurerComparison(set, MUTUAL, RE, names, questions).pairs;
    expect(pair.differences[0].left.lines.map(text)).toEqual(["Synth: A"]);
    expect(pair.differences[0].right.lines.map(text)).toEqual(["Synth: B"]);
  });
});

describe("schemeComparison", () => {
  const other = [rule(901, { schemeId: 77 }), rule(902, { schemeId: 77, ...testValue("Maybe") }), rule(903, { schemeId: 77, caseRecordStatus: "NTU" })];
  const comparison = schemeComparison("Synthetic cargo", rules, 77, other, 1, questions);

  it("pairs and lists the rules of each scheme in the same layout", () => {
    expect(comparison.summary).toEqual([
      "Synthetic cargo: 4 the same, 1 that differs in a value, 1 only in Synthetic cargo.",
      "scheme 77: 1 the same, 1 that differs in a value, 1 only in scheme 77.",
    ]);
    expect(comparison.lists.map((list) => list.heading)).toEqual(["Only in Synthetic cargo", "Only in scheme 77"]);
    expect(comparison.same?.heading).toBe("The same in both");
  });

  it("gives an open-rule control only to the rules of the open scheme", () => {
    expect(comparison.pairs[0].left.canOpen).toBe(true);
    expect(comparison.pairs[0].right.canOpen).toBe(false);
    expect(comparison.lists[0].statuses.flatMap((group) => group.lines).every((line) => line.canOpen)).toBe(true);
    expect(comparison.lists[1].statuses.flatMap((group) => group.lines).every((line) => !line.canOpen)).toBe(true);
  });

  it("counts the rules of the other scheme that Assist could not read, and gives the reply from code", () => {
    expect(comparison.notes).toContain("1 rule of scheme 77 not read: its fields do not match the rule list that Assist expects.");
    expect(comparison.reply).toBe(
      "I compared the rules of Synthetic cargo with the rules of scheme 77: 4 the same, 1 pair that differs in a value, 1 rule only in Synthetic cargo, and 1 rule only in scheme 77.",
    );
  });
});

describe("schemeComparison with no rule read from the other scheme", () => {
  it("says in the notes and in the reply that Assist read 0 rules of the other scheme", () => {
    const comparison = schemeComparison("Synthetic cargo", rules, 77, [], 0, questions);
    const note = "Assist read 0 rules of scheme 77, so each rule of Synthetic cargo shows as no match.";
    expect(comparison.notes).toContain(note);
    expect(comparison.reply).toBe(
      `I compared the rules of Synthetic cargo with the rules of scheme 77: 0 the same, 0 pairs that differ in a value, 6 rules only in Synthetic cargo, and 0 rules only in scheme 77. ${note}`,
    );
  });
});

describe("insurerChangeComparison", () => {
  it("lists each switched-on rule of a run-off in words by status, with the reason once in the list note", () => {
    const comparison = insurerChangeComparison(rules, { mode: "run-off", from: RE }, names, questions);
    expect(comparison.title).toBe("Run-off of Synthetic Re");
    expect(comparison.summary).toEqual([]);
    expect(comparison.pairs).toEqual([]);
    expect(comparison.same).toBeNull();
    expect(comparison.lists).toHaveLength(1);
    const [list] = comparison.lists;
    expect(list.heading).toBe("Rules that the run-off touches");
    expect(list.note).toBe("A run-off of Synthetic Re touches each switched-on rule under it.");
    expect(list.statuses.map((group) => [group.status, group.lines.map((line) => line.ruleId)])).toEqual([
      ["Quotation", [401]],
      ["On Cover", [402]],
    ]);
    const lines = list.statuses.flatMap((group) => group.lines);
    expect(lines.every((line) => line.canOpen && line.reason === null)).toBe(true);
    expect(text(lines[0].words)).toBe("Takes no action when the answer to “Shop type” is Yes");
    expect(comparison.reply).toBe("I listed the rules that a run-off of Synthetic Re touches: 2 switched-on rules. Nothing changes on the scheme.");
    expect(comparison.notes).toContain("The list leaves out 1 switched-off rule under Synthetic Re.");
  });

  it("lists the rules of the old insurer that the new insurer lacks, and names a rule that differs in a value", () => {
    const comparison = insurerChangeComparison(compared, { mode: "add", from: RE, to: MUTUAL }, names, questions);
    expect(comparison.title).toBe("Synthetic Mutual takes the rules of Synthetic Re");
    expect(comparison.lists[0].heading).toBe("Under Synthetic Re, with no match under Synthetic Mutual or under any insurer");
    const lines = comparison.lists[0].statuses.flatMap((group) => group.lines);
    expect(lines.map((line) => [line.ruleId, line.reason])).toEqual([
      [404, "Rule 302 under Synthetic Mutual has the same conditions and actions, with another value."],
      [402, null],
    ]);
    expect(comparison.reply).toBe(
      "I listed the rules under Synthetic Re that Synthetic Mutual does not have: 2 switched-on rules. Nothing changes on the scheme.",
    );
  });
});
