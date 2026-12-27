import { describe, expect, it } from "vitest";
import { addTable, item } from "../../../test/spec-build";
import { checklistOf, fieldOf, kennel, list, q, rows, sectionsOf, when } from "../../../test/spec-kennel";
import { specChecklist } from "./spec-checklist";
import { withTextReads } from "./spec-checklist-text";
import { compareBuild } from "./spec-compare";
import { startCorrections } from "./spec-correct-loop";
import { keepGivenTexts } from "./spec-given-text";

// The text that the specification gives for a question stays exactly (Nic). Code puts it back after the model changed it (slice 11 Task 35).
// Synthetic values only.

const yes = (name: string, text: string) => q(name, text, "YesNo");
const kept = (body: string, ...operations: object[]) => {
  const { changes } = keepGivenTexts(kennel({ operations }), checklistOf(body));
  return changes.map(({ name, text }) => [name, text]);
};

describe("keepGivenTexts", () => {
  it.each([
    ["Vet cover required?", "Is vet cover required?"],
    ["Walks required?", "Is walks cover required?"],
    ["Total cost of walks in last 5 years", "Total cost of walks in the last 5 years"],
    ["Kennel name", "What is the kennel name?"],
  ])("puts back the text of the row: %s", (given, built) => {
    expect(kept(rows(`K1 | ${given} | Text | Yes | `), q("One", built))).toEqual([["One", given]]);
  });

  it("changes the text only, and never the input", () => {
    const body = rows("K1 | Kennel size | Dropdown | Yes | Small, big", "K2 | Vet cover required? | Yes/No | Conditional | Only if K1 is big");
    const build = kennel({ operations: [q("Size", "Kennel size", "DropDown", list("Small", "big")), yes("VetYN", "Is vet cover required?")], conditions: [when("Size", ["big"], "VetYN")] });
    const old = structuredClone(build);
    const { build: next, changes } = keepGivenTexts(build, checklistOf(body));
    expect(build).toEqual(old);
    expect(changes).toEqual([{ sectionId: "section-1", name: "VetYN", from: "Is vet cover required?", text: "Vet cover required?" }]);
    expect(fieldOf(next, "VetYN")).toEqual({ ...fieldOf(build, "VetYN"), text: "Vet cover required?" });
    expect({ ...next, set: null }).toEqual({ ...build, set: null });
    // A second run changes nothing.
    expect(keepGivenTexts(next, checklistOf(body)).changes).toEqual([]);
  });

  it("puts back the text of a column, also when it names the item of its row", () => {
    const body = rows("K1 | Dog name | Text | Yes | ", "K2 | Accident cover required? | Yes/No | Yes | ");
    const build = kennel({ operations: [addTable("PageKennel", "Dogs", [], { text: "Dogs", columns: [item("Name", { text: "Dog name" }), item("AccidentYN", { text: "Is accident cover required for this dog?", controlType: "YesNo" })] })] });
    const { build: next, changes } = keepGivenTexts(build, checklistOf(body));
    expect(changes.map(({ name, text }) => [name, text])).toEqual([["Dogs_AccidentYN", "Accident cover required?"]]);
    expect(fieldOf(next, "Dogs_AccidentYN")?.text).toBe("Accident cover required?");
  });

  it.each([
    ["another word", "Dog cover required?", "Is dog walk cover required?"],
    ["a word that turns it", "Vet name", "What is the previous vet name?"],
    ["not", "Vet cover required?", "Is vet cover not required?"],
    ["a missing word", "Vet cover required for a big dog?", "Is vet cover required?"],
    ["other words", "Vet cover required?", "Is cover for the vet needed?"],
  ])("changes nothing for %s", (_name, given, built) => {
    expect(kept(rows(`K1 | ${given} | Text | Yes | `), q("One", built))).toEqual([]);
  });

  it("changes nothing when two rows or two questions can be the one", () => {
    const two = rows("K1 | Vet cover required? | Yes/No | Yes | ", "K2 | Vet required? | Yes/No | Yes | ");
    expect(kept(two, yes("VetYN", "Is vet cover required?"))).toEqual([]);
    expect(kept(rows("K1 | Vet cover required? | Yes/No | Yes | "), yes("VetYN", "Is vet cover required?"), yes("VetTwoYN", "Is the vet cover required?"))).toEqual([]);
  });

  // Another question has the answer that the row asks for. The given text on the wrong question would hide it.
  it.each([
    ["a number, and a yes/no question before it", ["Dogs | Number"], [yes("DogsYN", "Are there any dogs?"), q("DogCount", "How many dogs are there?", "Number")]],
    ["a number that has other words", ["Dogs | Number"], [yes("DogsYN", "Are there any dogs?"), q("DogCount", "Number of dogs", "Number")]],
    ["a text, and a yes/no question before it", ["Bites in the last 5 years | Text"], [yes("BitesYN", "Have there been any bites in the last 5 years?"), q("Bites", "Details of bites in the last 5 years", "TextArea")]],
    ["a table, and a yes/no question before it", ["Bites | Table"], [yes("BitesYN", "Have there been any bites?"), addTable("PageKennel", "BiteList", [], { text: "Bites history", columns: [item("Date", { text: "Date of bite" })] })]],
    ["two rows with the same words", ["Vet | Text", "Cover for the vet | Yes/No"], [q("VetName", "Name of the vet"), yes("VetCoverYN", "Is there vet cover?")]],
    ["another row that the build made with a wrong type", ["Vet cover | Yes/No", "Vet | Text"], [q("VetCover", "What is the vet cover?")]],
    ["two rows of one type with the same words", ["Vet | Yes/No", "Cover for the vet | Yes/No"], [yes("VetCoverYN", "Is there vet cover?")]],
    ["a type that code does not know, and another candidate", ["Dogs | As agreed"], [yes("DogsYN", "Are there any dogs?"), q("DogCount", "How many dogs are there?", "Number")]],
  ])("changes nothing for %s", (_name, asked, operations) => {
    const body = rows(...asked.map((one, index) => `K${index + 1} | ${one} | Yes | `));
    expect(kept(body, ...operations)).toEqual([]);
  });

  it("keeps the count of a build that asks for it after a yes/no question", () => {
    const checklist = checklistOf(rows("K1 | Dogs | Number | Yes | "));
    const build = kennel({ operations: [yes("DogsYN", "Are there any dogs?"), q("DogCount", "How many dogs are there?", "Number")], conditions: [when("DogsYN", ["Yes"], "DogCount")] });
    const state = startCorrections(build, checklist);
    expect([fieldOf(state.build, "DogsYN")?.text, state.next]).toEqual(["Are there any dogs?", null]);
  });

  it("puts the text on the question with the type of the row, when another question has the same words", () => {
    expect(kept(rows("K1 | Dogs | Yes/No | Yes | "), yes("DogsYN", "Are there any dogs?"), q("DogCount", "How many dogs are there?", "Number"))).toEqual([["DogsYN", "Dogs"]]);
  });

  it.each([
    ["**Vet cover** required?", "Is vet cover required?", "Vet cover required?"],
    ["Vet cover<br>required?", "Is vet cover required?", "Vet cover required?"],
    ["Vet cover required?*", "Is vet cover required?", "Vet cover required?"],
    ["_Vet_ &amp; walks required?", "Are vet & walks required?", "Vet & walks required?"],
    ["Grade II* kennel?", "Is there a Grade II* kennel?", "Grade II* kennel?"],
  ])("writes the text with no Markdown signs: %s", (given, built, text) => {
    const body = rows(`K1 | ${given} | Yes/No | Yes | `);
    const build = kennel({ operations: [yes("VetYN", built)] });
    const { build: next, changes } = keepGivenTexts(build, checklistOf(body));
    expect(changes.map((change) => change.text)).toEqual([text]);
    // The compare knows the clean text of the row.
    expect(compareBuild(checklistOf(body), next)[0]).toMatchObject({ matches: [{ name: "VetYN" }], unsure: [] });
  });

  it("leaves a note where it is, and does not add one that the build left out", () => {
    const body = rows("K1 | Vet cover required? (refer when yes) | Yes/No | Yes | ", "K2 | Vet name | Text | Yes | ");
    expect(kept(body, yes("VetYN", "Is vet cover required?"), q("Vet", "Vet name (the usual vet)"))).toEqual([["VetYN", "Vet cover required?"]]);
  });

  describe("in a running text", () => {
    const listed = (quote: string, text: string) => ({ quote, text, type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" });
    const run = (text: string, quote: string, read: string, built: string, changes: { start: number; end: number; text: string }[] = []) => {
      const sections = sectionsOf(text);
      const checklist = withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions: [listed(quote, read)] } }, changes as never);
      return keepGivenTexts(kennel({ operations: [q("One", built)] }), checklist).changes.map((change) => change.text);
    };

    it("puts back a complete question, and words in quotation marks that are the text to show", () => {
      expect(run("We care for old dogs. Any dogs over 10 years old?\n", "Any dogs over 10 years old?", "Are there any dogs over 10 years old?", "Are there any dogs over 10 years old?")).toEqual(["Any dogs over 10 years old?"]);
      expect(run('Use the text "Vet on call" for this question.\n', 'Use the text "Vet on call" for this question', "Is a vet on call?", "Is there a vet on call?")).toEqual(["Vet on call"]);
    });

    it("leaves a text that the specification only describes, and other words in quotation marks", () => {
      expect(run("Ask if the vet is on call.\n", "Ask if the vet is on call", "Is the vet on call?", "Is the vet on call at night?")).toEqual([]);
      expect(run('Ask if it has a "flat roof".\n', 'Ask if it has a "flat roof"', "Is it a flat roof?", "Is there a flat roof?")).toEqual([]);
    });

    it("leaves words in quotation marks that are an answer", () => {
      expect(run('Ask what help is needed, with the words "Vet visits" as an answer.\n', 'Ask what help is needed, with the words "Vet visits" as an answer', "Which vet visits are needed?", "Are there any vet visits?")).toEqual([]);
    });

    it("keeps the certain match, so a lost answer stays a fault", () => {
      const sections = sectionsOf("Size of dog? Small, medium or large.\n");
      const read = { ...listed("Size of dog?", "What is the size of the dog?"), type: "one of a list", options: ["Small", "medium", "large"], optionsQuote: "Small, medium or large" };
      const checklist = withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions: [read] } });
      const before = kennel({ operations: [q("Size", "What is the size of the dog?", "DropDown", list("Small", "large"))] });
      const { build: after, changes } = keepGivenTexts(before, checklist);
      const found = (build: typeof before) => compareBuild(checklist, build).map(({ matches, faults, unsure }) => [matches.length, faults.map(({ kind }) => kind), unsure.length]);
      expect(found(before)).toEqual([[1, ["options"], 0]]);
      expect(found(after)).toEqual(found(before));
      expect(changes.map(({ text }) => text)).toEqual(["Size of dog?"]);
      // The build can have the given text already.
      expect(found(kennel({ operations: [q("Size", "Size of dog?", "DropDown", list("Small", "large"))] }))).toEqual(found(before));
    });

    it("gives the text of a question to its own item only, when a sentence names another question", () => {
      const quote = 'When the answer to the question "Dog kept" is Yes, ask for the breed';
      const sections = sectionsOf(`${quote}.\n`);
      const checklist = withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions: [listed(quote, "What is the breed of the dog?")] } });
      const [compared] = compareBuild(checklist, kennel({ operations: [q("Kept", "Dog kept")] }));
      expect(compared!.matches).toEqual([]);
    });

    it("leaves a question that is not clear alone, when the build made it clear", () => {
      expect(run("We look at each kennel. Is it heated?\n", "Is it heated?", "Is the kennel heated?", "Is the kennel heated?")).toEqual([]);
    });
  });

  it("changes nothing when a later sentence of the specification changes the question", () => {
    const checklist = checklistOf(rows("K1 | Vet cover required? | Yes/No | Yes | "));
    const [section] = checklist.sections;
    const changed = { ...checklist, sections: [{ ...section!, items: section!.items.map((one) => ({ ...one, changed: { text: "Ask for the vet of each dog.", before: "" } })) }] };
    expect(keepGivenTexts(kennel({ operations: [yes("VetYN", "Is vet cover required?")] }), changed).changes).toEqual([]);
  });

  it("runs before the other changes of code, and keeps its record", () => {
    const checklist = checklistOf(rows("K1 | Vet cover required? | Yes/No | Optional | "));
    const state = startCorrections(kennel({ operations: [yes("VetYN", "Is vet cover required?")] }), checklist);
    expect(state.texts).toEqual([{ sectionId: "section-1", name: "VetYN", from: "Is vet cover required?", text: "Vet cover required?" }]);
    // The match is now certain, so the specification also decides about required.
    expect(fieldOf(state.build, "VetYN")).toMatchObject({ text: "Vet cover required?", required: false });
    expect(startCorrections(state.build, checklist, state).texts).toEqual(state.texts);
  });
});
