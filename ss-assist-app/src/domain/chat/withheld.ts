import { DEV_TYPE_TABLE } from "../bundle/type-table";
import { ACTION_NAMES, CONDITION_NAMES, itemNameHead, type RatingItemBody } from "../change/rating-names";
import type { Rule, RuleAction, RuleCondition, RuleParameter } from "../rules/types";

// Some rule actions and rating items call another service, and their parameters can hold a user name, a password, or a key.
// No secret goes to the model (spec, "The injection boundary"). So the tools hold back the parameters of these items.
//
// Code holds back an item for each of these reasons:
// 1. Its type calls another service. In the ratings: RatingsApi/BLL/RatingsService.cs:521 (PostcodePerilsInsurerLookup:
//    DataQuestionName|Username|Password), :525 (GetApiResponse:...|url|username|password|...), and ApiRequest, whose value
//    is a request in JSON. In the rules: "Send Http Post" (61) and "API Request" (71), also by the id.
// 2. Its type has a name that looks like a call of a service, or like a secret.
// 3. Assist does not know its type. A type with no name is one of these, and a type name in digits, which Enum.TryParse
//    of the rating engine accepts.
// 4. It names a question whose name looks like a secret, such as ApiPassword.
// The rating engine reads a name with no regard to case (bundle/rating-lookups.ts), so each comparison does that too.

export type ItemKind = "condition" | "action" | "rating condition" | "rating action";

const lowerCase = (names: Iterable<string>): ReadonlySet<string> => new Set([...names].map((name) => name.toLowerCase()));
const ruleTypes = (kind: string): string[] => DEV_TYPE_TABLE.filter((type) => type.kind === kind).map(({ name }) => name);

// The types that Assist knows. The names of the rule types are those of dev, and the names with Group are the names of the
// Tag types in docs/schemeserve-rules. GetCover is an old name of Cover (bundle/rating-strip.ts).
const KNOWN: Readonly<Record<ItemKind, ReadonlySet<string>>> = {
  condition: lowerCase([...ruleTypes("condition-type"), "Has Group"]),
  action: lowerCase([...ruleTypes("action-type"), "Add Client Group", "Add Policy Group", "Add Agent Group"]),
  "rating condition": lowerCase([...CONDITION_NAMES, "GetCover"]),
  "rating action": lowerCase(ACTION_NAMES),
};

const CALLS_BY_NAME = lowerCase(["GetApiResponse", "ApiRequest", "PostcodePerilsInsurerLookup", "API Request", "Send Http Post"]);
const CALLS_BY_ACTION_ID: ReadonlySet<number> = new Set([61, 71]);
// "api" is not a word of its own in "Capital" and "Rapid".
const CALLS_A_SERVICE = /(?<!c)api(?!d\b)|http|web ?service|insurer ?lookup/i;
// A question about a secretary holds no secret.
const SECRET_NAME = /password|passwd|passphrase|passcode|pwd|secret(?!ar)|token|credential|user[ _-]?name|authori[sz]ation|(?:api|access|private)[ _-]?key/i;

export const WITHHELD_NOTE =
  "withheld is true where code held back the parameters, the test value, or the value. They can hold a password or a key, or Assist does not know the type. Say so if the person asks about them.";

// True for a type whose parameters or value can hold a credential. typeId is the id of a rule type.
export function withheldType(kind: ItemKind, name: string | null, typeId?: number): boolean {
  if (kind === "action" && typeId !== undefined && CALLS_BY_ACTION_ID.has(typeId)) return true;
  if (name === null) return true;
  const key = name.trim().toLowerCase();
  return CALLS_BY_NAME.has(key) || CALLS_A_SERVICE.test(key) || SECRET_NAME.test(key) || !KNOWN[kind].has(key);
}

const isFilled = (value: string | null): boolean => value !== null && value.trim() !== "";
const hasSecretName = ({ name }: RuleParameter): boolean => name !== null && SECRET_NAME.test(name);
// QuestionName, QuestionName1, and QuestionName2.
const namesSecretQuestion = ({ name, value }: RuleParameter): boolean => /^QuestionName/i.test(name ?? "") && value !== null && SECRET_NAME.test(value);

export type SafeRule = Readonly<{ rule: Rule; withheld: ReadonlySet<RuleCondition | RuleAction> }>;

// The rule with no parameter and no test value that can hold a credential. withheld has each condition and action of it that
// lost one. An item with nothing in it loses nothing.
export function safeRule(rule: Rule): SafeRule {
  const withheld = new Set<RuleCondition | RuleAction>();
  const keep = <Item extends RuleCondition | RuleAction>(item: Item, holdsAll: boolean): Item => {
    const all = holdsAll || item.parameters.some(namesSecretQuestion);
    const parameters = all ? [] : item.parameters.filter((parameter) => !hasSecretName(parameter));
    const losesTest = all && "testValue" in item && isFilled(item.testValue);
    if (!losesTest && !item.parameters.some((parameter) => !parameters.includes(parameter) && isFilled(parameter.value))) return item;
    const safe = { ...item, parameters, ...(losesTest ? { testValue: null } : {}) };
    withheld.add(safe);
    return safe;
  };
  const conditions = rule.conditions.map((item) => keep(item, withheldType("condition", item.conditionTypeName)));
  const actions = rule.actions.map((item) => keep(item, withheldType("action", item.actionTypeName, item.actionTypeId)));
  return { rule: { ...rule, conditions, actions }, withheld };
}

// A rating item for the model. The name can hold a parameter after its first ":", so a name that is held back stops there.
export function safeRatingItem(kind: "rating condition" | "rating action", { name, parameter, value, rangeMin, rangeMax }: RatingItemBody) {
  const head = itemNameHead(name);
  if (withheldType(kind, head) || SECRET_NAME.test(name) || SECRET_NAME.test(parameter ?? "")) return { name: head, withheld: true };
  return { name, parameter: parameter ?? undefined, value: value ?? undefined, rangeMin, rangeMax };
}
