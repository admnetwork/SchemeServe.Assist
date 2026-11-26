import { describe, expect, it } from "vitest";
import { question, setWithPages } from "../../../test/question-set-builder";
import { buildNameIndex } from "../question-set/names";
import type { Question, QuestionSet } from "../question-set/types";
import { applyChange } from "./apply";
import { diffSets } from "./diff";
import { checkOneChange, parseOneChange, type AddQuestion, type OneChange, type UpdateQuestion } from "./one-change";

// Lookup questions. Spec: docs/specs/doing/slice-2-scheme-edit.md, "Lookup questions (decided)".
// Core keeps fileLookup only for FileLookup, DataLookupCascade, and TextValidationFromLookup
// (QSA/BLL/QuestionSetSerializerService.cs:108-113).

const LOOKUP_TYPES = ["FileLookup", "DataLookupCascade", "TextValidationFromLookup"] as const;

// The ids of the loaded lookups, as checkOneChange takes them.
const LOADED: ReadonlySet<string> = new Set(["12", "34"]);

function addLookup(controlType: string, fileLookup?: string): AddQuestion {
  return {
    op: "add-question",
    page: "Page1",
    after: "Alpha",
    question: { formName: "Gamma", controlType, text: "Gamma text", required: false, ...(fileLookup === undefined ? {} : { fileLookup }) },
  };
}

function lookupQuestion(formName: string, controlType = "FileLookup", fileLookup = "12"): Question {
  return { ...question(formName, controlType), fileLookup, options: [] };
}

function typeUpdate(formName: string, value: string, fileLookup?: string): UpdateQuestion {
  return { op: "update-question", formName, field: "controlType", value, ...(fileLookup === undefined ? {} : { fileLookup }) };
}

// A default parameter would replace an explicit undefined, so the list that was not loaded has its own value.
function check(change: OneChange, set: QuestionSet, lookups: ReadonlySet<string> | "not-loaded" = LOADED) {
  return checkOneChange(change, set, buildNameIndex(set), lookups === "not-loaded" ? undefined : lookups);
}

