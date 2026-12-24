import { describe, expect, it } from "vitest";
import { makeScenario } from "../../../test/synthetic";
import { col, hide, page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { CONTROL_TYPES, type ControlType } from "../question-set/control-types";
import type { Question, QuestionSet, Rule } from "../question-set/types";
import { generateAnswers, type AnswerOptions, type GeneratedAnswers } from "./answers";

const options = (...values: string[]) => values.map((value) => ({ key: value, value }));
const LOOKUPS = new Map([["9001", ["Shop", "Cafe/Bar", "Office"]]]);

const validator = (...rules: Rule[]) => ({ rules });

function run(set: QuestionSet, fields: Parameters<typeof makeScenario>[0] = {}, extra: AnswerOptions = {}): GeneratedAnswers {
  return generateAnswers(set, makeScenario(fields), { lookups: LOOKUPS, ...extra });
}

function one(question: Question, rules: Rule[] = []): QuestionSet {
  return setOf([page("Page1", [question], [], { validators: rules.length > 0 ? [validator(...rules)] : [] })]);
}

const record = (result: GeneratedAnswers) => Object.fromEntries(result.answers.map((answer) => [answer.questionName, answer.value]));
const valueOf = (result: GeneratedAnswers, name = "Q") => record(result)[name];

describe("each question type", () => {
  // The answer names of each type, or the reason that code cannot fill it, or null for a type that takes no answer.
  const EXPECTED: Record<ControlType, string[] | { reason: string } | null> = {
    DatePicker: ["Q"],
    DropDown: ["Q"],
    FileLookup: ["Q"],
    ePostcode_Address_Lookup: { reason: "outside-service" },
    ExpiryDate: ["Q"],
    Hidden: { reason: "set-by-scheme" },
    Title: null,
    SmallTitle: null,
    InceptionDate: ["Q"],
    Kilometre: ["Q"],
    Metre: ["Q"],
    Mile: ["Q"],
    Money: ["Q"],
    Number: ["Q"],
    Percentage: ["Q"],
    PercentageOfCover: ["Q"],
    Postcode: ["Q"],
    Radio: ["Q"],
    Spacer: { reason: "no-known-value" },
    Table: { reason: "no-known-value" },
    TableControl: null,
    TermChoice: { reason: "no-known-value" },
    Text: ["Q"],
    TextArea: ["Q"],
    TextCapitalized: ["Q"],
    CheckBox: ["Q"],
    Total: null,
    TotalDiscount: null,
    TotalLoad: null,
    YesNo: ["Q"],
    YesNoDropDown: ["Q"],
    "Client.CompanyName": ["Q"],
    "Client.BusinessDescription": ["Q"],
    "Client.Address": ["Q_AddressLine1", "Q_TownCity", "Q_County", "Q_Postcode"],
    "Client.ContactName": ["Q_Title", "Q_Firstname", "Q_Surname"],
    "Client.Phone": ["Q"],
    "Client.MobilePhone": ["Q"],
    "Client.EmailAndPassword": { reason: "password" },
    "Client.Email": ["Q_Email", "Q_ConfirmEmail"],
    Address: ["Q_AddressLine1", "Q_TownCity", "Q_County", "Q_Postcode"],
    EmployersReferenceNumber: ["Q_taxOfficeNumber", "Q_employersReferenceNumber"],
    DvlaLookup: { reason: "outside-service" },
    "Client.AddressNoPostCode": ["Q_AddressLine1", "Q_TownCity", "Q_County"],
    AddressNoPostCode: ["Q_AddressLine1", "Q_TownCity", "Q_County"],
    InitialPaymentAmount: ["Q"],
    FreeTrialMonths: ["Q"],
    TextValidationFromLookup: ["Q"],
    FileUpload: { reason: "file" },
    PaymentOption: { reason: "no-known-value" },
    MultiPage: null,
    DataLookupCascade: { reason: "outside-service" },
    PostcodePerilsData: { reason: "outside-service" },
    DownloadDocument: { reason: "no-known-value" },
    PrivacyTermsConditions: { reason: "no-known-value" },
    "Standard.ContactName": ["Q_Title", "Q_Firstname", "Q_Surname"],
    "Client.DOB": ["Q"],
    ApiCallback: { reason: "outside-service" },
  };

  it.each(CONTROL_TYPES)("fills a required %s, or names it", (type) => {
    const choices = type === "DropDown" || type === "Radio" ? options("A", "B") : [];
    const result = run(one(q("Q", type, { required: true, options: choices, fileLookup: "9001" })));
    const expected = EXPECTED[type];
    expect(result.stable).toBe(true);
    if (Array.isArray(expected)) {
      expect(result.answers.map((answer) => answer.questionName)).toEqual(expected);
      expect(result.answers.every((answer) => answer.value !== "")).toBe(true);
      expect(result.unfilled).toEqual([]);
    } else {
      expect(result.answers).toEqual([]);
      expect(result.unfilled.map(({ name, required, reason }) => ({ name, required, reason }))).toEqual(expected === null ? [] : [{ name: "Q", required: true, reason: expected.reason }]);
    }
  });

  it("names a type that Core does not know", () => {
    const set = setOf([page("Page1", [q("T", "TableControl", { columns: [{ ...col("C", "Text"), controlType: null, required: true }] })])]);
    expect(run(set, { rows: { T: 1 } }).unfilled).toEqual([expect.objectContaining({ name: "T_C_Row#0", reason: "no-known-value" })]);
  });

  it("copies the email to its confirmation", () => {
    const answers = record(run(one(q("Q", "Client.Email", { required: true }))));
    expect(answers.Q_ConfirmEmail).toBe(answers.Q_Email);
    expect(answers.Q_Email).toMatch(/@example\.com$/);
  });

  it("uses the default of a question that the person cannot change", () => {
    expect(valueOf(run(one(q("Q", "Hidden", { defaultValue: "Fixed text" }))))).toBe("Fixed text");
    expect(valueOf(run(one(q("Q", "Money", { readOnly: true, defaultValue: "250" }))))).toBe("250");
    expect(run(one(q("Q", "Money", { readOnly: true }))).unfilled).toEqual([expect.objectContaining({ name: "Q", required: false, reason: "set-by-scheme" })]);
  });
});

describe("options and lookups", () => {
  it("never gives a placeholder, or an option with the separator of Core's options check", () => {
    const set = one(q("Q", "DropDown", { required: true, options: options("- Select -", "A|B", "Good") }));
    for (let seed = 0; seed < 20; seed += 1) expect(valueOf(run(set, { seed: String(seed) }))).toBe("Good");
  });

  it("names a choice with no usable option", () => {
    expect(run(one(q("Q", "DropDown", { required: true, options: options("-select-") }))).unfilled).toEqual([expect.objectContaining({ reason: "no-option" })]);
    expect(run(one(q("Q", "Radio", { required: true }))).unfilled).toEqual([expect.objectContaining({ reason: "no-option" })]);
  });

  it.each(["FileLookup", "TextValidationFromLookup"] as const)("names a %s whose lookup was not loaded", (type) => {
    const result = run(one(q("Q", type, { required: true, fileLookup: "77" })));
    expect(result.answers).toEqual([]);
    expect(result.unfilled).toEqual([{ name: "Q", required: true, reason: "lookup-not-read", detail: "77" }]);
  });

  // docs/core-issues/r25-lookup-answer-with-slash.md
  it("gives no lookup answer with a slash or a square bracket, because Core refuses it", () => {
    const set = one(q("Q", "FileLookup", { fileLookup: "9001" }));
    const seen = new Set(Array.from({ length: 40 }, (_, seed) => valueOf(run(set, { seed: String(seed) }))));
    expect(seen).toEqual(new Set(["Shop", "Office"]));
    expect(run(set, {}, { lookups: new Map([["9001", ["A/B", "C]"]]]) }).unfilled).toEqual([expect.objectContaining({ reason: "no-option" })]);
  });
});

describe("the made-up people in the answers", () => {
  it("names one person in the client questions and in the text questions", () => {
    const set = setOf([page("Page1", [q("Contact", "Client.ContactName", { required: true }), q("Mail", "Client.Email"), q("Surname", "Text", { text: "Surname" }), q("EmailAddress", "Text", { text: "Email address" }), q("Tel", "Client.Phone")])]);
    const answers = record(run(set));
    expect(answers.Surname).toBe(answers.Contact_Surname);
    expect(answers.EmailAddress).toBe(answers.Mail_Email);
    expect(answers.Mail_Email).toBe(`${answers.Contact_Firstname}.${answers.Contact_Surname}@example.com`.toLowerCase());
    expect(answers.Tel).toMatch(/^01632 960\d{3}$/);
  });

  it("does not use a default that can hold a real contact", () => {
    const set = one(q("Q", "Text", { text: "Email address", defaultValue: "desk@broker.test" }));
    for (let seed = 0; seed < 20; seed += 1) expect(valueOf(run(set, { seed: String(seed) }))).toMatch(/@example\.com$/);
  });
});

describe("the validators of a page", () => {
  it.each<[string, string, Rule[], (value: string) => boolean]>([
    ["a number range", "Number", [rule("Q", "GREATER_THAN", "Decimal", "5000"), rule("Q", "LESS_THAN", "Decimal", "5002")], (value) => value === "5001"],
    ["a narrow decimal range", "Percentage", [rule("Q", "GREATER_THAN", "Decimal", "0"), rule("Q", "LESS_THAN", "Decimal", "1")], (value) => Number(value) > 0 && Number(value) < 1],
    ["a date after a date", "DatePicker", [rule("Q", "GREATER_THAN", "Date", "2030-01-01")], (value) => value > "2030-01-01"],
    ["a number in a text question", "Text", [rule("Q", "DATATYPE", "Decimal", null)], (value) => /^\d+$/.test(value)],
    ["an email in a text question", "Text", [rule("Q", "EMAIL", "String", null)], (value) => value.endsWith("@example.com")],
    ["one of a list in a text question", "Text", [rule("Q", "MULTI_CONTAINS", "String", "Red|Blue")], (value) => value === "Red" || value === "Blue"],
    ["a pattern of digits", "Text", [rule("Q", "REGEX", "String", "^[0-9]{8}$")], (value) => /^[0-9]{8}$/.test(value)],
    ["an option that is not permitted", "DropDown", [rule("Q", "NOT_EQUAL", "String", "A")], (value) => value === "B"],
    ["a value of a lookup", "Text", [rule("Q", "IN_LOOKUP", "Lookup", "", "DATALOOKUP_ID_9001")], (value) => value === "Shop" || value === "Office"],
  ])("obeys %s", (_name, type, rules, fits) => {
    for (let seed = 0; seed < 10; seed += 1) {
      const result = run(one(q("Q", type, { required: true, options: type === "DropDown" ? options("A", "B") : [] }), rules), { seed: String(seed) });
      expect(result.unfilled).toEqual([]);
      expect(fits(valueOf(result)!)).toBe(true);
    }
  });

  it("names a pattern that code cannot make", () => {
    const result = run(one(q("Q", "Text", { required: true }), [rule("Q", "REGEX", "String", "^ZX-[0-9]{3}-Q$")]));
    expect(result.answers).toEqual([]);
    expect(result.unfilled).toEqual([{ name: "Q", required: true, reason: "pattern", detail: "^ZX-[0-9]{3}-Q$" }]);
  });

  it("names a validator that code cannot evaluate", () => {
    expect(run(one(q("Q", "Text"), [rule("Q", "EQUAL", "Field", "Other")])).unfilled).toEqual([expect.objectContaining({ name: "Q", required: false, reason: "rule-not-read" })]);
    expect(run(one(q("Q", "Text"), [rule("Q", "IN_LOOKUP", "Lookup", "", "DATALOOKUP_ID_77")])).unfilled).toEqual([expect.objectContaining({ reason: "lookup-not-read", detail: "77" })]);
  });

  it("names a validator that no value obeys", () => {
    const result = run(one(q("Q", "Number"), [rule("Q", "GREATER_THAN", "Decimal", "9"), rule("Q", "LESS_THAN", "Decimal", "3")]));
    expect(result.unfilled).toEqual([expect.objectContaining({ name: "Q", reason: "validator" })]);
  });

  it("applies a validator that names a column without its table, as Core does", () => {
    const set = setOf([page("Page1", [q("T", "MultiPage", { columns: [col("Age", "Number", { required: true })] })], [], { validators: [validator(rule("Age", "GREATER_THAN", "Decimal", "900"))] })]);
    expect(Number(record(run(set, { rows: { T: 1 } }))["T_Age_Row#0"])).toBeGreaterThan(900);
  });
});

describe("the present validation of the ingestion", () => {
  it("names an address when the postcode setting of the scheme refuses the made-up postcode", () => {
    const set = one(q("Q", "Address", { required: true }));
    const result = run(set, {}, { postcodeRegex: "^AB[0-9]{2} [0-9][a-z]{2}$" });
    expect(result.unfilled).toEqual([{ name: "Q", required: true, reason: "refused", detail: null }]);
    expect(record(result)).not.toHaveProperty("Q_Postcode");
  });

  it("does not send a default that is not an option", () => {
    const set = one(q("Q", "DropDown", { required: true, defaultValue: "Old", options: options("New") }));
    for (let seed = 0; seed < 20; seed += 1) expect(valueOf(run(set, { seed: String(seed) }))).toBe("New");
  });
});

describe("dates", () => {
  const dates = (type: string, fields: Partial<Question>) =>
    Array.from({ length: 40 }, (_, seed) => valueOf(run(one(q("Q", type, { required: true, ...fields })), { seed: String(seed) }))!);

  it("stays inside the limits of the question", () => {
    for (const value of dates("DatePicker", { minDays: 5, maxDays: 3 })) {
      expect(value > "2026-12-19").toBe(true);
      expect(value < "2026-12-27").toBe(true);
    }
    for (const value of dates("InceptionDate", { maxMonths: 1 })) {
      expect(value >= "2026-12-24").toBe(true);
      expect(value < "2027-01-24").toBe(true);
    }
  });

  it("gives an adult date of birth", () => {
    for (const value of dates("Client.DOB", {})) expect(value > "1950" && value < "2004").toBe(true);
  });

  it("puts the expiry after the start date", () => {
    const set = setOf([page("Page1", [q("End", "ExpiryDate", { required: true }), q("Start", "InceptionDate", { required: true })])]);
    expect(record(run(set, { fixed: { Start: "2027-03-01" } }))).toEqual({ End: "2028-02-29", Start: "2027-03-01" });
  });

  it("turns the default Today into the date of the scenario", () => {
    expect(valueOf(run(one(q("Q", "InceptionDate", { readOnly: true, defaultValue: "Today" }))))).toBe("2026-12-24");
  });

  it("refuses a scenario with no real date", () => {
    expect(() => run(one(q("Q", "Text")), { today: "2026-02-30" })).toThrow();
  });
});

describe("questions in play", () => {
  // Each question shows the next one, so each pass brings one more question into play.
  const chain = (length: number) =>
    setOf([
      page(
        "Page1",
        Array.from({ length }, (_, index) => q(`Q${index}`, "Radio", { required: true, options: options("Yes") })),
        Array.from({ length: length - 1 }, (_, index) => show(`Q${index + 1}`, rule(`Q${index}`, "EQUAL", "String", "Yes"))),
      ),
    ]);

  it("fills a chain of triggers until nothing changes", () => {
    const result = run(chain(12));
    expect(result.answers).toHaveLength(12);
    expect(result.stable).toBe(true);
  });

  it("gives no answer to a question that is not in play", () => {
    const set = setOf([page("Page1", [q("Gate", "Radio", { required: true, options: yesNo() }), q("Detail", "Text", { required: true })], [show("Detail", rule("Gate", "EQUAL", "String", "Yes"))])]);
    expect(Object.keys(record(run(set, { fixed: { Gate: "No" } })))).toEqual(["Gate"]);
    expect(Object.keys(record(run(set, { fixed: { Gate: "Yes" } })))).toEqual(["Gate", "Detail"]);
  });

  it("stops at the limit of passes and says so", () => {
    const result = run(chain(12), {}, { maxPasses: 4 });
    expect(result).toMatchObject({ stable: false, stop: "pass-limit", passes: 4 });
    expect(result.changing.length).toBeGreaterThan(0);
  });

  it("says so when the answers bring a question in and out of play for ever", () => {
    // A answers Yes only while it is in play. That answer shows B, and the answer of B hides A.
    const set = setOf([
      page("Page1", [q("A", "Radio", { required: true, options: options("Yes") }), q("B", "Radio", { required: true, options: options("Yes") }), q("C", "Text", { required: true })], [
        hide("A", rule("B", "EQUAL", "String", "Yes")),
        show("B", rule("A", "EQUAL", "String", "Yes")),
      ]),
    ]);
    const result = run(set);
    expect(result.stable).toBe(false);
    expect(result.stop).not.toBeNull();
    // Neither question gets an answer, and the result names each one.
    expect(record(result)).not.toHaveProperty("A");
    expect(record(result)).not.toHaveProperty("B");
    expect([...result.changing, ...result.unfilled.map((item) => item.name)]).toEqual(expect.arrayContaining(["A", "B"]));
  });

  it("names a question whose trigger code cannot evaluate", () => {
    const set = setOf([page("Page1", [q("A", "Text"), q("B", "Text", { required: true })], [show("B", rule("A", "IN_LOOKUP", "Lookup", "", "DATALOOKUP_ID_9001"))])]);
    expect(run(set).unfilled).toEqual([expect.objectContaining({ name: "B", required: true, reason: "in-play-unknown" })]);
    expect(record(run(set, { fixed: { B: "Synthetic" } })).B).toBe("Synthetic");
  });

  it("leaves out a page of another quote type", () => {
    const set = setOf([page("Page1", [q("A", "Text")]), page("Page2", [q("B", "Text")], [], { showOnFirstPremiumQuote: false })]);
    expect(Object.keys(record(run(set)))).toEqual(["A"]);
    expect(Object.keys(record(run(set, { quoteType: "Renewal" })))).toEqual(["A", "B"]);
  });
});

describe("rows", () => {
  const table = (type: string) => setOf([page("Page1", [q("T", type, { columns: [col("Item", "Text", { required: true })] })])]);

  // Core checks a table from its second row, and checks a table with row 0 only as a table with no rows (R24).
  it("gives a table two rows or more, and a multi-page one row or more, numbered from 0", () => {
    for (let seed = 0; seed < 30; seed += 1) {
      const rows = run(table("TableControl"), { seed: String(seed) }).answers.map((answer) => answer.questionName);
      expect(rows.slice(0, 2)).toEqual(["T_Item_Row#0", "T_Item_Row#1"]);
      expect(run(table("MultiPage"), { seed: String(seed) }).answers[0].questionName).toBe("T_Item_Row#0");
    }
  });

  it("takes the count of rows from the scenario, and adds the row of a fixed answer", () => {
    expect(run(table("MultiPage"), { rows: { t: 3 } }).answers).toHaveLength(3);
    expect(record(run(table("MultiPage"), { rows: { T: 1 }, fixed: { "T_Item_Row#1": "Lathe" } }))["T_Item_Row#1"]).toBe("Lathe");
  });

  it("obeys the page limit of a multi-page", () => {
    const set = setOf([page("Page1", [q("T", "MultiPage", { maxPageLimit: 1, columns: [col("Item", "Text")] })])]);
    for (let seed = 0; seed < 20; seed += 1) expect(run(set, { seed: String(seed) }).answers).toHaveLength(1);
  });
});

describe("the fixed answers of the caller", () => {
  const set = setOf([
    page("Page1", [
      q("Gate", "Radio", { required: true, options: yesNo() }),
      q("Detail", "Number", { required: true }),
      q("Contact", "Client.ContactName", { required: true, options: options("Mr", "Ms") }),
      q("Mail", "Client.Email", { required: true }),
      q("Tick", "CheckBox"),
      q("Note", "Text"),
    ], [show("Detail", rule("Gate", "EQUAL", "String", "Yes"))]),
  ]);

  it("uses each fixed answer, with the spelling of the set and of the option", () => {
    const result = run(set, { fixed: { gate: "yes", DETAIL: "42", Contact_Surname: "Testerby" } });
    expect(record(result)).toMatchObject({ Gate: "Yes", Detail: "42", Contact_Surname: "Testerby" });
    expect(result.fixedIssues).toEqual([]);
  });

  it("changes only the answers that depend on the fixed answer", () => {
    const { Gate, Detail, ...rest } = record(run(set));
    expect([Gate, Detail]).toBeDefined();
    expect(record(run(set, { fixed: { Gate: "No" } }))).toEqual({ ...rest, Gate: "No" });
  });

  it("reports a fixed answer that is not in play, not valid, or not of the set", () => {
    const result = run(set, { fixed: { Gate: "No", Detail: "42", Contact_Title: "Dame", Mail_Email: "someone@real.test", Nothing: "1" } });
    expect(result.fixedIssues.map(({ name, problem }) => [name, problem])).toEqual([
      ["Detail", "not-in-play"],
      ["Contact_Title", "not-valid"],
      ["Mail_Email", "not-valid"],
      ["Nothing", "unknown-question"],
    ]);
    expect(record(result)).not.toHaveProperty("Detail");
    expect(record(result)).not.toHaveProperty("Contact_Title");
    expect(result.unfilled.map((item) => [item.name, item.reason])).toEqual([["Contact", "fixed-answer"], ["Mail", "fixed-answer"]]);
  });

  it("refuses a fixed email that can be real, also in a text question", () => {
    const text = one(q("Q", "Text", { text: "Email address" }));
    expect(run(text, { fixed: { Q: "someone@real.test" } }).fixedIssues).toEqual([expect.objectContaining({ name: "Q", problem: "not-valid" })]);
    expect(valueOf(run(text, { fixed: { Q: "ada.testerby@example.com" } }))).toBe("ada.testerby@example.com");
  });

  it("refuses a fixed number that the present validation refuses", () => {
    const result = run(set, { fixed: { Gate: "Yes", Detail: "about ten" } });
    expect(result.fixedIssues).toEqual([expect.objectContaining({ name: "Detail", problem: "not-valid" })]);
    expect(result.unfilled).toEqual([expect.objectContaining({ name: "Detail", reason: "fixed-answer" })]);
  });

  it("takes an empty fixed answer as no answer, for an optional question only", () => {
    const result = run(set, { fixed: { Tick: "", Note: "", Gate: "" } });
    expect(result.blank).toEqual(["Tick", "Note"]);
    expect(result.fixedIssues).toEqual([expect.objectContaining({ name: "Gate", problem: "not-valid" })]);
  });

  it("sends an empty answer when the set has a default, so that the default does not come back", () => {
    const result = run(one(q("Q", "CheckBox", { defaultChecked: true })), { fixed: { Q: "" } });
    expect(result.answers).toEqual([{ questionName: "Q", value: "" }]);
    expect(result.blank).toEqual(["Q"]);
  });
});
