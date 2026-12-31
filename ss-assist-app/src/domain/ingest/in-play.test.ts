import { describe, expect, it } from "vitest";
import { col, page, propertyOwnersSet, q, rule, setOf, show, hide, yesNo } from "../../../test/property-owners-set";
import { questionsInPlay, type InPlayResult } from "./in-play";

// Core works out the display triggers in SchemeServe.QuoteApi/BLL/InternalValidationServiceDataProcessor.cs (IVS
// below) and builds them in SchemeServe.QuoteApi/DAL/ValidationData.cs (VD below).

const NOW = new Date("2026-11-27T10:00:00Z");

function names(result: InPlayResult): string[] {
  return result.questions.map((question) => question.name);
}

function required(result: InPlayResult): string[] {
  return result.questions.filter((question) => question.required).map((question) => question.name);
}

describe("questionsInPlay on the property owners shape", () => {
  it("brings RolloverYN into play for a start date after the trigger date", () => {
    const before = questionsInPlay(propertyOwnersSet(), { Start_Date: "2025-04-01" }, "FirstPremium", { now: NOW });
    expect(names(before)).not.toContain("RolloverYN");
    const after = questionsInPlay(propertyOwnersSet(), { Start_Date: "2026-12-01" }, "FirstPremium", { now: NOW });
    expect(required(after)).toContain("RolloverYN");
    expect(names(after)).not.toContain("RolloverDetail");
    expect(after.issues).toEqual([]);
  });

  it("works out a chain: the answer Yes to RolloverYN brings its detail into play", () => {
    const result = questionsInPlay(propertyOwnersSet(), { Start_Date: "2026-12-01", RolloverYN: "Yes" }, "FirstPremium", { now: NOW });
    expect(required(result)).toEqual(expect.arrayContaining(["RolloverYN", "RolloverDetail"]));
  });

  it("hides a target when the question that its rule tests is hidden, IVS:111-118", () => {
    // RolloverYN keeps the answer Yes, but the start date hides it, so its detail is hidden too.
    const result = questionsInPlay(propertyOwnersSet(), { Start_Date: "2025-04-01", RolloverYN: "Yes" }, "FirstPremium", { now: NOW });
    expect(names(result)).not.toContain("RolloverDetail");
  });

  it("leaves out the types that VD:100-104 leaves out, and keeps a question with no trigger", () => {
    const result = questionsInPlay(propertyOwnersSet(), {}, "FirstPremium", { now: NOW });
    expect(names(result)).not.toContain("RolloverUpload");
    expect(names(result)).not.toContain("PremiumTotal");
    expect(names(result)).toContain("Start_Date");
    expect(required(result)).toContain("PolicyholderType");
  });

  it("brings residential occupancy and additional trades into play for a residential row only", () => {
    const answers = {
      Start_Date: "2026-12-01",
      "MP_PropertyType_Row#0": "Residential - Flats",
      "MP_PropertyType_Row#1": "Commercial - Shop",
    };
    const result = questionsInPlay(propertyOwnersSet(), answers, "FirstPremium", { now: NOW });
    const row0 = result.questions.filter((question) => question.row === "_Row#0").map((question) => question.formName);
    expect(row0).toEqual(["MP_InsuredAddress", "MP_PropertyType", "MP_ResidentialOccupancy", "MP_AdditionalTradesYesNo"]);
    const row1 = result.questions.filter((question) => question.row === "_Row#1").map((question) => question.formName);
    expect(row1).toEqual(["MP_InsuredAddress", "MP_PropertyType", "MP_Trade", "MP_AdditionalTradesYesNo"]);
    expect(names(result)).toContain("MP_ResidentialOccupancy_Row#0");
    expect(names(result)).not.toContain("MP_ResidentialOccupancy_Row#1");
    expect(names(result)).toContain("MP_Trade_Row#1");
    expect(names(result)).not.toContain("MP_Trade_Row#0");
    expect(result.issues).toEqual([]);
  });

  it("brings trade and residential occupancy into play for a commercial type with a flat above", () => {
    const answers = { "MP_PropertyType_Row#0": "Commercial - Office with Flat Above" };
    const result = questionsInPlay(propertyOwnersSet(), answers, "FirstPremium", { now: NOW });
    expect(required(result)).toEqual(
      expect.arrayContaining(["MP_Trade_Row#0", "MP_ResidentialOccupancy_Row#0", "MP_AdditionalTradesYesNo_Row#0"]),
    );
  });

  it("brings the additional trade description into play only in the row that answers Yes", () => {
    const answers = {
      "MP_PropertyType_Row#0": "Residential - Flats",
      "MP_AdditionalTradesYesNo_Row#0": "Yes",
      "MP_PropertyType_Row#1": "Residential - House",
      "MP_AdditionalTradesYesNo_Row#1": "No",
    };
    const result = questionsInPlay(propertyOwnersSet(), answers, "FirstPremium", { now: NOW });
    expect(names(result)).toContain("MP_AdditionalTradeDescription_Row#0");
    expect(names(result)).not.toContain("MP_AdditionalTradeDescription_Row#1");
  });

  it("gives no cell of the _Row0 form for a multi-page, IVS:86-93", () => {
    const result = questionsInPlay(propertyOwnersSet(), { "MP_PropertyType_Row#0": "Residential - Flats" }, "FirstPremium", { now: NOW });
    expect(result.questions.some((question) => question.row === "_Row0")).toBe(false);
  });

  it("asks residential occupancy for a row with no property type, as MULTI_CONTAINS matches an empty answer", () => {
    // RuleEvaluationService.cs:475. The row exists because another cell of it has an answer.
    const result = questionsInPlay(propertyOwnersSet(), { "MP_InsuredAddress_Postcode_Row#0": "AB1 2CD" }, "FirstPremium", { now: NOW });
    expect(names(result)).toContain("MP_ResidentialOccupancy_Row#0");
    expect(names(result)).not.toContain("MP_Trade_Row#0");
  });

  it("never shows a column that the trigger NEVERSHOW targets, and leaves out a Title column, VD:129-133", () => {
    const result = questionsInPlay(propertyOwnersSet(), { "MP_PropertyType_Row#0": "Commercial - Shop" }, "FirstPremium", { now: NOW });
    expect(names(result)).not.toContain("MP_TradeGroup_Row#0");
    expect(names(result)).not.toContain("MP_SectionHeader_Row#0");
  });

  it("finds an answer with a name in another case, as Answers.GetValue does", () => {
    // SchemeServe.QuoteApi/Models/Answers.cs:60-63.
    const result = questionsInPlay(propertyOwnersSet(), { start_date: "2026-12-01" }, "FirstPremium", { now: NOW });
    expect(names(result)).toContain("RolloverYN");
  });

  it("gives a known result for a Decimal rule on a date answer, as Core reads the date as 0", () => {
    // The shape of two rules on dev: a multi-page cell shown by a Decimal test of the start date.
    const set = setOf([
      page("Page1", [q("Start_Date", "InceptionDate")]),
      page(
        "Page6",
        [q("MP", "MultiPage", { columns: [col("PropertyType", "Text"), col("AlarmYN", "Radio", { required: true }), col("TheftExcess", "Text", { required: true })] })],
        [
          show("MP_AlarmYN", rule("Start_Date", "GREATER_THAN", "Decimal", "31-10-2024")),
          show("MP_TheftExcess", rule("Start_Date", "EQUAL", "Decimal", "250")),
        ],
      ),
    ]);
    const result = questionsInPlay(set, { Start_Date: "2026-12-01", "MP_PropertyType_Row#0": "a" }, "FirstPremium", { now: NOW });
    expect(result.unknown).toEqual([]);
    expect(result.issues).toEqual([]);
    expect(names(result)).not.toContain("MP_AlarmYN_Row#0");
    expect(names(result)).not.toContain("MP_TheftExcess_Row#0");
  });

  it("marks a multi-page as not required, because VD:721 adds no rule for a multi-row type", () => {
    const result = questionsInPlay(propertyOwnersSet(), {}, "FirstPremium", { now: NOW });
    expect(result.questions.find((question) => question.name === "MP")?.required).toBe(false);
  });
});

