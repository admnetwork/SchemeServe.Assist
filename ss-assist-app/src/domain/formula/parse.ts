// parseFormula(text): an expression tree for a formula in the subset, or a refusal with the position.
// See "The formula subset" in docs/specs/done/slice-3-rules-view.md. The parser reads a whole formula or
// refuses it. A refusal holds no tree, so no part of a refused formula is read or evaluated.
// The parser has no knowledge of rules.
//
// Priority, from low to high: OR, AND, a comparison, + and -, * and /. A formula holds at most one
// comparison at each level, so "1=1=1" is refused. The subset has no minus sign before a value.
import { isRecordField, type RecordField } from "../rule-test/record-fields";
import { lex, type LexRefusalForm, type Operator, type Token } from "./lexer";

export type { RecordField } from "../rule-test/record-fields";

export type CompareOperator = "=" | "<>" | "<" | ">" | "<=" | ">=";
export type ArithmeticOperator = "+" | "-" | "*" | "/";
export type FunctionName = "IF" | "MIN" | "MAX" | "FLOOR";

// The references of the subset table.
export type Reference =
  // [Name_Value] and [Name_DateValue]: the answer from /answers.
  | { kind: "answer"; name: string; date: boolean }
  // [Name_Cover], [Name_Result], [Name_Rate]: the value from /matrix.
  | { kind: "matrix"; name: string; value: "Cover" | "Result" | "Rate" }
  // [Name_Row#N_Column]: the row cell.
  | { kind: "row"; name: string; row: number; column: string }
  // [Name] with no suffix of the subset. The corpus says a bare name usually fails or reads the wrong value.
  | { kind: "bare"; name: string }
  // [Name_RowCount]: the count of the rows of a table or a multi-page that are not deleted. Reading ROW_COUNT_REFERENCE.
  | { kind: "row-count"; name: string }
  // [Record.<Field>], where <Field> is a field of the case record (rule-test/record-fields.ts).
  // Status comes from the test inputs. Each other field comes from the case record.
  | { kind: "record"; field: RecordField }
  | { kind: "now" }
  // [RiskGroup_N.Insurer.Name]: the name of the test insurer when risk group N is on the case.
  | { kind: "risk-group-insurer"; riskGroup: number }
  // [Policy.InceptionDate] only.
  | { kind: "policy"; field: "InceptionDate" }
  // [Agent.Field]: asked with the question card.
  | { kind: "agent"; field: string };

export type FormulaNode =
  | { kind: "number"; text: string; value: number }
  | { kind: "text"; value: string }
  // The date as written between the "#" marks, year-month-day.
  | { kind: "date"; text: string }
  | { kind: "reference"; reference: Reference }
  // [Record].HasEndorsement("X").
  | { kind: "has-endorsement"; identifier: string }
  | { kind: "compare"; op: CompareOperator; left: FormulaNode; right: FormulaNode }
  | { kind: "arithmetic"; op: ArithmeticOperator; left: FormulaNode; right: FormulaNode }
  | { kind: "logic"; op: "AND" | "OR"; left: FormulaNode; right: FormulaNode }
  | { kind: "call"; name: FunctionName; args: FormulaNode[] };

// The form that a refusal names.
// - "date": a date that is not a real date in the form year-month-day.
// - "reference": a reference that is not in the subset.
// - "suffix": a suffix that the corpus names and the subset does not hold, or a known suffix in another case.
// - "record-field": a Record field that is not a field of the case record, with exact case.
// - "policy-field": a Policy field other than InceptionDate.
// - "function": a function or a word that is not in the subset.
// - "arguments": a function with the wrong number of arguments.
// - "method": a method or a property that is not in the subset.
// - "syntax": text that does not parse.
// - "depth": a formula nested too deep.
export type RefusalForm = LexRefusalForm | "date" | "reference" | "suffix" | "record-field" | "policy-field" | "function" | "arguments" | "method" | "syntax" | "depth";

// The position is the index of the character in the formula text, from 0.
export type Refusal = { position: number; form: RefusalForm; message: string };

export type ParseResult = { ok: true; tree: FormulaNode } | { ok: false; refusal: Refusal };

// Suffixes from the grounding corpus that the subset does not hold. A name with one of them is refused, not
// read as a bare question reference.
const SUFFIXES_NOT_IN_SUBSET = ["_Fee", "_CoverBefore"] as const;
// Every suffix that the parser knows. A name that ends with one of them in another case is refused, because
// no source says whether the platform ignores the case of a suffix.
const KNOWN_SUFFIXES = ["_DateValue", "_Value", "_Cover", "_Result", "_Rate", "_RowCount", ...SUFFIXES_NOT_IN_SUBSET].map((item) => item.toLowerCase());

