import { describe, expect, it } from "vitest";
import { formulaCount } from "./formula-words";
import type { Rule, RuleCondition, RuleOperator } from "./types";
import { conditionWords, ruleSummary, wordsText, type QuestionTexts, type Words } from "./words";

// Synthetic question texts and formulas with the forms of the subset. No value comes from inputs/.
const NAMES: QuestionTexts = new Map([
  ["SynthTrade", "Trade"],
  ["SynthFlatRoof", "Flat roof?"],
  ["SynthBuildingSI", "Buildings sum insured"],
  ["SynthPremises", "Premises"],
  ["SynthPremises_SynthSum", "Sum insured"],
  ["SynthStart", "Start date"],
]);

let nextId = 1;

function formula(text: string | null, operator: RuleOperator = "Equal_To", testValue: string | null = "True", extra: Record<string, string> = {}): RuleCondition {
  return {
    conditionId: nextId++,
    conditionTypeId: 952,
    conditionTypeName: "Formula",
    operator: { known: true, name: operator },
    testValue,
    parameters: [
      { parameterValueId: nextId++, name: "FormulaOne", value: text },
      { parameterValueId: nextId++, name: "QuestionName", value: "" },
      ...Object.entries(extra).map(([name, value]) => ({ parameterValueId: nextId++, name, value })),
    ],
  };
}

function words(text: string, operator: RuleOperator = "Equal_To", testValue = "True"): string | null {
  const result = conditionWords(formula(text, operator, testValue), NAMES);
  return result === null ? null : wordsText(result);
}

function parts(result: Words | null) {
  return result?.map((part) => `${part.kind}:${part.text}`);
}

