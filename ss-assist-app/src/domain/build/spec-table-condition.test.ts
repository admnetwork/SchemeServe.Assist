import { describe, expect, it } from "vitest";
import { rows, sectionsOf } from "../../../test/spec-kennel";
import { specChecklist } from "./spec-checklist";
import { withTextReads, type ListedQuestion } from "./spec-checklist-text";
import { tableConditions } from "./spec-table-condition";

// The condition of a table in the text beside it (slice 11 Task 33). Synthetic values only.

const ASKED = rows("K1 | Does the kennel board dogs? | Yes/No | Yes | ", "K2 | Number of walks | Number | Yes | ");
const read = (text: string) => {
  const { sections } = specChecklist(sectionsOf(`${ASKED}\n${text}\n`));
  return tableConditions(sections[0]!, sections[0]!.items);
};
const KNOWN = { itemId: "section-1/item:1", answers: ["Yes"] };

describe("tableConditions", () => {
  it.each(["Show the table only if K1 is Yes.", "The dog list applies where K1 is Yes.", "If K1 is Yes, then we also want a list of the dogs, with their names."])("reads a sentence that names the question and its answer: %s", (text) => {
    expect(read(text)).toEqual([{ text, shownBy: KNOWN }]);
  });

  it.each(["Show the table only when the kennel has dogs.", "Complete the list unless K1 is No.", "If so, we want a table of the dogs."])("is not certain of other words: %s", (text) => {
    expect(read(text)).toEqual([{ text, shownBy: null }]);
  });

  it("reads a question with its system ID after it, and only when both agree", () => {
    const asked = "| Question | Answer type | Required | System ID |\n| --- | --- | --- | --- |\n| Does the kennel board dogs? | Yes/No | Yes | BoardsDogs |\n";
    const shownBy = (id: string) => {
      const [section] = specChecklist(sectionsOf(`${asked}\nShow the table only if “Does the kennel board dogs” (system ID ${id}) is Yes.\n`)).sections;
      return tableConditions(section!, section!.items).map((one) => one.shownBy);
    };
    expect(shownBy("BoardsDogs")).toEqual([KNOWN]);
    expect(shownBy("BoardsCats")).toEqual([null]);
  });

  it.each([
    "If a dog is ill, say so in the table.",
    "If there are no dogs, leave the table empty.",
    "If the list has a dog that bites, refer the table to an underwriter.",
    "Show the total of the table only if K1 is Yes.",
    "The table is optional.",
    "Give the name of the vet if K1 is Yes.",
    "If K1 is Yes, give the name of the vet that is in the table.",
  ])("reads no condition of a table in: %s", (text) => {
    expect(read(text)).toEqual([]);
  });

  describe("after a question", () => {
    const listed = (quote: string, type: string): ListedQuestion => ({ quote, text: quote, type, options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" });
    const after = (question: string, type: string) => {
      const sections = sectionsOf(`We ask about the dogs. ${question} If so, we want a table that shows the name\nand the age of each dog.\n`);
      const checklist = withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions: [listed(question, type)] } });
      return tableConditions(checklist.sections[0]!, checklist.sections[0]!.items);
    };

    it("takes \"If so\" for the answer Yes of the question directly before", () => {
      expect(after("Does the kennel board dogs?", "yes/no")).toEqual([{ text: "Does the kennel board dogs? If so, we want a table that shows the name and the age of each dog.", shownBy: KNOWN }]);
    });

    it("is not certain when that question is not a yes/no question", () => {
      expect(after("Which dogs are boarded?", "text")).toMatchObject([{ shownBy: null }]);
    });
  });
});
