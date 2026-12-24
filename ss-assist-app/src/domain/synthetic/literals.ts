import { parseFormula, type FormulaNode } from "../formula/parse";
import type { RuleCondition } from "../rules/types";

// The parts of a condition that the search for an outcome reads.

export const walk = (node: FormulaNode, visit: (node: FormulaNode) => void): void => {
  visit(node);
  if (node.kind === "compare" || node.kind === "arithmetic" || node.kind === "logic") [node.left, node.right].forEach((part) => walk(part, visit));
  else if (node.kind === "call") node.args.forEach((part) => walk(part, visit));
};

export const formulaOf = (condition: RuleCondition): FormulaNode | null => {
  const source = condition.conditionTypeName === "Formula" ? condition.parameters.find(({ name }) => name === "FormulaOne")?.value : null;
  const parsed = source ? parseFormula(source) : null;
  return parsed?.ok ? parsed.tree : null;
};

// The texts of a condition that an answer can have or be near to.
export function literalsOf(condition: RuleCondition): string[] {
  const found = [condition.testValue ?? ""];
  if (condition.operator.known && condition.operator.name === "Regular_Expression") found.push(...found[0]!.split("|").map((part) => part.replace(/^[\^(]+|[$)]+$/g, "")));
  const tree = formulaOf(condition);
  if (tree) walk(tree, (node) => void (node.kind === "number" ? found.push(String(node.value)) : node.kind === "text" ? found.push(node.value) : node.kind === "date" ? found.push(node.text) : undefined));
  return [...new Set(found.map((item) => item.trim()).filter((item) => item !== ""))];
}

// True when the condition reads one name only. It counts each name of a formula, also one that the question set does not have.
export function readsOneName(condition: RuleCondition): boolean {
  const tree = formulaOf(condition);
  if (tree === null) return condition.conditionTypeName !== "Formula";
  const names = new Set<string>();
  walk(tree, (node) => void (node.kind === "reference" && names.add(JSON.stringify(node.reference))));
  return names.size === 1;
}