// A Map, so that a name of the JavaScript object prototype, such as constructor, is not a function.
const ARGUMENTS: ReadonlyMap<string, { min: number; max: number; text: string }> = new Map(Object.entries({
  IF: { min: 3, max: 3, text: "three arguments" },
  MIN: { min: 2, max: Infinity, text: "two or more arguments" },
  MAX: { min: 2, max: Infinity, text: "two or more arguments" },
  FLOOR: { min: 1, max: 1, text: "one argument" },
} satisfies Record<FunctionName, { min: number; max: number; text: string }>));

const COMPARE: readonly Operator[] = ["=", "<>", "<", ">", "<=", ">="];

// The limit of nested levels. It keeps a deep formula from exhausting the call stack.
const MAX_DEPTH = 100;

class Refused extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.message);
  }
}

function refused(position: number, form: RefusalForm, message: string): never {
  throw new Refused({ position, form, message });
}

function isRealDate(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// The reference that the text between "[" and "]" names. [Record] alone is not a reference: it is only the
// object of HasEndorsement, which the parser reads before it calls this function.
export function readReference(text: string, position: number): Reference {
  if (text === "Now") return { kind: "now" };
  const record = /^Record\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(text);
  if (record) {
    const field = record[1];
    if (!isRecordField(field)) refused(position, "record-field", "This Record field is not a field of the case record.");
    return { kind: "record", field };
  }
  const agent = /^Agent\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(text);
  if (agent) return { kind: "agent", field: agent[1] };
  const riskGroup = /^RiskGroup_(\d+)\.Insurer\.Name$/.exec(text);
  if (riskGroup) return { kind: "risk-group-insurer", riskGroup: Number(riskGroup[1]) };
  if (text === "Policy.InceptionDate") return { kind: "policy", field: "InceptionDate" };
  if (text.startsWith("Policy.")) refused(position, "policy-field", "Only the Policy field InceptionDate is in the formula subset.");
  if (text.trim() === "" || text.includes(".") || text.includes("[") || text === "Record") {
    refused(position, "reference", "This reference is not in the formula subset.");
  }
  const row = /^(.+)_Row#(\d+)_(.+)$/.exec(text);
  if (row) return { kind: "row", name: row[1], row: Number(row[2]), column: row[3] };
  const suffix = /^(.+)_(DateValue|Value|Cover|Result|Rate)$/.exec(text);
  if (suffix) {
    const [, name, kind] = suffix;
    if (kind === "Value" || kind === "DateValue") return { kind: "answer", name, date: kind === "DateValue" };
    return { kind: "matrix", name, value: kind as "Cover" | "Result" | "Rate" };
  }
  const count = /^(.+)_RowCount$/.exec(text);
  if (count) return { kind: "row-count", name: count[1] };
  if (SUFFIXES_NOT_IN_SUBSET.some((item) => text.endsWith(item))) {
    refused(position, "suffix", "This reference suffix is not in the formula subset.");
  }
  if (KNOWN_SUFFIXES.some((item) => text.toLowerCase().endsWith(item))) {
    refused(position, "suffix", "This reference suffix is not in the case of the formula subset, such as _Value or _Result.");
  }
  return { kind: "bare", name: text };
}

class Parser {
  private index = 0;
  private depth = 0;

  constructor(private readonly tokens: readonly Token[]) {}

  private get token(): Token {
    return this.tokens[this.index];
  }

  private next(): Token {
    const token = this.tokens[this.index];
    if (token.kind !== "end") this.index += 1;
    return token;
  }

  // A method, not a property check, so that TypeScript does not narrow the kind across a call to next().
  private at(kind: Token["kind"]): boolean {
    return this.token.kind === kind;
  }

  private isOperator(...operators: readonly Operator[]): boolean {
    const token = this.token;
    return token.kind === "operator" && operators.includes(token.text);
  }

  private isWord(text: string): boolean {
    const token = this.token;
    return token.kind === "word" && token.text === text;
  }

  private expect(kind: ")" | "(", what: string): void {
    if (this.token.kind !== kind) refused(this.token.position, "syntax", `The formula needs ${what} here.`);
    this.next();
  }

  formula(): FormulaNode {
    const tree = this.or();
    if (this.token.kind !== "end") refused(this.token.position, "syntax", "The formula does not parse from this point.");
    return tree;
  }

  private or(): FormulaNode {
    this.depth += 1;
    if (this.depth > MAX_DEPTH) refused(this.token.position, "depth", "The formula is nested too deep.");
    let left = this.and();
    while (this.isWord("OR")) {
      this.next();
      left = { kind: "logic", op: "OR", left, right: this.and() };
    }
    this.depth -= 1;
    return left;
  }

  private and(): FormulaNode {
    let left = this.comparison();
    while (this.isWord("AND")) {
      this.next();
      left = { kind: "logic", op: "AND", left, right: this.comparison() };
    }
    return left;
  }

  private comparison(): FormulaNode {
    const left = this.sum();
    if (!this.isOperator(...COMPARE)) return left;
    const op = (this.next() as { text: CompareOperator }).text;
    return { kind: "compare", op, left, right: this.sum() };
  }

  private sum(): FormulaNode {
    let left = this.product();
    while (this.isOperator("+", "-")) {
      const op = (this.next() as { text: ArithmeticOperator }).text;
      left = { kind: "arithmetic", op, left, right: this.product() };
    }
    return left;
  }

  private product(): FormulaNode {
    let left = this.value();
    while (this.isOperator("*", "/")) {
      const op = (this.next() as { text: ArithmeticOperator }).text;
      left = { kind: "arithmetic", op, left, right: this.value() };
    }
    return left;
  }

  // A value, then no method or property: the subset has none except HasEndorsement on [Record].
  private value(): FormulaNode {
    const node = this.primary();
    if (this.token.kind === ".") refused(this.token.position, "method", "This method or property is not in the formula subset.");
    return node;
  }

  private primary(): FormulaNode {
    const token = this.next();
    switch (token.kind) {
      case "number":
        return { kind: "number", text: token.text, value: Number(token.text) };
      case "text":
        return { kind: "text", value: token.value };
      case "date":
        if (!isRealDate(token.text)) refused(token.position, "date", "A date must be a real date in the form #year-month-day#.");
        return { kind: "date", text: token.text };
      case "reference":
        if (token.text === "Record" && this.token.kind === ".") return this.hasEndorsement();
        return { kind: "reference", reference: readReference(token.text, token.position) };
      case "word":
        return this.call(token);
      case "(": {
        const inner = this.or();
        this.expect(")", "a closing )");
        return inner;
      }
      case "operator":
        if (token.text === "-") refused(token.position, "syntax", "A minus sign before a value is not in the formula subset.");
        return refused(token.position, "syntax", "The formula needs a value here.");
      default:
        return refused(token.position, "syntax", "The formula needs a value here.");
    }
  }

  // [Record].HasEndorsement("X"), with one text argument. The parser is after [Record].
  private hasEndorsement(): FormulaNode {
    const dot = this.next();
    const name = this.token;
    if (name.kind !== "word" || name.text !== "HasEndorsement") {
      refused(dot.position, "method", "Only the method HasEndorsement on [Record] is in the formula subset.");
    }
    this.next();
    this.expect("(", "an opening (");
    const argument = this.next();
    if (argument.kind !== "text") refused(argument.position, "syntax", "HasEndorsement needs one text, such as \"084A\".");
    this.expect(")", "a closing ) after one text");
    return { kind: "has-endorsement", identifier: argument.value };
  }

  private call(token: Extract<Token, { kind: "word" }>): FormulaNode {
    if (token.text === "AND" || token.text === "OR") refused(token.position, "syntax", `${token.text} needs a value before it.`);
    const rule = ARGUMENTS.get(token.text);
    if (rule === undefined || this.token.kind !== "(") {
      refused(token.position, "function", `${token.text} is not in the formula subset.`);
    }
    const name = token.text as FunctionName;
    this.next();
    const args = [this.or()];
    while (this.at(",")) {
      this.next();
      args.push(this.or());
    }
    this.expect(")", "a closing )");
    if (args.length < rule.min || args.length > rule.max) refused(token.position, "arguments", `${name} needs ${rule.text}.`);
    return { kind: "call", name, args };
  }
}

export function parseFormula(text: string): ParseResult {
  const lexed = lex(text);
  if (!lexed.ok) return { ok: false, refusal: lexed.refusal };
  try {
    return { ok: true, tree: new Parser(lexed.tokens).formula() };
  } catch (error) {
    if (error instanceof Refused) return { ok: false, refusal: error.refusal };
    throw error;
  }
}
