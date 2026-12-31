import { describe, expect, it } from "vitest";
import type { Rule, RuleAction, RuleCondition, RuleOperator } from "./types";
import {
  actionRaw,
  actionWords,
  comparisonWords,
  conditionRaw,
  conditionSubject,
  conditionWords,
  ruleSummary,
  wordsText,
  type QuestionTexts,
  type Words,
} from "./words";

// Synthetic question texts, by form name. No value comes from inputs/.
const NAMES: QuestionTexts = new Map([
  ["SynthFlatRoof", "Flat roof?"],
  ["SynthPremises", "Premises"],
  ["SynthPremises_SynthBuildingsSum", "Buildings sum insured"],
  ["SynthStock", "Stock items"],
  ["SynthLimit", "Limit of cover"],
  ["SynthFee", "Admin fee"],
]);

let nextId = 1;

function params(values: Record<string, string | null>) {
  return Object.entries(values).map(([name, value]) => ({ parameterValueId: nextId++, name, value }));
}

function condition(
  type: string | null,
  values: Record<string, string | null>,
  operator: RuleOperator | { text: string } = "Equal_To",
  testValue: string | null = "Yes",
): RuleCondition {
  return {
    conditionId: nextId++,
    conditionTypeId: 900,
    conditionTypeName: type,
    operator: typeof operator === "string" ? { known: true, name: operator } : { known: false, text: operator.text },
    testValue,
    parameters: params(values),
  };
}

function action(type: string | null, values: Record<string, string | null>): RuleAction {
  return { actionId: nextId++, actionTypeId: 910, actionTypeName: type, parameters: params(values) };
}

function rule(conditions: RuleCondition[], actions: RuleAction[]): Rule {
  return {
    ruleId: 1,
    schemeId: 2,
    insurerId: 0,
    enabled: true,
    priority: 10,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 3,
    conditions,
    actions,
  };
}

function text(words: Words | null): string | null {
  return words === null ? null : wordsText(words);
}

