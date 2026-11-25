import type { NameEntry, NameIndex } from "../question-set/names";
import { notEvaluated, type CheckOutcome } from "./types";

// The names that Core's reserved-name and whitespace checks read. Source: ../SchemeServe.Core at 247c7db46,
// SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs (QSS).
// Core reads each question name (QSS:377, :397), and each "<question>_<column>" name of a multi-row question only
// (QSS:415-421, :440). It does not read a generated composite name.
// Core accepts a name that the last saved set has (QSS:352-368), so this list leaves out each name in savedNames.
export function newNames(index: NameIndex, savedNames: ReadonlySet<string>): NameEntry[] {
  return index.entries.filter(
    (entry) => (entry.kind === "question" || (entry.kind === "column" && entry.multiRow)) && !savedNames.has(entry.name),
  );
}

// The outcome when Assist did not read the last saved set. Without it, Assist cannot find the names that Core accepts.
export function savedNamesNotRead(): CheckOutcome {
  return notEvaluated(
    "Assist did not read the last saved set. Core accepts a name that the saved set has, so Assist cannot find the names that Core refuses.",
  );
}
