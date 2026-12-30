import { describe, expect, it } from "vitest";
import { addPage, addQuestion, addTable, item } from "../../../test/spec-build";
import { questionsInPlay } from "../ingest/in-play";
import { newSchemeSet } from "./new-scheme-set";
import { parseSectionReply, recordSection, startBuild, type SpecBuild } from "./spec-build";
import { specChecklist } from "./spec-checklist";
import { compareBuild } from "./spec-compare";
import { setRequired } from "./spec-required";
import { specSections } from "./spec-sections";

// Code sets required from the checklist, with no model call (slice 11 Task 33). All values are synthetic.

const SPEC = (...rows: string[]) => specChecklist(specSections(`1. Kennels\n| Ref | Question | Answer type | Required | Notes |\n| --- | --- | --- | --- | --- |\n${rows.map((row) => `| ${row} |`).join("\n")}\n2. Later\nMore.\n`));
const start = () => startBuild(newSchemeSet(), [{ title: "Kennel", sectionIds: ["section-1", "section-2"] }]);
type Condition = { show: string[]; question: string; test: string; answers: string[] };

function record(build: SpecBuild, sectionId: string, operations: object[], conditions: Condition[] = []): SpecBuild {
  const parsed = parseSectionReply({ operations, conditions, notBuilt: null });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return recordSection(build, sectionId, { reply: parsed.reply });
}
const page = addPage("PageKennel", "Kennel");
const q = (name: string, text: string, required: boolean, controlType = "Text") => addQuestion("PageKennel", name, { text, required, controlType });
const column = (name: string, text: string, required: boolean, controlType = "Text") => item(name, { text, required, controlType });
const table = (controlType: string, ...columns: object[]) => addTable("PageKennel", "Dogs", [], { controlType, text: "Dogs", columns });
const yes = (question: string, ...show: string[]): Condition => ({ show, question, test: "is", answers: ["Yes"] });

function requiredOf({ set }: SpecBuild): Record<string, boolean> {
  const fields = set.questionPages.filter(({ questionPageId }) => questionPageId === "PageKennel").flatMap(({ questions }) => questions.flatMap((question) => [[question.formName, question.required], ...question.columns.map((one) => [`${question.formName}_${one.formName}`, one.required])]));
  return Object.fromEntries(fields);
}