// Core gives each multi-page the row "_Row#0", and never reads "_Row#0" of a table for a rule outside the row
// (IVS:71-129, TableChild.cs:5). Core changed this from "_Row0" in 892c59cc9, 8ad3bdf92, and 46427ee66.
describe("questionsInPlay, row 0 of a multi-page and of a table", () => {
  const rows = (type: "MultiPage" | "TableControl", trigger: ReturnType<typeof show>, columns = [col("C", "Radio", { required: true, options: yesNo() })]) =>
    setOf([page("Page1", [q("T", type, { columns }), q("D", "Text", { required: true })], [trigger])]);
  const play = (set: ReturnType<typeof setOf>, answers: Record<string, string>) => questionsInPlay(set, answers, "FirstPremium", { now: NOW });

  it("multi-page: reads no empty row beside the one row, for a Hide trigger on any row", () => {
    const set = rows("MultiPage", hide("D", rule("T_C", "NOT_EQUAL", "String", "Yes")));
    expect(names(play(set, { "T_C_Row#0": "Yes" }))).toContain("D");
    expect(names(play(set, { "T_C_Row#0": "No" }))).not.toContain("D");
  });

  it("multi-page: reads no empty row beside the one row, for a Show trigger on any row", () => {
    const set = rows("MultiPage", show("D", rule("T_C", "NOT_EQUAL", "String", "Yes")));
    expect(names(play(set, { "T_C_Row#0": "Yes" }))).not.toContain("D");
    expect(names(play(set, { "T_C_Row#0": "No" }))).toContain("D");
  });

  it("table: a rule outside the table does not read row 0, and reads each later row", () => {
    const set = rows("TableControl", show("D", rule("T_C", "EQUAL", "String", "Yes")));
    expect(names(play(set, { "T_C_Row#0": "Yes" }))).not.toContain("D");
    expect(names(play(set, { "T_C_Row#0": "Yes", "T_C_Row#1": "No" }))).not.toContain("D");
    expect(names(play(set, { "T_C_Row#0": "No", "T_C_Row#1": "Yes" }))).toContain("D");
  });

  // POST /quote writes no answer whose column name has no row, so a quote needs the first row (R24).
  it("table with no rows: gives the questions of row 0 and no name without a row", () => {
    const set = rows("TableControl", show("D", rule("T_C", "EQUAL", "String", "Yes")));
    expect(required(play(set, {}))).toEqual(["T_C_Row#0"]);
    expect(required(play(set, { "T_C_Row#1": "No" }))).toEqual(["T_C_Row#1"]);
  });

  it("multi-page with no rows: gives the questions of row 0, as Core checks them", () => {
    const set = rows("MultiPage", show("D", rule("T_C", "EQUAL", "String", "Yes")));
    expect(required(play(set, {}))).toEqual(["T_C_Row#0"]);
  });

  it("hidden multi-page with no rows: gives no question of row 0", () => {
    const set = rows("MultiPage", show("T", rule("D", "EQUAL", "String", "Yes")));
    expect(names(play(set, {}))).toEqual(["D"]);
  });

  it("table: a cell of a multi-page whose name starts with the name of the table gives the table no row 0", () => {
    const set = setOf([
      page("Page1", [
        q("Prop", "TableControl", { columns: [col("Kind", "Text", { required: true }), col("Site", "Address")] }),
        q("Prop_Units", "MultiPage", { columns: [col("Flag", "Radio", { options: yesNo() })] }),
      ]),
    ]);
    // A table with no row at all gets row 0, so a later row shows which cells give the table its row 0.
    expect(required(play(set, { "Prop_Kind_Row#1": "x", "Prop_Units_Flag_Row#0": "Yes" }))).toEqual(["Prop_Kind_Row#1"]);
    // A part of a composite column is a cell of the table.
    expect(required(play(set, { "Prop_Kind_Row#1": "x", "Prop_Site_Postcode_Row#0": "AB1 2CD" }))).toEqual(["Prop_Kind_Row#0", "Prop_Kind_Row#1"]);
  });

  it("table: keeps the cells of row 0, each with the trigger of its own row", () => {
    const columns = [col("C", "Radio", { required: true, options: yesNo() }), col("E", "Text", { required: true })];
    const set = rows("TableControl", show("T_E", rule("T_C", "EQUAL", "String", "Yes")), columns);
    expect(names(play(set, { "T_C_Row#0": "Yes" }))).toEqual(["T", "T_C_Row#0", "T_E_Row#0", "D"]);
    expect(names(play(set, { "T_C_Row#0": "No", "T_C_Row#1": "Yes" }))).toEqual(["T", "T_C_Row#0", "T_C_Row#1", "T_E_Row#1", "D"]);
  });
});

