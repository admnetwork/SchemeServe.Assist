import { describe, expect, it } from "vitest";
import { addTable, item } from "../../../test/spec-build";
import { checklistOf, correction, kennel, q, rows, sectionsOf, triggersOf, when, type Condition } from "../../../test/spec-kennel";
import { specChecklist } from "./spec-checklist";
import { withTextReads, type ListedQuestion } from "./spec-checklist-text";
import { compareBuild, leftOutConditions } from "./spec-compare";
import { correctionInput } from "./spec-correct-input";
import { sendableFaults, parseCorrectionReply } from "./spec-correct";
import { openFaults, recordCorrection, startCorrections } from "./spec-correct-loop";
import { partsNotChecked } from "./spec-not-checked";

// The condition of a table that the build lost (slice 11 Task 33). The sentence stands beside the table, so no row of the checklist has it.
// Synthetic values only.

const FIRST = rows("K1 | Does the kennel board dogs? | Yes/No | Yes | ", "K2 | Kennel name | Text | Yes | ");
const DOGS = rows("K3 | Name of the dog | Text | Yes | ", "K4 | Age of the dog | Number | Yes | ");
const SENTENCE = "Show the table only if “Does the kennel board dogs” is Yes.";
const bodies = (sentence = SENTENCE) => [FIRST, `${DOGS}\nThe table is optional. ${sentence}\n`];
const BOARDS = q("BoardsDogs", "Does the kennel board dogs?", "YesNo");
const table = (name = "Dogs", ...columns: ReturnType<typeof item>[]) =>
  addTable("PageKennel", name, [], { text: name, controlType: "TableControl", required: false, columns: columns.length > 0 ? columns : [item("Name", { text: "Name of the dog", required: false }), item("Age", { text: "Age of the dog", controlType: "Number", required: false })] });
const build = (conditions: Condition[] = [], tables = [table()], first = [BOARDS, q("KennelName", "Kennel name")]) => kennel({ operations: first }, { operations: tables, conditions });
const judge = (built: ReturnType<typeof build>, sentence?: string) => {
  const { faults, notChecked } = compareBuild(checklistOf(...bodies(sentence)), built)[1]!;
  return { faults: faults.filter(({ kind }) => kind === "condition"), lines: notChecked.filter(({ what }) => what === "condition").map(({ name, text }) => [name, text]) };
};
const NONE = { faults: [], lines: [] };

describe("a certain condition of a table", () => {
  it("is a fault when the table always shows", () => {
    expect(judge(build())).toMatchObject({ faults: [{ kind: "condition", why: "none", itemId: "Dogs", name: "Dogs", asked: SENTENCE, reasons: [] }], lines: [] });
  });

  it("is a fault when Assist could not build it", () => {
    expect(judge(build([when("NoSuchQuestion", ["Yes"], "Dogs")])).faults).toMatchObject([{ why: "not-built", name: "Dogs", reasons: [expect.stringContaining("NoSuchQuestion")] }]);
  });

  it("is no fault when the table has it, or each of its columns", () => {
    expect(judge(build([when("BoardsDogs", ["Yes"], "Dogs")]))).toEqual(NONE);
    expect(judge(build([when("BoardsDogs", ["Yes"], "Dogs_Name", "Dogs_Age")])).faults).toEqual([]);
  });

  it("is a line when the table shows for another answer", () => {
    expect(judge(build([when("BoardsDogs", ["No"], "Dogs")]))).toEqual({ faults: [], lines: [["Dogs", expect.stringContaining(SENTENCE)]] });
  });

  it("is a line when the build has no certain match for the question, or for the rows of the table", () => {
    expect(judge(build([], [table()], [q("Boarding", "Dogs boarded at the kennel", "YesNo")]))).toMatchObject({ faults: [], lines: [["Dogs", expect.stringContaining(SENTENCE)]] });
    expect(judge(build([], [table("Cats", item("Colour", { text: "Colour of the cat", required: false }))]))).toMatchObject({ faults: [], lines: [["Cats", expect.stringContaining(SENTENCE)]] });
  });

  it("is a line when the question is a column of the table", () => {
    expect(judge(build(), "Show the table only if K4 is 3.")).toMatchObject({ faults: [], lines: [["Dogs", expect.stringContaining("K4 is 3")]] });
    const own = `${rows("K3 | Is the dog ill? | Yes/No | Yes | ")}\nShow the table only if K3 is Yes.\n`;
    const [, section] = compareBuild(checklistOf(FIRST, own), build([], [table("Dogs", item("Ill", { text: "Is the dog ill?", controlType: "YesNo", required: false }))]));
    expect([section!.faults, section!.notChecked.map(({ what }) => what)]).toEqual([[], expect.arrayContaining(["condition"])]);
  });

  it("belongs to the table that has the rows when the section built two", () => {
    const cats = table("Cats", item("Colour", { text: "Colour of the cat", required: false }));
    expect(judge(build([], [table(), cats])).faults).toMatchObject([{ name: "Dogs" }]);
    expect(judge(build([when("BoardsDogs", ["Yes"], "Dogs")], [table(), cats]))).toEqual(NONE);
  });
});

