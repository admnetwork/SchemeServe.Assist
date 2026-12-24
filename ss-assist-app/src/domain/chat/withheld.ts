import type { Rule, RuleAction, RuleCondition, RuleParameter } from "../rules/types";

// Some rule actions and rating items call another service, and their parameters can hold a user name, a password, or a key.
// No secret goes to the model (spec, "The injection boundary"). So the tools hold back the parameters of these items.
//
// RatingsApi/BLL/RatingsService.cs:521 (PostcodePerilsInsurerLookup:DataQuestionName|Username|Password), :525
// (GetApiResponse:...|url|username|password|...), and ApiRequest, whose value is a request in JSON.
// The rule actions are "API Request" (71) and "Send Http Post" (61), docs/core-contract-questions.md, query B.
// The match on a part of the name also covers an old name, such as one that Core no longer accepts.
// It keeps the case of "Api", so that a name such as "Set Capital" is not in it.
const CALLS_A_SERVICE = /Api|API|\bapi|[Hh]ttp|HTTP|[Ww]eb ?[Ss]ervice|InsurerLookup/;
const SECRET_NAME = /password|passwd|secret|token|credential|user ?name|authori[sz]ation|(?:api|access|private) ?key/i;

export const WITHHELD_NOTE =
  "withheld is true where code held back the parameters or the value, because they can hold a password or a key. Say so if the person asks about them.";

// True for a rule type or a rating item whose parameters or value can hold a credential.
export function callsService(name: string | null): boolean {
  return name !== null && CALLS_A_SERVICE.test(name);
}

const hasSecretName = ({ name }: RuleParameter): boolean => name !== null && SECRET_NAME.test(name);

export type SafeRule = Readonly<{ rule: Rule; withheld: ReadonlySet<RuleCondition | RuleAction> }>;

// The rule with no parameter that can hold a credential. withheld has each condition and action of it that lost one.
export function safeRule(rule: Rule): SafeRule {
  const withheld = new Set<RuleCondition | RuleAction>();
  const keep = <Item extends RuleCondition | RuleAction>(item: Item, type: string | null): Item => {
    const parameters = callsService(type) ? [] : item.parameters.filter((parameter) => !hasSecretName(parameter));
    if (parameters.length === item.parameters.length) return item;
    const safe = { ...item, parameters };
    withheld.add(safe);
    return safe;
  };
  const conditions = rule.conditions.map((item) => keep(item, item.conditionTypeName));
  const actions = rule.actions.map((item) => keep(item, item.actionTypeName));
  return { rule: { ...rule, conditions, actions }, withheld };
}
