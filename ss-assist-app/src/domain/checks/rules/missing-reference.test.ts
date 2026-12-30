import { describe, expect, it } from "vitest";
import { question, setWithPages } from "../../../../test/question-set-builder";
import { buildNameIndex } from "../../question-set/names";
import { DOCUMENT_ACTION_TYPES } from "../../rules/document-actions";
import type { DocumentTemplateItem, LibraryEndorsement } from "../../rules/library";
import type { Rule, RuleAction, RuleCondition } from "../../rules/types";
import { missingReference } from "./missing-reference";
import { getAnswer, include, MUTUAL, RE, remove, rule } from "./test-rules";
import type { RuleCheckInput } from "./types";

// Synthetic sources. No value comes from inputs/.

function generateDocument(name: string, actionId = 1): RuleAction {
  return {
    actionId,
    actionTypeId: 23,
    actionTypeName: "Generate Document",
    parameters: [
      { parameterValueId: actionId * 10, name: "DocumentName", value: name },
      { parameterValueId: actionId * 10 + 1, name: "Reason", value: "" },
    ],
  };
}

function setAnswer(questionName: string, actionId = 1): RuleAction {
  return {
    actionId,
    actionTypeId: 42,
    actionTypeName: "Set Answer",
    parameters: [
      { parameterValueId: actionId * 10, name: "QuestionName", value: questionName },
      { parameterValueId: actionId * 10 + 1, name: "AnswerValue", value: "Yes" },
    ],
  };
}

function formula(questionName: string, conditionId = 1): RuleCondition {
  return { ...getAnswer(questionName, "1", conditionId), conditionTypeName: "Formula", conditionTypeId: 52 };
}

const LIBRARY: LibraryEndorsement[] = [
  { endorsementLibId: 1, identifier: "SYN01A", insurerId: 0 },
  { endorsementLibId: 2, identifier: null, insurerId: 0 },
];
const TEMPLATES: DocumentTemplateItem[] = [
  { documentTemplateId: 1, name: "Synthetic Schedule", insurerId: MUTUAL },
  { documentTemplateId: 2, name: null, insurerId: 0 },
];

function sources(fields: Partial<RuleCheckInput> = {}): Omit<RuleCheckInput, "rules"> {
  return {
    library: LIBRARY,
    templates: TEMPLATES,
    insurerIds: [MUTUAL],
    nameIndex: buildNameIndex(setWithPages([question("SYN_Trade"), question("SYN_Turnover")])),
    ...fields,
  };
}

function run(rules: Rule[], fields: Partial<RuleCheckInput> = {}) {
  return missingReference.run({ rules, ...sources(fields) });
}

