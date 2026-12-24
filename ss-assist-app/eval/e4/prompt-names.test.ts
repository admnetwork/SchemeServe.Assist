import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import baseJson from "../../src/domain/build/new-scheme-set.json";
import { CONTROL_TYPES } from "../../src/domain/question-set/control-types";
import { buildPageFixedPart } from "../../src/worker/prompts/build-page";
import { buildPlanFixedPart } from "../../src/worker/prompts/build-plan";
import expectedJson from "./expected-set.json";

// The prompts must not hold the answers of E4 (slice 11 Task 29). The source files of the SchemeServe rules use the
// product of E4 as their example, so a rule can carry a form name of the expected set into a prompt.
//
// A name counts as a word of the prompt with the same case. So "claims" in a sentence is not the name "Claims".

type Item = { formName: string; columns?: Item[] };
type Json = { questionPages: { questions: Item[] }[] };

const specification = readFileSync(new URL("specification.txt", import.meta.url), "utf8");

// Each form name of a set: a question, a column, and the joined name of a column.
function namesOf({ questionPages }: Json): string[] {
  return questionPages.flatMap(({ questions }) =>
    questions.flatMap(({ formName, columns = [] }) => [formName, ...columns.flatMap((column) => [column.formName, `${formName}_${column.formName}`])]),
  );
}

function wordsOf(text: string): Set<string> {
  return new Set(text.match(/[A-Za-z0-9_]+/g) ?? []);
}

// The names that only the expected set gives.
const given = new Set([...namesOf(baseJson as unknown as Json), ...wordsOf(specification)]);
const ANSWERS = [...new Set(namesOf(expectedJson as unknown as Json))].filter((name) => !given.has(name));

// One exception: the word "ContactName" is also a part of the control types "Client.ContactName" and
// "Standard.ContactName". Core itself uses them, and the schema of the section call lists them. So the test removes each
// control type that has a dot before it looks for a name. The word alone still counts as an answer.
const DOTTED_TYPES = CONTROL_TYPES.filter((type) => type.includes("."));

function answersIn(prompt: string): string[] {
  const words = wordsOf(DOTTED_TYPES.reduce((text, type) => text.replaceAll(type, " "), prompt));
  return ANSWERS.filter((name) => words.has(name));
}

describe.each([
  ["the plan call", buildPlanFixedPart()],
  ["the section call", buildPageFixedPart()],
])("the prompt of %s", (_name, prompt) => {
  it("holds no form name that only the expected set of E4 gives", () => {
    expect(answersIn(prompt)).toEqual([]);
  });

  it("names no insurer of the source files", () => {
    for (const insurer of ["SCOR", "Aviva"]) expect(prompt).not.toContain(insurer);
  });
});

describe("the test itself", () => {
  it("finds an answer in a prompt, as a question, a column, and a joined name", () => {
    expect(ANSWERS.length).toBeGreaterThan(30);
    for (const name of ANSWERS) expect(answersIn(`Use "${name}" here.`)).toContain(name);
  });
});
