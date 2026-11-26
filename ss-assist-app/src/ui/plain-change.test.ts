// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { validSet } from "../../test/question-set-builder";
import { applyChange } from "../domain/change/apply";
import { diffSets } from "../domain/change/diff";
import type { DataLookup } from "../domain/change/lookups";
import type { OneChange } from "../domain/change/one-change";
import type { Question } from "../domain/question-set/types";
import { describeChange, type PlainChange, type PlainItem } from "./plain-change";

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

// The lead sentence and the other lines of a card.
function pick(item: PlainItem) {
  return { text: item.text, details: item.details };
}

// The Before | After rows of a change card as lines, with the note after the values.
function lines(item: PlainItem): string[] {
  return item.rows.map((row) => `${row.label}: ${row.before} → ${row.after}${row.note ? `. ${row.note}` : ""}`);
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
      expect(onlyItem(plain)).toMatchObject({ kind: "add", action: "Add question", subject: "Fee (Fee)", rows: [] });
      expect(pick(onlyItem(plain))).toEqual({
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
      expect(pick(onlyItem(plain))).toEqual({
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
      expect(pick(onlyItem(plain))).toEqual({
        text: "Add question Vehicle make (Lookup) to Shop details, after Cover term. Shown on all quote types. Not required. Uses the lookup Vehicle Makes.",
        details: [],
      });
    });
  });

  describe("update-question", () => {
    it("gives the required state before and after", () => {
      const plain = describeOf({ op: "update-question", formName: "ShopName", field: "required", value: false });
      expect(onlyItem(plain)).toMatchObject({ kind: "change", action: "Change question", subject: "Shop name (ShopName)", details: [] });
      expect(onlyItem(plain).rows).toEqual([{ label: "Required", before: "yes", after: "no" }]);
      expect(plain.pages).toBe(1);
      expect(plain.questions).toBe(1);
    });

    it("gives the help text before and after", () => {
      const plain = describeOf({ op: "update-question", formName: "ShopName", field: "helpText", value: "The name over the door." });
      expect(lines(onlyItem(plain))).toEqual(["Help text: The trading name. → The name over the door."]);
    });

    it("gives the question text before and after", () => {
      const plain = describeOf({ op: "update-question", formName: "ShopName", field: "text", value: "Trading name" });
      expect(lines(onlyItem(plain))).toEqual(["Question text: Shop name → Trading name"]);
    });

    it("says not set for a field that had no value", () => {
      const plain = describeOf({ op: "update-question", formName: "ShopType", field: "infoText", value: "Pick the main trade." });
      expect(lines(onlyItem(plain))).toEqual(["Information text: not set → Pick the main trade."]);
    });

    it("gives a quote-type flag before and after", () => {
      const plain = describeOf({ op: "update-question", formName: "ShopName", field: "showOnRenewalQuote", value: false });
      expect(lines(onlyItem(plain))).toEqual(["Shown on renewals: yes → no"]);
    });

    it("gives the new business and adjustment flags in plain words", () => {
      expect(lines(onlyItem(describeOf({ op: "update-question", formName: "ShopName", field: "showOnFirstPremiumQuote", value: false })))).toEqual([
        "Shown on new business: yes → no",
      ]);
      expect(lines(onlyItem(describeOf({ op: "update-question", formName: "ShopName", field: "showOnMtaQuote", value: false })))).toEqual([
        "Shown on adjustments: yes → no",
      ]);
    });

    it("gives the control type by its plain label", () => {
      const plain = describeOf({ op: "update-question", formName: "ShopName", field: "controlType", value: "TextArea" });
      expect(lines(onlyItem(plain))).toEqual(["Type: Text → Long text"]);
    });

    it("gives the lookup by its name when a change sets a lookup", () => {
      const plain = describeOf({ op: "update-question", formName: "ShopName", field: "controlType", value: "FileLookup", fileLookup: "42" });
      expect(lines(onlyItem(plain))).toEqual(["Type: Text → Lookup", "Lookup: not set → Occupations"]);
    });
  });

  describe("remove-question", () => {
    it("names the question and its page, then each trigger that tests it", () => {
      const plain = describeOf({ op: "remove-question", formName: "ShopType" });
      expect(onlyItem(plain)).toMatchObject({ kind: "remove", action: "Remove question", subject: "Shop type (ShopType)", rows: [] });
      expect(pick(onlyItem(plain))).toEqual({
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
      expect(pick(onlyItem(plain))).toEqual({
        text: "Remove question Stock items (StockItems) from Shop details.",
        details: ["Question trigger 1 on Shop details shows or hides this question. SchemeServe removes the trigger when it next loads the scheme."],
      });
    });
  });

  describe("options", () => {
    it("names a new option by its value", () => {
      const plain = describeOf({ op: "add-option", formName: "ShopType", option: { key: "Trade", value: "Trade counter" } });
      expect(onlyItem(plain)).toMatchObject({ kind: "change", subject: "Shop type (ShopType)" });
      expect(lines(onlyItem(plain))).toEqual(["Option: does not exist yet → Trade counter"]);
    });

    it("gives the option value before and after", () => {
      const plain = describeOf({ op: "update-option", formName: "ShopType", key: "Retail", value: "Retail shop" });
      expect(lines(onlyItem(plain))).toEqual(["Option: Retail → Retail shop"]);
    });
  });

  describe("a change whose plain form is the same before and after", () => {
    // Changes the first question of the fixture with edit, and describes the diff.
    function describeEdit(start: (question: Question) => void, edit: (question: Question) => void, lookups: DataLookup[] = LOOKUPS): string[] {
      const before = validSet();
      start(before.questionPages[0].questions[0]);
      const after = structuredClone(before);
      edit(after.questionPages[0].questions[0]);
      const plain = describeChange({ entries: diffSets(before, after), before, after, lookups });
      return lines(onlyItem(plain));
    }

    it("names both types when two types share the label Yes/No", () => {
      const details = describeEdit(
        (question) => (question.controlType = "YesNo"),
        (question) => (question.controlType = "YesNoDropDown"),
      );
      expect(details).toEqual(["Type: YesNo → YesNoDropDown. The label stays Yes/No."]);
    });

    it("names both types when two types share the label Heading", () => {
      const details = describeEdit(
        (question) => (question.controlType = "Title"),
        (question) => (question.controlType = "SmallTitle"),
      );
      expect(details).toEqual(["Type: Title → SmallTitle. The label stays Heading."]);
    });

    it("names both types when a Radio with the options Yes and No becomes YesNo", () => {
      const yesNo = [
        { key: "Yes", value: "Yes" },
        { key: "No", value: "No" },
      ];
      const details = describeEdit(
        (question) => {
          question.controlType = "Radio";
          question.options = yesNo;
        },
        (question) => (question.controlType = "YesNo"),
      );
      expect(details).toEqual(["Type: Radio → YesNo. The label stays Yes/No."]);
    });

    it.each([
      ["HTML", "Shop <b>name</b>", "Shop name"],
      ["an entity", "Shop &amp; stock", "Shop & stock"],
      ["white space", "Shop  name ", "Shop name"],
    ])("gives the record values when text differs only in %s", (_kind, from, to) => {
      const details = describeEdit(
        (question) => (question.text = from),
        (question) => (question.text = to),
      );
      expect(details).toEqual([`Question text: ${from} → ${to}. Only the formatting changes.`]);
    });

    it("tells a field that is not set from an empty field", () => {
      const details = describeEdit(
        (question) => delete question.infoText,
        (question) => (question.infoText = ""),
      );
      expect(details).toEqual(["Information text: not set → empty"]);
    });

    it("gives the record values when an option value differs only in formatting", () => {
      const details = describeEdit(
        (question) => (question.options = [{ key: "A", value: "Retail  shop" }]),
        (question) => (question.options = [{ key: "A", value: "Retail shop" }]),
      );
      expect(details).toEqual(["Option: Retail  shop → Retail shop. Only the formatting changes."]);
    });

    it("says that two lookups with the same name are different lists", () => {
      const twins: DataLookup[] = [
        { dataLookupId: 41, displayName: "Vehicle Makes" },
        { dataLookupId: 44, displayName: "Vehicle Makes" },
      ];
      const details = describeEdit(
        (question) => {
          question.controlType = "FileLookup";
          question.fileLookup = "41";
        },
        (question) => (question.fileLookup = "44"),
        twins,
      );
      expect(details).toEqual(["Lookup: Vehicle Makes → Vehicle Makes. The two lookups are different lists with the same name."]);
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
      const text = plain.groups
        .flatMap((group) => [group.page, ...group.items.flatMap((item) => [item.subject, item.action, item.text, ...lines(item), ...item.details])])
        .join("\n");
      for (const internal of ["Page1", "41", "showOn", "fileLookup", "controlType", "options[", "{"]) expect(text).not.toContain(internal);
    }
  });
});