describe("questionsInPlay, the quote type and the page triggers", () => {
  it("applies the page and question flags of the quote type, VD:70-96", () => {
    const firstPremium = questionsInPlay(propertyOwnersSet(), {}, "FirstPremium", { now: NOW });
    expect(names(firstPremium)).toContain("NewBusinessDeclaration");
    expect(names(firstPremium)).not.toContain("RenewalReason");
    const renewal = questionsInPlay(propertyOwnersSet(), {}, "Renewal", { now: NOW });
    expect(names(renewal)).not.toContain("NewBusinessDeclaration");
    expect(names(renewal)).toContain("RenewalReason");
    const adjustment = questionsInPlay(propertyOwnersSet(), {}, "Adjustment", { now: NOW });
    expect(names(adjustment)).not.toContain("NewBusinessDeclaration");
    expect(names(adjustment)).not.toContain("RenewalReason");
  });

  it("hides the questions of a page that its page trigger hides, IVS:291-323 and IVS:390-404", () => {
    const individual = questionsInPlay(propertyOwnersSet(), { PolicyholderType: "Individual" }, "FirstPremium", { now: NOW });
    expect(names(individual)).not.toContain("CompanyNumber");
    const company = questionsInPlay(propertyOwnersSet(), { PolicyholderType: "Company" }, "FirstPremium", { now: NOW });
    expect(required(company)).toContain("CompanyNumber");
  });

  it("leaves out a post-quote page, VD:72-73", () => {
    const set = setOf([page("Page1", [q("Later", "Text", { required: true })], [], { isPostQuote: true })]);
    expect(names(questionsInPlay(set, {}, "FirstPremium", { now: NOW }))).toEqual([]);
  });
});

