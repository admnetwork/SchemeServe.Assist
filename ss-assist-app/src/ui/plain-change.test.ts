import { describe, expect, it } from "vitest";
import { validSet } from "../../test/question-set-builder";
import { applyChange } from "../domain/change/apply";
import { diffSets } from "../domain/change/diff";
import type { DataLookup } from "../domain/change/lookups";
import type { OneChange } from "../domain/change/one-change";
import { describeChange, type PlainChange } from "./plain-change";

// The plain words of a scheme edit, built in code from the diff entries and the two sets.
// The fixture has one page "Shop details" (Page1) with ShopName, ShopType, StockItems, and CoverTerm.
// All names and values are synthetic.

const LOOKUPS: DataLookup[] = [
  { dataLookupId: 41, displayName: "Vehicle Makes" },
  { dataLookupId: 42, displayName: "Occupations" },
];

function describeOf(change: OneChange): PlainChange {
  const before = validSet();
  const applied = applyChange(before, change, new Set(LOOKUPS.map((lookup) => String(lookup.dataLookupId))));
  if (!applied.ok) throw new Error("The change does not apply.");
  return describeChange({ entries: diffSets(before, applied.set), before, after: applied.set, lookups: LOOKUPS });
}

function onlyItem(plain: PlainChange) {
  expect(plain.groups).toHaveLength(1);
  expect(plain.groups[0].items).toHaveLength(1);
  return plain.groups[0].items[0];
}

