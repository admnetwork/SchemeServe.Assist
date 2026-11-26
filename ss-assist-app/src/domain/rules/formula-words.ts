// Plain words for a parsed formula, from fixed templates in code. The words come from the tree of
// formula/parse.ts, never from a case value. See words.ts for the word parts.
// Reading BARE_QUESTION_REFERENCE: a bare reference gives "the answer to" the question. A bare name that is not
// a question of the Published set gives no words, because nothing shows that it names a question.
import { parseFormula, type ArithmeticOperator, type CompareOperator, type FormulaNode, type RecordField, type Reference } from "../formula/parse";
import { RECORD_FIELDS } from "../rule-test/record-fields";
import type { Rule } from "./types";
import type { QuestionTexts, WordPart, Words } from "./words";

const text = (value: string): WordPart => ({ kind: "text", text: value });
const value = (value: string): WordPart => ({ kind: "value", text: value });
const name = (value: string): WordPart => ({ kind: "name", text: value });

function question(form: string, names: QuestionTexts): WordPart {
  const found = names.get(form);
  return found ? { kind: "question", text: found } : name(form);
}

// "a", "a and b", "a, b and c". The last separator is the word.
function list(items: readonly Words[], word: "and" | "or"): Words {
  return items.flatMap((item, index) => [...(index === 0 ? [] : [text(index === items.length - 1 ? ` ${word} ` : ", ")]), ...item]);
}

const MATRIX: Readonly<Record<"Cover" | "Result" | "Rate", string>> = { Cover: "the cover of ", Result: "the result of ", Rate: "the rate of " };

// The words of the first three Record fields of the subset. Each other field is "the record's <field in words>".
const RECORD_WORDS: Readonly<Partial<Record<RecordField, string>>> = {
  Type: "the record type",
  Status: "the record status",
  InceptionDate: "the record inception date",
};

function recordWords(field: RecordField): string {
  return RECORD_WORDS[field] ?? `the record's ${RECORD_FIELDS[field].words}`;
}

function referenceWords(reference: Reference, names: QuestionTexts): Words {
  switch (reference.kind) {
    case "answer":
      return [text(reference.date ? "the date answer to " : "the answer to "), question(reference.name, names)];
    case "bare":
      return [text("the answer to "), question(reference.name, names)];
    case "matrix":
      return [text(MATRIX[reference.value]), question(reference.name, names)];
    // No source says what the row cell holds, so the words name the cell only.
    case "row":
      return [text("the row cell "), name(reference.column), text(" in row index "), value(String(reference.row)), text(" of "), question(reference.name, names)];
    case "record":
      return [text(recordWords(reference.field))];
    case "now":
      return [text("now")];
    case "risk-group-insurer":
      return [text("the insurer name of risk group "), value(String(reference.riskGroup))];
    case "policy":
      return [text("the policy inception date")];
    case "agent":
      return [text("the agent value "), name(reference.field)];
  }
}

// A node that gives a date: the date words then say "after" and "before".
function isDate(node: FormulaNode): boolean {
  if (node.kind === "date") return true;
  if (node.kind !== "reference") return false;
  const reference = node.reference;
  return (
    reference.kind === "now" ||
    reference.kind === "policy" ||
    (reference.kind === "answer" && reference.date) ||
    (reference.kind === "record" && RECORD_FIELDS[reference.field].kind === "date")
  );
}

// A node that gives true or false.
export function isTest(node: FormulaNode): boolean {
  return node.kind === "compare" || node.kind === "logic" || node.kind === "has-endorsement";
}

// A node that is one value with no operator.
export function isSingle(node: FormulaNode): boolean {
  return node.kind === "reference" || node.kind === "number" || node.kind === "text" || node.kind === "date";
}

function comparePhrase(op: CompareOperator, right: Words, date: boolean): Words {
  switch (op) {
    case "=":
      return [text(" is "), ...right];
    case "<>":
      return [text(" is not "), ...right];
    case ">":
      return [text(date ? " is after " : " is over "), ...right];
    case "<":
      return [text(date ? " is before " : " is under "), ...right];
    case ">=":
      return date ? [text(" is on or after "), ...right] : [text(" is "), ...right, text(" or over")];
    case "<=":
      return date ? [text(" is on or before "), ...right] : [text(" is "), ...right, text(" or under")];
  }
}

const ARITHMETIC: Readonly<Record<ArithmeticOperator, { word: string; level: number }>> = {
  "+": { word: " plus ", level: 1 },
  "-": { word: " minus ", level: 1 },
  "*": { word: " times ", level: 2 },
  "/": { word: " divided by ", level: 2 },
};

const inParentheses = (words: Words): Words => [text("("), ...words, text(")")];

const isIf = (node: FormulaNode) => node.kind === "call" && node.name === "IF";

// A test or an IF inside a comparison, arithmetic, or a function gets parentheses.
function operand(node: FormulaNode, names: QuestionTexts): Words {
  const words = nodeWords(node, names);
  return isTest(node) || isIf(node) ? inParentheses(words) : words;
}

