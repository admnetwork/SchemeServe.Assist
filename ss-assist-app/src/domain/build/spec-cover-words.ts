import { parseControlType } from "../question-set/control-types";
import type { Question, TableColumn } from "../question-set/types";
import { plainWords } from "./spec-texts";

// The words of a question that chooses a cover. The place of a cover (spec-place.ts) and the rules (rules/one-cover.ts) use them.

export function isYesNo({ controlType, options }: Pick<Question | TableColumn, "controlType" | "options">): boolean {
  const type = parseControlType(controlType);
  if (type === "YesNo" || type === "YesNoDropDown" || type === "CheckBox") return true;
  const answers = (options ?? []).map(({ value }) => plainWords(value ?? "")).filter((answer) => answer !== "");
  return (type === "Radio" || type === "DropDown") && answers.length === 2 && answers.includes("yes") && answers.includes("no");
}

export const COVER_WORDS = /\b(?:cover(?:s|ed|age)?|to be insured|insure)\b/;

// A question about the past, or a declaration, can have the word "cover" and choose none: "Has cover been declined before?".
export const NOT_A_CHOICE = /\b(?:previous(?:ly)?|before|declined|cancell?ed|refused|voided|accepts?|agrees?|confirms?|understands?)\b/;
export const ASKS_FOR_IT = /\b(?:required?|wanted|want|needed|need|included?|selected)\b/;
// "Legal expenses" with the answers yes and no is only a name. A question about a fact starts with one of these words.
export const ASKS_A_FACT = /^(?:is|are|has|have|had|do|does|did|was|were|will|can|any|how|what|which|when|where|the)\b/;

// True for a question that asks if the client wants a cover. beside has the texts of the other questions of its section. A question about a fact, such as "Is cover in
// place with another insurer?", chooses no cover.
export function asksForCover(texts: readonly string[], beside: readonly string[]): boolean {
  const words = texts.map(plainWords);
  const hasCover = (text: string) => COVER_WORDS.test(text) && !NOT_A_CHOICE.test(text);
  if (words.some((text) => NOT_A_CHOICE.test(text))) return false;
  return words.some((text) => (ASKS_FOR_IT.test(text) ? hasCover(text) || beside.some((other) => hasCover(plainWords(other))) : hasCover(text) && !ASKS_A_FACT.test(text)));
}
