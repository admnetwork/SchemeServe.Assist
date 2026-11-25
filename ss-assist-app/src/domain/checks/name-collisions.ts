import type { NameEntry, NameIndex } from "../question-set/names";

// The name collisions that make Core refuse a save. Each one repeats Core's pass over the names in Core's order.
// Source: ../SchemeServe.Core at 247c7db46. QSS is SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs.
// SER is SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs.
// Each match is case-sensitive, as Core's HashSet<string> and List<string> with the default comparer are.

// An entry whose name Core already holds, and the first entry with that name.
export type Collision = { entry: NameEntry; first: NameEntry };

function collisions(entries: readonly NameEntry[]): Collision[] {
  const seen = new Map<string, NameEntry>();
  const found: Collision[] = [];
  for (const entry of entries) {
    const first = seen.get(entry.name);
    if (first) found.push({ entry, first });
    else seen.set(entry.name, entry);
  }
  return found;
}

// The collisions of the save check, ValidateQuestionSet. One HashSet holds each question name, each generated name,
// and the column names of a multi-row question only. A failed Add on a question or a column name is a uniqueness
// error (QSS:383-395, :427-437). A failed Add on a generated name is a composite conflict (QSS:403-413, :446-456).
export function saveCheckCollisions(index: NameIndex): Collision[] {
  return collisions(index.entries.filter((entry) => entry.kind !== "column" || entry.multiRow));
}

// The duplicates that the serializer finds when it writes the template. One List holds each question name and the
// column names of every question with columns, of any type. Generated names are not in it. SER:954-957, :1094-1105.
export function serializerCollisions(index: NameIndex): Collision[] {
  return collisions(index.entries.filter((entry) => entry.kind !== "composite"));
}

// The place of an entry for a finding message. The numbers start at 1.
export function place(entry: NameEntry): string {
  const column = entry.columnIndex === null ? "" : `, column ${entry.columnIndex + 1}`;
  return `page ${entry.pageIndex + 1}, question ${entry.questionIndex + 1}${column}`;
}

// The entry for a finding message: its kind and its place.
export function describeEntry(entry: NameEntry): string {
  if (entry.kind === "composite") return `the name that Core generates for "${entry.owner ?? ""}" at ${place(entry)}`;
  return `the ${entry.kind} at ${place(entry)}`;
}

// The text with its first letter in upper case, for the start of a sentence.
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
