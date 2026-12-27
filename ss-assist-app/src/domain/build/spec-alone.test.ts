import { describe, expect, it } from "vitest";
import { addTable, item } from "../../../test/spec-build";
import { checklistOf, kennel, q, rows, sectionsOf } from "../../../test/spec-kennel";
import { hasNoSubject, unclearWords } from "./spec-alone";
import { specChecklist } from "./spec-checklist";
import { withTextReads } from "./spec-checklist-text";
import { partsNotChecked } from "./spec-not-checked";

// A broker reads each question alone, so a question must say who or what it is about (slice 11 Task 35). Synthetic values only.

describe("unclearWords", () => {
  it.each([
    ["Do you own the boat?", ["you"]],
    ["Is your boat raced?", ["your"]],
    ["Is it raced?", ["it"]],
    ["If laid up, for how many weeks is it out of the water?", ["it"]],
    ["While it is laid up, are all the hatches locked?", ["it"]],
    ["Do they hold a certificate?", ["they"]],
    ["How many days have they sailed?", ["they"]],
    ["Do any of those same people sail alone?", ["those", "same"]],
    ["Details of those repairs", ["those"]],
    ["Give the details of these repairs, with the date", ["these"]],
    ["Is the winter address the same?", ["same"]],
    ["Do the same people race the boat?", ["same"]],
    ["Do you sail it alone?", ["you", "it"]],
  ])("finds the words with no noun in %s", (text, words) => {
    expect(unclearWords(text)).toEqual(words);
  });

  it.each([
    "Is the boat insured when it is laid up?",
    "While it is laid up, is the boat locked?",
    "For how many weeks has the boat been ashore, or will it be?",
    "Do the skippers hold their own certificates?",
    "The owner answers to the best of their knowledge",
    "I answer to the best of your knowledge",
    "Are all hatches locked, except those needed for air?",
    "Names of those who sail the boat",
    "Is the winter address the same as the home address?",
    "Do two or more skippers live at the same address?",
    "Have the repairs been paid, and who did those repairs?",
    "What type of mast is it?",
    "Boat name",
    "",
  ])("finds none in %s", (text) => {
    expect(unclearWords(text)).toEqual([]);
  });
});

// "What happened?" follows another question of the specification, and alone it asks about nothing.
describe("hasNoSubject", () => {
  it.each(["What happened?", "When did this happen?", "How many?", "Please give the details", "What was the reason?", "Date"])("is true for %s", (text) => {
    expect(hasNoSubject(text)).toBe(true);
  });

  it.each(["What happened to the boat?", "Date of the survey", "How many skippers?", "Skipper", "What was stolen?", ""])("is false for %s", (text) => {
    expect(hasNoSubject(text)).toBe(false);
  });
});

describe("the line for a question that a broker cannot read alone", () => {
  it("names a question of a page with no subject, and not a column, because its table says what it is about", () => {
    const table = addTable("PageKennel", "Bites", [], { text: "Bites by dogs", columns: [item("What", { text: "What happened?" })] });
    const found = partsNotChecked(checklistOf(rows("K1 | Kennel name | Text | Yes | ")), kennel({ operations: [q("Story", "What happened?", "TextArea"), table] }));
    expect(found.unclear).toEqual([{ sectionId: "section-1", words: [], questions: ["What happened?"] }]);
  });

  const body = rows("K1 | Kennel name | Text | Yes | ", "K2 | Is it heated? | Yes/No | Yes | ");
  const heated = q("HeatedYN", "Is it heated?", "YesNo");

  it("is to decide, one time for the questions of a section with the same words", () => {
    const list = checklistOf(rows("K1 | Kennel name | Text | Yes | ", "K2 | Dogs | Table | Yes | "));
    const dogs = addTable("PageKennel", "Dogs", [], { text: "Dogs", columns: [item("Name", { text: "Is it a puppy?" })] });
    const found = partsNotChecked(list, kennel({ operations: [q("KennelName", "Kennel name"), q("OwnYN", "Do you own the kennel?", "YesNo"), heated, dogs] }));
    expect(found.unclear).toEqual([
      { sectionId: "section-1", words: ["you"], questions: ["Do you own the kennel?"] },
      { sectionId: "section-1", words: ["it"], questions: ["Is it heated?", "Is it a puppy?"] },
    ]);
    expect(found.unclearGiven).toEqual([]);
    expect(found.counts.decide).toBe(found.decide.length + found.optional.length + found.notUsed.length + 2);
  });

  it("is only to compare when the specification gives the text of the question", () => {
    const found = partsNotChecked(checklistOf(body), kennel({ operations: [q("KennelName", "Kennel name"), heated] }));
    expect(found.unclear).toEqual([]);
    expect(found.unclearGiven).toEqual([{ sectionId: "section-1", words: ["it"], questions: ["Is it heated?"] }]);
    expect(found.counts.compare).toBe(1);
  });

  it("knows a given text without its note", () => {
    const found = partsNotChecked(checklistOf(rows("K1 | What happened? (refer when yes) | Text | Yes | ")), kennel({ operations: [q("Story", "What happened?")] }));
    expect([found.unclear, found.unclearGiven.map(({ questions }) => questions)]).toEqual([[], [["What happened?"]]]);
  });

  it.each([
    ["a complete question is given", "We ask about the kennel. Is it heated?\n", "Is it heated?", true],
    ["words in quotation marks are given", "Show the text \"Is it heated?\" for the kennel.\n", "Is it heated?", true],
    ["a description is not given", "We ask whether it is heated.\n", "whether it is heated", false],
  ])("knows the text that the specification gives in running text: %s", (_name, text, quote, isGiven) => {
    const sections = sectionsOf(text);
    const read = { quote, text: "Is it heated?", type: "yes/no", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" };
    const list = withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions: [read] } });
    const found = partsNotChecked(list, kennel({ operations: [heated] }));
    expect([found.unclear.length, found.unclearGiven.length]).toEqual(isGiven ? [0, 1] : [1, 0]);
  });

  it("has no text that is not a question", () => {
    expect(partsNotChecked(checklistOf(body), kennel({ operations: [q("Lead", "Tell us about it", "Title")] })).unclear).toEqual([]);
  });
});
