import { describe, expect, it } from "vitest";
import { promptRules } from "../../domain/build/schemeserve-rules";
import { CORRECTION_REPLY_SCHEMA, correctionReplySchema, parseCorrectionReply } from "../../domain/build/spec-correct";
import type { CorrectionInput } from "../../domain/build/spec-correct-input";
import { BUILD_CORRECT_OUTPUT_NAME, buildCorrectFixedPart, buildCorrectMessages, buildCorrectRequest, readBuildCorrectInput } from "./build-correct";
import { buildPageFixedPart, QUESTION_TEXT_RULE } from "./build-page";

// The prompt of the correction call of a specification build (slice 11 Task 33). All values are synthetic.

const INPUT: CorrectionInput = {
  pageTitle: "Kennel",
  pageId: "PageKennel",
  section: { title: "1. Alarm", text: "1. Alarm\nThe firm applies where the alarm is monitored.\n" },
  faults: [{ id: "condition:section-1/item:2", question: "Firm", text: "The question always shows." }, { id: "missing:section-1/item:3", question: null, text: "No question asks it." }],
  questions: [{ name: "Firm", text: "Monitoring firm", type: "Text", options: [], conditions: [{ question: "OldYN", test: "is", answers: ["Yes"] }], controls: [{ show: "Fee", test: "is", answers: ["Yes"], otherConditions: [{ question: "PaidYN", test: "is", answers: ["No"] }] }] }],
  controls: [{ name: "AlarmType", text: "Alarm type", type: "DropDown", options: ["None", "Monitored"] }],
  index: { pages: [{ id: "PageKennel", title: "Kennel", questions: ["AlarmType", "Firm", { table: "Dogs", type: "MultiPage", columns: ["Name"] }] }], otherNames: ["Main_Total"] },
};
const read = (change: object = {}) => readBuildCorrectInput({ task: "build-correct", ...INPUT, ...change }, ["task"]);

describe("the fixed part", () => {
  const fixed = buildCorrectFixedPart();

  it("has the schema and the SchemeServe rules of a section, and is the first message", () => {
    expect(fixed).toContain(JSON.stringify(CORRECTION_REPLY_SCHEMA));
    expect(fixed).toContain(promptRules("correction"));
    expect(buildCorrectMessages(INPUT)[0]).toEqual({ role: "system", content: fixed });
  });

  it("is smaller than the prompt of a section", () => {
    expect(fixed.length).toBeLessThan(buildPageFixedPart().length);
  });

  it("says that a reason is a good answer, that a fault can be wrong, and that a removal is the last choice", () => {
    expect(fixed).toMatch(/Code found the faults, and code can be wrong/);
    expect(fixed).toMatch(/A reason is a good answer/);
    expect(fixed).toMatch(/"remove".*only when the section and the other parts .* do not ask for it/);
    expect(fixed).toMatch(/Do not change a question that has no fault/);
  });

  it("says that a missing question and a question that is not asked for can be the same", () => {
    expect(fixed).toMatch(/A missing question and a question that the specification does not ask for can be one question in two wordings/);
    expect(fixed).toMatch(/one tick box for each answer/);
    expect(fixed).not.toContain("alwaysShow");
  });

  it("has the rule for the text of a question that a section call has, for a new version and for a new question", () => {
    expect(fixed).toContain(QUESTION_TEXT_RULE);
    expect(fixed).toMatch(/for the text of a new version and of a new question/);
  });

  it("names no field that the reply does not have", () => {
    expect(fixed).not.toContain("notBuilt");
    expect(fixed).toContain("each column of a TableControl");
  });

  it("says when a question outside a table can depend on a column of it", () => {
    expect(fixed).toMatch(/A question or a table outside a MultiPage can depend on a column of the MultiPage, and it then shows when at least one row matches/);
    expect(fixed).toMatch(/not possible when the MultiPage has a condition of its own/);
    expect(fixed).toMatch(/A question or a table outside a TableControl cannot depend on a column of it/);
  });

  it("gives examples that the parser reads", () => {
    const examples = fixed.split("\n").filter((line) => line.startsWith("Example: ")).map((line) => JSON.parse(line.slice("Example: ".length)) as unknown);
    expect(examples).toHaveLength(1);
    for (const example of examples) expect(parseCorrectionReply(example)).toMatchObject({ ok: true });
  });
});

describe("the request", () => {
  it("is strict, with no effort and no token cap", () => {
    expect(buildCorrectRequest(INPUT)).toEqual({ task: "build-correct", messages: buildCorrectMessages(INPUT), output: { method: "response_format", name: BUILD_CORRECT_OUTPUT_NAME, schema: correctionReplySchema("PageKennel"), strict: true } });
  });

  it("gives each value to the model as JSON", () => {
    const user = String(buildCorrectMessages(INPUT)[1]!.content);
    for (const value of [INPUT.faults, INPUT.questions, INPUT.controls, INPUT.index.pages, INPUT.index.otherNames, INPUT.section]) expect(user).toContain(JSON.stringify(value));
  });
});

describe("readBuildCorrectInput", () => {
  it("reads the input that correctionInput gives", () => {
    expect(read()).toEqual(INPUT);
  });

  it.each([
    ["another key", { set: {} }],
    ["no fault", { faults: [] }],
    ["a fault with another key", { faults: [{ ...INPUT.faults[0], answerKey: "x" }] }],
    ["a question with another key", { questions: [{ ...INPUT.questions[0], required: true }] }],
    ["a control with a wrong option", { controls: [{ ...INPUT.controls[0], options: [1] }] }],
    ["a condition with a wrong test", { questions: [{ ...INPUT.questions[0], conditions: [{ question: "A", test: "like", answers: [] }] }] }],
    ["a dependent question with no other conditions", { questions: [{ ...INPUT.questions[0], controls: [{ show: "Fee", test: "is", answers: ["Yes"] }] }] }],
    ["a page id that is not in the index", { pageId: "PageOther" }],
    ["a section with another key", { section: { ...INPUT.section, id: "section-1" } }],
    ["an index with a question text", { index: { pages: [{ id: "P", title: "T", questions: [{ text: "x" }] }], otherNames: [] } }],
  ])("refuses %s", (_name, change) => {
    expect(typeof read(change)).toBe("string");
  });
});