describe("questionsInPlay, how several triggers on one target combine", () => {
  function twoTriggers(...triggers: ReturnType<typeof show>[]) {
    return setOf([page("Page1", [q("A", "Text"), q("B", "Text"), q("Target", "Text", { required: true })], triggers)]);
  }

  it("shows a target when any Show trigger matches, IVS:216-219", () => {
    const set = twoTriggers(show("Target", rule("A", "EQUAL", "String", "x")), show("Target", rule("B", "EQUAL", "String", "y")));
    expect(names(questionsInPlay(set, { B: "y" }, "FirstPremium", { now: NOW }))).toContain("Target");
    expect(names(questionsInPlay(set, {}, "FirstPremium", { now: NOW }))).not.toContain("Target");
  });

  it("needs every rule of one trigger to match, IVS:345-363", () => {
    const set = twoTriggers(show("Target", rule("A", "EQUAL", "String", "x"), rule("B", "EQUAL", "String", "y")));
    expect(names(questionsInPlay(set, { A: "x" }, "FirstPremium", { now: NOW }))).not.toContain("Target");
    expect(names(questionsInPlay(set, { A: "x", B: "y" }, "FirstPremium", { now: NOW }))).toContain("Target");
  });

  it("shows a Hide target when its rules do not match, IVS:366-375", () => {
    const set = twoTriggers(hide("Target", rule("A", "EQUAL", "String", "x")));
    expect(names(questionsInPlay(set, {}, "FirstPremium", { now: NOW }))).toContain("Target");
    expect(names(questionsInPlay(set, { A: "x" }, "FirstPremium", { now: NOW }))).not.toContain("Target");
  });
});

