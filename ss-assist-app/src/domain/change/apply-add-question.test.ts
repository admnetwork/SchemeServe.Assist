import { describe, expect, it } from "vitest";
import { question, setWithPages } from "../../../test/question-set-builder";
import { parseQuestionSet } from "../question-set/parse";
import type { Question } from "../question-set/types";
import { applyChange } from "./apply";
import { diffSets } from "./diff";
import type { AddQuestion } from "./one-change";

// The new question that the change below gives, with Core's defaults for each other property.
const gamma: Question = {
  cancellationCalculation: "ProRata",
  controlType: "Text",
  formName: "Gamma",
  group: "Standard",
  required: true,
  resetIfHidden: false,
  showOnFirstPremiumQuote: true,
  showOnMtaQuote: true,
  showOnRenewalQuote: true,
  text: "Gamma text",
  terms: [],
  charges: [],
  modifiers: [],
  columns: [],
  options: [],
  uploadTypes: "",
};

function addGamma(after: string | null, page = "Page1"): AddQuestion {
  return { op: "add-question", page, after, question: { formName: "Gamma", controlType: "Text", text: "Gamma text", required: true } };
}

function formNames(questions: Question[]): (string | null)[] {
  return questions.map((item) => item.formName);
}

describe("applyChange: add-question", () => {
  it("inserts the question after the named question and gives one added entry", () => {
    const set = setWithPages([question("Alpha"), question("Beta")], [question("Delta")]);
    const result = applyChange(set, addGamma("Alpha"));
    if (!result.ok) throw new Error("The change does not apply.");
    expect(formNames(result.set.questionPages[0].questions)).toEqual(["Alpha", "Gamma", "Beta"]);
    expect(diffSets(set, result.set)).toEqual([
      {
        kind: "added",
        path: { level: "question", page: "Page1", formName: "Gamma", optionKey: null, field: null, display: "Page1 / Gamma" },
        before: undefined,
        after: gamma,
      },
    ]);
  });

  it("gives a new Total question the risk group Main, as Core's read does", () => {
    const set = setWithPages([question("Alpha")]);
    const change: AddQuestion = {
      op: "add-question",
      page: "Page1",
      after: null,
      question: { formName: "Gamma", controlType: "Total", text: "Gamma text", required: false },
    };
    const result = applyChange(set, change);
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[0].questions[0].riskGroup).toBe("Main");
  });

  it.each(["Total", "TotalLoad", "TotalDiscount"])("gives a new %s question the group Calculation, as Core's read does", (controlType) => {
    const set = setWithPages([question("Alpha")]);
    const change: AddQuestion = {
      op: "add-question",
      page: "Page1",
      after: null,
      question: { formName: "Gamma", controlType, text: "Gamma text", required: false },
    };
    const result = applyChange(set, change);
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[0].questions[0].group).toBe("Calculation");
  });

  it("inserts the question after the last question of the page", () => {
    const set = setWithPages([question("Alpha"), question("Beta")]);
    const result = applyChange(set, addGamma("Beta"));
    if (!result.ok) throw new Error("The change does not apply.");
    expect(formNames(result.set.questionPages[0].questions)).toEqual(["Alpha", "Beta", "Gamma"]);
  });

  it("inserts the question at the start of the page for null", () => {
    const set = setWithPages([question("Alpha")], [question("Delta"), question("Epsilon")]);
    const result = applyChange(set, addGamma(null, "Page2"));
    if (!result.ok) throw new Error("The change does not apply.");
    expect(formNames(result.set.questionPages[1].questions)).toEqual(["Gamma", "Delta", "Epsilon"]);
    expect(diffSets(set, result.set)).toEqual([
      {
        kind: "added",
        path: { level: "question", page: "Page2", formName: "Gamma", optionKey: null, field: null, display: "Page2 / Gamma" },
        before: undefined,
        after: gamma,
      },
    ]);
  });

  it("inserts the question on an empty page for null", () => {
    const set = setWithPages([question("Alpha")], []);
    const result = applyChange(set, addGamma(null, "Page2"));
    if (!result.ok) throw new Error("The change does not apply.");
    expect(formNames(result.set.questionPages[1].questions)).toEqual(["Gamma"]);
  });

  it("keeps the options of the change in their order", () => {
    const set = setWithPages([question("Alpha")]);
    const change: AddQuestion = {
      op: "add-question",
      page: "Page1",
      after: "Alpha",
      question: {
        formName: "Fruit",
        controlType: "Radio",
        text: "Fruit",
        required: false,
        options: [
          { key: "B", value: "Banana" },
          { key: "A", value: "Apple" },
        ],
      },
    };
    const result = applyChange(set, change);
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[0].questions[1].options).toEqual([
      { key: "B", value: "Banana" },
      { key: "A", value: "Apple" },
    ]);
  });

  it("writes the control type as Core spells it", () => {
    const set = setWithPages([question("Alpha")]);
    const change: AddQuestion = { ...addGamma("Alpha"), question: { ...addGamma("Alpha").question, controlType: "textarea" } };
    const result = applyChange(set, change);
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[0].questions[1].controlType).toBe("TextArea");
  });

  it("gives a set that parses after a JSON round trip", () => {
    const set = setWithPages([question("Alpha")]);
    const result = applyChange(set, addGamma("Alpha"));
    if (!result.ok) throw new Error("The change does not apply.");
    expect(parseQuestionSet(JSON.parse(JSON.stringify(result.set)))).toEqual({ ok: true, set: result.set });
  });
});