describe("words that code cannot read for certain", () => {
  const VAGUE = "Show the table only when the kennel has dogs.";
  it("are a line for the person, and the line is in the list of the decisions", () => {
    const built = build();
    expect(judge(built, VAGUE)).toEqual({ faults: [], lines: [["Dogs", expect.stringContaining(VAGUE)]] });
    expect(partsNotChecked(checklistOf(...bodies(VAGUE)), built).decide).toContainEqual(expect.objectContaining({ name: "Dogs", lines: [expect.stringContaining(VAGUE)] }));
  });

  it("are no line when a table of the section has a condition", () => {
    expect(judge(build([when("BoardsDogs", ["Yes"], "Dogs")]), VAGUE)).toEqual(NONE);
  });

  it.each(["", "If a dog is ill, say so in the table.", "If there are no dogs, leave the table empty."])("give nothing for: %s", (sentence) => {
    expect(judge(build(), sentence)).toEqual(NONE);
  });
});

describe("a table that a model read in a text", () => {
  const listed = (quote: string, text: string, type: string, conditionQuote = ""): ListedQuestion => ({ quote, text, type, options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote, conditionQuestion: "", conditionAnswers: [], placeQuote: "" });
  const sections = sectionsOf("Does the kennel board dogs? If so, we want a register table that shows the name and the age.\n");
  const checklist = withTextReads(specChecklist(sections), sections, ["section-1"], { "section-1": { questions: [listed("Does the kennel board dogs?", "Does the kennel board dogs?", "yes/no"), listed("we want a register table", "Register table", "table", "If so")] } });
  const lines = (tableText: string, conditions: Condition[] = []) => {
    const built = kennel({ operations: [BOARDS, table(tableText, item("Called", { text: "Called", required: false }), item("Years", { text: "Years", controlType: "Number", required: false }))], conditions });
    const own = compareBuild(checklist, built)[0]!.notChecked.filter(({ text }) => text.includes("If so, we want")).map(({ name }) => name);
    return [own, leftOutConditions(checklist, built).map(({ text }) => text)];
  };

  it("has exactly one line when the build lost its condition, also when no question of the build is like it", () => {
    expect(lines("Animals")).toEqual([["Animals"], []]);
    expect(lines("Register")).toEqual([[], ["Register table"]]);
  });

  it("has no line when the build has the condition", () => {
    expect(lines("Animals", [when("BoardsDogs", ["Yes"], "Animals")])).toEqual([[], []]);
  });
});

describe("the correction of the condition of a table", () => {
  const checklist = checklistOf(...bodies());
  it("gives the call the sentence and the question of the other section", () => {
    const built = build();
    const input = correctionInput(built, checklist, sectionsOf(...bodies())[1]!, sendableFaults(compareBuild(checklist, built), "section-2"));
    expect(input.faults).toEqual([{ id: "condition:Dogs", question: "Dogs", text: `"Dogs" always shows. The specification makes it conditional: "${SENTENCE}".` }]);
    expect(input.controls.map(({ name }) => name)).toEqual(["BoardsDogs"]);
  });

  it("puts the condition back", () => {
    const state = startCorrections(build(), checklist);
    expect(state.next).toEqual({ round: 1, sectionId: "section-2" });
    const parsed = parseCorrectionReply(correction({ conditions: [when("BoardsDogs", ["Yes"], "Dogs")] }));
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    const after = recordCorrection(state, { reply: parsed.reply }, 1000);
    expect(triggersOf(after.build, "Dogs")).toEqual([[["BoardsDogs", expect.stringContaining("Yes")]]]);
    expect(openFaults(after)).toEqual([]);
    expect(after.corrected.map(({ id }) => id)).toEqual(["condition:Dogs"]);
  });
});