describe("conditionWords", () => {
  it("words a Get Answer condition with the question text, and skips the empty parameters", () => {
    const words = conditionWords(condition("Get Answer", { QuestionName: "SynthFlatRoof", FormulaOne: "", ColumnName: null, ColumnIndex: "" }), NAMES);
    expect(text(words)).toBe("The answer to “Flat roof?” is Yes");
    expect(words).toContainEqual({ kind: "question", text: "Flat roof?" });
  });

  it("uses the form name as a name part when the Published set has no text for it", () => {
    const words = conditionWords(condition("Get Answer", { QuestionName: "SynthOther" }), NAMES);
    expect(text(words)).toBe("The answer to SynthOther is Yes");
    expect(words).toContainEqual({ kind: "name", text: "SynthOther" });
  });

  it("words a Get Answer condition whose TestValueHidden is the same as its test value", () => {
    const item = condition("Get Answer", { QuestionName: "SynthFlatRoof", TestValueHidden: "Yes" });
    expect(text(conditionWords(item, NAMES))).toBe("The answer to “Flat roof?” is Yes");
    expect(text(conditionSubject(item, NAMES))).toBe("The answer to “Flat roof?”");
  });

  it("gives no words for a Get Answer condition whose TestValueHidden is not its test value", () => {
    expect(conditionWords(condition("Get Answer", { QuestionName: "SynthFlatRoof", TestValueHidden: "x" }), NAMES)).toBeNull();
  });

  it("words a Get Multipage Child (by name) condition with the column and the question", () => {
    const words = conditionWords(
      condition("Get Multipage Child (by name)", { QuestionName: "SynthPremises", ColumnName: "SynthBuildingsSum", FormulaOne: "", ColumnIndex: "" }, "Greater_Than", "250000"),
      NAMES,
    );
    expect(text(words)).toBe("The answer to “Buildings sum insured” in “Premises” is over 250,000");
  });

  it("uses the column form name when the Published set has no text for the column", () => {
    const words = conditionWords(condition("Get Multipage Child (by name)", { QuestionName: "SynthPremises", ColumnName: "SynthOther" }), NAMES);
    expect(text(words)).toBe("The answer to SynthOther in “Premises” is Yes");
    expect(words).toContainEqual({ kind: "name", text: "SynthOther" });
  });

  it("words a Get Table Column (by name) condition", () => {
    const words = conditionWords(condition("Get Table Column (by name)", { QuestionName: "SynthPremises", ColumnName: "SynthBuildingsSum", FormulaOne: "" }), NAMES);
    expect(text(words)).toBe("The answer to “Buildings sum insured” in “Premises” is Yes");
  });

  it("words a Get Table Column condition with the column index", () => {
    const words = conditionWords(condition("Get Table Column", { QuestionName: "SynthStock", ColumnIndex: "2", ColumnName: "" }, "Equal_To", "Tools"), NAMES);
    expect(text(words)).toBe("The answer in column index 2 of “Stock items” is Tools");
  });

  it("words a Get Multipage condition with the column index", () => {
    const words = conditionWords(condition("Get Multipage", { QuestionName: "SynthStock", ColumnIndex: "0" }, "Not_Equal_To", "Tools"), NAMES);
    expect(text(words)).toBe("The answer in column index 0 of “Stock items” is not Tools");
  });

  it("words a Table Row Count condition", () => {
    const words = conditionWords(condition("Table Row Count", { QuestionName: "SynthStock", FormulaOne: "", ColumnName: "" }, "Greater_Than", "3"), NAMES);
    expect(text(words)).toBe("The number of rows in “Stock items” is over 3");
  });

  it("words an Always Run condition, and skips its empty parameters", () => {
    expect(text(conditionWords(condition("Always Run", { QuestionName: "", ColumnName: "", FormulaOne: "" }), NAMES))).toBe("Always true");
  });

  it("gives words for a Formula condition that parses, and no words for one that the parser refuses", () => {
    // formula-words.test.ts holds the words of each formula form.
    expect(wordsText(conditionWords(condition("Formula", { FormulaOne: "[SynthFlatRoof] = 'Yes'" }, "Equal_To", "True"), NAMES) ?? [])).toBe(
      "The answer to “Flat roof?” is Yes",
    );
    expect(conditionWords(condition("Formula", { FormulaOne: "[SynthFlatRoof_Fee] > 1" }, "Equal_To", "True"), NAMES)).toBeNull();
  });

  it("gives no words for a type that is not supported, or a type with no name", () => {
    expect(conditionWords(condition("Get Cover", { QuestionName: "SynthFlatRoof" }), NAMES)).toBeNull();
    expect(conditionWords(condition("Agent", { QuestionName: "SynthFlatRoof" }), NAMES)).toBeNull();
    expect(conditionWords(condition(null, { QuestionName: "SynthFlatRoof" }), NAMES)).toBeNull();
  });

  it("gives no words for an unknown operator, a missing parameter, or a parameter that the template does not use", () => {
    expect(conditionWords(condition("Get Answer", { QuestionName: "SynthFlatRoof" }, { text: "99" }), NAMES)).toBeNull();
    expect(conditionWords(condition("Get Answer", { QuestionName: "" }), NAMES)).toBeNull();
    expect(conditionWords(condition("Get Answer", { QuestionName: "SynthFlatRoof", ColumnName: "SynthOther" }), NAMES)).toBeNull();
  });

  it.each<[RuleOperator, string, string]>([
    ["Equal_To", "5", "is 5"],
    ["Not_Equal_To", "5", "is not 5"],
    ["Greater_Than", "5", "is over 5"],
    ["Greater_Than_Or_EqualTo", "5", "is 5 or over"],
    ["Less_Than", "5", "is under 5"],
    ["Less_Than_Or_Equal_To", "5", "is 5 or under"],
    ["Contains", "ab", "contains ab"],
    ["Not_Contains", "ab", "does not contain ab"],
    ["Regular_Expression", "^a", "matches the pattern ^a"],
    ["Contained_In_List", "a,b", "is in the list a,b"],
    ["In_File", "f.csv", "is in the file f.csv"],
    ["Not_In_File", "f.csv", "is not in the file f.csv"],
    ["In_Sanctions_Data", "", "is in the sanctions data"],
  ])("words the operator %s", (operator, testValue, phrase) => {
    expect(text(conditionWords(condition("Get Answer", { QuestionName: "SynthFlatRoof" }, operator, testValue), NAMES))).toBe(
      `The answer to “Flat roof?” ${phrase}`,
    );
  });

  it("gives no words for In_Sanctions_Data with a test value, because the words would leave the value out", () => {
    expect(conditionWords(condition("Get Answer", { QuestionName: "SynthFlatRoof" }, "In_Sanctions_Data", "list"), NAMES)).toBeNull();
  });

  it("states only the stored values in the short form of Set Cover, Set Fee, and Set Answer", () => {
    const flatRoof = condition("Get Answer", { QuestionName: "SynthFlatRoof" });
    const actions = [
      action("Set Cover", { QuestionName: "SynthLimit", Cover: "5000" }),
      action("Set Fee", { QuestionName: "SynthFee", Fee: "35.00" }),
      action("Set Answer", { QuestionName: "SynthFlatRoof", AnswerValue: "No" }),
    ];
    expect(text(ruleSummary(rule([flatRoof], actions), NAMES))).toBe(
      "Sets cover to 5000, question “Limit of cover”, sets a fee of 35.00, question “Admin fee” and sets “Flat roof?” to No when the answer to “Flat roof?” is Yes",
    );
  });

  it("words an empty test value for Equal_To and Not_Equal_To, and gives no words for Contains", () => {
    expect(text(conditionWords(condition("Get Answer", { QuestionName: "SynthFlatRoof" }, "Equal_To", ""), NAMES))).toBe("The answer to “Flat roof?” is empty");
    expect(text(conditionWords(condition("Get Answer", { QuestionName: "SynthFlatRoof" }, "Not_Equal_To", null), NAMES))).toBe(
      "The answer to “Flat roof?” is not empty",
    );
    expect(conditionWords(condition("Get Answer", { QuestionName: "SynthFlatRoof" }, "Contains", ""), NAMES)).toBeNull();
  });

  // Reading EMPTY_TEST_VALUE: an ordered operator compares with an empty test value as text.
  it("words an ordered operator with an empty test value by its effect", () => {
    const words = (operator: RuleOperator, negated = false) =>
      wordsText(comparisonWords(condition("Get Answer", { QuestionName: "SynthFlatRoof" }, operator, ""), negated) ?? []);
    expect(words("Greater_Than")).toBe(" is not empty");
    expect(words("Greater_Than_Or_EqualTo")).toBe(" is any value (always true)");
    expect(words("Less_Than")).toBe(" is never true");
    expect(words("Less_Than_Or_Equal_To")).toBe(" is empty");
    expect(words("Greater_Than", true)).toBe(" is empty");
    expect(words("Greater_Than_Or_EqualTo", true)).toBe(" is never false");
    expect(words("Less_Than", true)).toBe(" is any value (always false)");
    expect(words("Less_Than_Or_Equal_To", true)).toBe(" is not empty");
    expect(comparisonWords(condition("Get Answer", { QuestionName: "SynthFlatRoof" }, "Greater_Than", " "))).toBeNull();
  });

  it("does not word a test value of only spaces as empty", () => {
    const words = (operator: RuleOperator) =>
      wordsText(comparisonWords(condition("Get Answer", { QuestionName: "SynthFlatRoof" }, operator, " ")) ?? []);
    expect(words("Equal_To")).not.toMatch(/empty/);
    expect(words("Not_Equal_To")).not.toMatch(/empty/);
  });
});