describe("missing-reference", () => {
  it("passes when every name that a rule uses is on the scheme", () => {
    const rules = [
      rule(1, { insurerId: MUTUAL, actions: [include("SYN01A", 1), remove("SYN01A", 2), generateDocument("Synthetic Schedule", 3)] }),
      rule(2, { conditions: [getAnswer("SYN_Trade", "Yes")], actions: [setAnswer("SYN_Turnover")] }),
    ];
    expect(run(rules)).toEqual({ state: "passed", findings: [] });
  });

  it("fails for each endorsement, document, insurer, and question that is not on the scheme", () => {
    const rules = [
      rule(10, { insurerId: RE, conditions: [getAnswer("SYN_Gone", "Yes")], actions: [include("SYN09A", 1), generateDocument("Synthetic Gone", 2)] }),
      rule(11, { actions: [remove("SYN08M", 1), setAnswer("SYN_Missing", 2)] }),
    ];
    expect(run(rules)).toEqual({
      state: "failed",
      findings: [
        { target: "10", ruleIds: [10], message: "Rule 10 is under insurer 42, which is not an insurer of the scheme." },
        { target: "10", ruleIds: [10], message: "Rule 10 names endorsement SYN09A, which is not in the endorsement library of the scheme." },
        { target: "10", ruleIds: [10], message: "Rule 10 names document Synthetic Gone, which is not in the document templates of the scheme." },
        { target: "10", ruleIds: [10], message: "Rule 10 names question SYN_Gone, which is not in the Published question set." },
        { target: "11", ruleIds: [11], message: "Rule 11 names endorsement SYN08M, which is not in the endorsement library of the scheme." },
        { target: "11", ruleIds: [11], message: "Rule 11 names question SYN_Missing, which is not in the Published question set." },
      ],
    });
  });

  // Core lists the endorsements and the templates of the account of the user only (EndorsementLibsDb.cs, GetList, and
  // DocumentTemplateDb.cs:93).
  it("gives no warning for an endorsement or a document of a scheme of another account, and says why", () => {
    const rules = [rule(10, { actions: [include("SYN09A", 1), generateDocument("Synthetic Gone", 2)] })];
    for (const fields of [{}, { library: [], templates: [] }]) {
      const outcome = run(rules, { ...fields, otherAccount: true });
      expect(outcome).toMatchObject({ state: "not evaluated", findings: [] });
      expect(outcome.state === "not evaluated" && outcome.reason).toBe(
        "The scheme belongs to another account, or Assist could not read its account. SchemeServe can hide the endorsements and the document templates of another account. So Assist cannot say if 1 endorsement name and 1 document name are missing.",
      );
    }
  });

  it("still checks the insurers and the questions of a scheme of another account", () => {
    const rules = [rule(10, { insurerId: RE, conditions: [getAnswer("SYN_Gone", "Yes")], actions: [include("SYN09A", 1)] })];
    expect(run(rules, { library: [], otherAccount: true })).toEqual({
      state: "failed",
      findings: [
        { target: "10", ruleIds: [10], message: "Rule 10 is under insurer 42, which is not an insurer of the scheme." },
        { target: "10", ruleIds: [10], message: "Rule 10 names question SYN_Gone, which is not in the Published question set." },
      ],
      note: "The scheme belongs to another account, or Assist could not read its account. SchemeServe can hide the endorsements and the document templates of another account. So Assist cannot say if 1 endorsement name is missing.",
    });
  });

  it("passes for a scheme of another account when SchemeServe gives each name", () => {
    expect(run([rule(1, { actions: [include("SYN01A", 1), generateDocument("Synthetic Schedule", 3)] })], { otherAccount: true })).toEqual({ state: "passed", findings: [] });
  });

  it("does not run when a source was not read, and names each source that is missing", () => {
    const rules = [rule(10, { insurerId: RE, actions: [include("SYN09A")] })];
    for (const missing of ["library", "templates", "insurerIds", "nameIndex"] as const) {
      const outcome = run(rules, { [missing]: null });
      expect(outcome.state).toBe("not evaluated");
      expect(outcome.findings).toEqual([]);
    }
    const outcome = missingReference.run({ rules });
    if (outcome.state !== "not evaluated") throw new Error("The check ran with no source.");
    expect(outcome.reason).toMatch(/endorsement library/);
    expect(outcome.reason).toMatch(/document templates/);
    expect(outcome.reason).toMatch(/insurers of the scheme/);
    expect(outcome.reason).toMatch(/Published question set/);
    expect(outcome.reason).toMatch(/lookup/);
  });

  it("says in its source what it leaves out: lookup names, and the parameters with no known meaning", () => {
    expect(missingReference.source).toMatch(/[Ll]ookup names/);
    for (const text of ["Formula", "Refer", "Set Fee", "QuestionName1", "ColumnName", "EndorsementValue", "DocumentName"]) {
      expect(missingReference.source).toContain(text);
    }
    expect(missingReference.source).toContain("Assist assumes that each document action names its document in DocumentName.");
    expect(missingReference.source).not.toMatch(/DOCUMENT_NAME_PARAMETER/);
  });

  it("does not read QuestionName on Set Fee, or EndorsementValue and DocumentName on other action types", () => {
    const setFee: RuleAction = {
      actionId: 1,
      actionTypeId: 8,
      actionTypeName: "Set Fee",
      parameters: [
        { parameterValueId: 10, name: "QuestionName", value: "SYN_FeeName" },
        { parameterValueId: 11, name: "Fee", value: "25" },
      ],
    };
    const refer: RuleAction = {
      actionId: 2,
      actionTypeId: 6,
      actionTypeName: "Refer",
      parameters: [
        { parameterValueId: 20, name: "EndorsementValue", value: "SYN09A" },
        { parameterValueId: 21, name: "DocumentName", value: "Synthetic Gone" },
      ],
    };
    expect(run([rule(40, { actions: [setFee, refer] })]).state).toBe("passed");
  });

  it("reads DocumentName on each document action type that two-document-rules reads", () => {
    for (const actionTypeName of DOCUMENT_ACTION_TYPES.keys()) {
      const action = { ...generateDocument("Synthetic Gone"), actionTypeName };
      expect(run([rule(41, { actions: [action] })]).findings.map((finding) => finding.message)).toEqual([
        "Rule 41 names document Synthetic Gone, which is not in the document templates of the scheme.",
      ]);
    }
  });

  it("skips insurer 0, empty values, a switched-off rule, and the question name of a Formula condition", () => {
    const rules = [
      rule(20, { insurerId: 0, actions: [include("", 1), generateDocument("", 2)] }),
      rule(21, { enabled: false, insurerId: RE, actions: [include("SYN09A")] }),
      rule(22, { conditions: [formula("SYN_NotAQuestion")] }),
    ];
    expect(run(rules).state).toBe("passed");
  });

  it("gives one finding for a name that a rule uses twice", () => {
    const rules = [rule(30, { actions: [include("SYN09A", 1), remove("SYN09A", 2)] })];
    expect(run(rules).findings).toHaveLength(1);
  });
});
