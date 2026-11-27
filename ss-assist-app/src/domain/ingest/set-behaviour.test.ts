import { describe, expect, it } from "vitest";
import { OCCUPANCY_LOOKUP, propertyOwnersSet, RESIDENTIAL_LOOKUP } from "../../../test/property-owners-set";
import { lookupOptions, setBehaviour, type QuestionBehaviour } from "./set-behaviour";

function byName(questions: readonly QuestionBehaviour[], name: string): QuestionBehaviour {
  const found = questions.find((question) => question.name === name);
  if (!found) throw new Error(`No question ${name}`);
  return found;
}

describe("setBehaviour", () => {
  const behaviour = setBehaviour(propertyOwnersSet(), "FirstPremium");
  const all = behaviour.pages.flatMap((page) => page.questions);

  it("gives the pages and questions of the quote type, in set order", () => {
    expect(behaviour.pages.map((page) => page.pageId)).toEqual(["Page1", "Page6", "Page3", "Page4"]);
    expect(all.map((question) => question.name)).not.toContain("RenewalReason");
    expect(setBehaviour(propertyOwnersSet(), "Renewal").pages.map((page) => page.pageId)).toEqual(["Page1", "Page6", "Page4"]);
  });

  it("marks a date token as a token, not a value", () => {
    expect(byName(all, "Start_Date").default).toEqual({ kind: "token", value: "Today" });
  });

  it("marks a select prompt as a placeholder, not a value", () => {
    expect(byName(all, "PolicyholderType").default).toEqual({ kind: "placeholder", value: "- Select -" });
  });

  it("gives a plain default as a value, and no default as null", () => {
    expect(byName(all, "MP_AdditionalTradesYesNo").default).toEqual({ kind: "value", value: "No" });
    expect(byName(all, "RolloverYN").default).toBeNull();
  });

  it("gives the options of a choice, and the lookup of a FileLookup", () => {
    expect(byName(all, "RolloverYN").options).toEqual({ kind: "list", values: ["Yes", "No"] });
    expect(byName(all, "MP_PropertyType").options).toEqual({ kind: "lookup", lookupId: RESIDENTIAL_LOOKUP });
    expect(byName(all, "MP_ResidentialOccupancy").options).toEqual({ kind: "lookup", lookupId: OCCUPANCY_LOOKUP });
    expect(byName(all, "Start_Date").options).toEqual({ kind: "none" });
  });

  it("gives the display triggers of each question", () => {
    expect(byName(all, "RolloverYN").triggers).toEqual([
      { action: "Show", rules: [{ testQuestionName: "Start_Date", testType: "GREATER_THAN", testValueType: "Date", testValue: "2025-05-01" }] },
    ]);
    expect(byName(all, "MP_ResidentialOccupancy").triggers).toHaveLength(2);
    expect(byName(all, "MP_PropertyType").triggers).toEqual([]);
  });

  it("gives the required flag, and the parent of a column", () => {
    expect(byName(all, "RolloverYN").required).toBe(true);
    expect(byName(all, "Start_Date").required).toBe(false);
    expect(byName(all, "MP").required).toBe(false);
    expect(byName(all, "MP_Trade")).toEqual(expect.objectContaining({ required: true, parent: "MP", pageId: "Page6" }));
  });

  it("gives the page triggers of a page", () => {
    const company = behaviour.pages.find((page) => page.pageId === "Page4");
    expect(company?.triggers).toEqual([
      { action: "Show", rules: [{ testQuestionName: "PolicyholderType", testType: "NOT_EQUAL", testValueType: "String", testValue: "Individual" }] },
    ]);
  });
});

describe("lookupOptions", () => {
  it("takes the options from the first column, once each, in row order", () => {
    const rows = [
      ["Residential - Flats", "R1"],
      ["Commercial - Shop", "C1"],
      ["Residential - Flats", "R2"],
      [null, "N1"],
      ["", "E1"],
    ];
    expect(lookupOptions(rows)).toEqual(["Residential - Flats", "Commercial - Shop"]);
    // A placeholder row is never an option.
    expect(lookupOptions([["-select-", "S"], ...rows, ["- Select -", "S2"]])).toEqual(["Residential - Flats", "Commercial - Shop"]);
  });
});
