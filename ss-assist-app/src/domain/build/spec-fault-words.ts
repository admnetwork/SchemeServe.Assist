import { isSelect } from "../change/one-change";
import type { ChecklistItem } from "./spec-checklist";
import type { Fault } from "./spec-compare";
import type { ConditionRecord } from "./spec-conditions";

// The faults of a build in words (slice 11 Task 33). The correction call and the view of the build use the same words, so a
// person reads what the model got. The model also gets the control types that fit (spec-correct-input.ts). Each text has the
// words of the specification and of the set. Only the note of the build about a missing question comes from a reply.

const quoted = (text: string) => `"${text}"`;
const listed = (texts: readonly string[]) => texts.map(quoted).join(", ");

// The conditions of one question in words, or null when it has none: "Alarm type" is Bell or Monitored. textOf gives the
// text of a question by its form name.
export function conditionWords(records: readonly ConditionRecord[], textOf: (name: string) => string): string | null {
  if (records.length === 0) return null;
  return records
    .map(({ question, test, answers }) => {
      const value = answers.join(" or ");
      return `${quoted(textOf(question) || question)} is ${test === "more-than" ? `more than ${value}` : test === "at-least" ? `${value} or more` : value}`;
    })
    .join(", or ");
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

// item is the question of the checklist, and built is the question that the build has.
export function faultWords(fault: Fault, item: ChecklistItem | undefined, { text, type }: { text: string; type: string }): string {
  switch (fault.kind) {
    case "missing":
      return `The specification asks ${quoted(fault.text)}${item === undefined ? "" : askedWords(item)}. No question of the build asks it.${fault.statement === undefined ? "" : ` The build has this note: ${quoted(fault.statement)}`}`;
    case "invented":
      return `The build asks ${quoted(fault.text)}. The specification does not ask for this question.`;
    case "type":
      return `${quoted(text)} has the type ${fault.built}. The specification asks for ${quoted(fault.asked)}.`;
    case "options":
      // Only a question with one tick box for each answer gives such a fault for a type with no list.
      if (item !== undefined && !isSelect(type)) return `The specification asks ${quoted(item.text)} with one tick box for each answer. These answers have no tick box: ${listed(fault.missing)}.`;
      return [`The answers of ${quoted(text)} are not the answers of the specification.`, ...(fault.missing.length === 0 ? [] : [`Missing: ${listed(fault.missing)}.`]), ...(fault.added.length === 0 ? [] : [`Not in the specification: ${listed(fault.added)}.`])].join(" ");
    case "required":
      return `${quoted(text)} is ${fault.built ? "required" : "optional"}. It must be ${fault.expected ? "required" : "optional"}.`;
    case "condition":
      return conditionFaultWords(fault, item, text);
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
    case "not-asked":
      return `${quoted(text)} shows only for some answers. The specification asks it in every case.`;
  }
}