describe("conditionWords for a Formula condition", () => {
  it("gives the formula words when the formula must be true", () => {
    expect(words("[Record.Type]='Renewal'")).toBe("The record's type is Renewal");
    expect(words("[Record.Type]='Renewal'", "Equal_To", "true")).toBe("The record's type is Renewal");
  });

  it("joins an OR chain on one subject with = into one list", () => {
    expect(words("[Record.Type]='Renewal' OR [Record.Type]=\"Adjustment\" OR [Record.Type]='Cancellation'")).toBe(
      "The record's type is Renewal, Adjustment or Cancellation",
    );
  });

  it("joins other AND and OR chains, with parentheses for a mixed chain", () => {
    expect(words("[SynthTrade_Value]='Bakery' AND [SynthFlatRoof]='Yes'")).toBe("The answer to “Trade” is Bakery and the answer to “Flat roof?” is Yes");
    expect(words("([Record.Type]='Renewal' OR [Record.Status]='Quotation') AND [SynthFlatRoof]='Yes'")).toBe(
      "(the record's type is Renewal or the record's status is Quotation) and the answer to “Flat roof?” is Yes",
    );
  });

  it("gives words for each reference", () => {
    expect(words("[SynthStart_DateValue]>#2026-01-01#")).toBe("The date answer to “Start date” is after 2026-01-01");
    expect(words("[SynthBuildingSI_Cover]>500000")).toBe("The cover of “Buildings sum insured” is over 500,000");
    expect(words("[SynthNet_Result]>=100")).toBe("The result of SynthNet is 100 or over");
    expect(words("[SynthDiscount_Rate]<10")).toBe("The rate of SynthDiscount is under 10");
    expect(words("[SynthPremises_Row#0_SynthSum]<=100")).toBe("The row cell SynthSum in row index 0 of “Premises” is 100 or under");
    expect(words("[Record.InceptionDate]<[Now]")).toBe("The record's inception date is before now");
    expect(words("[Record.Status]='Quotation'")).toBe("The record's status is Quotation");
    expect(words("[Record.TotalPremium]>1000")).toBe("The record's total premium is over 1000");
    expect(words("[Record.ExpiryDate]<[Now]")).toBe("The record's expiry date is before now");
    expect(words("[Record.CreatedByIp]='192.0.2.1'")).toBe("The IP address that created the record is 192.0.2.1");
    expect(words("[RiskGroup_9001.Insurer.Name]='Synthetic Mutual'")).toBe("The insurer name of risk group 9001 is Synthetic Mutual");
    expect(words("[SynthFlatRoof]<>'No'")).toBe("The answer to “Flat roof?” is not No");
    expect(words("[Policy.InceptionDate]<=#2026-06-30#")).toBe("The policy inception date is on or before 2026-06-30");
    expect(words("[Agent.AccountRef]='SYNAGENT'")).toBe("The agent value AccountRef is SYNAGENT");
    expect(words('[Record].HasEndorsement("SYN01A") OR [Record].HasEndorsement("SYN02A")')).toBe(
      "The case has endorsement SYN01A or the case has endorsement SYN02A",
    );
  });

  it("marks a form name with no question text as a name part, and a question text as a question part", () => {
    const result = conditionWords(formula("[SynthNet_Result]=[SynthTrade_Value]"), NAMES);
    expect(parts(result)).toEqual(["text:The result of ", "name:SynthNet", "text: is ", "text:the answer to ", "question:Trade"]);
  });

  it("words the count of the rows of a table", () => {
    expect(words("[SynthPremises_RowCount]>5")).toBe("The number of rows of “Premises” is over 5");
  });

  it("gives null for a bare reference whose name is not a question of the Published set", () => {
    expect(words("[SynthUnknown]='Yes'")).toBeNull();
    expect(words("[SynthFlatRoof]='Yes' OR [SynthUnknown]='Yes'")).toBeNull();
    expect(words("[SynthFlatRoof]='Yes'")).toBe("The answer to “Flat roof?” is Yes");
  });

  it("puts parentheses around an IF in an AND or OR chain, and around an IF in an IF argument", () => {
    expect(words("[Record.Type]='A' OR IF([SynthFlatRoof]='Yes',[Record.Type]='B',[Record.Type]='C')")).toBe(
      "The record's type is A or (if the answer to “Flat roof?” is Yes, then the record's type is B, else the record's type is C)",
    );
    expect(words("IF([SynthFlatRoof]='Yes',IF([Record.Type]='A',1,2),3)", "Equal_To", "1")).toBe(
      "The result of (if the answer to “Flat roof?” is Yes, then (if the record's type is A, then 1, else 2), else 3) is 1",
    );
  });

  it("says empty for empty text", () => {
    expect(words("[SynthTrade_Value]=''")).toBe("The answer to “Trade” is empty");
  });

  it("gives words for arithmetic, with parentheses where the order needs them", () => {
    expect(words("[SynthA_Result]+[SynthB_Result]>25000")).toBe("The result of SynthA plus the result of SynthB is over 25,000");
    expect(words("([SynthA_Result]+[SynthB_Result])*2>100")).toBe("(the result of SynthA plus the result of SynthB) times 2 is over 100");
    expect(words("[SynthA_Result]-([SynthB_Result]-1)/4<0")).toBe("The result of SynthA minus (the result of SynthB minus 1) divided by 4 is under 0");
  });

  it("gives words for the functions", () => {
    expect(words("IF([SynthFlatRoof]='Yes',1,0)", "Equal_To", "1")).toBe("The result of (if the answer to “Flat roof?” is Yes, then 1, else 0) is 1");
    expect(words("IF([SynthA_Rate]>10,'True','False')")).toBe("The result of (if the rate of SynthA is over 10, then True, else False) is True");
    expect(words("MIN([SynthA_Result],[SynthB_Result])>5")).toBe("The lowest of the result of SynthA and the result of SynthB is over 5");
    expect(words("MAX(1,2,[SynthA_Result])>5")).toBe("The highest of 1, 2 and the result of SynthA is over 5");
    expect(words("FLOOR([SynthA_Rate])=3")).toBe("The rate of SynthA rounded down is 3");
  });

  it("states the test value when the formula is not a true or false test, or the test value is not true", () => {
    expect(words("[SynthTrade_Value]", "Equal_To", "Bakery")).toBe("The answer to “Trade” is Bakery");
    expect(words("[SynthTrade_Value]", "Equal_To", "True")).toBe("The answer to “Trade” is True");
    expect(words("[Record.Type]='Renewal'", "Equal_To", "False")).toBe("The result of (the record's type is Renewal) is False");
    expect(words("[Record.Type]='Renewal'", "Equal_To", "")).toBe("The result of (the record's type is Renewal) is empty");
  });

  it("says it is not true for Not_Equal_To true", () => {
    expect(words("[Record.Type]='Renewal'", "Not_Equal_To", "true")).toBe("It is not true that the record's type is Renewal");
  });

  it("gives null for a refused formula, an empty formula, an unknown operator, and an unknown parameter", () => {
    expect(words("([SynthEnd_DateValue]-[Now]).Days>30")).toBeNull();
    expect(words("constructor(1)")).toBeNull();
    expect(words("toString(1)=1")).toBeNull();
    expect(conditionWords(formula(""), NAMES)).toBeNull();
    expect(conditionWords(formula(null), NAMES)).toBeNull();
    expect(conditionWords({ ...formula("[Record.Type]='Renewal'"), operator: { known: false, text: "99" } }, NAMES)).toBeNull();
    expect(conditionWords(formula("[Record.Type]='Renewal'", "Equal_To", "True", { ColumnName: "SynthColumn" }), NAMES)).toBeNull();
  });

  it("puts the formula words in the rule summary", () => {
    const rule: Rule = {
      ruleId: 1,
      schemeId: 2,
      insurerId: 0,
      enabled: true,
      priority: 10,
      caseRecordType: "All",
      caseRecordStatus: "Quotation",
      masterAccountId: 3,
      conditions: [formula("[Record.Type]='Renewal'")],
      actions: [{ actionId: 9, actionTypeId: 911, actionTypeName: "Refer", parameters: [] }],
    };
    expect(wordsText(ruleSummary(rule, NAMES) ?? [])).toBe("Refers when the record's type is Renewal");
  });
});

describe("formulaCount", () => {
  function rule(conditions: RuleCondition[], enabled = true): Rule {
    return {
      ruleId: nextId++,
      schemeId: 2,
      insurerId: 0,
      enabled,
      priority: 10,
      caseRecordType: "All",
      caseRecordStatus: "Quotation",
      masterAccountId: 3,
      conditions,
      actions: [],
    };
  }

  it("counts the Formula conditions of every rule, and the formulas that parse", () => {
    const getAnswer: RuleCondition = { ...formula("[Record.Type]='A'"), conditionTypeName: "Get Answer" };
    const rules = [
      rule([formula("[Record.Type]='A'"), getAnswer]),
      rule([formula("([SynthEnd_DateValue]-[Now]).Days>30")]),
      rule([formula("")], false),
      rule([formula('[Record].HasEndorsement("SYN01A")')], false),
    ];
    expect(formulaCount(rules)).toEqual({ read: 2, total: 4 });
  });

  it("counts zero of zero for rules with no formula", () => {
    expect(formulaCount([rule([])])).toEqual({ read: 0, total: 0 });
  });
});
