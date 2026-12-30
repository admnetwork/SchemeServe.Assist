import { describe, expect, it } from "vitest";
import { col, OCCUPANCY_LOOKUP, page, propertyOwnersSet, q, RESIDENTIAL_LOOKUP, setOf } from "../../../test/property-owners-set";
import { lookupOptions, quoteScope, setBehaviour, type QuestionBehaviour } from "./set-behaviour";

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

describe("a date or number question that holds an old option list", () => {
  const options = [
    { key: "-", value: "-" },
    { key: "18-29", value: "18-29" },
  ];

  // Core checks the format of these types and never reads their options (VD:313-328).
  it.each(["DatePicker", "ExpiryDate", "InceptionDate", "Client.DOB", "Kilometre", "Metre", "Mile", "Money", "Number", "Percentage", "PercentageOfCover"] as const)(
    "gives no options for %s, as a question and as a column",
    (type) => {
      const set = setOf([page("Page1", [q("Own", type, { options }), q("T", "MultiPage", { columns: [col("C", type, { options })] })])]);
      const all = setBehaviour(set, "FirstPremium").pages.flatMap((item) => item.questions);
      expect(byName(all, "Own").options).toEqual({ kind: "none" });
      expect(byName(all, "T_C").options).toEqual({ kind: "none" });
    },
  );

  it.each(["DropDown", "Radio"] as const)("keeps the options of a %s", (type) => {
    const all = setBehaviour(setOf([page("Page1", [q("Own", type, { options })])]), "FirstPremium").pages.flatMap((item) => item.questions);
    expect(byName(all, "Own").options).toEqual({ kind: "list", values: ["-", "18-29"] });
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

describe("a column that the quote type does not show (VD:123-136)", () => {
  const set = setOf([
    page("Page1", [
      q("T", "MultiPage", {
        columns: [
          col("New", "Text", { required: true, showOnMtaQuote: false, showOnRenewalQuote: false }),
          col("Mta", "Text", { required: true, showOnFirstPremiumQuote: false, showOnRenewalQuote: false }),
          col("Renewal", "Text", { required: true, showOnFirstPremiumQuote: false, showOnMtaQuote: false }),
          col("Head", "SmallTitle", { showOnRenewalQuote: false }),
          col("All", "Text"),
        ],
      }),
      q("Hidden", "TableControl", { columns: [col("C", "Text", { showOnFirstPremiumQuote: false, showOnMtaQuote: false, showOnRenewalQuote: false })] }),
    ]),
  ]);

  it.each([
    ["FirstPremium", ["T_New", "T_All"], ["T_New", "T_Head", "T_All"]],
    ["Adjustment", ["T_Mta", "T_All"], ["T_Mta", "T_Head", "T_All"]],
    ["Renewal", ["T_Renewal", "T_All"], ["T_Renewal", "T_All"]],
  ] as const)("is out of the questions and of the column names for %s", (quoteType, columns, parents) => {
    const scope = quoteScope(set, quoteType);
    expect(scope.questions.filter((item) => item.parent !== null).map((item) => item.name)).toEqual(columns);
    expect([...scope.columnParents.keys()]).toEqual(parents);
    // Core keeps the table itself, also when it has no column for the quote type (VD:117-119).
    expect([...scope.multiRow.keys()]).toEqual(["T", "Hidden"]);
    const behaviour = setBehaviour(set, quoteType).pages.flatMap((item) => item.questions.map((question) => question.name));
    expect(behaviour).toEqual(["T", ...columns, "Hidden"]);
  });
});
