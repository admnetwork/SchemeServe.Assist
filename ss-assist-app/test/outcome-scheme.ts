import type { Rule, RuleOperator } from "../src/domain/rules/types";
import type { OutcomeSetup } from "../src/domain/synthetic/outcome";
import { col, page, propertyOwnersSet, q, rule, setOf, show, yesNo, OCCUPANCY_LOOKUP, RESIDENTIAL_LOOKUP, TRADE_LOOKUP } from "./property-owners-set";
import { makeScenario } from "./synthetic";

// A made-up scheme with rules, for the tests of the outcome of a scenario. All names, values, and ids are made up.

type Part = { type: string; values?: Record<string, string>; operator?: RuleOperator; test?: string };

let nextId = 1;
const parameters = (values: Record<string, string> = {}) => Object.entries(values).map(([name, value]) => ({ parameterValueId: nextId++, name, value }));

export function schemeRule(ruleId: number, conditions: Part[], actions: Part[], over: Partial<Rule> = {}): Rule {
  return {
    ruleId,
    schemeId: 101,
    insurerId: 0,
    enabled: true,
    priority: ruleId,
    caseRecordType: "All",
    caseRecordStatus: "Quotation",
    masterAccountId: 1,
    conditions: conditions.map(({ type, values, operator = "Equal_To", test = "" }) => ({
      conditionId: nextId++,
      conditionTypeId: 1,
      conditionTypeName: type,
      operator: { known: true, name: operator },
      testValue: test,
      parameters: parameters(values),
    })),
    actions: actions.map(({ type, values }) => ({ actionId: nextId++, actionTypeId: 1, actionTypeName: type, parameters: parameters(values) })),
    ...over,
  };
}

export const answerIs = (name: string, test: string, operator: RuleOperator = "Equal_To"): Part => ({ type: "Get Answer", values: { QuestionName: name }, operator, test });
export const formulaIs = (formula: string, test = "true"): Part => ({ type: "Formula", values: { FormulaOne: formula }, test });
export const REFER: Part = { type: "Refer", values: { Reason: "Made-up reason" } };
export const DECLINE: Part = { type: "Decline", values: { Reason: "Made-up reason" } };

// ClaimCount is in play only when ClaimsYN is Yes. BuildingSum is in play always.
export function smallSet() {
  return setOf([
    page(
      "Page1",
      [
        q("Start_Date", "InceptionDate", { defaultValue: "Today" }),
        q("ClaimsYN", "Radio", { required: true, options: yesNo() }),
        q("ClaimCount", "Number", { required: true }),
        q("BuildingSum", "Money", { required: true }),
        q("ListedYN", "Radio", { required: true, options: yesNo() }),
        q("Notes", "TextArea"),
        q("Stock", "TableControl", { columns: [col("Kind", "Radio", { required: true, options: yesNo() }), col("Value", "Number", { required: true })] }),
      ],
      [show("ClaimCount", rule("ClaimsYN", "EQUAL", "String", "Yes"))],
    ),
  ]);
}

export const LOOKUPS = new Map([
  [RESIDENTIAL_LOOKUP, ["Residential - House", "Residential - Flat", "Commercial - Shop", "Commercial - Office"]],
  [OCCUPANCY_LOOKUP, ["Owner", "Tenant"]],
  [TRADE_LOOKUP, ["Baker", "Florist"]],
]);

export function setup(rules: Rule[], over: Partial<OutcomeSetup> = {}): OutcomeSetup {
  return { set: smallSet(), rules, scenario: makeScenario(), lookups: LOOKUPS, status: "Quotation", insurerId: null, insurerName: null, ...over };
}

export { propertyOwnersSet };