describe("actionWords", () => {
  it("words a Refer action with its authority level, and keeps the reason in the raw form only", () => {
    const words = actionWords(action("Refer", { Reason: "Synthetic reason", AuthLevel: "2", Fee: "", QuestionName: "" }), NAMES);
    expect(text(words)).toBe("Refers the case to an underwriter, at authority level 2");
    expect(text(actionWords(action("Refer", { Reason: "Synthetic reason", AuthLevel: "" }), NAMES))).toBe("Refers the case to an underwriter");
  });

  it("words a Decline action", () => {
    expect(text(actionWords(action("Decline", { Reason: "Synthetic reason", AuthLevel: "" }), NAMES))).toBe("Declines the case");
  });

  it("words a Set Answer action", () => {
    const words = actionWords(action("Set Answer", { QuestionName: "SynthFlatRoof", AnswerValue: "No", AuthLevel: "", Fee: "", Rate: "", Reason: "" }), NAMES);
    expect(text(words)).toBe("Sets “Flat roof?” to No");
  });

  it("words an Include Endorsement and a Remove Endorsement action", () => {
    expect(text(actionWords(action("Include Endorsement", { EndorsementValue: "084A", Fee: "", QuestionName: "", Reason: "" }), NAMES))).toBe(
      "Adds endorsement 084A",
    );
    expect(text(actionWords(action("Remove Endorsement", { EndorsementValue: "084A" }), NAMES))).toBe("Removes endorsement 084A");
  });

  it("words a Set Cover action, and gives no words when QuestionName1 has a value", () => {
    expect(text(actionWords(action("Set Cover", { QuestionName: "SynthLimit", Cover: "5000", QuestionName1: "" }), NAMES))).toBe(
      "Sets cover to 5000, question “Limit of cover”",
    );
    expect(actionWords(action("Set Cover", { QuestionName: "SynthLimit", Cover: "5000", QuestionName1: "SynthOther" }), NAMES)).toBeNull();
  });

  it("words a Set Fee action", () => {
    expect(text(actionWords(action("Set Fee", { QuestionName: "SynthFee", Fee: "35.00" }), NAMES))).toBe("Sets a fee of 35.00, question “Admin fee”");
  });

  it("words the two risk group commission actions", () => {
    expect(text(actionWords(action("Set Risk Group Commission", { RiskGroup: "3", Commission: "12.5" }), NAMES))).toBe(
      "Sets the commission of risk group 3 to 12.5",
    );
    expect(text(actionWords(action("Set Risk Group Insurer Commission", { RiskGroup: "3", Commission: "12.5", AuthLevel: "", Reason: "" }), NAMES))).toBe(
      "Sets the insurer commission of risk group 3 to 12.5",
    );
  });

  it("words a Generate Document action", () => {
    expect(
      text(actionWords(action("Generate Document", { DocumentName: "Schedule", EmailTemplateSystemName: "SchedMail", SendEmail: "True", Visible: "false" }), NAMES)),
    ).toBe("Generates document Schedule, with email template SchedMail, send email yes, visible no");
    expect(text(actionWords(action("Generate Document", { DocumentName: "Schedule", EmailTemplateSystemName: "", SendEmail: "", Visible: "", AuthLevel: "" }), NAMES))).toBe(
      "Generates document Schedule, sends no email, because SendEmail is an empty text and not “True”",
    );
    expect(text(actionWords(action("Generate Document", { DocumentName: "Schedule", Visible: "True" }), NAMES))).toBe(
      "Generates document Schedule, also sends an email, because SendEmail has no value, with the template of policy documents, visible yes",
    );
    expect(text(actionWords(action("Generate Document", { DocumentName: "Schedule", EmailTemplateSystemName: "SchedMail", SendEmail: null }), NAMES))).toBe(
      "Generates document Schedule, also sends an email, because SendEmail has no value, with template SchedMail",
    );
    expect(actionWords(action("Generate Document", { DocumentName: "Schedule", SendEmail: "maybe" }), NAMES)).toBeNull();
    // The engine takes only "True" as yes.
    expect(text(actionWords(action("Generate Document", { DocumentName: "Schedule", SendEmail: "true" }), NAMES))).toBe("Generates document Schedule, send email no (the rule has “true”)");
  });

  it("keeps the email in the short form of a Generate Document action that sends one", () => {
    const send = action("Generate Document", { DocumentName: "Schedule", SendEmail: "True" });
    const noValue = action("Generate Document", { DocumentName: "Schedule" });
    expect(text(ruleSummary(rule([condition("Get Answer", { QuestionName: "SynthFlatRoof" })], [noValue]), NAMES))).toBe("Generates document Schedule, sends email when the answer to “Flat roof?” is Yes");
    const noSend = action("Generate Document", { DocumentName: "Schedule", SendEmail: "False" });
    const flatRoof = condition("Get Answer", { QuestionName: "SynthFlatRoof" });
    expect(text(ruleSummary(rule([flatRoof], [send]), NAMES))).toBe("Generates document Schedule, sends email when the answer to “Flat roof?” is Yes");
    expect(text(ruleSummary(rule([flatRoof], [noSend]), NAMES))).toBe("Generates document Schedule when the answer to “Flat roof?” is Yes");
  });

  it("gives no words for an action type that query D does not list, a type with no name, or a missing parameter", () => {
    expect(actionWords(action("Set Rate", { QuestionName: "SynthLimit", Rate: "1" }), NAMES)).toBeNull();
    expect(actionWords(action("Send Email", { Template: "x" }), NAMES)).toBeNull();
    expect(actionWords(action(null, {}), NAMES)).toBeNull();
    expect(actionWords(action("Set Answer", { QuestionName: "SynthFlatRoof", AnswerValue: "" }), NAMES)).toBeNull();
    expect(actionWords(action("Include Endorsement", { EndorsementValue: "" }), NAMES)).toBeNull();
  });
});

