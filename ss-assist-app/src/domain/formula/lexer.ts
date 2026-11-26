// The tokens of the formula subset. See "The formula subset" in docs/specs/doing/slice-3-rules-view.md.
// The formula language is in the legacy library, and Core holds no grammar for it. The forms come from the
// grounding corpus and from the formulas of scheme 71616 on dev, saved on 2026-11-26.
// The lexer reads the whole text or refuses it. It never returns part of a token list.

export type Token =
  | { kind: "number"; text: string; position: number }
  | { kind: "text"; value: string; position: number }
  // The text between the two "#" marks of a date.
  | { kind: "date"; text: string; position: number }
  // The text between "[" and "]".
  | { kind: "reference"; text: string; position: number }
  | { kind: "word"; text: string; position: number }
  | { kind: "operator"; text: Operator; position: number }
  | { kind: "(" | ")" | "," | "." | "end"; position: number };

export type Operator = "=" | "<>" | "<" | ">" | "<=" | ">=" | "+" | "-" | "*" | "/";

// The forms that a refusal can name. The parser adds the forms of the grammar.
export type LexRefusalForm = "empty" | "character" | "unclosed";

export type LexRefusal = { position: number; form: LexRefusalForm; message: string };

export type LexResult = { ok: true; tokens: Token[] } | { ok: false; refusal: LexRefusal };

// The longest operator first, so "<=" is one token and not "<" then "=".
const OPERATORS: readonly Operator[] = ["<>", "<=", ">=", "=", "<", ">", "+", "-", "*", "/"];
const PUNCTUATION = new Set(["(", ")", ",", "."]);

const refuse = (position: number, form: LexRefusalForm, message: string): LexResult => ({ ok: false, refusal: { position, form, message } });

export function lex(text: string): LexResult {
  if (text.trim() === "") return refuse(0, "empty", "The formula is empty.");
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    if (/\s/.test(char)) {
      i += 1;
      continue;
    }
    if (char === "[") {
      const end = text.indexOf("]", i + 1);
      if (end < 0) return refuse(i, "unclosed", "A reference has no closing ].");
      tokens.push({ kind: "reference", text: text.slice(i + 1, end), position: i });
      i = end + 1;
      continue;
    }
    if (char === '"' || char === "'") {
      const end = text.indexOf(char, i + 1);
      if (end < 0) return refuse(i, "unclosed", "A text has no closing quote.");
      tokens.push({ kind: "text", value: text.slice(i + 1, end), position: i });
      i = end + 1;
      continue;
    }
    if (char === "#") {
      const end = text.indexOf("#", i + 1);
      if (end < 0) return refuse(i, "unclosed", "A date has no closing #.");
      tokens.push({ kind: "date", text: text.slice(i + 1, end), position: i });
      i = end + 1;
      continue;
    }
    const number = /^\d+(\.\d+)?/.exec(text.slice(i));
    if (number) {
      tokens.push({ kind: "number", text: number[0], position: i });
      i += number[0].length;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i));
    if (word) {
      tokens.push({ kind: "word", text: word[0], position: i });
      i += word[0].length;
      continue;
    }
    const operator = OPERATORS.find((item) => text.startsWith(item, i));
    if (operator) {
      tokens.push({ kind: "operator", text: operator, position: i });
      i += operator.length;
      continue;
    }
    if (PUNCTUATION.has(char)) {
      tokens.push({ kind: char as "(" | ")" | "," | ".", position: i });
      i += 1;
      continue;
    }
    return refuse(i, "character", `The character ${char} is not in the formula subset.`);
  }
  tokens.push({ kind: "end", position: text.length });
  return { ok: true, tokens };
}