describe("questionsInPlay reports what it cannot work out", () => {
  it("reports a Lookup rule, and gives its target as unknown, not as in play or out of play", () => {
    const set = setOf([
      page("Page1", [q("Kind", "Text"), q("Target", "Radio", { required: true, options: yesNo() })], [
        show("Target", rule("Kind", "EQUAL", "Lookup", "a", "DATALOOKUP_ID_77")),
      ]),
    ]);
    const result = questionsInPlay(set, { Kind: "a" }, "FirstPremium", { now: NOW });
    expect(names(result)).not.toContain("Target");
    expect(result.unknown.map((question) => question.name)).toEqual(["Target"]);
    expect(result.issues).toEqual([
      expect.objectContaining({ kind: "unevaluable-rule", target: "Target", testQuestionName: "Kind", testType: "EQUAL", testValueType: "Lookup" }),
    ]);
  });

  it("gives a known result when a known rule decides the trigger without the unknown one", () => {
    // Every rule must match. A known false rule decides the result.
    const set = setOf([
      page("Page1", [q("Kind", "Text"), q("Other", "Text"), q("Target", "Text")], [
        show("Target", rule("Kind", "EQUAL", "Lookup", "a", "DATALOOKUP_ID_77"), rule("Other", "EQUAL", "String", "z")),
      ]),
    ]);
    const result = questionsInPlay(set, { Kind: "a", Other: "not z" }, "FirstPremium", { now: NOW });
    expect(result.unknown).toEqual([]);
    expect(names(result)).not.toContain("Target");
  });

  describe("a load error, which makes Core refuse the whole set", () => {
    function base(triggers: ReturnType<typeof show>[]) {
      return page("Page1", [q("A", "Text"), q("Target", "Text", { required: true })], triggers);
    }

    function expectAllUnknown(result: InPlayResult) {
      expect(result.questions).toEqual([]);
      expect(result.unknown.map((question) => question.name)).toEqual(["A", "Target"]);
    }

    it("reports a question trigger with no target, VD:198", () => {
      const set = setOf([base([{ rules: [rule("A", "EQUAL", "String", "x")], action: "Show", targetQuestion: null }])]);
      const result = questionsInPlay(set, {}, "FirstPremium", { now: NOW });
      expect(result.issues).toEqual([{ kind: "null-trigger-target", pageId: "Page1" }]);
      expectAllUnknown(result);
    });

    it("reports a rule with no test question, VD:794-795", () => {
      const noName = { ...rule("A", "EQUAL", "String", "x"), testQuestionName: null };
      const set = setOf([base([show("Target", noName)])]);
      const result = questionsInPlay(set, {}, "FirstPremium", { now: NOW });
      expect(result.issues).toEqual([{ kind: "rule-without-test-question", trigger: "question", target: "Target" }]);
      expectAllUnknown(result);
    });

    it("reports a page trigger whose page the set does not have, VD:164-166", () => {
      const set = setOf([base([])], [{ action: "Show", pageName: "PageMissing", rules: [rule("A", "EQUAL", "String", "x")] }]);
      const result = questionsInPlay(set, {}, "FirstPremium", { now: NOW });
      expect(result.issues).toEqual([{ kind: "missing-trigger-page", pageName: "PageMissing" }]);
      expectAllUnknown(result);
    });
  });

  it("reports a trigger loop, which Core refuses, IVS:160-166", () => {
    const set = setOf([
      page("Page1", [q("A", "Text"), q("B", "Text")], [
        show("A", rule("B", "EQUAL", "String", "")),
        hide("B", rule("A", "EQUAL", "String", "")),
      ]),
    ]);
    const result = questionsInPlay(set, {}, "FirstPremium", { now: NOW });
    expect(result.issues).toEqual([{ kind: "trigger-loop" }]);
    expect(result.questions).toEqual([]);
  });
});

