import { RULE_OPERATORS } from "./types";
import type { ConditionOperator, Rule, RuleAction, RuleCondition, RuleOperator, RuleParameter } from "./types";

// A place where the JSON does not match Core's rule list item.
// The path starts at "$", for example "$[3].conditions[0].operator".
// The message names the expected shape. It never holds a value from the input.
export type RuleIssue = {
  path: string;
  message: string;
};

// One rule that the parser left out, or the whole response when it is not a list.
// index is the position of the rule in the list, or null for the whole response.
// ruleId is null when the rule id cannot be read. "Not read" counts each problem.
export type RuleProblem = {
  index: number | null;
  ruleId: number | null;
  issues: RuleIssue[];
};

export type ParsedRules = {
  rules: Rule[];
  problems: RuleProblem[];
};

// A reader returns INVALID and adds issues when the value has the wrong shape.
const INVALID = Symbol("invalid");
type Invalid = typeof INVALID;
type Reader<T> = (value: unknown, path: string, issues: RuleIssue[]) => T | Invalid;

// A field that is absent from the JSON. A reader for a list that Core leaves out when null gets it.
const ABSENT = Symbol("absent");

// One reader for each key of T, so the compiler finds a field that the parser does not read.
type Shape<T> = { [K in keyof T]-?: Reader<T[K]> };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function check<T>(test: (value: unknown) => value is T, message: string): Reader<T> {
  return (value, path, issues) => {
    if (test(value)) return value;
    issues.push({ path, message: value === ABSENT ? "missing" : message });
    return INVALID;
  };
}

const integer = check((v): v is number => Number.isInteger(v), "expected a whole number");
const boolean = check((v): v is boolean => typeof v === "boolean", "expected true or false");
const text = check((v): v is string | null => typeof v === "string" || v === null, "expected a string or null");

function list<T>(item: Reader<T>): Reader<T[]> {
  return (value, path, issues) => {
    if (!Array.isArray(value)) {
      issues.push({ path, message: value === ABSENT ? "missing" : "expected a list" });
      return INVALID;
    }
    const out: T[] = [];
    let valid = true;
    value.forEach((entry: unknown, index) => {
      const read = item(entry, `${path}[${index}]`, issues);
      if (read === INVALID) valid = false;
      else out.push(read);
    });
    return valid ? out : INVALID;
  };
}

// Core leaves out conditions and actions when they are null (RA/Models/Rule.cs:71-72). Absent is an empty list.
function listOrAbsent<T>(item: Reader<T>): Reader<T[]> {
  const read = list(item);
  return (value, path, issues) => (value === ABSENT ? [] : read(value, path, issues));
}

// Reads the known fields of an object. It ignores an unknown field and leaves it out of the result.
function object<T>(shape: Shape<T>): Reader<T> {
  const fields: [string, Reader<unknown>][] = Object.entries(shape);
  return (value, path, issues) => {
    if (!isRecord(value)) {
      issues.push({ path, message: value === ABSENT ? "missing" : "expected an object" });
      return INVALID;
    }
    const out: Record<string, unknown> = {};
    let valid = true;
    for (const [key, field] of fields) {
      const present = Object.prototype.hasOwnProperty.call(value, key);
      const read = field(present ? value[key] : ABSENT, `${path}.${key}`, issues);
      if (read === INVALID) valid = false;
      else out[key] = read;
    }
    // The shape has one reader for each key of T, and each reader returned its type.
    return valid ? (out as T) : INVALID;
  };
}

const knownOperators: ReadonlySet<string> = new Set(RULE_OPERATORS);

function isRuleOperator(value: string): value is RuleOperator {
  return knownOperators.has(value);
}

// An operator that is not one of the 13 stays as text, marked unknown. It is not a problem.
const operator: Reader<ConditionOperator> = (value, path, issues) => {
  if (typeof value !== "string") {
    issues.push({ path, message: value === ABSENT ? "missing" : "expected a string" });
    return INVALID;
  }
  return isRuleOperator(value) ? { known: true, name: value } : { known: false, text: value };
};

const parameter = object<RuleParameter>({ parameterValueId: integer, name: text, value: text });

const condition = object<RuleCondition>({
  conditionId: integer,
  conditionTypeId: integer,
  conditionTypeName: text,
  operator,
  testValue: text,
  parameters: list(parameter),
});

const action = object<RuleAction>({
  actionId: integer,
  actionTypeId: integer,
  actionTypeName: text,
  parameters: list(parameter),
});

const rule = object<Rule>({
  ruleId: integer,
  schemeId: integer,
  insurerId: integer,
  enabled: boolean,
  priority: integer,
  caseRecordType: text,
  caseRecordStatus: text,
  masterAccountId: integer,
  conditions: listOrAbsent(condition),
  actions: listOrAbsent(action),
});

function readableRuleId(value: unknown): number | null {
  if (!isRecord(value)) return null;
  const id = value.ruleId;
  return Number.isInteger(id) ? (id as number) : null;
}

// Checks the JSON from GET /rules?Schemes={id} against Core's rule list item. It never throws.
// A rule with a field of the wrong type stays out of the rules and gives one problem that names it.
// No rule is left out without a problem.
export function parseRules(json: unknown): ParsedRules {
  if (!Array.isArray(json)) {
    return { rules: [], problems: [{ index: null, ruleId: null, issues: [{ path: "$", message: "expected a list" }] }] };
  }
  const rules: Rule[] = [];
  const problems: RuleProblem[] = [];
  json.forEach((entry: unknown, index) => {
    const issues: RuleIssue[] = [];
    const read = rule(entry, `$[${index}]`, issues);
    if (read === INVALID) problems.push({ index, ruleId: readableRuleId(entry), issues });
    else rules.push(read);
  });
  return { rules, problems };
}
