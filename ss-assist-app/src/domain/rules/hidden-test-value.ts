import type { RuleCondition, RuleParameter } from "./types";

// The parameters of a condition that change what it means. A TestValueHidden with the same text as the test value says
// nothing new, so it is left out. With another text, no source says which of the two the platform uses, so it stays, and
// each reader then refuses the condition. Reading GET_ANSWER in readings.ts holds the evidence.
export function meaningParameters({ parameters, testValue }: Pick<RuleCondition, "parameters" | "testValue">): RuleParameter[] {
  return parameters.filter(({ name, value }) => name !== "TestValueHidden" || value !== testValue);
}
