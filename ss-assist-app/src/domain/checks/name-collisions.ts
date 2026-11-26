import type { NameEntry, NameIndex } from "../question-set/names";
import { CALCULATION_PAGE_ID } from "../question-set/calculation-page";
import { compositeSuffixes } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import { pageLabel } from "./plain-words";

// The name collisions that make Core refuse a save. Each one repeats Core's pass over the names in Core's order.
// Source: ../SchemeServe.Core at 247c7db46. QSS is SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs.
// SER is SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs.
// Each match is case-sensitive, as Core's HashSet<string> and List<string> with the default comparer are.

// An entry whose name Core already holds, and the first entry with that name.
// addedByCore is true when the entry is a question of the calculation page that the serializer adds.
export type Collision = { entry: NameEntry; first: NameEntry; addedByCore: boolean };

function collisions(entries: readonly NameEntry[], added: ReadonlySet<NameEntry> = new Set()): Collision[] {
  const seen = new Map<string, NameEntry>();
  const found: Collision[] = [];
  for (const entry of entries) {
    const first = seen.get(entry.name);
    if (first) found.push({ entry, first, addedByCore: added.has(entry) });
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
// The list also holds the names of the calculation page that the serializer adds, after the names of the set.
// SER:917-936. The index holds these names in addedByCore.
export function serializerCollisions(index: NameIndex): Collision[] {
  const added = index.addedByCore;
  return collisions([...index.entries.filter((entry) => entry.kind !== "composite"), ...added], new Set(added));
}

// The page of an entry for a finding message. A question of the calculation page that Core adds is on no page of the set.
export function entryPage(entry: NameEntry, set: QuestionSet): string {
  if (entry.pageIndex >= set.questionPages.length) return `the calculation page that SchemeServe adds (${CALCULATION_PAGE_ID})`;
  return pageLabel(set.questionPages[entry.pageIndex], entry.pageIndex);
}

// The question or the column that Core generates a composite name for.
export function compositeOwner(entry: NameEntry): string {
  return `the ${entry.columnIndex === null ? "question" : "column"} ${entry.owner ?? ""}`;
}

// The entry for a finding message: its kind, its name, and its page.
export function describeEntry(entry: NameEntry, set: QuestionSet): string {
  const page = entryPage(entry, set);
  if (entry.kind === "composite") return `the name ${entry.name} that SchemeServe adds for ${compositeOwner(entry)} on ${page}`;
  return `the ${entry.kind} ${entry.name} on ${page}`;
}

// The pass of Core that refuses a new name: the save check or the serializer.
export type NamePass = "save-check" | "serializer";

// A name of a new question that Core holds already, the pass that refuses it, and the first entry with that name.
export type NewNameCollision = { name: string; pass: NamePass; existing: NameEntry };

// The collisions of a new question with no columns, with the form name and the control type, in the indexed set.
// The question adds its name to both passes, and its generated names to the save check only. The result does not
// depend on the place of the question, because each pass refuses a name that occurs twice anywhere.
// Do not use byName alone: it holds a name that only one pass counts, and such a name can occur twice in a set that
// Core accepts. The serializer pass also counts the calculation-page names in addedByCore. Each match is
// case-sensitive.
export function newNameCollisions(index: NameIndex, name: string, controlType: string): NewNameCollision[] {
  const generated = compositeSuffixes(controlType).map((suffix) => `${name}_${suffix}`);
  const passes: { pass: NamePass; names: readonly string[]; counts: (entry: NameEntry) => boolean }[] = [
    { pass: "save-check", names: [name, ...generated], counts: (entry) => entry.kind !== "column" || entry.multiRow },
    { pass: "serializer", names: [name], counts: (entry) => entry.kind !== "composite" },
  ];
  const found: NewNameCollision[] = [];
  for (const { pass, names, counts } of passes) {
    for (const newName of names) {
      const added = pass === "serializer" ? index.addedByCore.filter((entry) => entry.name === newName) : [];
      const existing = [...(index.byName.get(newName) ?? []), ...added].find(counts);
      if (existing) found.push({ name: newName, pass, existing });
    }
  }
  return found;
}
