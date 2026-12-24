import { parseQuestionSet } from "../question-set/parse";
import type { QuestionSet } from "../question-set/types";
import json from "./new-scheme-set.json";

// The question set that Core gives a new scheme (slice 11 Task 22). It is the base of a specification build with no
// reference scheme, and the base of E4. The source is ../SchemeServe.Core at 8274e3ec7,
// SchemeServe.QuestionSetsApi/Models/QuestionSets/QuestionSetInput.cs:27-83 and QuestionPage.cs:46-174.

// A new copy for each caller.
export function newSchemeSet(): QuestionSet {
  const parsed = parseQuestionSet(structuredClone(json));
  // The file is a constant of the package, and a test reads it.
  if (!parsed.ok) throw new Error("The set of a new scheme does not parse.");
  return parsed.set;
}