describe("ruleSummary", () => {
  const refer = () => action("Refer", { Reason: "Synthetic reason", AuthLevel: "1" });
  const flatRoof = () => condition("Get Answer", { QuestionName: "SynthFlatRoof" });

  it("joins the actions and the conditions", () => {
    expect(text(ruleSummary(rule([flatRoof()], [refer()]), NAMES))).toBe("Refers when the answer to “Flat roof?” is Yes");
    const premises = condition("Get Multipage Child (by name)", { QuestionName: "SynthPremises", ColumnName: "SynthBuildingsSum" }, "Greater_Than", "250000");
    expect(
      text(ruleSummary(rule([premises, flatRoof()], [refer(), action("Include Endorsement", { EndorsementValue: "084A" })]), NAMES)),
    ).toBe("Refers and adds endorsement 084A when the answer to “Buildings sum insured” in “Premises” is over 250,000 and the answer to “Flat roof?” is Yes");
  });

  it("joins three actions with commas and and", () => {
    const actions = [refer(), action("Remove Endorsement", { EndorsementValue: "084M" }), action("Include Endorsement", { EndorsementValue: "084A" })];
    expect(text(ruleSummary(rule([flatRoof()], actions), NAMES))).toBe(
      "Refers, removes endorsement 084M and adds endorsement 084A when the answer to “Flat roof?” is Yes",
    );
  });

  it("words a rule with only Always Run, a rule with no condition, and a rule with no action", () => {
    expect(text(ruleSummary(rule([condition("Always Run", {})], [refer()]), NAMES))).toBe("Always refers");
    expect(text(ruleSummary(rule([condition("Always Run", {}), flatRoof()], [refer()]), NAMES))).toBe("Refers when the answer to “Flat roof?” is Yes");
    expect(text(ruleSummary(rule([], [refer()]), NAMES))).toBe("Refers, with no condition");
    expect(text(ruleSummary(rule([flatRoof()], []), NAMES))).toBe("Takes no action when the answer to “Flat roof?” is Yes");
  });

  it("is null when one condition or one action has no words", () => {
    expect(ruleSummary(rule([flatRoof(), condition("Formula", { FormulaOne: "[X_Fee] = 1" })], [refer()]), NAMES)).toBeNull();
    expect(ruleSummary(rule([flatRoof()], [refer(), action("Set Rate", {})]), NAMES)).toBeNull();
  });

  it("holds only the template text, the values of the rule, and the question text", () => {
    // The words take a rule and the question texts only. No case or answer reaches them.
    const words = ruleSummary(rule([flatRoof()], [refer()]), NAMES) ?? [];
    for (const part of words) {
      if (part.kind === "question") expect([...NAMES.values()]).toContain(part.text);
      if (part.kind === "value") expect(["Yes"]).toContain(part.text);
    }
  });
});