describe("setRequired", () => {
  it("sets a question and a column of a MultiPage, and records each change", () => {
    const checklist = SPEC("K1 | Kennel name | Text | Yes | ", "K2 | Alias | Text | No | ", "K3 | Breed | Text | Yes | ", "K4 | Visits | Number | Entered by staff | ");
    const build = record(start(), "section-1", [page, q("KennelName", "Kennel name", false), q("Alias", "Alias", true), q("Visits", "Visits", true, "Number"), table("MultiPage", column("Breed", "Breed", false))]);
    const before = structuredClone(build);
    const result = setRequired(build, checklist);
    expect(requiredOf(result.build)).toEqual({ KennelName: true, Alias: false, Visits: true, Dogs: false, Dogs_Breed: true });
    expect(result.changes).toEqual([
      { sectionId: "section-1", itemId: "section-1/item:1", name: "KennelName", text: "Kennel name", required: true },
      { sectionId: "section-1", itemId: "section-1/item:2", name: "Alias", text: "Alias", required: false },
      { sectionId: "section-1", itemId: "section-1/item:3", name: "Dogs_Breed", text: "Breed", required: true },
    ]);
    expect(result.kept).toEqual([]);
    expect(build).toEqual(before);
    expect(compareBuild(checklist, result.build)[0]!.faults).toEqual([]);
    expect(setRequired(result.build, checklist)).toEqual({ build: result.build, changes: [], kept: [] });
  });

  it("keeps a column of a TableControl optional, because the quote then refuses a table with no row", () => {
    const checklist = SPEC("K1 | Breed | Text | Yes | ", "K2 | Trained? | Yes/No | Yes | ", "K3 | Trainer | Text | Conditional | If K2 is Yes");
    const build = record(start(), "section-1", [page, table("TableControl", column("Breed", "Breed", false), column("TrainedYN", "Trained?", true, "YesNo"), column("Trainer", "Trainer", false))], [yes("Dogs_TrainedYN", "Dogs_Trainer")]);
    const result = setRequired(build, checklist);
    // The condition of Trainer is on a column of its own table, so a table with no row does not need it.
    expect(requiredOf(result.build)).toMatchObject({ Dogs_Breed: false, Dogs_TrainedYN: false, Dogs_Trainer: true });
    expect(result.kept).toEqual([
      { sectionId: "section-1", itemId: "section-1/item:1", name: "Dogs_Breed", text: "Breed", reason: "table-column" },
      { sectionId: "section-1", itemId: "section-1/item:2", name: "Dogs_TrainedYN", text: "Trained?", reason: "table-column" },
    ]);
    expect(compareBuild(checklist, result.build)[0]).toMatchObject({ faults: [], notChecked: [{ what: "required" }, { what: "required" }] });
  });

  it("makes a conditional question required only when its condition is built", () => {
    const checklist = SPEC("K1 | Trained? | Yes/No | Yes | ", "K2 | Trainer | Text | Conditional | If K1 is Yes", "K3 | Course | Text | Conditional | If K1 is Yes");
    const build = record(start(), "section-1", [page, q("TrainedYN", "Trained?", true, "YesNo"), q("Trainer", "Trainer", false), q("Course", "Course", true)], [yes("TrainedYN", "Trainer")]);
    const result = setRequired(build, checklist);
    expect(requiredOf(result.build)).toMatchObject({ TrainedYN: true, Trainer: true, Course: false });
    expect(result.kept).toEqual([{ sectionId: "section-1", itemId: "section-1/item:3", name: "Course", text: "Course", reason: "no-condition" }]);
    const inPlay = (answer: string) => questionsInPlay(result.build.set, { TrainedYN: answer }, "FirstPremium").questions.filter(({ required }) => required).map(({ name }) => name);
    expect(inPlay("Yes")).toContain("Trainer");
    expect(inPlay("No")).not.toContain("Trainer");
  });

  it("does not change the setting in silence when a later section completes the condition", () => {
    const checklist = SPEC("K1 | Trainer | Text | Conditional | If trained");
    const build = record(start(), "section-1", [page, q("Trainer", "Trainer", false)], [yes("TrainedYN", "Trainer")]);
    const early = setRequired(build, checklist);
    expect(requiredOf(early.build)).toMatchObject({ Trainer: false });
    const later = record(early.build, "section-2", [q("TrainedYN", "Trained?", true, "YesNo")]);
    expect(requiredOf(later)).toMatchObject({ Trainer: false });
    const late = setRequired(later, checklist);
    expect(requiredOf(late.build)).toMatchObject({ Trainer: true });
    expect(late.changes).toMatchObject([{ name: "Trainer", required: true }]);
  });

  it("changes nothing for a match that is not certain", () => {
    const build = record(start(), "section-1", [page, q("DogCount", "How many dogs are boarded?", false)]);
    expect(setRequired(build, SPEC("K1 | Number of dogs boarded | Text | Yes | "))).toEqual({ build, changes: [], kept: [] });
  });
});

describe("the tick boxes of a question with more than one answer", () => {
  const checklist = SPEC("K1 | Services | Checkboxes: Boarding, grooming | Yes | ");
  const boxes = (...conditions: Condition[]) => record(start(), "section-1", [page, q("OpenYN", "Open", true, "YesNo"), q("Boarding", "Boarding", true, "CheckBox"), q("Grooming", "Grooming", true, "CheckBox")], conditions);

  it("are each optional, and each change has a record", () => {
    expect(compareBuild(checklist, boxes())[0]!.faults).toContainEqual(expect.objectContaining({ kind: "required", name: "Boarding", expected: false, built: true }));
    const result = setRequired(boxes(), checklist);
    expect(requiredOf(result.build)).toMatchObject({ Boarding: false, Grooming: false });
    expect(result.changes.map(({ name, required }) => [name, required])).toEqual([["Boarding", false], ["Grooming", false]]);
    expect(compareBuild(checklist, result.build)[0]!.faults.filter(({ kind }) => kind === "required")).toEqual([]);
    expect(setRequired(result.build, checklist).changes).toEqual([]);
  });

  it("stay optional when a condition shows them", () => {
    const { build } = setRequired(boxes(yes("OpenYN", "Boarding", "Grooming")), checklist);
    expect(requiredOf(build)).toMatchObject({ Boarding: false, Grooming: false });
    const later = record(build, "section-2", [q("Notes", "Notes", false)]);
    expect(requiredOf(later)).toMatchObject({ Boarding: false, Grooming: false });
  });

  it("do not include one tick box that a person must tick", () => {
    const one = SPEC("K1 | I accept the terms | Checkbox | Yes | ");
    const { build } = setRequired(record(start(), "section-1", [page, q("Terms", "I accept the terms", true, "CheckBox")]), one);
    expect(requiredOf(build)).toEqual({ Terms: true });
  });
});
