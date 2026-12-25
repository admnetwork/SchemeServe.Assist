import { foldOption } from "./long-lists";
import { isPlaceholder } from "./set-behaviour";
import { estimateTokens, UNIT_OUTPUT_RESERVE_TOKENS, UNIT_RESERVED_TOKENS } from "./units";

// The match of a value with an option of a long list by the model (slice 13 Task 49). Code matches first (long-lists.ts). A
// value with no match goes to the model with the full list, and only when the person chose "Use real data".
// The model gives the text of an option, or null. Code takes the text only when it is an option of the list, and it uses the
// text of the list. So an instruction in a row can at most give a wrong suggestion, which the person must accept.

// question is the text of the question, or null. It helps the model to read a short value.
export type MatchAsk = { id: string; question: string | null; value: string };
// An option of the list as the model gets it: its value, with its label when the two differ. The answer is always the value.
export type AskedOption = string | { value: string; label: string };
export const valueOf = (option: AskedOption): string => (typeof option === "string" ? option : option.value);
export type OptionMatch = { id: string; option: string | null; reason: string };

export function matchSchema(ids: readonly string[]): Record<string, unknown> {
  const match = {
    type: "object",
    additionalProperties: false,
    required: ["id", "option", "reason"],
    properties: { id: { type: "string", enum: [...ids] }, option: { anyOf: [{ type: "string" }, { type: "null" }] }, reason: { type: "string" } },
  };
  return { type: "object", additionalProperties: false, required: ["matches"], properties: { matches: { type: "array", items: match } } };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

// The matches of a reply in the order of ids, or null when the reply does not have exactly one match for each id.
export function parseMatches(value: unknown, ids: readonly string[]): OptionMatch[] | null {
  if (!isObject(value) || !hasOnly(value, ["matches"]) || !Array.isArray(value.matches) || value.matches.length !== ids.length) return null;
  const found = new Map<string, OptionMatch>();
  for (const item of value.matches as unknown[]) {
    if (!isObject(item) || !hasOnly(item, ["id", "option", "reason"])) return null;
    const { id, option, reason } = item;
    if (typeof id !== "string" || !ids.includes(id) || found.has(id) || typeof reason !== "string") return null;
    if (option !== null && (typeof option !== "string" || option.trim() === "")) return null;
    found.set(id, { id, option, reason: reason.trim() });
  }
  return ids.map((id) => found.get(id)!);
}

// The option of the list that a text names, in the writing of the list, or undefined. The exact text comes first, because two options
// can differ only in case or white space. A select prompt is no answer.
export function optionOf(text: string, options: readonly string[]): string | undefined {
  const wanted = foldOption(text);
  const option = options.includes(text) ? text : options.find((item) => foldOption(item) === wanted);
  return option === undefined || isPlaceholder(option) ? undefined : option;
}

// The option that a reply names. asked has the options that the model read, and all has the full list. A value comes before a label.
// A label counts only when it is no value of the full list and one option of the full list has it.
export function optionOfReply(text: string, asked: readonly AskedOption[], all: readonly AskedOption[]): string | undefined {
  const value = optionOf(text, asked.map(valueOf));
  if (value !== undefined || optionOf(text, all.map(valueOf)) !== undefined) return value;
  const wanted = foldOption(text);
  const hasLabel = (option: AskedOption) => typeof option !== "string" && foldOption(option.label) === wanted;
  const [only, ...others] = all.filter(hasLabel).map(valueOf);
  return only !== undefined && others.length === 0 && asked.some((option) => valueOf(option) === only) ? only : undefined;
}

// The options that a call can have: no blank text, no select prompt, and each text one time.
// labels has the label of a value. A code such as 10 says nothing to the model with no label.
export const optionsToAsk = (options: readonly string[], labels?: ReadonlyMap<string, string>): AskedOption[] =>
  [...new Set(options)]
    .filter((option) => option.trim() !== "" && !isPlaceholder(option))
    .map((value) => {
      const label = labels?.get(value)?.trim();
      return label === undefined || label === "" || label === value ? value : { value, label };
    });

const NO_OPTIONS = UNIT_RESERVED_TOKENS + UNIT_OUTPUT_RESERVE_TOKENS;

// The estimate of one call, with the reserve for the fixed part and the reserve for the reply.
export const askTokens = (options: readonly AskedOption[], asks: readonly MatchAsk[]): number => estimateTokens(JSON.stringify(options)) + estimateTokens(JSON.stringify(asks)) + NO_OPTIONS;

// The list in parts that each fit the window of the model. Each option is in exactly one part, in the order of the list. Null
// when the values or one option cannot fit. The caller says so, and code cuts nothing.
export function listParts(options: readonly AskedOption[], asks: readonly MatchAsk[], windowTokens: number): AskedOption[][] | null {
  if (askTokens(options, asks) <= windowTokens) return [[...options]];
  // The room of the options in tokens. One token is left for the brackets, and one for the comma of each option.
  const room = windowTokens - askTokens([], asks) - 1;
  const parts: AskedOption[][] = [];
  let used = Number.POSITIVE_INFINITY;
  for (const option of options) {
    const tokens = estimateTokens(JSON.stringify(option)) + 1;
    if (tokens > room) return null;
    if (used + tokens > room) {
      parts.push([]);
      used = 0;
    }
    parts.at(-1)!.push(option);
    used += tokens;
  }
  return parts;
}
