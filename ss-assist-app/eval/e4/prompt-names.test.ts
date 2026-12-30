import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import baseJson from "../../src/domain/build/new-scheme-set.json";
import { CONTROL_TYPES } from "../../src/domain/question-set/control-types";
import { buildChecklistFixedPart } from "../../src/worker/prompts/build-checklist";
import { buildCorrectFixedPart } from "../../src/worker/prompts/build-correct";
import { buildSuggestFixedPart } from "../../src/worker/prompts/build-suggest";
import { buildPageFixedPart } from "../../src/worker/prompts/build-page";
import { buildPlanFixedPart } from "../../src/worker/prompts/build-plan";
import { buildSectionsFixedPart } from "../../src/worker/prompts/build-sections";
import expectedJson from "./expected-set.json";

// The prompts must not hold the answers of E4 (slice 11 Task 29). The source files of the SchemeServe rules use the
// product of E4 as their example, so a rule can carry an answer of the expected set into a prompt: a form name, a page
// title, or an option.
//
// The search ignores case. It finds an answer in two forms:
// - as a name: one word of the text holds it, such as "BoatHullValue" for HullValue.
// - as words: the text holds its words in order, such as "hull value".
// An answer is given when the specification or the base set has it in the same form. The model sees it there anyway.

type Item = { formName: string; options?: { value: string | null }[] | null; columns?: Item[] | null };
type Json = { questionPages: { pageTitle: string; questions: Item[] }[] };

function answersOf({ questionPages }: Json): string[] {
  const ofItem = ({ formName, options, columns }: Item): string[] => [formName, ...(options ?? []).flatMap(({ value }) => value ?? []), ...(columns ?? []).flatMap(ofItem)];
  return questionPages.flatMap(({ pageTitle, questions }) => [pageTitle, ...questions.flatMap(ofItem)]);
}

// The words of a text in lower case, split on capitals: "MPHullSI" gives mp, hull, and si.
const wordsOf = (text: string) => (text.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|[0-9]+/g) ?? []).map((word) => word.toLowerCase());
const phrase = (text: string) => ` ${wordsOf(text).join(" ")} `;

type Text = { names: { words: string; joined: string }[]; words: string };

// A sentence end or a quote mark ends a run of words, so two sentences do not make an answer together.
function textOf(text: string): Text {
  const names = [...new Set(text.match(/[A-Za-z0-9]+/g) ?? [])].map((name) => ({ words: phrase(name), joined: name.toLowerCase() }));
  return { names, words: text.split(/[.!?:;](?=\s|$)|["|\n]/).map(phrase).join("|") };
}

function asName({ names }: Text, answer: string): boolean {
  const joined = wordsOf(answer).join("");
  const isOneWord = wordsOf(answer).length === 1;
  return names.some((name) => name.words.includes(phrase(answer)) || (!isOneWord && name.joined.includes(joined)));
}
const asWords = ({ words }: Text, answer: string) => words.includes(phrase(answer));

const GIVEN = textOf([readFileSync(new URL("specification.txt", import.meta.url), "utf8"), ...answersOf(baseJson as unknown as Json)].join("\n|"));
// An answer with no letter, such as the option "5", is not a sign of a leak.
const ANSWERS = [...new Set(answersOf(expectedJson as unknown as Json))].filter((answer) => /[a-z]/i.test(answer));

// Core itself uses the control types "Client.ContactName" and "Standard.ContactName", and the schema of the section call
// lists them. So the search leaves out each control type that has a dot.
const DOTTED_TYPES = CONTROL_TYPES.filter((type) => type.includes("."));

// The answers that a prompt can hold, each with the reason.
const EXCEPTIONS: Readonly<Record<string, string>> = {
  "- Select -": "The rule no-prompt-option names this text to forbid it as an option.",
};

function answersIn(prompt: string): string[] {
  const text = textOf(DOTTED_TYPES.reduce((left, type) => left.replaceAll(type, "|"), prompt));
  return ANSWERS.filter((answer) => (asName(text, answer) && !asName(GIVEN, answer)) || (asWords(text, answer) && !asWords(GIVEN, answer)));
}

const PROMPTS = [
  ["the plan call", buildPlanFixedPart()],
  ["the section call", buildPageFixedPart()],
  ["the correction call", buildCorrectFixedPart()],
  ["the suggestion call", buildSuggestFixedPart()],
  ["the call that finds the sections", buildSectionsFixedPart()],
  ["the call that reads the questions of a text", buildChecklistFixedPart()],
] as const;

describe.each(PROMPTS)("the prompt of %s", (_name, prompt) => {
  it("holds no answer that only the expected set of E4 gives", () => {
    expect(answersIn(prompt).filter((answer) => !(answer in EXCEPTIONS))).toEqual([]);
  });

  it("names no insurer of the source files", () => {
    for (const insurer of ["SCOR", "Aviva"]) expect(prompt.toLowerCase()).not.toMatch(new RegExp(`\\b${insurer.toLowerCase()}\\b`));
  });
});

describe("the prompt of the suggestion call", () => {
  // An example of one of the seven cases would give the model the answer that E4 counts.
  it("names none of the seven cases that E4 counts", () => {
    expect(buildSuggestFixedPart()).not.toMatch(/employ|demoli|derelict|watertight|nightclub|illegal|renovat|unoccup|ireland|territor|countr|limit of|liability/i);
  });
});

describe("the test itself", () => {
  const hidden = ANSWERS.filter((answer) => !asName(GIVEN, answer) && !asWords(GIVEN, answer));

  it("finds each answer that is not given, in any case, inside a longer word, and as words", () => {
    expect(hidden.length).toBeGreaterThan(20);
    for (const answer of hidden) {
      for (const text of [`Use "${answer}" here.`, `Use "${answer.toUpperCase()}" here.`, `the ${wordsOf(answer).join(" ")} of it`]) {
        expect(answersIn(text), text).toContain(answer);
      }
      if (/^[A-Z][A-Za-z0-9]*$/.test(answer)) expect(answersIn(`Main${answer}`), answer).toContain(answer);
    }
  });

  it("finds MP as a whole word only", () => {
    expect(ANSWERS).toContain("MP");
    for (const text of ["MP", "an mp here", "MP_Hull", "MPHull"]) expect(answersIn(text), text).toContain("MP");
    for (const text of ["example", "Compare", "MultiPage", "EMPTY"]) expect(answersIn(text), text).not.toContain("MP");
  });

  it("has no exception that no prompt needs", () => {
    const found = new Set(PROMPTS.flatMap(([, prompt]) => answersIn(prompt)));
    for (const [answer, reason] of Object.entries(EXCEPTIONS)) expect([found.has(answer), reason.trim() !== ""], answer).toEqual([true, true]);
  });
});