// Task 9s (Nic, 2026-11-30): the reason of a question in play. Each branch is a Show trigger, or the Show triggers of
// a page, whose conditions are all true for the current answers. A reason is given only when code is certain.
describe("questionsInPlay gives the reason of a question that a trigger shows", () => {
  function shownBy(result: InPlayResult, name: string) {
    return result.questions.find((question) => question.name === name)?.shownBy;
  }

  const options = { now: NOW, reasons: true };

  it("names the question and the answer of a question trigger, and gives no reason for an always-visible question", () => {
    const set = setOf([
      page("Page1", [q("Exempt", "Radio", { options: yesNo() }), q("RefNumber", "Text", { required: true })], [show("RefNumber", rule("Exempt", "EQUAL", "String", "No"))]),
    ]);
    const result = questionsInPlay(set, { Exempt: "No" }, "FirstPremium", options);
    expect(shownBy(result, "RefNumber")).toEqual([{ via: "question", conditions: [{ name: "Exempt", value: "No" }] }]);
    expect(names(result)).toContain("Exempt");
    expect(shownBy(result, "Exempt")).toBeUndefined();
  });

  it("gives no reason unless the caller asks for the reasons", () => {
    const set = setOf([page("Page1", [q("Exempt", "Text"), q("RefNumber", "Text")], [show("RefNumber", rule("Exempt", "EQUAL", "String", "No"))])]);
    expect(shownBy(questionsInPlay(set, { Exempt: "No" }, "FirstPremium", { now: NOW }), "RefNumber")).toBeUndefined();
  });

  it("names the condition of a page trigger for a question of that page", () => {
    const set = setOf(
      [page("Page1", [q("Legal", "Radio", { options: yesNo() })]), page("Page2", [q("LegalNotes", "Text", { required: true })])],
      [{ action: "Show", pageName: "Page2", rules: [rule("Legal", "EQUAL", "String", "Yes")] }],
    );
    const result = questionsInPlay(set, { Legal: "Yes" }, "FirstPremium", options);
    expect(shownBy(result, "LegalNotes")).toEqual([{ via: "page", conditions: [{ name: "Legal", value: "Yes" }] }]);
  });

  it("names every condition of an AND, in the order of the rules", () => {
    const set = setOf([
      page("Page1", [q("A", "Text"), q("B", "Text"), q("Target", "Text")], [show("Target", rule("A", "EQUAL", "String", "x"), rule("B", "NOT_EQUAL", "String", "y"))]),
    ]);
    const result = questionsInPlay(set, { A: "x", B: "z" }, "FirstPremium", options);
    expect(shownBy(result, "Target")).toEqual([{ via: "question", conditions: [{ name: "A", value: "x" }, { name: "B", value: "z" }] }]);
  });

  it("names only the true branch of an OR of two Show triggers", () => {
    const set = setOf([
      page("Page1", [q("A", "Text"), q("B", "Text"), q("Target", "Text")], [show("Target", rule("A", "EQUAL", "String", "x")), show("Target", rule("B", "EQUAL", "String", "y"))]),
    ]);
    const one = questionsInPlay(set, { A: "no", B: "y" }, "FirstPremium", options);
    expect(shownBy(one, "Target")).toEqual([{ via: "question", conditions: [{ name: "B", value: "y" }] }]);
    const both = questionsInPlay(set, { A: "x", B: "y" }, "FirstPremium", options);
    expect(shownBy(both, "Target")).toEqual([
      { via: "question", conditions: [{ name: "A", value: "x" }] },
      { via: "question", conditions: [{ name: "B", value: "y" }] },
    ]);
  });

  it("gives no reason for a question that a rule that code cannot evaluate controls", () => {
    const set = setOf([
      page("Page1", [q("Kind", "Text"), q("Target", "Text", { required: true })], [show("Target", rule("Kind", "EQUAL", "Lookup", "a", "DATALOOKUP_ID_77"))]),
    ]);
    const result = questionsInPlay(set, { Kind: "a" }, "FirstPremium", options);
    expect(result.unknown.map((question) => question.name)).toEqual(["Target"]);
    expect(result.unknown[0]?.shownBy).toBeUndefined();
  });

  it("names the true branch when the other branch has a rule that code cannot evaluate", () => {
    const set = setOf([
      page("Page1", [q("Kind", "Text"), q("B", "Text"), q("Target", "Text")], [
        show("Target", rule("Kind", "EQUAL", "Lookup", "a", "DATALOOKUP_ID_77")),
        show("Target", rule("B", "EQUAL", "String", "y")),
      ]),
    ]);
    const result = questionsInPlay(set, { Kind: "a", B: "y" }, "FirstPremium", options);
    expect(shownBy(result, "Target")).toEqual([{ via: "question", conditions: [{ name: "B", value: "y" }] }]);
  });

  it("gives no reason for a question that a Hide trigger does not hide", () => {
    const set = setOf([page("Page1", [q("A", "Text"), q("Target", "Text")], [hide("Target", rule("A", "EQUAL", "String", "x"))])]);
    const result = questionsInPlay(set, { A: "y" }, "FirstPremium", options);
    expect(names(result)).toContain("Target");
    expect(shownBy(result, "Target")).toBeUndefined();
  });

  it("names the cell of the same row for a column trigger", () => {
    const answers = { "MP_PropertyType_Row#0": "Residential - Flats", "MP_AdditionalTradesYesNo_Row#0": "Yes" };
    const result = questionsInPlay(propertyOwnersSet(), answers, "FirstPremium", options);
    expect(shownBy(result, "MP_AdditionalTradeDescription_Row#0")).toEqual([{ via: "question", conditions: [{ name: "MP_AdditionalTradesYesNo_Row#0", value: "Yes" }] }]);
  });

  it("gives no reason when a Show trigger with no rules always shows the question (review O1)", () => {
    const set = setOf([page("Page1", [q("A", "Text"), q("Target", "Text")], [show("Target"), show("Target", rule("A", "EQUAL", "String", "x"))])]);
    const result = questionsInPlay(set, { A: "x" }, "FirstPremium", options);
    expect(names(result)).toContain("Target");
    expect(shownBy(result, "Target")).toBeUndefined();
    const pageSet = setOf([page("Page1", [q("A", "Text")]), page("Page2", [q("Target", "Text")])], [{ action: "Show", pageName: "Page2", rules: [] }]);
    expect(shownBy(questionsInPlay(pageSet, {}, "FirstPremium", options), "Target")).toBeUndefined();
  });

  it("gives no reason after a trigger loop", () => {
    const set = setOf([
      page("Page1", [q("A", "Text"), q("B", "Text")], [show("A", rule("B", "EQUAL", "String", "")), hide("B", rule("A", "EQUAL", "String", ""))]),
    ]);
    const result = questionsInPlay(set, {}, "FirstPremium", options);
    expect([...result.questions, ...result.unknown].every((question) => question.shownBy === undefined)).toBe(true);
  });
});

