import { describe, expect, it } from "vitest";
import { column, question, setWithPages, validSet } from "../../../../test/question-set-builder";
import { buildNameIndex } from "../../question-set/names";
import type { QuestionSet, TableColumn } from "../../question-set/types";
import type { CheckInput } from "../types";
import { controlTypeKnown } from "./control-type-known";

function input(set: QuestionSet): CheckInput {
  return { set, nameIndex: buildNameIndex(set), version: "saved", savedNames: new Set<string>(), riskGroupsRead: true };
}

const SAVE_FAILS = "The next save of the scheme fails.";

function questionMessage(type: string): string {
  return `The question Name has the type "${type}", which SchemeServe does not know. ${SAVE_FAILS}`;
}

describe("control-type-known", () => {
  it("cites Core's control type converter and the column annotation", () => {
    expect(controlTypeKnown.id).toBe("control-type-known");
    expect(controlTypeKnown.level).toBe("fail");
    expect(controlTypeKnown.source).toBe(
      "SchemeServe.QuestionSetsApi/Models/SchemeServeObjects/QuestionControlTypes.cs:685-699; SchemeServe.QuestionSetsApi/Models/QuestionSets/TableColumn.cs:44-46",
    );
  });

  it("passes when each question and each column has a type in All, in any case", () => {
    const set = setWithPages([question("Name", "text"), question("Grid", "TABLECONTROL", [column("Row", "DatePicker")])]);
    expect(controlTypeKnown.run(input(set))).toEqual({ state: "passed", findings: [] });
  });

  it("fails for a question with a type that is not in All, and names the question", () => {
    const set = setWithPages([question("Name", "NoSuchType")]);
    expect(controlTypeKnown.run(input(set))).toEqual({ state: "failed", findings: [{ target: "Name", message: questionMessage("NoSuchType") }] });
  });

  it("fails for a column with a type that is not in All, and names the <question>_<column> name", () => {
    const set = setWithPages([question("Grid", "TableControl", [column("Row", "Text"), column("Cost", "NoSuchType")])]);
    expect(controlTypeKnown.run(input(set))).toEqual({
      state: "failed",
      findings: [{ target: "Grid_Cost", message: `The column Grid_Cost has the type "NoSuchType", which SchemeServe does not know. ${SAVE_FAILS}` }],
    });
  });

  it("fails for an empty type, because Core's converter finds no match for it", () => {
    const set = setWithPages([question("Name", "")]);
    expect(controlTypeKnown.run(input(set))).toEqual({ state: "failed", findings: [{ target: "Name", message: questionMessage("") }] });
  });

  it("fails for TableLoad, because it is not in All", () => {
    const set = setWithPages([question("Name", "TableLoad")]);
    expect(controlTypeKnown.run(input(set)).state).toBe("failed");
  });

  it("gives no finding for a column with no type, because required-fields reports it", () => {
    const set = setWithPages([question("Grid", "TableControl", [column("Row", null)])]);
    expect(controlTypeKnown.run(input(set))).toEqual({ state: "passed", findings: [] });
  });

  it("gives the path as the target when the form name is missing", () => {
    const set = setWithPages([question("Grid", "TableControl", [column(null, "NoSuchType")])], [question(" ", "NoSuchType")]);
    expect(controlTypeKnown.run(input(set)).findings.map((finding) => finding.target)).toEqual([
      "questionPages[0].questions[0].columns[0].controlType",
      "questionPages[1].questions[0].controlType",
    ]);
  });

  it("gives the path as the target for a form name of .NET white space only, such as U+0085", () => {
    const set = setWithPages([question("\u0085", "NoSuchType")]);
    expect(controlTypeKnown.run(input(set)).findings.map((finding) => finding.target)).toEqual(["questionPages[0].questions[0].controlType"]);
  });

  it("names a question or a column with no form name by its place, and its page by title and page id", () => {
    const set = setWithPages([question("Grid", "TableControl", [column(null, "NoSuchType")])], [question(" ", "NoSuchType")]);
    expect(controlTypeKnown.run(input(set)).findings.map((finding) => finding.message)).toEqual([
      `Column 1 of the question Grid has the type "NoSuchType", which SchemeServe does not know. ${SAVE_FAILS}`,
      `Question 1 on the page "Shop details" (Page2) has the type "NoSuchType", which SchemeServe does not know. ${SAVE_FAILS}`,
    ]);
  });

  it("checks a question with a null column list, and does not throw", () => {
    const set = setWithPages([question("Name", "NoSuchType")]);
    set.questionPages[0].questions[0].columns = null as unknown as TableColumn[];
    const outcome = controlTypeKnown.run({ ...input(validSet()), set });
    expect(outcome).toEqual({ state: "failed", findings: [{ target: "Name", message: questionMessage("NoSuchType") }] });
  });
});