describe("the raw form", () => {
  it("shows a Get Answer condition as the type, each non-empty parameter value, the operator, and the test value", () => {
    expect(conditionRaw(condition("Get Answer", { QuestionName: "SynthFlatRoof", FormulaOne: "", ColumnName: null }, "Equal_To", "Yes"))).toBe(
      "Get Answer   SynthFlatRoof   Equal_To   Yes",
    );
  });

  it("shows the full formula text of a Formula condition", () => {
    const formula = "[Record.Type]='First Premium' OR [Record.Type]='Renewal'";
    expect(conditionRaw(condition("Formula", { FormulaOne: formula, QuestionName: "" }, "Equal_To", "true"))).toBe(
      `Formula   ${formula}   Equal_To   true`,
    );
  });

  it("shows an unknown operator as its text, a missing type by its id, and leaves out an empty test value", () => {
    expect(conditionRaw(condition(null, { QuestionName: "SynthFlatRoof" }, { text: "99" }, ""))).toBe("Type 900   SynthFlatRoof   99");
  });

  it("shows a Set Answer action as the type and each non-empty parameter value", () => {
    expect(actionRaw(action("Set Answer", { QuestionName: "SynthFlatRoof", AnswerValue: "No", Reason: "", Fee: null }))).toBe("Set Answer   SynthFlatRoof   No");
  });
});
