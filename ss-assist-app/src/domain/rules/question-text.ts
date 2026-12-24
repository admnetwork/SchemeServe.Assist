// The question texts of the Published set, by form name, for the rule words.
// Each question form name maps to its text, and each "<question>_<column>" name maps to the column text.
// The caller passes a plain-text function, because domain code has no DOM. The UI passes plainText.
import type { QuestionSet } from "../question-set/types";
import type { QuestionTexts } from "./words";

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
