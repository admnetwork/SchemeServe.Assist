import { describe, expect, it } from "vitest";
import { addTable, item } from "../../../test/spec-build";
import { kennel, q, rows, sectionsOf } from "../../../test/spec-kennel";
import { specChecklist } from "./spec-checklist";
import { withTextReads, type ListedQuestion } from "./spec-checklist-text";
import { compareBuild } from "./spec-compare";

// A total on a page of the policy, when the build asks the same amount in each item of a table (slice 11 Task 35). Synthetic values only.

const listed = (quote: string, text: string): ListedQuestion => ({ quote, text, type: "number", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" });
const dogs = addTable("PageKennel", "Dogs", [], { text: "Dogs", columns: [item("Name", { text: "Dog name" }), item("Cost", { text: "What is the food cost for this dog?", controlType: "Money" })] });
const TOTAL = "What is the total food cost for all dogs?";
const unsureOf = (total: object, questions = [listed("the food cost", "Food cost")], text = "We ask for the food cost of a dog.") => {
  const sections = sectionsOf(`${text}\n`);
  const checklist = withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions } });
  return compareBuild(checklist, kennel({ operations: [dogs, total] }))[0]!.unsure;
};
const total = q("TotalCost", TOTAL, "Money");

describe("a total that the specification does not ask for", () => {
  it("is an extra question with the question of the table, and it is no longer a possible match of that question", () => {
    const unsure = unsureOf(total);
    expect(unsure.filter(({ why }) => why === "total")).toEqual([{ why: "total", item: null, built: [{ name: "TotalCost", text: TOTAL }], totalOf: { text: "What is the food cost for this dog?", tableText: "Dogs" } }]);
    expect(unsure.filter((one) => one.item !== null).flatMap(({ built }) => built.map(({ name }) => name))).toEqual(["Dogs_Cost"]);
  });

  it.each([
    ["the specification asks for the total", total, [listed("the food cost", "Food cost"), listed("the total food cost", "Total food cost")], "We ask for the food cost of a dog and the total food cost."],
    ["the amount is of another thing", q("TotalCost", "Total vet cost for all dogs", "Money"), [listed("the food cost", "Food cost")], "We ask for the food cost of a dog."],
    ["it is no number", q("TotalCost", TOTAL, "Text"), [listed("the food cost", "Food cost")], "We ask for the food cost of a dog."],
    ["the question does not say that it is a total", q("TotalCost", "Food cost", "Money"), [listed("the food cost", "Food cost")], "We ask for the food cost of a dog."],
  ] as const)("is no such question when %s", (_name, question, questions, text) => {
    expect(unsureOf(question, [...questions], text).some(({ why }) => why === "total")).toBe(false);
  });

  it("stays an extra question of a table of questions, as a fault", () => {
    const checklist = specChecklist(sectionsOf(rows("K1 | Dog name | Text | Yes | ", "K2 | Food cost | Money | Yes | ")));
    const table = addTable("PageKennel", "Dogs", [], { text: "Dogs", columns: [item("Name", { text: "Dog name" }), item("Cost", { text: "Food cost", controlType: "Money" })] });
    expect(compareBuild(checklist, kennel({ operations: [table, total] }))[0]!.faults).toContainEqual({ kind: "invented", name: "TotalCost", text: TOTAL });
  });
});
