import { isSelect } from "../change/one-change";
import type { ChecklistItem } from "./spec-checklist";
import type { Fault } from "./spec-compare";
import { testedAnswers, type ConditionRecord, type TestedAnswer } from "./spec-conditions";
import { plainWords } from "./spec-texts";

// The faults of a build in words (slice 11 Task 33). The correction call and the view of the build use the same words, so a
// person reads what the model got. The model also gets the control types that fit (spec-correct-input.ts). Each text has the
// words of the specification and of the set. Only the note of the build about a missing question comes from a reply.

const quoted = (text: string) => `"${text}"`;
const listed = (texts: readonly string[]) => texts.map(quoted).join(", ");

// The control types in the words of the screen.
const TYPE_WORDS: Readonly<Record<string, string>> = {
  Text: "one line of text",
  TextArea: "a box of text",
  Number: "a number",
  Money: "an amount",
  Percentage: "a percentage",
  DatePicker: "a date",
  Postcode: "a postcode",
  YesNo: "Yes or No",
  YesNoDropDown: "Yes or No",
  DropDown: "a list",
  Radio: "a choice",
  CheckBox: "a tick box",
  MultiPage: "a page for each item",
  TableControl: "a table",
};
export const typeWords = (type: string) => TYPE_WORDS[type] ?? `the type ${type}`;

// The answers that a condition tests for, in words: "more than 5".
export function testWords({ test, answers }: Pick<TestedAnswer, "test" | "answers">): string {
  const value = answers.join(" or ");
  if (test === "is-not") return `not ${value}`;
  if (test === "at-most") return `${value} or less`;
  return test === "more-than" ? `more than ${value}` : test === "less-than" ? `less than ${value}` : test === "at-least" ? `${value} or more` : value;
}

// The conditions of one question in words, or null when it has none: "Alarm type" is Bell or Monitored. textOf gives the
// text of a question by its form name.
export function conditionWords(records: readonly ConditionRecord[], textOf: (name: string) => string): string | null {
  if (records.length === 0) return null;
  return records
    .map((record) => testedAnswers(record).map((tested) => `${quoted(textOf(tested.question) || "a question with no text")} is ${testWords(tested)}`).join(" and "))
    .join(", or ");
}

// A text of code or of the model with the text of each question in place of its form name, because an underwriter does not
// know the names. isStrict leaves a name that can be a usual word, such as Alias, because the model can mean the word.
export function withoutNames(words: string, textOf: ReadonlyMap<string, string>, isStrict = false): string {
  // The answers of a question can be the same word as a form name.
  const [lead = "", ...answers] = words.split(/(?= Its answers are: )/);
  const isName = (name: string) => textOf.has(name) && (!isStrict || /[a-z][A-Z]|_|\d/.test(name));
  const named = lead
    .replace(/^The question set has no question "[^"]*" that a person answers in the quote\./, "The condition names a question that the build does not have, or one that a person does not answer in the quote.")
    .replace(/"([^"]*)"|\w+(?:\.\w+)*/g, (found: string, inQuotes?: string) => (isName(inQuotes ?? found) ? quoted(textOf.get(inQuotes ?? found) || "a question with no text") : found));
  return named + answers.join("");
}

// What the specification asks for a question, from its row.
function askedWords({ type, options, optionsAre, required, condition, doubt, notes }: ChecklistItem): string {
  const parts = [
    ...(type === null ? [] : [`answer type ${quoted(type)}`]),
    ...(options === null ? [] : [`answers ${listed(options)}${optionsAre?.isOpen ? " and possibly more" : ""}`]),
    ...(required === null ? [] : [required === "conditional" ? "conditional" : required]),
    ...(condition === null ? [] : [`condition ${quoted(condition)}`]),
    ...(doubt === undefined || doubt.text === notes ? [] : [`a possible condition ${quoted(doubt.text)}`]),
    ...(notes === null || notes === condition ? [] : [`notes ${quoted(notes)}`]),
  ];
  return parts.length === 0 ? "" : ` with ${parts.join(", ")}`;
}

// The words of an options cell that is not a list are in other.
export const optionsCell = ({ other }: ChecklistItem): string | undefined => other.find(({ heading }) => /option|choice|value|answers/i.test(heading))?.text;

// True when the quote is only a part of its sentence. A word such as "not" can be in the other part.
const isPart = ({ quote, sentence }: { quote: string; sentence: string }) => plainWords(quote) !== plainWords(sentence);

