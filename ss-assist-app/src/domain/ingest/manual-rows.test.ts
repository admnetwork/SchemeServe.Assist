import { describe, expect, it } from "vitest";
import { col, page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import type { DraftAnswer, QuoteAnswer, QuoteDraft } from "../quote/quote-answers";
import { lookupIdOf, manualRows, type ManualRow } from "./manual-rows";

// Slice 5 Task 3: the "Required" decision rows of the manual form. A row is a required question in play that has no
// answer, or one that the person answered. Synthetic sets only.

const NOW = new Date("2026-11-27T10:00:00");

function answers(record: Record<string, string>): QuoteAnswer[] {
  return Object.entries(record).map(([questionName, value]) => ({ questionName, value }));
}

function draft(record: Record<string, string> = {}): QuoteDraft {
  return new Map(Object.entries(record).map(([name, value]): [string, DraftAnswer] => [name, { value, source: "person" }]));
}

function names(rows: ManualRow[]): string[] {
  return rows.map((row) => row.name);
}

function generalSet() {
  return setOf([
    page(
      "Page1",
      [
        q("Start_Date", "InceptionDate", { defaultValue: "Today" }),
        q("PolicyholderType", "DropDown", {
          required: true,
          text: "<p>Who is the <b>policyholder</b>?</p>",
          options: [
            { key: "Individual", value: "Individual" },
            { key: "Company", value: "Company" },
          ],
        }),
        q("RolloverYN", "Radio", { required: true, options: yesNo() }),
        q("RolloverDetail", "TextArea", { required: true }),
        q("Optional", "Text"),
        q("PropertyType", "FileLookup", { required: true, fileLookup: "DATALOOKUP_ID_9001" }),
        q("YearBuilt", "Number", { required: true }),
        q("CoverEnd", "DatePicker", { required: true }),
        q("Smoker", "YesNo", { required: true }),
        q("Broker", "Text", { required: true }),
      ],
      [
        show("RolloverYN", rule("Start_Date", "GREATER_THAN", "Date", "2025-05-01")),
        show("RolloverDetail", rule("RolloverYN", "EQUAL", "String", "Yes")),
      ],
    ),
  ]);
}

const DEFAULTS = {
  Start_Date: "2026-11-27",
  PolicyholderType: "",
  RolloverYN: "",
  RolloverDetail: "",
  Optional: "",
  PropertyType: "",
  YearBuilt: "",
  CoverEnd: "",
  Smoker: "",
  Broker: "Synthetic Broker",
};

describe("manualRows", () => {
  it("gives each required question in play with no answer, in set order", () => {
    const rows = manualRows(generalSet(), answers(DEFAULTS), draft(), "FirstPremium", { now: NOW });
    expect(names(rows)).toEqual(["PolicyholderType", "RolloverYN", "PropertyType", "YearBuilt", "CoverEnd", "Smoker"]);
    expect(rows.every((row) => row.inPlay === "yes" && !row.byPerson)).toBe(true);
    expect(rows[0]).toMatchObject({ formName: "PolicyholderType", row: null, pageId: "Page1", text: "<p>Who is the <b>policyholder</b>?</p>" });
    expect(rows[0].missing).toEqual(["PolicyholderType"]);
  });

  it("gives each row the control of its question type", () => {
    const rows = manualRows(generalSet(), answers(DEFAULTS), draft(), "FirstPremium", { now: NOW });
    const control = (name: string) => rows.find((row) => row.name === name)?.control;
    expect(control("PolicyholderType")).toEqual({ kind: "options", options: ["Individual", "Company"] });
    expect(control("RolloverYN")).toEqual({ kind: "options", options: ["Yes", "No"] });
    expect(control("PropertyType")).toEqual({ kind: "lookup", lookupId: 9001 });
    expect(control("YearBuilt")).toEqual({ kind: "number" });
    expect(control("CoverEnd")).toEqual({ kind: "date" });
    // A YesNo question holds no options in the set.
    expect(control("Smoker")).toEqual({ kind: "options", options: ["Yes", "No"] });
  });

  it("never offers a placeholder as an option of a DropDown", () => {
    const set = setOf([
      page("Page1", [
        q("PolicyholderType", "DropDown", {
          required: true,
          options: [
            { key: "-select-", value: "-select-" },
            { key: "Individual", value: "Individual" },
            { key: " - Select - ", value: " - Select - " },
            { key: "Company", value: "Company" },
          ],
        }),
      ]),
    ]);
    const rows = manualRows(set, answers({ PolicyholderType: "" }), draft(), "FirstPremium", { now: NOW });
    expect(rows[0].control).toEqual({ kind: "options", options: ["Individual", "Company"] });
  });

  it("gives a name composite an option control for its title and a text control for each name part", () => {
    // Core gives a contact name question the titles as its options (QuestionSetSerializerService.cs:605-620).
    const set = setOf([
      page("Page1", [
        q("Contact_Name", "Client.ContactName", {
          required: true,
          options: [
            { key: "-select-", value: "-select-" },
            { key: "Mr", value: "Mr" },
            { key: "Ms", value: "Ms" },
          ],
        }),
      ]),
    ]);
    const rows = manualRows(set, [], draft(), "FirstPremium", { now: NOW });
    expect(rows[0].parts).toEqual([
      { name: "Contact_Name_Title", part: "Title", label: "Title", required: true, control: { kind: "options", options: ["Mr", "Ms"] } },
      { name: "Contact_Name_Firstname", part: "Firstname", label: "First name", required: true, control: { kind: "text", multiline: false } },
      { name: "Contact_Name_Surname", part: "Surname", label: "Surname", required: true, control: { kind: "text", multiline: false } },
    ]);
  });

  it("gives a plain question one part with the row's control and no label", () => {
    const rows = manualRows(generalSet(), answers(DEFAULTS), draft(), "FirstPremium", { now: NOW });
    expect(rows[0].parts).toEqual([{ name: "PolicyholderType", part: null, label: null, required: true, control: rows[0].control }]);
  });

  it("gives an Invalid row for a multi-page cell that is not required, with its row number and a number control", () => {
    const set = setOf([
      page("Page6", [q("MP", "MultiPage", { columns: [col("YearOfConstruction", "Number", { text: "Year of construction" })] })]),
    ]);
    const invalid = new Map([["MP_YearOfConstruction_Row#0", "Please enter a year"]]);
    const rows = manualRows(set, answers({ "MP_YearOfConstruction_Row#0": "" }), draft(), "FirstPremium", { now: NOW, invalid, named: new Set(invalid.keys()) });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      name: "MP_YearOfConstruction_Row#0",
      kind: "invalid",
      rowNumber: 1,
      control: { kind: "number" },
      message: "Please enter a year",
      open: true,
      parts: [{ name: "MP_YearOfConstruction_Row#0", part: null }],
    });
  });

  it("gives a required CheckBox a tick control", () => {
    const set = setOf([page("Page1", [q("Declaration", "CheckBox", { required: true })])]);
    const rows = manualRows(set, answers({ Declaration: "" }), draft(), "FirstPremium", { now: NOW });
    expect(rows[0].control).toEqual({ kind: "tick" });
  });

  it("brings a required question into play after the answer that triggers it", () => {
    const before = manualRows(generalSet(), answers(DEFAULTS), draft(), "FirstPremium", { now: NOW });
    expect(names(before)).not.toContain("RolloverDetail");
    const after = manualRows(generalSet(), answers({ ...DEFAULTS, RolloverYN: "Yes" }), draft({ RolloverYN: "Yes" }), "FirstPremium", { now: NOW });
    expect(names(after)).toContain("RolloverDetail");
    expect(after.find((row) => row.name === "RolloverDetail")?.control).toEqual({ kind: "text", multiline: true });
  });

  it("keeps a row that the person answered, with no part missing", () => {
    const rows = manualRows(generalSet(), answers({ ...DEFAULTS, YearBuilt: "1990" }), draft({ YearBuilt: "1990" }), "FirstPremium", { now: NOW });
    const row = rows.find((item) => item.name === "YearBuilt");
    expect(row).toMatchObject({ byPerson: true, missing: [] });
  });

  it("matches an answer name with no regard to case, as Core does", () => {
    const { YearBuilt: _, ...others } = DEFAULTS;
    const rows = manualRows(generalSet(), answers({ ...others, yearbuilt: "1990" }), draft(), "FirstPremium", { now: NOW });
    expect(names(rows)).not.toContain("YearBuilt");
  });

  it("gives a question that a rule makes unknown as possibly in play", () => {
    const set = setOf([
      page(
        "Page1",
        [q("Gate", "Text"), q("Detail", "Text", { required: true })],
        // Core reads this answer with its culture. Code here cannot, so the rule is unknown.
        [show("Detail", rule("Gate", "GREATER_THAN", "Date", "2025-05-01"))],
      ),
    ]);
    const rows = manualRows(set, answers({ Gate: "27/11/2026", Detail: "" }), draft(), "FirstPremium", { now: NOW });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "Detail", inPlay: "possibly" });
  });

  it("gives a multi-page cell its row, and answers its required parts of an address by name", () => {
    const set = setOf([
      page("Page6", [
        q("MP", "MultiPage", {
          columns: [col("InsuredAddress", "Address", { required: true }), col("Units", "Number", { required: true })],
        }),
      ]),
    ]);
    const defaults = answers({
      "MP_InsuredAddress_AddressLine1_Row0": "",
      "MP_InsuredAddress_Postcode_Row0": "",
      "MP_Units_Row0": "",
    });
    const asSent = defaults.map((answer) => ({ ...answer, questionName: answer.questionName.replace("_Row0", "_Row#0") }));
    const rows = manualRows(set, asSent, draft(), "FirstPremium", { now: NOW });
    expect(names(rows)).toEqual(["MP_InsuredAddress_Row#0", "MP_Units_Row#0"]);
    expect(rows[0]).toMatchObject({ formName: "MP_InsuredAddress", row: "_Row#0", rowNumber: 1, parent: "MP" });
    // Core asks for AddressLine1 and Postcode of a required address (ValidationData.cs:685-690).
    // Every part of Core's address template, in address order (QuestionControlTypes.cs:193-204).
    expect(rows[0].parts).toEqual([
      { name: "MP_InsuredAddress_AddressLine1_Row#0", part: "AddressLine1", label: "Address line 1", required: true, control: { kind: "text", multiline: false } },
      { name: "MP_InsuredAddress_AddressLine2_Row#0", part: "AddressLine2", label: "Address line 2", required: false, control: { kind: "text", multiline: false } },
      { name: "MP_InsuredAddress_TownCity_Row#0", part: "TownCity", label: "Town or city", required: false, control: { kind: "text", multiline: false } },
      { name: "MP_InsuredAddress_County_Row#0", part: "County", label: "County", required: false, control: { kind: "text", multiline: false } },
      { name: "MP_InsuredAddress_Postcode_Row#0", part: "Postcode", label: "Postcode", required: true, control: { kind: "text", multiline: false } },
    ]);
    expect(rows[0].control).toEqual({ kind: "text", multiline: false });

    const halfAnswered = asSent.map((answer) =>
      answer.questionName === "MP_InsuredAddress_AddressLine1_Row#0" ? { ...answer, value: "1 Synthetic Street" } : answer,
    );
    const half = manualRows(set, halfAnswered, draft({ "MP_InsuredAddress_AddressLine1_Row#0": "1 Synthetic Street" }), "FirstPremium", { now: NOW });
    expect(half[0].missing).toEqual(["MP_InsuredAddress_Postcode_Row#0"]);
    // An empty optional part does not keep the row open.
    const required = asSent.map((answer) => ({ ...answer, value: answer.questionName.startsWith("MP_Units") ? "" : "Synthetic" }));
    const closed = manualRows(set, required, draft(), "FirstPremium", { now: NOW });
    expect(names(closed)).toEqual(["MP_Units_Row#0"]);
  });

  it("asks for the email part of a Client.Email question, as Core does", () => {
    const set = setOf([page("Page1", [q("ClientEmail", "Client.Email", { required: true })])]);
    const rows = manualRows(set, [], draft(), "FirstPremium", { now: NOW });
    // One email box. Its value goes to the confirmation too, which Core's rule compares (ValidationData.cs:466-481).
    expect(rows[0].parts).toEqual([
      { name: "ClientEmail_Email", part: "Email", label: "Email", required: true, control: { kind: "text", multiline: false }, copies: ["ClientEmail_ConfirmEmail"] },
    ]);
  });

  it("copies the email of a multi-page cell to its confirmation in the _Row# form", () => {
    const set = setOf([page("Page6", [q("MP", "MultiPage", { columns: [col("ContactEmail", "Client.Email", { required: true })] })])]);
    const invalid = new Map([["MP_ContactEmail_Email_Row#0", "Email addresses do not match"]]);
    const rows = manualRows(set, answers({ "MP_ContactEmail_Email_Row#0": "a@example.invalid" }), draft(), "FirstPremium", {
      now: NOW,
      invalid,
      named: new Set(invalid.keys()),
    });
    expect(rows[0].parts).toEqual([
      {
        name: "MP_ContactEmail_Email_Row#0",
        part: "Email",
        label: "Email",
        required: false,
        control: { kind: "text", multiline: false },
        copies: ["MP_ContactEmail_ConfirmEmail_Row#0"],
      },
    ]);
  });

  it("gives no row for a question out of play for the quote type", () => {
    const set = setOf([page("Page1", [q("RenewalOnly", "Text", { required: true, showOnFirstPremiumQuote: false })])]);
    expect(manualRows(set, [], draft(), "FirstPremium", { now: NOW })).toEqual([]);
  });
});

