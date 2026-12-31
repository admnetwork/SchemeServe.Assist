import { isPlainTick, TICKED } from "../../ingest/tick-box";
import { parseControlType } from "../../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../../question-set/types";
import { isListType, listAnswers } from "../spec-conditions";
import type { QuestionName } from "./items";
import { isCounted, rowCountName } from "./row-count";

// The questions of a set by the name that a rating uses, for slice 12 Part B.

export type RatedQuestion = {
  name: QuestionName;
  // The table question that holds the column. Undefined: a question of the policy.
  table?: string;
  // The table question whose rows it counts (row-count.ts). It is then no question of the set.
  rowsOf?: string;
  controlType: string;
  // The stored answers. An option with an empty value is a prompt, not an answer.
  answers: string[];
};

// The smallest step between two answers of a number question. A type that is not here has no number.
const STEPS: Record<string, number> = { Number: 1, Money: 0.01, Percentage: 0.01 };

export function stepOf(question: RatedQuestion): number | undefined {
  return Object.hasOwn(STEPS, question.controlType) ? STEPS[question.controlType] : undefined;
}

// The stored answers of a question. A set that a build made has a YesNo question with no options, because Core gives them at the
// read: Yes and No (QS/BLL/QuestionSetSerializerService.cs:589-603). listAnswers knows that, and the rules of slice 18 use it too.
// The engine compares the text of the answer (F2 in engine-facts.ts), so a condition has "Yes" and never 1. A tick box holds
// "checked" for a tick, and nothing for no tick (tick-box.ts).
export function storedAnswers(field: Question | TableColumn): string[] {
  if (isListType(field.controlType)) return listAnswers(field, []).options;
  const values = (field.options ?? []).flatMap(({ value }) => (value === null || value.trim() === "" ? [] : [value]));
  return parseControlType(field.controlType) === "CheckBox" && isPlainTick({ controlType: field.controlType, options: values.length === 0 ? { kind: "none" } : { kind: "list", values } }) ? [TICKED] : values;
}

// "MP_NumberOfDogs" gives "Number of dogs", for a question with no text.
export function wordsOfName(name: string): string {
  const words = name.slice(name.indexOf("_") + 1).replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[\s_]+/);
  return words.map((word, index) => (index === 0 || /^[A-Z]{2,}$/.test(word) ? word : word.toLowerCase())).join(" ");
}

export type QuestionWords = {
  // The text of a question.
  textOf: (name: QuestionName) => string;
  // A message of the checks, with the text of each question in place of its name.
  say: (message: string) => string;
};

// The checks name a question by the name that the rating uses. A person knows its text.
export function questionWords(set: QuestionSet): QuestionWords {
  const texts = new Map<string, string>();
  const add = (name: string, text: string | null | undefined) => void texts.set(name, text == null || text.trim() === "" ? wordsOfName(name) : text.trim());
  for (const { questions } of set.questionPages) {
    for (const { formName, controlType, text, columns } of questions) {
      if (formName === null) continue;
      add(formName, text);
      if (isCounted(controlType)) texts.set(rowCountName(formName), `Number of rows of ${texts.get(formName)}`);
      for (const column of columns) if (column.formName !== null) add(`${formName}_${column.formName}`, column.text);
    }
  }
  // A name that is also a plain word, such as "Alarm", can be a word of the message.
  const names = [...texts.keys()].filter((name) => /[_\d]|[a-z][A-Z]/.test(name)).sort((a, b) => b.length - a.length);
  const pattern = names.length === 0 ? undefined : new RegExp(`(?<!\\w)(?:${names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?!\\w)`, "g");
  return { textOf: (name) => texts.get(name) ?? wordsOfName(name), say: (message) => (pattern === undefined ? message : message.replace(pattern, (name) => `"${texts.get(name) ?? name}"`)) };
}

// Only a MultiPage question gives columns. Its rows are the properties, and only its columns can hold a charge.
export function ratedQuestions(set: QuestionSet): Map<QuestionName, RatedQuestion> {
  const found = new Map<QuestionName, RatedQuestion>();
  for (const { questions } of set.questionPages) {
    for (const question of questions) {
      if (question.formName === null) continue;
      if (question.controlType !== "MultiPage") {
        found.set(question.formName, { name: question.formName, controlType: question.controlType, answers: storedAnswers(question) });
        if (isCounted(question.controlType)) found.set(rowCountName(question.formName), { name: rowCountName(question.formName), rowsOf: question.formName, controlType: "Number", answers: [] });
        continue;
      }
      for (const column of question.columns) {
        if (column.formName === null) continue;
        const name = `${question.formName}_${column.formName}`;
        found.set(name, { name, table: question.formName, controlType: column.controlType ?? "", answers: storedAnswers(column) });
      }
    }
  }
  return found;
}
