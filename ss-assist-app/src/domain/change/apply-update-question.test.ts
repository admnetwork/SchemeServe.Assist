import { describe, expect, it } from "vitest";
import { question, setWithPages } from "../../../test/question-set-builder";
import { parseQuestionSet } from "../question-set/parse";
import { applyChange } from "./apply";
import { diffSets } from "./diff";
import type { UpdateQuestion } from "./one-change";

describe("applyChange: update-question", () => {
  it.each<[string, UpdateQuestion, unknown]>([
    ["text", { op: "update-question", formName: "Beta", field: "text", value: "New text" }, "New text"],
    ["helpText", { op: "update-question", formName: "Beta", field: "helpText", value: "New help" }, "New help"],
    ["infoText", { op: "update-question", formName: "Beta", field: "infoText", value: "New info" }, "New info"],
    ["required", { op: "update-question", formName: "Beta", field: "required", value: false }, false],
    ["controlType", { op: "update-question", formName: "Beta", field: "controlType", value: "TextArea" }, "TextArea"],
  ])("sets %s and gives one changed entry for that field", (field, change, after) => {
    const beta = { ...question("Beta"), infoText: "Old info" };
    const set = setWithPages([question("Alpha"), beta]);
    const result = applyChange(set, change);
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[0].questions[1]).toEqual({ ...beta, [field]: after });
    expect(diffSets(set, result.set)).toEqual([
      {
        kind: "changed",
        path: { level: "question", page: "Page1", formName: "Beta", optionKey: null, field, display: `Page1 / Beta / ${field}` },
        before: beta[field as keyof typeof beta],
        after,
      },
    ]);
  });

  it("gives the before value undefined for a field that the question does not have", () => {
    const { helpText: _helpText, ...beta } = question("Beta");
    const set = setWithPages([beta]);
    const result = applyChange(set, { op: "update-question", formName: "Beta", field: "helpText", value: "Help" });
    if (!result.ok) throw new Error("The change does not apply.");
    expect(diffSets(set, result.set)).toEqual([
      {
        kind: "changed",
        path: { level: "question", page: "Page1", formName: "Beta", optionKey: null, field: "helpText", display: "Page1 / Beta / helpText" },
        before: undefined,
        after: "Help",
      },
    ]);
  });

  it("writes the control type as Core spells it", () => {
    const set = setWithPages([question("Alpha")]);
    const result = applyChange(set, { op: "update-question", formName: "Alpha", field: "controlType", value: "textarea" });
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[0].questions[0].controlType).toBe("TextArea");
  });

  it("gives a set that parses after a JSON round trip", () => {
    const set = setWithPages([question("Alpha")]);
    const result = applyChange(set, { op: "update-question", formName: "Alpha", field: "text", value: "New text" });
    if (!result.ok) throw new Error("The change does not apply.");
    expect(parseQuestionSet(JSON.parse(JSON.stringify(result.set)))).toEqual({ ok: true, set: result.set });
  });
});