describe("manualRows with the questions that the check names (slice 5 Task 4)", () => {
  const filled = { ...DEFAULTS, Optional: "Synthetic optional" };

  it("gives a Required row the kind required and no message when the check names nothing", () => {
    const rows = manualRows(generalSet(), answers(DEFAULTS), draft(), "FirstPremium", { now: NOW });
    expect(rows.every((row) => row.kind === "required" && row.message === null && row.open === row.missing.length > 0)).toBe(true);
  });

  it("gives an Invalid row for a named question that code does not ask for, with its message, open", () => {
    const invalid = new Map([
      ["optional", "Synthetic message one"],
      ["Broker", "Synthetic message two"],
    ]);
    const rows = manualRows(generalSet(), answers(filled), draft(), "FirstPremium", { now: NOW, invalid, named: new Set(invalid.keys()) });
    const optional = rows.find((row) => row.name === "Optional");
    const broker = rows.find((row) => row.name === "Broker");
    expect(optional).toMatchObject({ kind: "invalid", message: "Synthetic message one", open: true, missing: [] });
    expect(broker).toMatchObject({ kind: "invalid", message: "Synthetic message two", open: true, missing: [] });
    // The rows stay in set order.
    expect(names(rows)).toEqual(["PolicyholderType", "RolloverYN", "Optional", "PropertyType", "YearBuilt", "CoverEnd", "Smoker", "Broker"]);
  });

  it("keeps the kind required for a Required row that the check names, and adds its message", () => {
    const invalid = new Map([["PolicyholderType", "Synthetic required message"]]);
    const rows = manualRows(generalSet(), answers(DEFAULTS), draft(), "FirstPremium", { now: NOW, invalid, named: new Set(invalid.keys()) });
    expect(rows[0]).toMatchObject({ name: "PolicyholderType", kind: "required", message: "Synthetic required message", open: true });
  });

  it("closes an Invalid row that the person answered, and keeps it after a check that no longer names it", () => {
    const named = new Set(["Optional"]);
    const answered = manualRows(generalSet(), answers(filled), draft({ Optional: "Synthetic optional" }), "FirstPremium", {
      now: NOW,
      invalid: new Map([["Optional", "Synthetic message one"]]),
      named,
    });
    expect(answered.find((row) => row.name === "Optional")).toMatchObject({ kind: "invalid", open: false, byPerson: true });
    const later = manualRows(generalSet(), answers(filled), draft({ Optional: "Synthetic optional" }), "FirstPremium", { now: NOW, invalid: new Map(), named });
    expect(later.find((row) => row.name === "Optional")).toMatchObject({ kind: "invalid", open: false, message: null });
    // With no answer of the person, a question that only an earlier check named gives no row.
    const none = manualRows(generalSet(), answers(filled), draft(), "FirstPremium", { now: NOW, invalid: new Map(), named });
    expect(names(none)).not.toContain("Optional");
  });

  it("keeps an answered row open when the check of the current answers still names it", () => {
    const options = { now: NOW, invalid: new Map([["Optional", "Synthetic message one"]]), named: new Set(["Optional"]) };
    const person = draft({ Optional: "Synthetic optional" });
    const current = manualRows(generalSet(), answers(filled), person, "FirstPremium", { ...options, current: true });
    expect(current.find((row) => row.name === "Optional")).toMatchObject({ byPerson: true, open: true });
    const older = manualRows(generalSet(), answers(filled), person, "FirstPremium", { ...options, current: false });
    expect(older.find((row) => row.name === "Optional")).toMatchObject({ byPerson: true, open: false });
  });

  it("matches a named part of a composite question to its row", () => {
    const set = setOf([page("Page1", [q("RiskAddress", "Address", { required: true })])]);
    const sent = answers({ RiskAddress_AddressLine1: "1 Synthetic Street", RiskAddress_Postcode: "ZZ1 1ZZ" });
    const invalid = new Map([["RiskAddress_Postcode", "Synthetic postcode message"]]);
    const rows = manualRows(set, sent, draft(), "FirstPremium", { now: NOW, invalid, named: new Set(invalid.keys()) });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "RiskAddress", kind: "invalid", message: "Synthetic postcode message", open: true });
  });
});

