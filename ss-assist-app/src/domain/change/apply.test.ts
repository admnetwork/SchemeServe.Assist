import { describe, expect, it } from "vitest";
import { deepFreeze } from "../../../test/deep-freeze";
import { question, setWithPages } from "../../../test/question-set-builder";
import type { QuestionSet } from "../question-set/types";
import { applyChange } from "./apply";
import type { OneChange } from "./one-change";

// The rules for each operation. Each operation also has its own test file: apply-<op>.test.ts.

function baseSet(): QuestionSet {
  return setWithPages([question("Alpha"), question("Beta")]);
}

describe("applyChange", () => {
  it("returns the problems of checkOneChange and no set", () => {
    const change: OneChange = { op: "update-question", formName: "Missing", field: "text", value: "New text" };
    expect(applyChange(baseSet(), change)).toEqual({ ok: false, problems: [{ kind: "question-not-found", formName: "Missing" }] });
  });

  it("returns every problem that checkOneChange finds", () => {
    const change: OneChange = {
      op: "add-question",
      page: "PageMissing",
      after: null,
      question: { formName: "Alpha", controlType: "Text", text: "Alpha again", required: false },
    };
    expect(applyChange(baseSet(), change)).toEqual({
      ok: false,
      problems: [
        { kind: "page-not-found", page: "PageMissing" },
        { kind: "name-refused", formName: "Alpha" },
      ],
    });
  });

  it.each<[string, OneChange]>([
    [
      "add-question",
      { op: "add-question", page: "Page1", after: "Alpha", question: { formName: "Gamma", controlType: "Text", text: "Gamma text", required: true } },
    ],
    ["update-question", { op: "update-question", formName: "Alpha", field: "text", value: "New text" }],
    ["remove-question", { op: "remove-question", formName: "Beta" }],
    ["add-option", { op: "add-option", formName: "Choice", option: { key: "C", value: "Cherry" } }],
    ["update-option", { op: "update-option", formName: "Choice", key: "A", value: "Apricot" }],
    ["duplicate", { op: "duplicate", formName: "Alpha", reason: "It exists." }],
  ])("does not change a frozen input set for %s", (_name, change) => {
    const choice = { ...question("Choice", "DropDown"), options: [{ key: "A", value: "Apple" }] };
    const set = setWithPages([question("Alpha"), question("Beta"), choice]);
    const copy = structuredClone(set);
    const result = applyChange(deepFreeze(set), change);
    expect(result.ok).toBe(true);
    expect(set).toEqual(copy);
  });

  it("returns a new set object, not the input", () => {
    const set = baseSet();
    const result = applyChange(set, { op: "duplicate", formName: "Alpha", reason: "It exists." });
    expect(result.ok && result.set).not.toBe(set);
  });

  it("does not throw when the input set throws on a read", () => {
    const set = baseSet();
    const trap = new Proxy(set, {
      get(target, key, receiver) {
        if (key === "questionPages") throw new Error("A read failed.");
        return Reflect.get(target, key, receiver);
      },
    });
    expect(applyChange(trap, { op: "duplicate", formName: "Alpha", reason: "It exists." })).toEqual({
      ok: false,
      problems: [{ kind: "apply-failed" }],
    });
  });
});
