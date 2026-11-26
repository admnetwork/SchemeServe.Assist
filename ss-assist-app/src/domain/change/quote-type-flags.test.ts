import { describe, expect, it } from "vitest";
import { question, setWithPages } from "../../../test/question-set-builder";
import { buildNameIndex } from "../question-set/names";
import { applyChange } from "./apply";
import { diffSets } from "./diff";
import { checkOneChange, parseOneChange, type AddQuestion, type UpdateQuestion } from "./one-change";

// The three quote-type flags of a question. Spec: docs/specs/doing/slice-2-scheme-edit.md, "Quote types (decided)".
// A flag that add-question leaves out is true (QSA/Models/SchemeServeObjects/QuestionFromXml.cs:93, :103-104).

const FLAGS = ["showOnFirstPremiumQuote", "showOnMtaQuote", "showOnRenewalQuote"] as const;

const add = {
  op: "add-question",
  page: "Page1",
  after: "Alpha",
  question: { formName: "Gamma", controlType: "Text", text: "Gamma text", required: true },
};

function issuePaths(json: unknown): string[] {
  const result = parseOneChange(json);
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

describe("parseOneChange: quote-type flags", () => {
  it("parses add-question with all three flags and keeps each flag", () => {
    const json = { ...add, question: { ...add.question, showOnFirstPremiumQuote: true, showOnMtaQuote: false, showOnRenewalQuote: false } };
    expect(parseOneChange(json)).toEqual({ ok: true, change: json });
  });

  it.each(FLAGS)("parses add-question with only %s", (flag) => {
    const json = { ...add, question: { ...add.question, [flag]: false } };
    expect(parseOneChange(json)).toEqual({ ok: true, change: json });
  });

  it.each(FLAGS)("gives an issue for a flag %s that is not true or false", (flag) => {
    expect(issuePaths({ ...add, question: { ...add.question, [flag]: "false" } })).toEqual([`$.question.${flag}`]);
    expect(issuePaths({ ...add, question: { ...add.question, [flag]: null } })).toEqual([`$.question.${flag}`]);
  });

  it.each(FLAGS)("parses update-question of %s", (flag) => {
    const json = { op: "update-question", formName: "Alpha", field: flag, value: false };
    expect(parseOneChange(json)).toEqual({ ok: true, change: json });
  });

  it.each(FLAGS)("gives an issue for an update of %s with a value that is not true or false", (flag) => {
    expect(issuePaths({ op: "update-question", formName: "Alpha", field: flag, value: "true" })).toEqual(["$.value"]);
  });
});

describe("checkOneChange: quote-type flags", () => {
  it("finds no problem in an add-question with flags or in an update of a flag", () => {
    const set = setWithPages([question("Alpha")]);
    const index = buildNameIndex(set);
    const change: AddQuestion = { op: "add-question", page: "Page1", after: null, question: { ...add.question, showOnMtaQuote: false } };
    expect(checkOneChange(change, set, index)).toEqual([]);
    for (const flag of FLAGS) {
      const update: UpdateQuestion = { op: "update-question", formName: "Alpha", field: flag, value: false };
      expect(checkOneChange(update, set, index)).toEqual([]);
    }
  });

  it("finds an update of a flag on a question that does not exist", () => {
    const set = setWithPages([question("Alpha")]);
    const update: UpdateQuestion = { op: "update-question", formName: "Missing", field: "showOnMtaQuote", value: false };
    expect(checkOneChange(update, set, buildNameIndex(set))).toEqual([{ kind: "question-not-found", formName: "Missing" }]);
  });
});

describe("applyChange: quote-type flags", () => {
  it("gives true to each flag that add-question leaves out", () => {
    const set = setWithPages([question("Alpha")]);
    const change: AddQuestion = { op: "add-question", page: "Page1", after: "Alpha", question: { ...add.question, showOnMtaQuote: false } };
    const result = applyChange(set, change);
    if (!result.ok) throw new Error("The change does not apply.");
    const added = result.set.questionPages[0].questions[1];
    expect(added.showOnFirstPremiumQuote).toBe(true);
    expect(added.showOnMtaQuote).toBe(false);
    expect(added.showOnRenewalQuote).toBe(true);
  });

  it("writes each flag of add-question, and the diff shows the flags of the added question", () => {
    const set = setWithPages([question("Alpha")]);
    const flags = { showOnFirstPremiumQuote: false, showOnMtaQuote: true, showOnRenewalQuote: false };
    const change: AddQuestion = { op: "add-question", page: "Page1", after: "Alpha", question: { ...add.question, ...flags } };
    const result = applyChange(set, change);
    if (!result.ok) throw new Error("The change does not apply.");
    const diff = diffSets(set, result.set);
    expect(diff).toHaveLength(1);
    expect(diff[0].kind).toBe("added");
    expect(diff[0].after).toMatchObject(flags);
  });

  it.each(FLAGS)("sets %s on update-question and gives one changed entry for that flag", (flag) => {
    const alpha = { ...question("Alpha"), showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };
    const set = setWithPages([alpha]);
    const result = applyChange(set, { op: "update-question", formName: "Alpha", field: flag, value: false });
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[0].questions[0]).toEqual({ ...alpha, [flag]: false });
    expect(diffSets(set, result.set)).toEqual([
      {
        kind: "changed",
        path: { level: "question", page: "Page1", formName: "Alpha", optionKey: null, field: flag, display: `Page1 / Alpha / ${flag}` },
        before: true,
        after: false,
      },
    ]);
  });
});