function issuePaths(json: unknown): string[] {
  const result = parseOneChange(json);
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

describe("parseOneChange: lookup questions", () => {
  it.each<[string, unknown]>([
    ["add-question with a lookup", addLookup("FileLookup", "12")],
    ["update-question of the control type with a lookup", typeUpdate("Alpha", "DataLookupCascade", "12")],
    ["update-question of the control type with no lookup", typeUpdate("Alpha", "Text")],
    ["update-question of the lookup alone", { op: "update-question", formName: "Alpha", field: "fileLookup", value: "34" }],
  ])("parses %s and keeps every field", (_name, json) => {
    expect(parseOneChange(json)).toEqual({ ok: true, change: json });
  });

  it("gives an issue for a lookup of a new question that is empty or not text", () => {
    expect(issuePaths(addLookup("FileLookup", ""))).toEqual(["$.question.fileLookup"]);
    expect(issuePaths({ ...addLookup("FileLookup"), question: { ...addLookup("FileLookup").question, fileLookup: 12 } })).toEqual(["$.question.fileLookup"]);
  });

  it("gives an issue for a lookup of a control type update that is empty or not text", () => {
    expect(issuePaths(typeUpdate("Alpha", "FileLookup", ""))).toEqual(["$.fileLookup"]);
    expect(issuePaths({ ...typeUpdate("Alpha", "FileLookup"), fileLookup: null })).toEqual(["$.fileLookup"]);
  });

  it.each(["text", "helpText", "infoText", "required", "showOnMtaQuote", "fileLookup"])(
    "gives an issue for a lookup beside an update of %s, because only a control type update takes one",
    (field) => {
      const value = field === "required" || field === "showOnMtaQuote" ? true : "12";
      expect(issuePaths({ op: "update-question", formName: "Alpha", field, value, fileLookup: "12" })).toEqual(["$"]);
    },
  );

  it("gives an issue for an update of the lookup alone with an empty value", () => {
    expect(issuePaths({ op: "update-question", formName: "Alpha", field: "fileLookup", value: "" })).toEqual(["$.value"]);
  });
});

describe("checkOneChange: add-question with a lookup", () => {
  it.each(LOOKUP_TYPES)("finds no problem in a new %s question with a loaded lookup", (controlType) => {
    const set = setWithPages([question("Alpha")]);
    expect(check(addLookup(controlType, "12"), set)).toEqual([]);
  });

  it.each(LOOKUP_TYPES)("finds a new %s question with no lookup", (controlType) => {
    const set = setWithPages([question("Alpha")]);
    expect(check(addLookup(controlType), set)).toEqual([{ kind: "lookup-required", formName: "Gamma", controlType }]);
  });

  it("matches a lookup type with any case, as Core does", () => {
    const set = setWithPages([question("Alpha")]);
    expect(check(addLookup("filelookup"), set)).toEqual([{ kind: "lookup-required", formName: "Gamma", controlType: "filelookup" }]);
  });

  it.each(["Text", "DropDown", "Radio", "YesNo"])("finds a lookup on a new %s question", (controlType) => {
    const set = setWithPages([question("Alpha")]);
    expect(check(addLookup(controlType, "12"), set)).toEqual([{ kind: "lookup-not-allowed", formName: "Gamma", controlType }]);
  });

  it("finds a lookup id that is not in the loaded list", () => {
    const set = setWithPages([question("Alpha")]);
    expect(check(addLookup("FileLookup", "99"), set)).toEqual([{ kind: "lookup-not-found", formName: "Gamma", fileLookup: "99" }]);
  });

  it("refuses a lookup id with Core's prefix, because the loaded list holds plain ids", () => {
    const set = setWithPages([question("Alpha")]);
    expect(check(addLookup("FileLookup", "DATALOOKUP_ID_12"), set)).toEqual([
      { kind: "lookup-not-found", formName: "Gamma", fileLookup: "DATALOOKUP_ID_12" },
    ]);
  });

  it("refuses every lookup when the list is not loaded, and an old caller gives no list", () => {
    const set = setWithPages([question("Alpha")]);
    expect(check(addLookup("FileLookup", "12"), set, "not-loaded")).toEqual([{ kind: "lookups-not-read", formName: "Gamma" }]);
    expect(checkOneChange(addLookup("FileLookup", "12"), set, buildNameIndex(set))).toEqual([{ kind: "lookups-not-read", formName: "Gamma" }]);
  });

  it("finds no problem in a change with no lookup when the list is not loaded", () => {
    const set = setWithPages([question("Alpha")]);
    expect(check(addLookup("Text"), set, "not-loaded")).toEqual([]);
  });
});

describe("checkOneChange: update-question and a lookup", () => {
  it.each(LOOKUP_TYPES)("finds a control type change to %s with no lookup", (controlType) => {
    const set = setWithPages([question("Alpha")]);
    expect(check(typeUpdate("Alpha", controlType), set)).toEqual([{ kind: "lookup-required", formName: "Alpha", controlType }]);
  });

  it("finds a control type change from one lookup type to another with no lookup", () => {
    const set = setWithPages([lookupQuestion("Alpha")]);
    expect(check(typeUpdate("Alpha", "TextValidationFromLookup"), set)).toEqual([
      { kind: "lookup-required", formName: "Alpha", controlType: "TextValidationFromLookup" },
    ]);
  });

  it("finds no problem in an update to the same lookup type in another case, with no lookup", () => {
    const set = setWithPages([lookupQuestion("Alpha")]);
    expect(check(typeUpdate("Alpha", "filelookup"), set)).toEqual([]);
  });

  it.each(LOOKUP_TYPES)("finds no problem in a control type change to %s with a loaded lookup", (controlType) => {
    const set = setWithPages([question("Alpha")]);
    expect(check(typeUpdate("Alpha", controlType, "34"), set)).toEqual([]);
  });

  it("finds a lookup id that is not loaded, and refuses it when the list is not loaded", () => {
    const set = setWithPages([question("Alpha")]);
    expect(check(typeUpdate("Alpha", "FileLookup", "99"), set)).toEqual([{ kind: "lookup-not-found", formName: "Alpha", fileLookup: "99" }]);
    expect(check(typeUpdate("Alpha", "FileLookup", "12"), set, "not-loaded")).toEqual([{ kind: "lookups-not-read", formName: "Alpha" }]);
  });

  it("finds a lookup on a control type change to a type that is not a lookup type", () => {
    const set = setWithPages([lookupQuestion("Alpha")]);
    expect(check(typeUpdate("Alpha", "Text", "12"), set)).toEqual([{ kind: "lookup-not-allowed", formName: "Alpha", controlType: "Text" }]);
  });

  it("finds no problem in a change from a lookup type to another type, with no lookup", () => {
    const set = setWithPages([lookupQuestion("Alpha")]);
    expect(check(typeUpdate("Alpha", "Text"), set)).toEqual([]);
    expect(check(typeUpdate("Alpha", "Text"), set, "not-loaded")).toEqual([]);
  });

  it("finds no problem in an update of the lookup alone on a lookup question", () => {
    const set = setWithPages([lookupQuestion("Alpha", "DataLookupCascade")]);
    expect(check({ op: "update-question", formName: "Alpha", field: "fileLookup", value: "34" }, set)).toEqual([]);
  });

  it("finds an update of the lookup alone on a question that is not a lookup question", () => {
    const set = setWithPages([question("Alpha")]);
    expect(check({ op: "update-question", formName: "Alpha", field: "fileLookup", value: "34" }, set)).toEqual([
      { kind: "lookup-not-allowed", formName: "Alpha", controlType: "Text" },
    ]);
  });

  it("finds an update of the lookup alone with an id that is not loaded, or with no loaded list", () => {
    const set = setWithPages([lookupQuestion("Alpha")]);
    const change: UpdateQuestion = { op: "update-question", formName: "Alpha", field: "fileLookup", value: "99" };
    expect(check(change, set)).toEqual([{ kind: "lookup-not-found", formName: "Alpha", fileLookup: "99" }]);
    expect(check({ ...change, value: "34" }, set, "not-loaded")).toEqual([{ kind: "lookups-not-read", formName: "Alpha" }]);
  });
});

describe("applyChange: lookup questions", () => {
  it("writes the lookup id of a new lookup question, and the diff shows it", () => {
    const set = setWithPages([question("Alpha")]);
    const result = applyChange(set, addLookup("DataLookupCascade", "12"), LOADED);
    if (!result.ok) throw new Error("The change does not apply.");
    const added = result.set.questionPages[0].questions[1];
    expect(added.controlType).toBe("DataLookupCascade");
    expect(added.fileLookup).toBe("12");
    expect(added.options).toEqual([]);
    const diff = diffSets(set, result.set);
    expect(diff).toHaveLength(1);
    expect(diff[0]).toMatchObject({ kind: "added", after: { formName: "Gamma", fileLookup: "12" } });
  });

  it("gives a new question with no lookup no fileLookup field", () => {
    const set = setWithPages([question("Alpha")]);
    const result = applyChange(set, addLookup("Text"));
    if (!result.ok) throw new Error("The change does not apply.");
    expect("fileLookup" in result.set.questionPages[0].questions[1]).toBe(false);
  });

  it("refuses a lookup change when no list is given", () => {
    const set = setWithPages([question("Alpha")]);
    expect(applyChange(set, addLookup("FileLookup", "12"))).toEqual({ ok: false, problems: [{ kind: "lookups-not-read", formName: "Gamma" }] });
  });

  it("writes the type and the lookup of a control type change to a lookup type, and drops the options as Core does", () => {
    // Core's save writes a lookup question with no options (SER:1048-1057), and the read gives it an empty list (SER:681-692).
    const alpha: Question = { ...question("Alpha", "DropDown"), options: [{ key: "A", value: "Apple" }] };
    const set = setWithPages([alpha]);
    const result = applyChange(set, typeUpdate("Alpha", "filelookup", "34"), LOADED);
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[0].questions[0]).toEqual({ ...alpha, controlType: "FileLookup", fileLookup: "34", options: [] });
    const fields = diffSets(set, result.set).map((entry) => [entry.kind, entry.path.field, entry.before, entry.after]);
    expect(fields).toEqual([
      ["changed", "controlType", "DropDown", "FileLookup"],
      ["changed", "fileLookup", undefined, "34"],
      ["removed", null, { key: "A", value: "Apple" }, undefined],
    ]);
  });

  it("clears the lookup when the type changes away from a lookup type, as Core does, and the diff shows it", () => {
    // Core clears fileLookup at save and at read for a type that is not a lookup type (SER:1043-1046, :676-679).
    const set = setWithPages([lookupQuestion("Alpha")]);
    const result = applyChange(set, typeUpdate("Alpha", "Text"), LOADED);
    if (!result.ok) throw new Error("The change does not apply.");
    const changed = result.set.questionPages[0].questions[0];
    expect(changed.controlType).toBe("Text");
    expect("fileLookup" in changed).toBe(false);
    const fields = diffSets(set, result.set).map((entry) => [entry.path.field, entry.before, entry.after]);
    expect(fields).toEqual([
      ["controlType", "FileLookup", "Text"],
      ["fileLookup", "12", undefined],
    ]);
  });

  it("keeps the lookup on an update to the same lookup type with no lookup", () => {
    const set = setWithPages([lookupQuestion("Alpha")]);
    const result = applyChange(set, typeUpdate("Alpha", "filelookup"), LOADED);
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[0].questions[0].fileLookup).toBe("12");
    expect(diffSets(set, result.set)).toEqual([]);
  });

  it("drops the options when it changes the lookup alone, as Core's save writes no options for a lookup id", () => {
    // SER:1048-1060.
    const alpha: Question = { ...lookupQuestion("Alpha"), options: [{ key: "A", value: "Apple" }] };
    const set = setWithPages([alpha]);
    const result = applyChange(set, { op: "update-question", formName: "Alpha", field: "fileLookup", value: "34" }, LOADED);
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[0].questions[0]).toEqual({ ...alpha, fileLookup: "34", options: [] });
  });

  it("changes the lookup alone, and the diff shows one changed entry", () => {
    const set = setWithPages([lookupQuestion("Alpha")]);
    const result = applyChange(set, { op: "update-question", formName: "Alpha", field: "fileLookup", value: "34" }, LOADED);
    if (!result.ok) throw new Error("The change does not apply.");
    expect(diffSets(set, result.set)).toEqual([
      {
        kind: "changed",
        path: { level: "question", page: "Page1", formName: "Alpha", optionKey: null, field: "fileLookup", display: "Page1 / Alpha / fileLookup" },
        before: "12",
        after: "34",
      },
    ]);
  });
});
