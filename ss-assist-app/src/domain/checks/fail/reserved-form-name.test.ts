import { describe, expect, it } from "vitest";
import { column, question, setWithPages, validSet } from "../../../../test/question-set-builder";
import { buildNameIndex } from "../../question-set/names";
import type { QuestionSet } from "../../question-set/types";
import type { CheckInput } from "../types";
import { reservedFormName } from "./reserved-form-name";

function input(set: QuestionSet, savedNames: ReadonlySet<string> | null = new Set<string>()): CheckInput {
  return { set, nameIndex: buildNameIndex(set), version: "saved", savedNames, riskGroupsRead: true };
}

const PASSED = { state: "passed", findings: [] };

describe("reserved-form-name", () => {
  it("cites Core's save checks", () => {
    expect(reservedFormName.id).toBe("reserved-form-name");
    expect(reservedFormName.level).toBe("fail");
    expect(reservedFormName.source).toBe(
      "SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:23-292, :352-368, :377-381, :415-425",
    );
  });

  it("passes when no name is reserved", () => {
    expect(reservedFormName.run(input(validSet()))).toEqual(PASSED);
  });

  it("passes for a reserved name in another case, because Core's match is case-sensitive", () => {
    expect(reservedFormName.run(input(setWithPages([question("total")])))).toEqual(PASSED);
  });

  it("fails for a question with a reserved name, and names the question", () => {
    const set = setWithPages([question("Alpha")], [question("Beta"), question("RowCount")]);
    expect(reservedFormName.run(input(set))).toEqual({
      state: "failed",
      findings: [{ target: "RowCount", message: `The question RowCount on the page "Shop details" (Page2) has a form name that SchemeServe keeps for its own use. The next save of the scheme fails.` }],
    });
  });

  it("fails for a <question>_<column> name of a multi-row question that is reserved", () => {
    const set = setWithPages([question("Excess_1", "TableControl", [column("Office"), column("Fire")])]);
    expect(reservedFormName.run(input(set))).toEqual({
      state: "failed",
      findings: [{ target: "Excess_1_Fire", message: `The column Excess_1_Fire on the page "Shop details" (Page1) has a form name that SchemeServe keeps for its own use. The next save of the scheme fails.` }],
    });
  });

  it("passes for a reserved <question>_<column> name of a question that is not multi-row, because Core does not check it", () => {
    expect(reservedFormName.run(input(setWithPages([question("Excess_1", "Table", [column("Fire")])])))).toEqual(PASSED);
  });

  it("passes for a reserved name that is in savedNames", () => {
    const set = setWithPages([question("Total"), question("Excess_1", "MultiPage", [column("Fire")])]);
    expect(reservedFormName.run(input(set, new Set(["Total", "Excess_1_Fire"])))).toEqual(PASSED);
  });

  it("is not evaluated when savedNames is null", () => {
    const outcome = reservedFormName.run(input(setWithPages([question("Total")]), null));
    expect(outcome).toEqual({
      state: "not evaluated",
      findings: [],
      reason: "This check needs the saved version of the scheme, and Assist did not read it.",
    });
  });

  it("passes for the generated names of a composite column of a multi-row question, because Core does not test generated names", () => {
    // No entry of Core's list ends with a composite suffix, so this test reads the generated names through a
    // reserved column name that savedNames exempts.
    const set = setWithPages([question("Excess_1", "MultiPage", [column("Fire", "EmployersReferenceNumber")])]);
    expect(buildNameIndex(set).entries.filter((entry) => entry.kind === "composite").map((entry) => entry.name)).toEqual([
      "Excess_1_Fire_taxOfficeNumber",
      "Excess_1_Fire_employersReferenceNumber",
    ]);
    expect(reservedFormName.run(input(set, new Set(["Excess_1_Fire"])))).toEqual(PASSED);
  });
});
