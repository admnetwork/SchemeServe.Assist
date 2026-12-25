import { normalizeText } from "../change/one-change";
import { isPromptOption } from "./spec-rule-notes";
import { MAX_OPTION_CHARS } from "./spec-texts";

// The options that a person types for a list with no options (slice 11), one on each line. addOptions in
// spec-correct-loop.ts puts them in the build.

// The options of one list. name is the form name of the question, or "<table>_<column>".
export type GivenOptions = { sectionId: string; name: string; options: string[] };

// option is the line with the problem. A prompt, such as "- Select -", is an answer for SchemeServe (no-prompt-option in
// schemeserve-rules.ts).
export type OptionProblem = { kind: "empty" } | { kind: "repeated" | "prompt" | "long"; option: string };

export function readOptions(text: string): { ok: true; options: string[] } | { ok: false; problem: OptionProblem } {
  const options = text.split("\n").map((line) => line.trim()).filter((line) => line !== "");
  if (options.length === 0) return { ok: false, problem: { kind: "empty" } };
  const prompt = options.find(isPromptOption);
  if (prompt !== undefined) return { ok: false, problem: { kind: "prompt", option: prompt } };
  const long = options.find((option) => option.length > MAX_OPTION_CHARS);
  if (long !== undefined) return { ok: false, problem: { kind: "long", option: long } };
  // The apply compares two options with the same function.
  const keys = options.map(normalizeText);
  const repeated = options.find((_, index) => keys.indexOf(keys[index]!) !== index);
  return repeated === undefined ? { ok: true, options } : { ok: false, problem: { kind: "repeated", option: repeated } };
}
