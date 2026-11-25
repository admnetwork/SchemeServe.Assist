import { describe, expect, it } from "vitest";
import { column, question, setWithPages, validSet } from "../../../../test/question-set-builder";
import { buildNameIndex } from "../../question-set/names";
import type { QuestionSet } from "../../question-set/types";
import type { CheckInput } from "../types";
import { uniqueFormName } from "./unique-form-name";

function input(set: QuestionSet): CheckInput {
  return { set, nameIndex: buildNameIndex(set), version: "saved", savedNames: new Set<string>(), riskGroupsRead: true };
}

function targets(set: QuestionSet): string[] {
  return uniqueFormName.run(input(set)).findings.map((finding) => finding.target);
}

describe("unique-form-name", () => {
  it("cites Core's save checks", () => {
    expect(uniqueFormName.id).toBe("unique-form-name");
    expect(uniqueFormName.level).toBe("fail");
    expect(uniqueFormName.source).toBe(
      "SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:383-395, :427-437; SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:924-936, :954-957, :1099-1102; SchemeServe.QuestionSetsApi/Models/QuestionSets/QuestionPage.cs:42-166",
    );
  });

  it("passes when each name occurs once", () => {
    expect(uniqueFormName.run(input(validSet()))).toEqual({ state: "passed", findings: [] });
  });

  it("passes for two names that differ only in case, because Core's match is case-sensitive", () => {
    expect(uniqueFormName.run(input(setWithPages([question("Alpha"), question("alpha")])))).toEqual({ state: "passed", findings: [] });
  });

  it("fails for a question name that occurs twice, and names the later question", () => {
    const set = setWithPages([question("Alpha"), question("Beta")], [question("Alpha")]);
    expect(uniqueFormName.run(input(set))).toEqual({
      state: "failed",
      findings: [{ target: "Alpha", message: "The question at page 2, question 1 has the same name as the question at page 1, question 1." }],
    });
  });

  it("fails for a question name that equals a <question>_<column> name of a multi-row question", () => {
    const set = setWithPages([question("Grid", "TableControl", [column("Row")])], [question("Grid_Row")]);
    expect(uniqueFormName.run(input(set))).toEqual({
      state: "failed",
      findings: [{ target: "Grid_Row", message: "The question at page 2, question 1 has the same name as the column at page 1, question 1, column 1." }],
    });
  });

  it("fails for two columns of one multi-row question with the same name", () => {
    const set = setWithPages([question("Grid", "MultiPage", [column("Row"), column("Row")])]);
    expect(uniqueFormName.run(input(set))).toEqual({
      state: "failed",
      findings: [{ target: "Grid_Row", message: "The column at page 1, question 1, column 2 has the same name as the column at page 1, question 1, column 1." }],
    });
  });

  it("fails for a later question that has the generated name of a composite question", () => {
    const set = setWithPages([question("Contact", "Client.Email"), question("Contact_Email")]);
    expect(uniqueFormName.run(input(set))).toEqual({
      state: "failed",
      findings: [
        {
          target: "Contact_Email",
          message: 'The question at page 1, question 2 has the same name as the name that Core generates for "Contact" at page 1, question 1.',
        },
      ],
    });
  });

  it("fails for a column of a question that is not multi-row, as Core's serializer does", () => {
    const set = setWithPages([question("OldTable", "Table", [column("Office")]), question("OldTable_Office")]);
    expect(uniqueFormName.run(input(set))).toEqual({
      state: "failed",
      findings: [{ target: "OldTable_Office", message: "The question at page 1, question 2 has the same name as the column at page 1, question 1, column 1." }],
    });
  });

  it("gives one finding for each repeat of a name", () => {
    const set = setWithPages([question("Alpha"), question("Alpha")], [question("Alpha")]);
    expect(targets(set)).toEqual(["Alpha", "Alpha"]);
  });

  it("gives one finding for a second question with the name of a composite question, and none for its generated names", () => {
    const set = setWithPages([question("Home", "Address"), question("Home", "Address")]);
    expect(targets(set)).toEqual(["Home"]);
  });

  it("fails for a question with the name of a question that Core adds on the calculation page", () => {
    const set = setWithPages([question("Alpha")], [question("IPT")]);
    expect(uniqueFormName.run(input(set))).toEqual({
      state: "failed",
      findings: [
        {
          target: "IPT",
          message:
            'The question "IPT" that Core adds on the page "PageCalculation", because the set has no page with that id, has the same name as the question at page 2, question 1.',
        },
      ],
    });
  });

  it("fails for each of the nine names of the calculation page", () => {
    const names = ["BasicPremiumTotal", "PackageDiscount", "TotalPremiumNet", "IPT", "PolicyFee", "TotalPremium", "CommissionFromInsurer", "Commission", "DueFromBroker"];
    expect(targets(setWithPages(names.map((name) => question(name))))).toEqual(names);
  });

  it("passes for a calculation-page name in another case, because Core's match is case-sensitive", () => {
    expect(uniqueFormName.run(input(setWithPages([question("ipt")])))).toEqual({ state: "passed", findings: [] });
  });

  it("passes for a calculation-page name when the set has the page PageCalculation, because Core then adds no page", () => {
    const set = setWithPages([question("Alpha")], [question("IPT")]);
    set.questionPages[1] = { ...set.questionPages[1], questionPageId: "PageCalculation" };
    expect(uniqueFormName.run(input(set))).toEqual({ state: "passed", findings: [] });
  });

  it("matches the page id PageCalculation with case, as Core does", () => {
    const set = setWithPages([question("IPT")]);
    set.questionPages[0] = { ...set.questionPages[0], questionPageId: "pagecalculation" };
    expect(targets(set)).toEqual(["IPT"]);
  });
});
