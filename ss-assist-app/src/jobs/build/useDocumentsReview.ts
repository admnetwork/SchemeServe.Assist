import { useCallback, useMemo, useState } from "react";
import { choiceCount, documentDefaults, NO_CHOICES, reviewDocuments, type DocumentChoices, type DocumentsReview, type ItemChoice } from "../../domain/build/documents/review";
import type { DocumentKind } from "../../domain/build/documents/requested";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { QuestionSet } from "../../domain/question-set/types";
import { useUnsent, type ReportUnsent } from "../useUnsent";

// The choices of the person for the documents of a build. They are only on this page. The view that holds the build calls this hook, so
// that the choices stay when the person opens another part of the build.

export type DocumentsState = {
  set: QuestionSet;
  review: DocumentsReview;
  // What Assist gives with no choice of the person. A row of the review stays in its place after a decision.
  base: DocumentsReview;
  itemChoices: Readonly<Record<string, ItemChoice>>;
  count: number;
  // The person changed when SchemeServe makes a document. Only the rules of a bundle have that.
  hasTimes: boolean;
  changeDocument: (kind: DocumentKind, change: (before: DocumentChoices) => DocumentChoices) => void;
  changeItem: (id: string, change: ItemChoice) => void;
  reset: () => void;
};

// The record without the entry when value is undefined, so that a choice that is back at the default does not count.
export function withEntry<Value>(before: Readonly<Record<string, Value>>, key: string, value: Value | undefined): Readonly<Record<string, Value>> {
  const { [key]: _, ...rest } = before;
  return value === undefined ? rest : { ...rest, [key]: value };
}

const NO_NAMES: readonly string[] = [];

// prompts: the names of the questions that ask the broker to check something. They are off by default.
export function useDocumentsReview({ set, sections, prompts = NO_NAMES, report }: { set: QuestionSet; sections: readonly SpecSection[]; prompts?: readonly string[]; report?: ReportUnsent }): DocumentsState {
  // A new list of the sections is a new build, so the choices for the old one go.
  const [held, setHeld] = useState({ sections, choices: NO_CHOICES });
  let own = held;
  if (own.sections !== sections) {
    own = { sections, choices: NO_CHOICES };
    setHeld(own);
  }
  const { choices } = own;
  const setChoices = useCallback((change: (before: typeof NO_CHOICES) => typeof NO_CHOICES) => setHeld((old) => ({ ...old, choices: change(old.choices) })), []);
  const defaults = useMemo(() => documentDefaults(set, sections, new Set(prompts)), [set, sections, prompts]);
  const base = useMemo(() => reviewDocuments(defaults, NO_CHOICES), [defaults]);
  const review = useMemo(() => reviewDocuments(defaults, choices), [defaults, choices]);
  const count = choiceCount(choices);
  useUnsent(count > 0, report, count);
  const hasTimes = Object.values(choices.documents).some(({ statuses, recordType }) => statuses !== undefined || recordType !== undefined);
  const changeDocument = useCallback<DocumentsState["changeDocument"]>((kind, change) => setChoices((before) => ({ ...before, documents: { ...before.documents, [kind]: change(before.documents[kind]) } })), [setChoices]);
  const changeItem = useCallback<DocumentsState["changeItem"]>((id, change) => setChoices((before) => ({ ...before, items: { ...before.items, [id]: { ...before.items[id], ...change } } })), [setChoices]);
  const reset = useCallback(() => setChoices(() => NO_CHOICES), [setChoices]);
  return { set, review, base, itemChoices: choices.items, count, hasTimes, changeDocument, changeItem, reset };
}
