import type { ChangeSystemId, OneChange } from "../change/one-change";
import type { QuestionSet } from "../question-set/types";
import type { NoteItem } from "./note";

// The item that "Why this change?" offers after a save (slice 13 Task 29): the one question or page that the change is about. A change
// with no such item, such as a removed question, has the note of the scheme. set is the set that the save wrote.

const renamed = ({ formName, column, newName }: ChangeSystemId): string => (column === undefined ? newName : formName);

function questionOf(change: OneChange): string | undefined {
  switch (change.op) {
    case "add-question":
      return change.question.formName;
    case "update-question":
    case "update-column":
    case "add-option":
    case "update-option":
      return change.formName;
    case "change-system-id":
      return renamed(change);
    case "change-system-ids": {
      const names = new Set(change.items.map((item) => renamed(item.change)));
      return names.size === 1 ? [...names][0] : undefined;
    }
    default:
      return undefined;
  }
}

export function changedItem(change: OneChange, set: QuestionSet, scheme: { schemeId: number; name: string }): { item: NoteItem; name: string } {
  if (change.op === "add-page") {
    const page = set.questionPages.find(({ questionPageId }) => questionPageId === change.page.questionPageId);
    if (page?.questionPageId) return { item: { kind: "page", id: page.questionPageId }, name: page.pageTitle || page.questionPageId };
  }
  const id = questionOf(change);
  const question = id === undefined ? undefined : set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === id);
  if (id !== undefined && question) return { item: { kind: "question", id }, name: question.text || id };
  return { item: { kind: "scheme", id: String(scheme.schemeId) }, name: scheme.name };
}