describe("describeChange", () => {
  describe("add-question", () => {
    it("names the page by its title, the neighbour by its text, and the type by its plain label", () => {
      const plain = describeOf({
        op: "add-question",
        page: "Page1",
        after: "ShopType",
        question: { formName: "Fee", controlType: "Money", text: "Fee", required: false },
      });
      expect(plain.groups[0].page).toBe("Shop details");
      expect(onlyItem(plain)).toEqual({
        text: "Add question Fee (Money) to Shop details, after Shop type. Shown on all quote types. Not required.",
        details: [],
      });
      expect(plain.pages).toBe(1);
      expect(plain.questions).toBe(1);
    });

    it("says the start of the page, the quote types that show it, the required state, and the options", () => {
      const plain = describeOf({
        op: "add-question",
        page: "Page1",
        after: null,
        question: {
          formName: "Trade",
          controlType: "DropDown",
          text: "Trade",
          required: true,
          showOnRenewalQuote: false,
          options: [
            { key: "Retail", value: "Retail" },
            { key: "Trade", value: "Trade" },
          ],
        },
      });
      expect(onlyItem(plain)).toEqual({
        text: "Add question Trade (List) to Shop details, at the start of the page. Shown on new business and adjustments only. Required.",
        details: ["Options: Retail, Trade"],
      });
    });

    it("says when no quote type shows the question", () => {
      const plain = describeOf({
        op: "add-question",
        page: "Page1",
        after: "CoverTerm",
        question: {
          formName: "ShopNotes",
          controlType: "TextArea",
          text: "Shop notes",
          required: false,
          showOnFirstPremiumQuote: false,
          showOnMtaQuote: false,
          showOnRenewalQuote: false,
        },
      });
      expect(onlyItem(plain).text).toBe("Add question Shop notes (Long text) to Shop details, after Cover term. Not shown on any quote type. Not required.");
    });

    it("names the lookup by its name, not its id", () => {
      const plain = describeOf({
        op: "add-question",
        page: "Page1",
        after: "CoverTerm",
        question: { formName: "VehicleMake", controlType: "FileLookup", text: "Vehicle make", required: false, fileLookup: "41" },
      });
      expect(onlyItem(plain)).toEqual({
        text: "Add question Vehicle make (Lookup) to Shop details, after Cover term. Shown on all quote types. Not required. Uses the lookup Vehicle Makes.",
        details: [],
      });
    });
  });

  describe("update-question", () => {
    it("gives the required state before and after", () => {
      const plain = describeOf({ op: "update-question", formName: "ShopName", field: "required", value: false });
      expect(onlyItem(plain)).toEqual({ text: "Change question Shop name (ShopName) on Shop details.", details: ["Required: yes → no"] });
      expect(plain.pages).toBe(1);
      expect(plain.questions).toBe(1);
    });

    it("gives the help text before and after", () => {
      const plain = describeOf({ op: "update-question", formName: "ShopName", field: "helpText", value: "The name over the door." });
      expect(onlyItem(plain).details).toEqual(["Help text: The trading name. → The name over the door."]);
    });

    it("gives the question text before and after", () => {
      const plain = describeOf({ op: "update-question", formName: "ShopName", field: "text", value: "Trading name" });
      expect(onlyItem(plain).details).toEqual(["Question text: Shop name → Trading name"]);
    });

    it("says not set for a field that had no value", () => {
      const plain = describeOf({ op: "update-question", formName: "ShopType", field: "infoText", value: "Pick the main trade." });
      expect(onlyItem(plain).details).toEqual(["Information text: not set → Pick the main trade."]);
    });

    it("gives a quote-type flag before and after", () => {
      const plain = describeOf({ op: "update-question", formName: "ShopName", field: "showOnRenewalQuote", value: false });
      expect(onlyItem(plain).details).toEqual(["Shown on renewals: yes → no"]);
    });

    it("gives the new business and adjustment flags in plain words", () => {
      expect(onlyItem(describeOf({ op: "update-question", formName: "ShopName", field: "showOnFirstPremiumQuote", value: false })).details).toEqual([
        "Shown on new business: yes → no",
      ]);
      expect(onlyItem(describeOf({ op: "update-question", formName: "ShopName", field: "showOnMtaQuote", value: false })).details).toEqual([
        "Shown on adjustments: yes → no",
      ]);
    });

    it("gives the control type by its plain label", () => {
      const plain = describeOf({ op: "update-question", formName: "ShopName", field: "controlType", value: "TextArea" });
      expect(onlyItem(plain).details).toEqual(["Type: Text → Long text"]);
    });

    it("gives the lookup by its name when a change sets a lookup", () => {
      const plain = describeOf({ op: "update-question", formName: "ShopName", field: "controlType", value: "FileLookup", fileLookup: "42" });
      expect(onlyItem(plain).details).toEqual(["Type: Text → Lookup", "Lookup: not set → Occupations"]);
    });
  });

  describe("remove-question", () => {
    it("names the question and its page, then each trigger that tests it", () => {
      const plain = describeOf({ op: "remove-question", formName: "ShopType" });
      expect(onlyItem(plain)).toEqual({
        text: "Remove question Shop type (ShopType) from Shop details.",
        details: [
          "Question trigger 1 on Shop details tests this question in a rule. The trigger stays, and its rule tests a question that does not exist.",
          "Page trigger 1 tests this question in a rule. The trigger stays, and its rule tests a question that does not exist.",
        ],
      });
    });

    it("names a validator that tests the question", () => {
      const plain = describeOf({ op: "remove-question", formName: "ShopName" });
      expect(onlyItem(plain).details).toEqual([
        "Validator 1 on Shop details tests this question. SchemeServe removes the validator when it next loads the scheme.",
      ]);
    });

    it("names a trigger that shows or hides the question", () => {
      const plain = describeOf({ op: "remove-question", formName: "StockItems" });
      expect(onlyItem(plain)).toEqual({
        text: "Remove question Stock items (StockItems) from Shop details.",
        details: ["Question trigger 1 on Shop details shows or hides this question. SchemeServe removes the trigger when it next loads the scheme."],
      });
    });
  });

  describe("options", () => {
    it("names a new option by its value", () => {
      const plain = describeOf({ op: "add-option", formName: "ShopType", option: { key: "Trade", value: "Trade counter" } });
      expect(onlyItem(plain)).toEqual({ text: "Change question Shop type (ShopType) on Shop details.", details: ["Add option: Trade counter"] });
    });

    it("gives the option value before and after", () => {
      const plain = describeOf({ op: "update-option", formName: "ShopType", key: "Retail", value: "Retail shop" });
      expect(onlyItem(plain)).toEqual({ text: "Change question Shop type (ShopType) on Shop details.", details: ["Option: Retail → Retail shop"] });
    });
  });

  it("gives no group for a duplicate, because it changes nothing", () => {
    const plain = describeOf({ op: "duplicate", formName: "ShopName", reason: "The set asks for the shop name." });
    expect(plain).toEqual({ groups: [], pages: 0, questions: 0 });
  });

  it("holds no page id, lookup id, or field name in any text", () => {
    const changes: OneChange[] = [
      { op: "add-question", page: "Page1", after: "ShopType", question: { formName: "Fee", controlType: "Money", text: "Fee", required: false } },
      { op: "update-question", formName: "ShopName", field: "controlType", value: "FileLookup", fileLookup: "41" },
      { op: "update-question", formName: "ShopName", field: "showOnMtaQuote", value: false },
      { op: "remove-question", formName: "ShopType" },
      { op: "add-option", formName: "ShopType", option: { key: "Trade", value: "Trade" } },
      { op: "update-option", formName: "ShopType", key: "Retail", value: "Retail shop" },
    ];
    for (const change of changes) {
      const plain = describeOf(change);
      const text = plain.groups.flatMap((group) => [group.page, ...group.items.flatMap((item) => [item.text, ...item.details])]).join("\n");
      for (const internal of ["Page1", "41", "showOn", "fileLookup", "controlType", "options[", "{"]) expect(text).not.toContain(internal);
    }
  });
});