describe("questionsInPlay, a column that the quote type does not show (VD:123-136)", () => {
  const flags = { FirstPremium: { showOnFirstPremiumQuote: false }, Adjustment: { showOnMtaQuote: false }, Renewal: { showOnRenewalQuote: false } } as const;
  const types = ["FirstPremium", "Adjustment", "Renewal"] as const;
  const tableOf = (type: "MultiPage" | "TableControl", out: (typeof types)[number]) =>
    setOf([
      page(
        "Page1",
        [q("T", type, { columns: [col("G", "Radio", { required: true, options: yesNo(), ...flags[out] }), col("K", "Text", { required: true })] }), q("D", "Text", { required: true })],
        [show("D", rule("T_G", "EQUAL", "String", "Yes"))],
      ),
    ]);

  it.each(types)("does not ask it for %s, and a rule on it reads no row", (out) => {
    for (const quoteType of types) {
      const result = questionsInPlay(tableOf("MultiPage", out), { "T_G_Row#0": "Yes" }, quoteType, { now: NOW });
      expect(names(result)).toEqual(quoteType === out ? ["T", "T_K_Row#0"] : ["T", "T_G_Row#0", "T_K_Row#0", "D"]);
    }
  });

  it.each(types)("still gives a table its row 0 for %s, because the quote writes that row", (out) => {
    expect(names(questionsInPlay(tableOf("TableControl", out), { "T_G_Row#0": "Yes" }, out, { now: NOW }))).toEqual(["T", "T_K_Row#0"]);
  });
});