// An arithmetic operand gets parentheses when the order of the words would change its meaning.
function arithmeticOperand(node: FormulaNode, parent: ArithmeticOperator, side: "left" | "right", names: QuestionTexts): Words {
  if (node.kind !== "arithmetic") return operand(node, names);
  const child = ARITHMETIC[node.op].level;
  const level = ARITHMETIC[parent].level;
  const needed = child < level || (side === "right" && child === level && (parent === "-" || parent === "/"));
  const words = nodeWords(node, names);
  return needed ? inParentheses(words) : words;
}

// The operands of a chain of one logic operator, from left to right.
function chain(node: FormulaNode, op: "AND" | "OR"): FormulaNode[] {
  return node.kind === "logic" && node.op === op ? [...chain(node.left, op), ...chain(node.right, op)] : [node];
}

const isLiteral = (node: FormulaNode) => node.kind === "text" || node.kind === "number" || node.kind === "date";

// An OR chain of "=" on one reference, with a value on the right: "<subject> is A, B or C".
function oneSubjectWords(items: readonly FormulaNode[], names: QuestionTexts): Words | null {
  const first = items[0];
  if (first.kind !== "compare" || first.left.kind !== "reference") return null;
  const subject = JSON.stringify(first.left);
  const values: Words[] = [];
  for (const item of items) {
    if (item.kind !== "compare" || item.op !== "=" || JSON.stringify(item.left) !== subject || !isLiteral(item.right)) return null;
    values.push(nodeWords(item.right, names));
  }
  return [...nodeWords(first.left, names), text(" is "), ...list(values, "or")];
}

function nodeWords(node: FormulaNode, names: QuestionTexts): Words {
  switch (node.kind) {
    case "number":
      return [value(node.text)];
    case "text":
      return node.value === "" ? [text("empty")] : [value(node.value)];
    case "date":
      return [value(node.text)];
    case "reference":
      return referenceWords(node.reference, names);
    case "has-endorsement":
      return [text("the case has endorsement "), value(node.identifier)];
    case "compare": {
      const date = isDate(node.left) || isDate(node.right);
      return [...operand(node.left, names), ...comparePhrase(node.op, operand(node.right, names), date)];
    }
    case "arithmetic":
      return [
        ...arithmeticOperand(node.left, node.op, "left", names),
        text(ARITHMETIC[node.op].word),
        ...arithmeticOperand(node.right, node.op, "right", names),
      ];
    case "logic": {
      const items = chain(node, node.op);
      const same = node.op === "OR" ? oneSubjectWords(items, names) : null;
      if (same) return same;
      const word = node.op === "AND" ? " and " : " or ";
      // An item of the other logic operator, and an IF, get parentheses.
      return items.flatMap((item, index) => [
        ...(index === 0 ? [] : [text(word)]),
        ...(item.kind === "logic" || isIf(item) ? inParentheses(nodeWords(item, names)) : nodeWords(item, names)),
      ]);
    }
    case "call": {
      // An IF argument may be a test with no parentheses. A nested IF gets parentheses.
      const args = node.args.map((arg) => (node.name === "IF" && !isIf(arg) ? nodeWords(arg, names) : operand(arg, names)));
      switch (node.name) {
        case "IF":
          return [text("if "), ...args[0], text(", then "), ...args[1], text(", else "), ...args[2]];
        case "MIN":
          return [text("the lowest of "), ...list(args, "and")];
        case "MAX":
          return [text("the highest of "), ...list(args, "and")];
        case "FLOOR":
          return [...args[0], text(" rounded down")];
        default:
          return unreachable(node.name);
      }
    }
  }
}

function unreachable(value: never): never {
  throw new Error(`No words for ${String(value)}`);
}

// Each node of the tree, the tree first.
function nodes(node: FormulaNode): FormulaNode[] {
  switch (node.kind) {
    case "compare":
    case "arithmetic":
    case "logic":
      return [node, ...nodes(node.left), ...nodes(node.right)];
    case "call":
      return [node, ...node.args.flatMap(nodes)];
    default:
      return [node];
  }
}

// The words of a formula tree, in lower case, so that a summary can join them.
// Null when a bare reference names no question of the Published set.
export function formulaWords(tree: FormulaNode, names: QuestionTexts): Words | null {
  const unknownBare = nodes(tree).some((node) => node.kind === "reference" && node.reference.kind === "bare" && !names.has(node.reference.name));
  return unknownBare ? null : nodeWords(tree, names);
}

export type FormulaCount = { read: number; total: number };

// "Formula wording: N of M formulas read". M counts the Formula conditions of every rule, on and off.
// N counts the conditions whose FormulaOne parses. This count is the measure of the formula subset.
export function formulaCount(rules: readonly Rule[]): FormulaCount {
  let read = 0;
  let total = 0;
  for (const rule of rules) {
    for (const condition of rule.conditions) {
      if (condition.conditionTypeName !== "Formula") continue;
      total += 1;
      const formula = condition.parameters.find((p) => p.name === "FormulaOne" && p.value !== null && p.value.trim() !== "");
      if (formula?.value && parseFormula(formula.value).ok) read += 1;
    }
  }
  return { read, total };
}