describe("lookupIdOf", () => {
  it("reads a plain id and an id with the DATALOOKUP_ID_ prefix", () => {
    expect(lookupIdOf("1564")).toBe(1564);
    expect(lookupIdOf("DATALOOKUP_ID_1564")).toBe(1564);
    expect(lookupIdOf(" 1564 ")).toBe(1564);
  });

  it("gives null for text that is not a whole number from 1", () => {
    expect(lookupIdOf("")).toBeNull();
    expect(lookupIdOf("0")).toBeNull();
    expect(lookupIdOf("01564")).toBeNull();
    expect(lookupIdOf("15.5")).toBeNull();
    expect(lookupIdOf("Lookup")).toBeNull();
    expect(lookupIdOf("99999999999")).toBeNull();
  });
});

describe("manualRows, a column that the quote type does not show (VD:123-136)", () => {
  it.each([
    ["FirstPremium", { showOnFirstPremiumQuote: false }],
    ["Adjustment", { showOnMtaQuote: false }],
    ["Renewal", { showOnRenewalQuote: false }],
  ] as const)("gives no row for %s", (quoteType, flag) => {
    const set = setOf([page("Page1", [q("T", "MultiPage", { columns: [col("G", "Text", { required: true, ...flag }), col("K", "Text", { required: true })] })])]);
    expect(names(manualRows(set, [], draft(), quoteType, { now: NOW }))).toEqual(["T_K_Row#0"]);
  });
});

describe("manualRows, a date or number question that holds an old option list", () => {
  it("gives the date control and the number control, not the list", () => {
    const options = [{ key: "1850-1919", value: "1850-1919" }];
    const set = setOf([page("Page1", [q("Born", "DatePicker", { required: true, options }), q("Built", "Number", { required: true, options })])]);
    expect(manualRows(set, [], draft(), "FirstPremium", { now: NOW }).map((row) => row.parts.map((part) => part.control))).toEqual([[{ kind: "date" }], [{ kind: "number" }]]);
  });
});
