import { describe, expect, it } from "vitest";
import { column, question, setWithPages, validSet } from "../../../../test/question-set-builder";
import { buildNameIndex } from "../../question-set/names";
import type { QuestionSet } from "../../question-set/types";
import type { CheckInput } from "../types";
import { compositeSuffixConflict } from "./composite-suffix-conflict";

function input(set: QuestionSet): CheckInput {
  return { set, nameIndex: buildNameIndex(set), version: "saved", savedNames: new Set<string>(), riskGroupsRead: true };
}

const PASSED = { state: "passed", findings: [] };

describe("composite-suffix-conflict", () => {
  it("cites Core's save checks and the suffixes", () => {
    expect(compositeSuffixConflict.id).toBe("composite-suffix-conflict");
    expect(compositeSuffixConflict.level).toBe("fail");
    expect(compositeSuffixConflict.source).toBe(
      "SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:403-413, :446-456; SchemeServe.QuestionSetsApi/Models/SchemeServeObjects/QuestionControlTypes.cs:163-290",
    );
  });

  it("passes when no generated name equals another name", () => {
    expect(compositeSuffixConflict.run(input(validSet()))).toEqual(PASSED);
    expect(compositeSuffixConflict.run(input(setWithPages([question("Home", "Address"), question("Work", "Address")])))).toEqual(PASSED);
  });

  it("fails when a generated name of a question equals an earlier question name, and names the composite question", () => {
    const set = setWithPages([question("Home_Postcode"), question("Home", "Address")]);
    expect(compositeSuffixConflict.run(input(set))).toEqual({
      state: "failed",
      findings: [
        {
          target: "Home",
          message: 'SchemeServe adds the name Home_Postcode for the question with parts Home on the page "Shop details" (Page1). ' +
            'The question Home_Postcode on the page "Shop details" (Page1) already has this name. The next save of the scheme fails.',
        },
      ],
    });
  });

  it("fails when a generated name of a column equals an earlier column name, and names the generated name", () => {
    const fleet = question("Fleet", "TableControl", [column("Office_taxOfficeNumber"), column("Office", "EmployersReferenceNumber")]);
    expect(compositeSuffixConflict.run(input(setWithPages([fleet])))).toEqual({
      state: "failed",
      findings: [
        {
          target: "Fleet_Office_taxOfficeNumber",
          message:
            'SchemeServe adds the name Fleet_Office_taxOfficeNumber for the column with parts Fleet_Office on the page "Shop details" (Page1). ' +
            'The column Fleet_Office_taxOfficeNumber on the page "Shop details" (Page1) already has this name. The next save of the scheme fails.',
        },
      ],
    });
  });

  it("fails for each generated name of a second composite question with the same name", () => {
    const set = setWithPages([question("Home", "Address"), question("Home", "Address")]);
    expect(compositeSuffixConflict.run(input(set)).findings.map((finding) => finding.target)).toEqual(["Home", "Home", "Home", "Home", "Home"]);
  });

  it("matches the control type in any case, and the names with case", () => {
    expect(compositeSuffixConflict.run(input(setWithPages([question("home_postcode"), question("Home", "ADDRESS")])))).toEqual(PASSED);
    expect(compositeSuffixConflict.run(input(setWithPages([question("Home_Postcode"), question("Home", "ADDRESS")]))).state).toBe("failed");
  });

  it("passes for a composite column of a question that is not multi-row, because Core generates no name for it", () => {
    const set = setWithPages([question("OldTable_Office_taxOfficeNumber"), question("OldTable", "Table", [column("Office", "EmployersReferenceNumber")])]);
    expect(compositeSuffixConflict.run(input(set))).toEqual(PASSED);
  });
});
