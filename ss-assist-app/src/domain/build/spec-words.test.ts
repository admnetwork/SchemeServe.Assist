import { describe, expect, it } from "vitest";
import { kennel, list, q, rows, sectionsOf } from "../../../test/spec-kennel";
import { specChecklist } from "./spec-checklist";
import { withTextReads } from "./spec-checklist-text";
import { specWords, type WordsTarget } from "./spec-words";

// From a question or a reason to its words in the specification (slice 11 Task 35, Part D). Synthetic values only.

const TABLE = rows("K1 | Kennel size | Dropdown | Yes | Small, big", "K2 | Kennel name | Text | Yes | ");
const TEXT = "We want the breed of each dog. The breed can be mixed.\nA dog that bites is declined.\n";
const sections = sectionsOf(TABLE, TEXT);
const read = { quote: "We want the breed of each dog", text: "Breed of the dog", type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" };
const checklist = withTextReads(specChecklist(sections), sections, ["section-2"], { "section-2": { questions: [read] } });
const build = kennel({ operations: [q("Size", "Kennel size", "DropDown", list("Small", "big")), q("KennelName", "Kennel name")] }, { operations: [q("Breed", "Breed of the dog"), q("Colour", "Colour of the lead")] });

const wordsOf = (target: WordsTarget, parts = { sections, checklist, build }) =>
  specWords(parts)(target).map(({ section, marks, isCertain }) => [section.id, marks.map(({ start, end }) => section.text.slice(start, end)), isCertain]);

describe("specWords", () => {
  it("gives the quote of a question that a model read, by its form name, its text, or the id of its item", () => {
    const item = checklist.sections[1]!.items[0]!;
    const found = [["section-2", ["We want the breed of each dog"], true]];
    for (const about of ["Breed", "Breed of the dog", item.id]) expect(wordsOf({ sectionId: "section-2", about: [about] })).toEqual(found);
  });

  it("gives the row of a table of questions, and not an earlier place with the same words", () => {
    const own = sectionsOf(`The Kennel name is on the door.\n\n${TABLE}`);
    const parts = { sections: own, checklist: specChecklist(own), build };
    const [found] = specWords(parts)({ sectionId: "section-1", about: ["KennelName"] });
    expect(found).toMatchObject({ isCertain: true });
    expect(found!.section.text.slice(0, found!.marks[0]!.end)).toMatch(/K2 \| Kennel name$/);
  });

  it("adds the places of the quotes, also in another section", () => {
    expect(wordsOf({ sectionId: "section-1", about: ["Size"], quotes: ["A dog that bites is declined."] })).toEqual([
      ["section-1", ["K1 | Kennel size"], true],
      ["section-2", ["A dog that bites is declined"], true],
    ]);
  });

  it("finds a quote with no section in the whole specification", () => {
    expect(wordsOf({ quotes: ["a dog that bites"] })).toEqual([["section-2", ["A dog that bites"], true]]);
  });

  it("gives the section with no mark when the words are not there", () => {
    expect(wordsOf({ sectionId: "section-2", about: ["Colour"] })).toEqual([["section-2", [], true]]);
    expect(wordsOf({ quotes: ["the cat sleeps"] })).toEqual([]);
  });

  it("takes the place of a short quote that is nearest to the question", () => {
    const own = sectionsOf(rows("K1 | Kennel size | Dropdown | Required for farms | Small, big", "K2 | Kennel name | Text | Required for farms | "));
    const [found] = specWords({ sections: own, checklist: specChecklist(own), build })({ sectionId: "section-1", about: ["KennelName"], quotes: ["Required for farms"] });
    const [name, words] = found!.marks;
    expect(found!.marks).toHaveLength(2);
    expect(words!.start).toBe(own[0]!.text.lastIndexOf("Required for farms"));
    expect(words!.start).toBeGreaterThan(name!.end);
  });

  it("takes the words of the own row, and not the same words at the end of the row above", () => {
    const own = sectionsOf(rows("K1 | Kennel size | Dropdown | Conditional | Only for farms", "K2 | Kennel name | Text | Conditional | Only for farms", "K3 | Kennel door | Text | Yes | "));
    const find = specWords({ sections: own, checklist: specChecklist(own), build });
    const [found] = find({ sectionId: "section-1", about: ["KennelName"], quotes: ["Only for farms"] });
    expect(found!.isCertain).toBe(true);
    expect(found!.marks[1]!.start).toBe(own[0]!.text.lastIndexOf("Only for farms"));
    // The row of the door does not have the words, so the place is not certain.
    const door = specWords({ sections: own, checklist: specChecklist(own), build: kennel({ operations: [q("Door", "Kennel door")] }) });
    expect(door({ sectionId: "section-1", about: ["Door"], quotes: ["Only for farms"] })[0]!.isCertain).toBe(false);
  });

  it("says that a place is not certain when only the same words are there", () => {
    const parts = { sections, build, checklist: specChecklist(sectionsOf("", "")) };
    expect(wordsOf({ sectionId: "section-1", about: ["KennelName"] }, parts)).toEqual([["section-1", ["Kennel name"], false]]);
  });

  it("works with no checklist and no build", () => {
    expect(wordsOf({ sectionId: "section-2", quotes: ["The breed can be mixed"] }, { sections, checklist: undefined, build: undefined } as never)).toEqual([["section-2", ["The breed can be mixed"], true]]);
  });
});
