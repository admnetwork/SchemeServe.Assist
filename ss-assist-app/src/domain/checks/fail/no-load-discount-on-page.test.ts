import { describe, expect, it } from "vitest";
import { column, question, setWithPages, validSet } from "../../../../test/question-set-builder";
import { buildNameIndex } from "../../question-set/names";
import type { QuestionSet } from "../../question-set/types";
import type { CheckInput } from "../types";
import { noLoadDiscountOnPage } from "./no-load-discount-on-page";

function input(set: QuestionSet): CheckInput {
  return { set, nameIndex: buildNameIndex(set), version: "saved", savedNames: new Set<string>(), riskGroupsRead: true };
}

function message(type: string): string {
  return (
    `The question Adjust has the type ${type}. This type is not allowed on a page. ` +
    "The next publish of the scheme stops with an error, after SchemeServe writes a part of it."
  );
}

describe("no-load-discount-on-page", () => {
  it("cites Core's publish step and the load and discount types", () => {
    expect(noLoadDiscountOnPage.id).toBe("no-load-discount-on-page");
    expect(noLoadDiscountOnPage.level).toBe("fail");
    expect(noLoadDiscountOnPage.source).toBe(
      "SchemeServe.QuestionSetsApi/DAL/QuestionSetsData.cs:641-644; SchemeServe.QuestionSetsApi/Models/SchemeServeObjects/QuestionControlTypes.cs:150-156",
    );
  });

  it("passes for the valid set, which has a Total question on its calculation page", () => {
    expect(noLoadDiscountOnPage.run(input(validSet()))).toEqual({ state: "passed", findings: [] });
  });

  it.each(["TotalLoad", "TotalDiscount", "TableLoad", "TableDiscount"])("fails for a page question of type %s", (type) => {
    const set = setWithPages([question("Name"), question("Adjust", type)]);
    expect(noLoadDiscountOnPage.run(input(set))).toEqual({ state: "failed", findings: [{ target: "Adjust", message: message(type) }] });
  });

  it("matches the type in any case, and names the type as Core spells it", () => {
    const set = setWithPages([question("Name"), question("Adjust", "totaldiscount")]);
    expect(noLoadDiscountOnPage.run(input(set))).toEqual({
      state: "failed",
      findings: [{ target: "Adjust", message: message("TotalDiscount") }],
    });
  });

  it("gives no finding for a column, because Core checks page questions only", () => {
    const set = setWithPages([question("Grid", "TableControl", [column("Adjust", "TotalLoad")])]);
    expect(noLoadDiscountOnPage.run(input(set))).toEqual({ state: "passed", findings: [] });
  });

  it("gives the path as the target when the form name is missing", () => {
    const set = setWithPages([question("Name"), question(null, "TotalLoad")]);
    expect(noLoadDiscountOnPage.run(input(set)).findings.map((finding) => finding.target)).toEqual([
      "questionPages[0].questions[1].controlType",
    ]);
  });

  it("gives the path as the target for a form name of .NET white space only, such as U+0085", () => {
    const set = setWithPages([question("Name"), question("\u0085", "TotalLoad")]);
    expect(noLoadDiscountOnPage.run(input(set)).findings.map((finding) => finding.target)).toEqual([
      "questionPages[0].questions[1].controlType",
    ]);
  });
});