// The words of a fault for a person, who sees no names of control types.
export function personFaultWords(...given: Parameters<typeof faultWords>): string {
  const [fault, , { text }] = given;
  return fault.kind === "type" ? `${quoted(text)} has ${typeWords(fault.built)} as its answer. The specification asks for ${quoted(fault.asked)}.` : faultWords(...given);
}

// item is the question of the checklist, and built is the question that the build has. reasonWords changes the reasons of
// the conditions for a person (withoutNames). The model gets the form names.
export function faultWords(fault: Fault, item: ChecklistItem | undefined, { text, type }: { text: string; type: string }, reasonWords = (reason: string) => reason): string {
  switch (fault.kind) {
    case "missing":
      return `The specification asks ${quoted(fault.text)}${item === undefined ? "" : askedWords(item)}. No question of the build asks it.${item?.from === undefined ? "" : ` Its words in the specification: ${quoted(item.from.quote)}.${isPart(item.from) ? ` Its sentence: ${quoted(item.from.sentence)}` : ""}`}${fault.statement === undefined ? "" : ` The build has this note: ${quoted(fault.statement)}`}`;
    case "invented":
      return `The build asks ${quoted(fault.text)}. The specification does not ask for this question.`;
    case "type":
      return `${quoted(text)} has the type ${fault.built}. The specification asks for ${quoted(fault.asked)}.`;
    case "options":
      // Only a question with one tick box for each answer gives such a fault for a type with no list.
      if (item !== undefined && !isSelect(type)) return `The specification asks ${quoted(item.text)} with one tick box for each answer. These answers have no tick box: ${listed(fault.missing)}.`;
      return [`The answers of ${quoted(text)} are not the answers of the specification.`, ...(fault.missing.length === 0 ? [] : [`Missing: ${listed(fault.missing)}.`]), ...(fault.added.length === 0 ? [] : [`Not in the specification: ${listed(fault.added)}.`])].join(" ");
    case "no-options": {
      const cell = item === undefined ? undefined : optionsCell(item);
      const asked = item === undefined ? (fault.given === null ? "" : ` The specification says: ${quoted(fault.given)}.`) : ` The specification asks ${quoted(item.text)}${askedWords(item)}.${cell === undefined ? "" : ` Its words for the answers: ${quoted(cell)}.`}`;
      return `The list ${quoted(fault.text)} has no options. Add them.${asked}`;
    }
    case "required":
      if (fault.by === "model") {
        const { sentence, setting } = item?.from ?? {};
        const words = [...new Set([sentence, setting, item?.requiredWords, item?.neededBy].flatMap((one) => one ?? []))];
        return `${quoted(text)} is ${fault.built ? "required" : "optional"}. The words of the specification can make it ${fault.expected ? "required" : "optional"}: ${words.map(quoted).join(" and ")}.${fault.because === undefined ? "" : ` ${fault.because}`}`;
      }
      return `${quoted(text)} is ${fault.built ? "required" : "optional"}. It must be ${fault.expected ? "required" : "optional"}.`;
    case "wording": {
      const quote = item?.from?.quote ?? item?.text ?? "";
      return `The build asks ${quoted(text)}. The words of the specification: ${quoted(quote)}.${item?.from !== undefined && isPart(item.from) ? ` Their sentence: ${quoted(item.from.sentence)}.` : ""} ${quoted(fault.insurer)} is about the insurer, and ${quoted(fault.person)} makes it a fact about the person who answers. Give a new version whose text keeps the role of the insurer.`;
    }
    case "condition":
      return conditionFaultWords({ ...fault, reasons: fault.reasons.map(reasonWords) }, item, text);
  }
}

function conditionFaultWords({ why, asked, reasons }: Extract<Fault, { kind: "condition" }>, item: ChecklistItem | undefined, text: string): string {
  // With no words of a condition, the notes of the row can explain it, but they can also be about another rule.
  const notes = asked === null && item?.notes ? ` The notes of the specification: ${quoted(item.notes)}.` : "";
  const wish = `The specification makes it conditional${asked === null ? "" : `: ${quoted(asked)}`}.${notes}`;
  switch (why) {
    case "none":
      return `${quoted(text)} always shows. ${wish}`;
    case "not-built":
      return `The condition of ${quoted(text)} is not built, so it always shows. ${reasons.join(" ")} ${wish}`;
    case "different":
      return `${quoted(text)} shows for another question or for other answers. ${wish}`;
    case "too-early":
      return `${quoted(text)} has two conditions, and it shows when one of them is true. ${reasons.join(" ")} Keep only the conditions that the specification asks for.${asked === null ? "" : ` ${wish}`}`;
    case "not-asked":
      return `${quoted(text)} shows only for some answers. The specification asks it in every case.`;
  }
}
