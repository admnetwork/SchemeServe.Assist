import { compositeSuffixes, parseControlType } from "../question-set/control-types";
import { foldWhiteSpace } from "./facts";

// The splits of a fact that code can prove. Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md, "The evidence
// contract": code fills the conversion of a split that it can prove, so the model does not need to.
// The experiment's main failure was a split name or address with no conversion.

export type Split = {
  // The value of each part, by suffix, in the suffix order of the type.
  parts: Record<string, string>;
  // The conversion text that code fills.
  conversion: string;
};

// The email types copy one email into each part. Core reads the "Email" part (CRCS:1176-1181) and checks that the
// confirmation matches it (QA/DAL/ValidationData.cs:440-480).
const EMAIL_TYPES = new Set(["Client.Email"]);

function words(text: string): string[] {
  return foldWhiteSpace(text.replace(/,/g, " ")).split(" ").filter((word) => word !== "");
}

function sameWords(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((word, index) => word === b[index]);
}

function list(names: readonly string[]): string {
  if (names.length < 2) return names.join("");
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function copyEmail(suffixes: readonly string[], fact: string, value: string | Readonly<Record<string, string>>): Split | null {
  const folded = foldWhiteSpace(fact);
  const values = typeof value === "string" ? suffixes.map(() => value) : suffixes.map((suffix) => value[suffix]);
  if (typeof value !== "string" && Object.keys(value).some((key) => !suffixes.includes(key))) return null;
  if (!values.every((part) => part !== undefined && foldWhiteSpace(part) === folded)) return null;
  return {
    parts: Object.fromEntries(suffixes.map((suffix) => [suffix, folded])),
    conversion: `Code copied the value into ${list(suffixes)}.`,
  };
}

// The split of a fact into the parts of a composite type, when code can prove it. The proof: the parts, in the
// suffix order of the type, give the words of the fact in the same order, with no word changed, added, or left out.
// A comma of the fact is not a word. An email type copies the fact into each part. Null when code cannot prove it.
export function provenSplit(controlType: string | null, fact: string, value: string | Readonly<Record<string, string>>): Split | null {
  const type = parseControlType(controlType);
  const suffixes = compositeSuffixes(controlType);
  if (type === null || suffixes.length === 0) return null;
  if (EMAIL_TYPES.has(type)) return copyEmail(suffixes, fact, value);
  if (typeof value === "string") return null;
  const keys = Object.keys(value);
  if (keys.some((key) => !suffixes.includes(key))) return null;
  const used = suffixes.filter((suffix) => value[suffix] !== undefined && foldWhiteSpace(value[suffix]) !== "");
  if (used.length === 0) return null;
  const joined = used.flatMap((suffix) => words(value[suffix]));
  if (!sameWords(joined, words(fact))) return null;
  return {
    parts: Object.fromEntries(used.map((suffix) => [suffix, foldWhiteSpace(value[suffix])])),
    conversion: `Code split the value into ${list(used)}.`,
  };
}
