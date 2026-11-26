import { describe, expect, it } from "vitest";
import { column, question, setWithPages, validSet } from "../../../../test/question-set-builder";
import { buildNameIndex } from "../../question-set/names";
import type { QuestionSet } from "../../question-set/types";
import type { CheckInput } from "../types";
import { formNameWhitespace } from "./form-name-whitespace";

function input(set: QuestionSet, savedNames: ReadonlySet<string> | null = new Set<string>()): CheckInput {
  return { set, nameIndex: buildNameIndex(set), version: "saved", savedNames, riskGroupsRead: true };
}

const PASSED = { state: "passed", findings: [] };

describe("form-name-whitespace", () => {
  it("cites Core's save checks", () => {
    expect(formNameWhitespace.id).toBe("form-name-whitespace");
    expect(formNameWhitespace.level).toBe("fail");
    expect(formNameWhitespace.source).toBe("SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:352-368, :397-401, :415, :440-444");
  });

  it("passes when no name has whitespace", () => {
    expect(formNameWhitespace.run(input(validSet()))).toEqual(PASSED);
  });

  it("fails for a question name with whitespace, and names the question", () => {
    const set = setWithPages([question("Alpha"), question("Start Date")], [question("Tab\tName")]);
    expect(formNameWhitespace.run(input(set))).toEqual({
      state: "failed",
      findings: [
        { target: "Start Date", message: `The question Start Date on the page "Shop details" (Page1) has a space or another blank character in its form name. The next save of the scheme fails.` },
        { target: "Tab\tName", message: `The question Tab\tName on the page "Shop details" (Page2) has a space or another blank character in its form name. The next save of the scheme fails.` },
      ],
    });
  });

  it("fails for a <question>_<column> name of a multi-row question with whitespace", () => {
    const set = setWithPages([question("Grid", "MultiPage", [column("Row"), column("Next\u00A0Row")])]);
    expect(formNameWhitespace.run(input(set))).toEqual({
      state: "failed",
      findings: [{ target: "Grid_Next\u00A0Row", message: `The column Grid_Next\u00A0Row on the page "Shop details" (Page1) has a space or another blank character in its form name. The next save of the scheme fails.` }],
    });
  });

  it("passes for a column name with whitespace in a question that is not multi-row, because Core does not check it", () => {
    expect(formNameWhitespace.run(input(setWithPages([question("OldTable", "Table", [column("Two Words")])])))).toEqual(PASSED);
  });

  it("passes for a name with a character that JavaScript \\s accepts and .NET char.IsWhiteSpace does not", () => {
    expect(formNameWhitespace.run(input(setWithPages([question("Zero\uFEFFWidth")])))).toEqual(PASSED);
  });

  it("passes for a name with whitespace that is in savedNames", () => {
    const set = setWithPages([question("Start Date"), question("Grid", "TableControl", [column("Two Words")])]);
    expect(formNameWhitespace.run(input(set, new Set(["Start Date", "Grid_Two Words"])))).toEqual(PASSED);
  });

  it("is not evaluated when savedNames is null", () => {
    expect(formNameWhitespace.run(input(setWithPages([question("Start Date")]), null))).toEqual({
      state: "not evaluated",
      findings: [],
      reason: "This check needs the saved version of the scheme, and Assist did not read it.",
    });
  });

  it("passes for a generated name of a composite column with whitespace, because Core does not test generated names", () => {
    // The column name is in savedNames, so only the generated names of the column hold new whitespace.
    const set = setWithPages([question("Grid", "TableControl", [column("Tax Ref", "EmployersReferenceNumber")])]);
    const index = buildNameIndex(set);
    expect(index.entries.filter((entry) => entry.kind === "composite").map((entry) => entry.name)).toEqual([
      "Grid_Tax Ref_taxOfficeNumber",
      "Grid_Tax Ref_employersReferenceNumber",
    ]);
    expect(formNameWhitespace.run(input(set, new Set(["Grid", "Grid_Tax Ref"])))).toEqual(PASSED);
  });
});
