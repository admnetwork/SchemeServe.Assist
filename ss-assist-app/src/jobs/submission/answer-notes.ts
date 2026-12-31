import { rowName } from "../../domain/quote/quote-answers";
import type { AfterAnswer } from "../../domain/quote/quote-proposal";
import { titleOf } from "./question-list";
import type { Ingest } from "./useIngest";

// The question text and the quotes of each answer of the proposal (Q7 of slice 19). The values before and after come from the
// step, never from here. The texts are in memory only.

export type AnswerNote = { title: string | null; quotes: string[] };

// The note of each answer name, by its key (noteKey).
export type AnswerNotes = ReadonlyMap<string, AnswerNote>;

const noteKey = (name: string) => rowName(name).toLowerCase();

type NotesInput = Partial<Pick<Ingest, "questions" | "review" | "reviewRows">>;

// A quote stands beside a fact that gave its value to a question, and beside a decision that Clef or code closed. A fact
// whose value the person replaced gives no quote, because the quote does not say what the answer says.
export function answerNotes({ questions = [], review = null, reviewRows = [] }: NotesInput): AnswerNotes {
  const notes = new Map<string, AnswerNote>();
  const noteOf = (name: string): AnswerNote => {
    const key = noteKey(name);
    const known = notes.get(key) ?? { title: null, quotes: [] };
    notes.set(key, known);
    return known;
  };
  for (const row of questions.flatMap((page) => page.rows)) {
    for (const part of row.parts) {
      const title = part.label === null ? titleOf(row) : `${titleOf(row)}, ${part.label}`;
      for (const name of [part.name, ...(part.copies ?? [])]) noteOf(name).title = title;
    }
    noteOf(row.name).title = titleOf(row);
  }
  const quote = (name: string | null, text: string) => {
    if (name === null || text === "") return;
    const { quotes } = noteOf(name);
    if (!quotes.includes(text)) quotes.push(text);
  };
  for (const fact of (review?.pages ?? []).flatMap((page) => page.facts)) if (!fact.changedByYou) quote(fact.cellName ?? fact.formName, fact.excerpt);
  for (const { decision, view } of reviewRows) {
    for (const answer of decision.closed?.answers ?? []) for (const { text } of view.quotes) quote(answer.name, text);
  }
  return notes;
}

// The sources whose value does not come from the submission. The person can choose a value that the quote contradicts, so a value
// of the person has no quote.
const NOT_FROM_SUBMISSION: readonly AfterAnswer["source"][] = ["default", "case", "convention", "request", "person"];

export function noteOfAnswer(notes: AnswerNotes, name: string, source: AfterAnswer["source"] | undefined): AnswerNote {
  const note = notes.get(noteKey(name)) ?? { title: null, quotes: [] };
  return source === undefined || NOT_FROM_SUBMISSION.includes(source) ? { ...note, quotes: [] } : note;
}
