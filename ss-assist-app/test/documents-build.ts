import { propertyOwners } from "./property-owners-spec";
import { perfectBuild } from "./property-owners-build";
import type { SpecSection } from "../src/domain/build/spec-sections";
import type { QuestionSet } from "../src/domain/question-set/types";

// The test specification and its correct build, with some other words. Code is then not certain of some matches, and it finds no question
// for one item. With the usual words, code settles all of them (certain.ts). All texts are synthetic.

const WORDS: Readonly<Record<string, string>> = {
  "Is the property unoccupied?": "Is the property empty now?",
  "Terrorism cover required?": "Terrorism cover to include?",
  "The proposer has answered all questions honestly and to the best of their knowledge.": "The proposer has answered all questions honestly.",
};

// The build of the product gives a new property table a key column. perfectBuild has none.
export function withKey(set: QuestionSet): QuestionSet {
  for (const column of set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "Prop")!.columns) column.key = column.formName === "FP1";
  return set;
}

export function rewordedBuild(): QuestionSet {
  const set = withKey(perfectBuild());
  for (const item of set.questionPages.flatMap(({ questions }) => questions.flatMap((question) => [question, ...question.columns]))) item.text = WORDS[item.text ?? ""] ?? item.text;
  return set;
}

export const rewordedSections = (): SpecSection[] => propertyOwners().sections.map((section) => ({ ...section, text: section.text.replace("correspondence address, contact details", "correspondence address, contact information") }));
