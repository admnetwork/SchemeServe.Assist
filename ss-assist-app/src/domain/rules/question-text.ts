// The question texts of the Published set, by form name, for the rule words.
// Each question form name maps to its text, and each "<question>_<column>" name maps to the column text.
// The caller passes a plain-text function, because domain code has no DOM. The UI passes plainText.
import type { ControlType } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import { columnTotalName, type QuestionTexts } from "./words";

// A name with no text is left out. A name that two places share with two texts is left out, because the words
// cannot tell which text is right. The words then use the form name.
export function questionTextIndex(set: QuestionSet, toPlain: (html: string) => string): QuestionTexts {
  // null is a name with two texts.
  const found = new Map<string, string | null>();
  const add = (name: string | null, raw: string | null | undefined) => {
    if (name === null || found.get(name) === null) return;
    const plain = raw ? toPlain(raw) : "";
    if (plain === "") return;
    const before = found.get(name);
    found.set(name, before !== undefined && before !== plain ? null : plain);
  };
  for (const page of set.questionPages) {
    for (const question of page.questions) {
      add(question.formName, question.text);
      if (question.formName === null) continue;
      for (const column of question.columns) {
        if (column.formName !== null) add(`${question.formName}_${column.formName}`, column.text);
      }
    }
  }
  return new Map([...found].filter((entry): entry is [string, string] => entry[1] !== null));
}

// The texts of the questions, and the name of each column for a total. A rule names the column of a total by its place only.
export function ruleTexts(set: QuestionSet, toPlain: (html: string) => string): QuestionTexts {
  const names = new Map(questionTextIndex(set, toPlain));
  for (const { formName: table, columns } of set.questionPages.flatMap(({ questions }) => questions)) {
    columns.forEach(({ formName }, index) => {
      if (table !== null && formName !== null) names.set(columnTotalName(table, String(index)), names.get(`${table}_${formName}`) ?? formName);
    });
  }
  return names;
}

// The control types whose answer is one of a fixed list, and never a text that a person makes up.
const CHOICE_TYPES: ReadonlySet<string> = new Set<ControlType>(["YesNo", "YesNoDropDown", "DropDown", "Radio", "CheckBox"]);

// The names of the questions and the columns with a fixed list of answers, in the form of questionTextIndex. A name that
// a question of another type shares is left out.
export function choiceQuestionNames(set: QuestionSet): ReadonlySet<string> {
  const names = new Set<string>();
  const others = new Set<string>();
  const add = (name: string, type: string | null) => void (type !== null && CHOICE_TYPES.has(type) ? names : others).add(name);
  for (const { formName, controlType, columns } of set.questionPages.flatMap((page) => page.questions)) {
    if (formName === null) continue;
    add(formName, controlType);
    for (const column of columns) if (column.formName !== null) add(`${formName}_${column.formName}`, column.controlType);
  }
  return new Set([...names].filter((name) => !others.has(name)));
}
