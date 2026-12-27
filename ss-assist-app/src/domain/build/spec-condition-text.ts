import { answerType } from "./spec-answer-types";
import type { ChecklistItem } from "./spec-checklist";
import { optionKey, plainWords, withoutNote } from "./spec-texts";

// The meaning of a condition in the words of a specification (slice 11 Task 33). Code reads one form only: a question of
// the checklist by its whole text or its reference, "is" or "=", and its answers. "If yes to Q2" is the other order of the
// same form. Each other text gives null, because a part of a name or a word such as "declared" is a guess.

export type ResolvedCondition = { itemId: string; answers: string[] };

const LEAD = /^(?:only\s+)?(?:(?:required|mandatory|shown?|displayed|visible|asked?|applies|applicable|needed|used)\s+)?(?:only\s+)?(?:if|when|where)\s+/i;
const OPERATOR = /\s*(?:=|:|\bis answered(?: as)?\b|\bis set to\b|\bequals\b|\bis\b)\s*/gi;
const YES_TO = /^["“]?(yes|no)["”]?\s+(?:to|for)\s+(.+)$/i;

const onlyOne = <T>(items: readonly T[]): T | null => (items.length === 1 ? items[0]! : null);

export function findItem(name: string, items: readonly ChecklistItem[], sectionId: string): ChecklistItem | null {
  const names = [name, name.replace(/^(?:the\s+)?answer\s+(?:to|of)\s+/i, ""), name.replace(/^(?:the\s+)?(?:answer\s+(?:to|of)\s+)?(?:the\s+)?(?:question\s+)?/i, "")].map(plainWords);
  const isNamed = (text: string) => text !== "" && names.includes(text);
  const byRef = items.filter(({ ref }) => ref !== null && isNamed(plainWords(ref)));
  if (byRef.length > 0) return onlyOne(byRef);
  const byText = items.filter(({ text }) => isNamed(plainWords(text)) || isNamed(plainWords(withoutNote(text))));
  if (byText.length === 0) return byIdInNote(name, items);
  const own = byText.filter((item) => item.sectionId === sectionId);
  return onlyOne(own.length > 0 ? own : byText);
}

// "Type of kennel (system ID KennelType)": the note names a cell of the row, such as its system ID, so the text and the note agree.
function byIdInNote(name: string, items: readonly ChecklistItem[]): ChecklistItem | null {
  const note = /\(([^()]*)\)\s*$/.exec(name)?.[1];
  if (note === undefined) return null;
  const text = plainWords(withoutNote(name));
  return onlyOne(items.filter((item) => text !== "" && plainWords(item.text) === text && item.other.some((cell) => /[\p{L}\p{N}]/u.test(cell.text) && ` ${plainWords(note)}`.endsWith(` ${plainWords(cell.text)}`))));
}

// The answers with the words of the question, or null when one of them is not an answer of the question.
export function findAnswers(text: string, { type, options }: ChecklistItem): string[] | null {
  const known = options ?? (type !== null && answerType(type).kind === "yes-no" ? ["Yes", "No"] : []);
  const find = (answer: string) => known.find((option) => optionKey(option) === optionKey(answer.replace(/^["“']|["”']$/g, "")));
  const whole = find(text);
  if (whole !== undefined) return [whole];
  const parts = text.replace(/^either\s+/i, "").split(/\s*,\s*or\s+|\s*,\s*|\s+or\s+/i).map(find);
  return parts.some((part) => part === undefined) ? null : parts.flatMap((part) => part ?? []);
}

export function resolveCondition(condition: string, item: Pick<ChecklistItem, "id" | "sectionId" | "condition" | "shownBy">, items: readonly ChecklistItem[]): ResolvedCondition | null {
  if (item.shownBy !== undefined && condition === item.condition) return item.shownBy;
  const text = condition.trim().replace(LEAD, "").replace(/[.;,]$/, "");
  const yesTo = YES_TO.exec(text);
  const splits = [...text.matchAll(OPERATOR)].map((match) => [text.slice(0, match.index), text.slice(match.index + match[0].length)] as const);
  const found = [...(yesTo === null ? [] : [[yesTo[2]!, yesTo[1]!] as const]), ...splits].flatMap(([name, answer]): ResolvedCondition[] => {
    const controller = findItem(name, items, item.sectionId);
    const answers = controller === null || controller.id === item.id ? null : findAnswers(answer, controller);
    return controller === null || answers === null ? [] : [{ itemId: controller.id, answers }];
  });
  return onlyOne(found);
}
