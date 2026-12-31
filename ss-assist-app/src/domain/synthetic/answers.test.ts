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
    "Client.EmailAndPassword": ["Q_Email", "Q_ConfirmEmail", "Q_Password", "Q_ConfirmPassword"],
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
    const set = setOf([page("Page1", [q("T", "MultiPage", { columns: [{ ...col("C", "Text"), controlType: null, required: true }] })])]);
    expect(run(set, { rows: { T: 1 } }).unfilled).toEqual([expect.objectContaining({ name: "T_C_Row#0", reason: "no-known-value" })]);
  });

  it("copies the email to its confirmation", () => {
    const answers = record(run(one(q("Q", "Client.Email", { required: true }))));
    expect(answers.Q_ConfirmEmail).toBe(answers.Q_Email);
    expect(answers.Q_Email).toMatch(/@example\.com$/);
  });

  it("makes a password that differs for each seed, with its confirmation", () => {
    const set = one(q("Q", "Client.EmailAndPassword", { required: true }));
    const made = ["1", "2", "3", "4", "5", "6"].map((seed) => {
      const result = run(set, { seed });
      expect(result.verdict).toBe("valid");
      const { Q_Password: password, Q_ConfirmPassword: copy, Q_Email: email } = record(result);
      expect(password).toMatch(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/);
      expect(copy).toBe(password);
      expect(email).toMatch(/@example\.com$/);
      return password;
    });
    expect(new Set(made).size).toBe(made.length);
    expect(record(run(set, { seed: "1" })).Q_Password).toBe(made[0]);
  });

  it("obeys the limit and the validators of the password, and names a limit that is too short", () => {
    const limited = (maxWordLength: number) => run(one(q("Q", "Client.EmailAndPassword", { required: true, maxWordLength })), { fixed: { Q_Email: "a@example.com" } });
    expect(record(run(one(q("Q", "Client.EmailAndPassword", { required: true }), [rule("Q_Password", "REGEX", "String", "^.{9,11}$")]))).Q_Password).toHaveLength(10);
    expect(record(limited(13)).Q_Password).toHaveLength(12);
    expect(limited(7).unfilled).toEqual([expect.objectContaining({ name: "Q", reason: "validator" })]);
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

describe("values that can be real", () => {
  const TEXTS = ["Company registration number", "VAT number", "Charity number", "National Insurance number", "FCA reference number", "Bank account number"];

  it.each(TEXTS)("gives no digits alone for %s", (text) => {
    const free = one(q("Q", "Text", { required: true, text }));
    const digits = one(q("Q", "Text", { required: true, text }), [rule("Q", "REGEX", "String", "^[0-9]{8,10}$")]);
    for (let seed = 0; seed < 20; seed += 1) {
      expect(valueOf(run(free, { seed: String(seed) }))).toMatch(/^(Synthetic text|Test) \d+$/);
      expect(run(digits, { seed: String(seed) })).toMatchObject({ answers: [], unfilled: [{ name: "Q", required: true, reason: "register-number" }] });
    }
    expect(run(one(q("Q", "Number", { required: true, text }))).unfilled).toEqual([expect.objectContaining({ reason: "register-number" })]);
  });

  it.each(["Company No", "Company No.", "Company Reg No", "Company Reg. No.", "Companies House No", "Charity Commission No", "Company nos", "VAT No", "VAT", "VAT Reg", "Company registration", "Charity no:"])("gives no 8 digits for the text %s", (text) => {
    const set = one(q("Q", "Text", { required: true, text }), [rule("Q", "REGEX", "String", "^[0-9]{8}$")]);
    expect(run(set)).toMatchObject({ answers: [], unfilled: [{ name: "Q", reason: "register-number" }] });
  });

  it.each(["Number of company vehicles", "Turnover without VAT", "Years that the company has no claims", "Company number of employees"])("still fills the number question %s", (text) => {
    expect(run(one(q("Q", "Number", { required: true, text }))).unfilled).toEqual([]);
  });

  it.each([
    ["EQUAL", "desk@broker.test"],
    ["MULTI_CONTAINS", "desk@broker.test|quotes@broker.test"],
    ["CONTAINS", "0161 555 0199"],
  ] as const)("reports a validator that demands a contact that can be real: %s", (type, value) => {
    const result = run(one(q("Q", "Text", { required: true, text: "Reply to" }), [rule("Q", type, "String", value)]));
    expect(result.answers).toEqual([]);
    expect(result.unfilled).toEqual([expect.objectContaining({ name: "Q", reason: "real-contact" })]);
  });

  it.each(["Call 0161 555 0199", "Call +44 (0)161 555 0199", "Write to desk@broker.test"])("does not send the default text %s", (defaultValue) => {
    const set = one(q("Q", "TextArea", { text: "Remarks", defaultValue }));
    for (let seed = 0; seed < 20; seed += 1) expect(valueOf(run(set, { seed: String(seed) }))).toMatch(/^Synthetic text \d+$/);
    expect(run(one(q("Q", "Hidden", { text: "Remarks", defaultValue }))).unfilled).toEqual([expect.objectContaining({ name: "Q", reason: "real-contact" })]);
  });

  it("refuses a fixed text with an email that can be real", () => {
    const result = run(one(q("Q", "Text", { text: "Remarks" })), { fixed: { Q: "Write to desk@broker.test" } });
    expect(result.fixedIssues).toEqual([expect.objectContaining({ name: "Q", problem: "not-valid" })]);
  });
});

describe("text questions that ask for a known kind", () => {
  it.each<[string, RegExp]>([
    ["Date of birth", /^(19[5-9]\d|200[01])-\d{2}-\d{2}$/],
    ["Contact number", /^01632 960\d{3}$/],
    ["Sort code", /^00-00-00$/],
  ])("gives %s", (text, form) => {
    for (let seed = 0; seed < 20; seed += 1) expect(valueOf(run(one(q("Q", "Text", { text })), { seed: String(seed) }))).toMatch(form);
  });
});

// The expected names below come from Core's code by hand, not from questionsInPlay:
// - A rule of a column trigger reads the cell of the same row (RuleEvaluationService.cs:57-68).
// - A rule on a column from outside the table matches when any row matches (:36-55).
// - A question with no state of its own takes the state of its page and its table (ValidateSingleQuestion).
describe("triggers on a row, with the result worked out by hand", () => {
  const COLUMNS = [
    col("Kind", "Radio", { required: true, options: options("House", "Shop") }),
    col("Rooms", "Number", { required: true }),
    col("Trade", "Text", { required: true }),
    col("Note", "Text"),
  ];
  const set = (type: string) =>
    setOf([
      page("Page1", [q("T", type, { columns: COLUMNS }), q("Survey", "Text", { required: true })], [
        show("T_Rooms", rule("T_Kind", "EQUAL", "String", "House")),
        show("T_Trade", rule("T_Kind", "EQUAL", "String", "Shop")),
        hide("T_Note", rule("T_Kind", "EQUAL", "String", "Shop")),
        show("Survey", rule("T_Kind", "EQUAL", "String", "Shop")),
      ]),
    ]);
  const names = (type: string, ...kinds: string[]) =>
    run(set(type), { rows: { T: kinds.length }, fixed: Object.fromEntries(kinds.map((kind, row) => [`T_Kind_Row#${row}`, kind])) }).answers.map((answer) => answer.questionName);

  it.each(["MultiPage", "TableControl"])("fills the columns of each row of a %s by the kind of that row", (type) => {
    expect(names(type, "House", "Shop")).toEqual(["T_Kind_Row#0", "T_Kind_Row#1", "T_Rooms_Row#0", "T_Trade_Row#1", "T_Note_Row#0", "Survey"]);
    expect(names(type, "House", "House")).toEqual(["T_Kind_Row#0", "T_Kind_Row#1", "T_Rooms_Row#0", "T_Rooms_Row#1", "T_Note_Row#0", "T_Note_Row#1"]);
    expect(names(type, "Shop", "Shop", "House")).toEqual(["T_Kind_Row#0", "T_Kind_Row#1", "T_Kind_Row#2", "T_Rooms_Row#2", "T_Trade_Row#0", "T_Trade_Row#1", "T_Note_Row#2", "Survey"]);
  });

  // Core always reads row 0 of a multi-page, and never reads row 0 of a table (GetMultiRowIndexes, IVS:84-100). So a rule
  // from outside the table reads the later rows only. The quote still writes row 0, so its own columns keep their answers.
  it("lets row 0 of a multi-page, and not of a table, bring a question outside it into play", () => {
    expect(names("MultiPage", "Shop", "House")).toEqual(["T_Kind_Row#0", "T_Kind_Row#1", "T_Rooms_Row#1", "T_Trade_Row#0", "T_Note_Row#1", "Survey"]);
    expect(names("TableControl", "Shop", "House")).toEqual(["T_Kind_Row#0", "T_Kind_Row#1", "T_Rooms_Row#1", "T_Trade_Row#0", "T_Note_Row#1"]);
    expect(names("MultiPage", "Shop")).toEqual(["T_Kind_Row#0", "T_Trade_Row#0", "Survey"]);
    expect(names("TableControl", "Shop")).toEqual(["T_Kind_Row#0", "T_Trade_Row#0"]);
  });

  it("names only the required column that Core asks for in row 0 of a multi-page with no rows", () => {
    // T_Kind has no answer, so the rules of T_Rooms and T_Trade are false.
    const result = run(set("MultiPage"), { rows: { T: 0 } });
    expect(result.answers).toEqual([]);
    expect(result.unfilled).toEqual([{ name: "T", required: true, reason: "too-few-rows", detail: "0 of 1: T_Kind" }]);
  });

  it("names only the required column that Core asks for when a table has one row", () => {
    // Core then checks the bare names. T_Kind has no answer, so the rules of T_Rooms and T_Trade are false.
    const result = run(set("TableControl"), { rows: { T: 1 }, fixed: { "T_Kind_Row#0": "House" } });
    expect(result.unfilled).toEqual([{ name: "T", required: true, reason: "too-few-rows", detail: "1 of 2: T_Kind" }]);
  });
});

// Core cuts an answer name at its first "_Row" (GetMultiRowIndexes, IVS:96-129). An answer of such a question adds a row
// with a wrong name to the table, and each pass then makes longer names. The limit of passes keeps this test short.
describe("a question name that Core reads as a row", () => {
  const few = { maxPasses: 8 };

  it.each(["MultiPage", "TableControl"])("reports a column RowQ of a %s, fills the other columns, and ends", (type) => {
    const set = setOf([page("Page1", [q("M", type, { columns: [col("RowQ", "Text", { required: true }), col("K", "Text", { required: true })] })])]);
    const result = run(set, { rows: { M: 3 } }, few);
    expect(result).toMatchObject({ stable: true, verdict: "invalid" });
    expect(result.answers.map((answer) => answer.questionName)).toEqual(["M_K_Row#0", "M_K_Row#1", "M_K_Row#2"]);
    expect(result.unfilled).toEqual([{ name: "M_RowQ", required: true, reason: "row-name", detail: null }]);
  });

  it("reports a gate with the name RowType, and one fixed answer for it only once", () => {
    const set = setOf([
      page("Page1", [q("M", "MultiPage", { columns: [col("RowType", "Radio", { options: yesNo() }), col("E", "Text", { required: true })] })], [show("M_E", rule("M_RowType", "EQUAL", "String", "Yes"))]),
    ]);
    const result = run(set, { rows: { M: 1 }, fixed: { "M_RowType_Row#0": "Yes" } }, few);
    expect(result).toMatchObject({ answers: [], fixedIssues: [], unfilled: [{ name: "M_RowType", required: false, reason: "row-name" }] });
  });

  it("reports each column of a table whose own name has _Row in it", () => {
    for (const type of ["MultiPage", "TableControl"]) {
      const result = run(setOf([page("Page1", [q("Old_Rows", type, { columns: [col("K", "Text", { required: true })] })])]), {}, few);
      expect(result).toMatchObject({ answers: [], stable: true, unfilled: [{ name: "Old_Rows_K", reason: "row-name" }] });
    }
  });

  it("reports a question outside the table whose name starts with the table and a row", () => {
    const set = setOf([page("Page1", [q("M", "MultiPage", { columns: [col("K", "Text")] }), q("M_RowTotal", "Text"), q("X_RowTotal", "Text")])]);
    const result = run(set, { rows: { M: 1 } }, few);
    expect(result.answers.map((answer) => answer.questionName)).toEqual(["M_K_Row#0", "X_RowTotal"]);
    expect(result.unfilled).toEqual([{ name: "M_RowTotal", required: false, reason: "row-name", detail: null }]);
  });
});

// Core gives a table each row of an answer whose name starts with the name of the table (IVS:96-129). So the third row of
// T_X is also a third row of T.
describe("a table whose name starts with the name of another table", () => {
  const set = setOf([page("Page1", [q("T", "MultiPage", { columns: [col("P", "Text", { required: true })] }), q("T_X", "MultiPage", { columns: [col("P1", "Text", { required: true })] })])]);

  it("reports the row that Core adds and that the scenario does not give", () => {
    const result = run(set, { rows: { T: 2, T_X: 3 } });
    expect(result).toMatchObject({ verdict: "invalid", unfilled: [{ name: "T", required: true, reason: "too-few-rows", detail: "2 of 3: T_P" }] });
    expect(run(set, { rows: { T: 3, T_X: 3 } })).toMatchObject({ verdict: "valid", unfilled: [] });
  });

  it("names the right table for a fixed answer past the count", () => {
    expect(run(set, { rows: { T: 1, T_X: 1 }, fixed: { "T_X_P1_Row#1": "Lathe" } }).fixedIssues).toEqual([{ name: "T_X_P1_Row#1", problem: "not-in-play", detail: "The scenario gives 1 for the count of rows of T_X." }]);
  });
});

describe("the verdict", () => {
  const verdict = (set: QuestionSet, fields: Parameters<typeof run>[1] = {}, extra: AnswerOptions = {}) => run(set, fields, extra).verdict;

  it("is valid when Core has nothing to refuse", () => {
    expect(verdict(one(q("Q", "Text", { required: true })))).toBe("valid");
    expect(verdict(one(q("Q", "FileUpload")))).toBe("valid");
  });

  it("is invalid for a required question with no answer, and for an empty lookup question", () => {
    expect(verdict(one(q("Q", "FileUpload", { required: true })))).toBe("invalid");
    expect(verdict(one(q("Q", "FileLookup", { fileLookup: "77" })))).toBe("invalid");
  });

  it("is invalid for a short table, a fixed issue, and answers that do not settle", () => {
    const table = setOf([page("Page1", [q("T", "TableControl", { columns: [col("Item", "Text", { required: true })] })])]);
    expect(verdict(table, { rows: { T: 1 } })).toBe("invalid");
    expect(verdict(one(q("Q", "Text")), { fixed: { Other: "1" } })).toBe("invalid");
    const loop = setOf([page("Page1", [q("A", "Radio", { options: options("Yes") }), q("B", "Radio", { options: options("Yes") })], [hide("A", rule("B", "EQUAL", "String", "Yes")), show("B", rule("A", "EQUAL", "String", "Yes"))])]);
    expect(run(loop)).toMatchObject({ stable: false, verdict: "invalid" });
  });

  it("is invalid for a validator that fails, and names the fault one time", () => {
    const result = run(one(q("Q", "Text"), [rule("Q", "REGEX", "String", "^ZX[0-9]{3}Q$")]));
    expect(result).toMatchObject({ verdict: "invalid", unfilled: [{ name: "Q", reason: "pattern" }], failures: [] });
  });

  it("is unknown when only a rule or a state that code cannot evaluate is left", () => {
    expect(run(one(q("Q", "Text"), [rule("Q", "EQUAL", "Field", "Other")]))).toMatchObject({ verdict: "unknown", failures: [], unfilled: [{ name: "Q", reason: "rule-not-read" }] });
    const gate = setOf([page("Page1", [q("A", "Text"), q("B", "Text", { required: true })], [show("B", rule("A", "EQUAL", "Field", "Other"))])]);
    expect(run(gate)).toMatchObject({ verdict: "unknown", unfilled: [{ name: "B", reason: "in-play-unknown" }] });
  });
});

// Each expected verdict below is what Core does with the answers. IVS, VD, and RES are the files that values.ts names.
describe("the verdict on the answers that Core reads", () => {
  const seeds = Array.from({ length: 30 }, (_, index) => `v${index}`);
  const oneTable = (type: string, column: ReturnType<typeof col>) => setOf([page("Page1", [q("T", type, { columns: [column] })])]);

  // VD:345-373, and RES:256-300 for a lookup.
  it.each(["MultiPage", "TableControl"])("does not send a default of a %s column that is not an option", (type) => {
    for (const seed of seeds) {
      for (const value of ["Please Select", "None"]) {
        const list = run(oneTable(type, col("P", "DropDown", { required: true, options: yesNo(), defaultValue: value })), { seed, rows: { T: 3 } });
        expect(list.answers.map((answer) => answer.value)).not.toContain(value);
        expect(list.verdict).toBe("valid");
      }
      const lookup = run(oneTable(type, col("P", "FileLookup", { fileLookup: "9001", defaultValue: "Garage" })), { seed, rows: { T: 3 } });
      expect(lookup.answers.map((answer) => answer.value)).not.toContain("Garage");
    }
  });

  it("names a default that is not valid when the person cannot change the question", () => {
    const result = run(one(q("Q", "DropDown", { readOnly: true, options: yesNo(), defaultValue: "None" })));
    expect(result).toMatchObject({ answers: [], verdict: "invalid", unfilled: [{ name: "Q", reason: "bad-default" }] });
  });

  // IVS:96-129: a row exists for Core only when an answer names it.
  it("does not count the rows of a hidden table", () => {
    const set = setOf([
      page("Page1", [q("G", "Radio", { options: options("No") }), q("T", "MultiPage", { columns: [col("K", "Text", { required: true })] }), q("T_X", "TableControl", { columns: [col("L", "Text", { required: true })] })], [
        show("T_X", rule("G", "EQUAL", "String", "Yes")),
      ]),
    ]);
    for (const seed of seeds) expect(run(set, { seed, rows: { T: 1 } })).toMatchObject({ verdict: "valid", unfilled: [] });
  });

  it("sends one empty cell for a row with no other answer, so that Core reads the row", () => {
    const set = setOf([page("Page1", [q("T", "TableControl", { columns: [col("Q", "CheckBox")] }), q("A", "Text", { required: true })], [show("A", rule("T_Q", "NOT_EQUAL", "String", "checked"))])]);
    const fixed = { "T_Q_Row#0": "checked", "T_Q_Row#1": "checked", "T_Q_Row#2": "" };
    const result = run(set, { rows: { T: 3 }, fixed });
    expect(record(result)).toMatchObject(fixed);
    expect([Object.keys(record(result)).includes("A"), result.verdict]).toEqual([true, "valid"]);
  });

  it("is invalid when a page hides itself with its own answers", () => {
    const set = {
      ...setOf([page("Page1", [q("A", "Text", { required: true }), q("G", "Radio", { options: options("Yes") })])]),
      pageTriggers: [{ pageName: "Page1", action: "Hide" as const, rules: [rule("G", "EQUAL", "String", "Yes")] }],
    };
    expect(run(set).verdict).toBe("invalid");
  });

  // VD:560-585 and RES:193-216: Core reads an empty date as the year 1.
  it("is invalid for an empty date with a minimum limit", () => {
    const set = one(q("Q", "DatePicker", { minDays: 5 }));
    expect(run(set).verdict).toBe("valid");
    expect(run(set, { fixed: { Q: "" } })).toMatchObject({ verdict: "invalid", fixedIssues: [{ name: "Q", problem: "not-valid" }] });
    expect(run(one(q("Q", "DatePicker", { maxDays: 5 })), { fixed: { Q: "" } }).verdict).toBe("valid");
    const short = setOf([page("Page1", [q("T", "TableControl", { minDays: 5, columns: [col("D", "DatePicker")] })])]);
    expect(run(short, { rows: { T: 0 } })).toMatchObject({ verdict: "invalid", unfilled: [{ name: "T", reason: "too-few-rows", detail: "0 of 2: T_D" }] });
  });

  // IVS:84-94: Core always reads row 0 of a multi-page, with its defaults.
  it("counts the defaults of a multi-page with no rows", () => {
    const gate = (type: string) =>
      setOf([page("Page1", [q("A", "Text", { required: true }), q("T", type, { columns: [col("P", "Radio", { options: yesNo(), defaultValue: "Yes" })] })], [show("A", rule("T_P", "EQUAL", "String", "Yes"))])]);
    expect(Object.keys(record(run(gate("MultiPage"), { rows: { T: 0 } })))).toEqual(["A"]);
    expect(run(gate("TableControl"), { rows: { T: 0 } })).toMatchObject({ answers: [], verdict: "valid" });
    expect(run(oneTable("MultiPage", col("P", "DropDown", { options: yesNo(), defaultValue: "None" })), { rows: { T: 0 } }).verdict).toBe("invalid");
  });

  // A page rule carries no page name (VD:793-853), so a hidden page does not stop it.
  it("is invalid for a rule on a column of a hidden page, and on a table with no answers", () => {
    const hidden = {
      ...setOf([page("Page1", [q("G", "Radio", { options: options("No") })]), page("Page2", [q("T", "MultiPage", { columns: [col("K", "Text")] })], [], { validators: [validator(rule("T_K", "NOT_EQUAL", "String", ""))] })]),
      pageTriggers: [{ pageName: "Page2", action: "Show" as const, rules: [rule("G", "EQUAL", "String", "Yes")] }],
    };
    expect(run(hidden)).toMatchObject({ verdict: "invalid", failures: [{ name: "T_K_Row#0", problem: "fails" }] });
    const files = setOf([page("Page1", [q("T", "TableControl", { columns: [col("F", "FileUpload")] })], [], { validators: [validator(rule("T_F", "NOT_EQUAL", "String", ""))] })]);
    expect(run(files, { rows: { T: 3 } }).verdict).toBe("invalid");
  });

  // Core gives row 0 of a table no state (IVS:96-129), but a rule for row 0 of a multi-page still reads its value.
  it("reads the value of row 0 of a table for the same row of a multi-page, and gives that row no state", () => {
    const columns = [col("P", "Text"), col("Q", "Text")];
    const read = setOf([page("Page1", [q("T", "TableControl", { columns }), q("M", "MultiPage", { columns: [col("P", "Text", { required: true })] })], [show("M_P", rule("T_P", "EQUAL", "String", ""))])]);
    const hidden = setOf([
      page("Page1", [q("C", "Text"), q("T", "TableControl", { columns }), q("M", "MultiPage", { columns: [col("P", "Text", { required: true })] })], [
        hide("T_Q", rule("C", "NOT_EQUAL", "String", "")),
        show("M_P", rule("T_Q", "NOT_EQUAL", "String", "Yes")),
      ]),
    ]);
    for (const seed of seeds) {
      expect(run(read, { seed, rows: { T: 2, M: 1 } })).toMatchObject({ verdict: "valid", failures: [] });
      expect(run(hidden, { seed, rows: { T: 2, M: 1 } })).toMatchObject({ verdict: "invalid", failures: [{ name: "M_P_Row#0", problem: "fails", rule: "required" }] });
    }
  });

  it("gives a name in changing only when no other list has it", () => {
    const set = setOf([
      page("Page1", [q("A", "Radio", { options: options("Yes") }), q("B", "Radio", { options: options("Yes") }), q("T", "TableControl", { columns: [col("K", "Text", { required: true })] })], [
        hide("A", rule("B", "EQUAL", "String", "Yes")),
        show("B", rule("A", "EQUAL", "String", "Yes")),
        show("T", rule("A", "EQUAL", "String", "Yes")),
      ]),
    ]);
    const result = run(set, { rows: { T: 1 }, fixed: { A: "Maybe" } });
    const others = [...result.unfilled, ...result.fixedIssues, ...result.failures].map((item) => item.name);
    expect(result.changing.filter((name) => others.includes(name))).toEqual([]);
    expect(result.verdict).toBe("invalid");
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

describe("the page validators on the final answers", () => {
  const fails = (name: string, ruleText: string) => ({ name, problem: "fails", rule: ruleText, detail: null });

  it("fills the second address line when a validator needs it", () => {
    const result = run(one(q("Q", "Address"), [rule("Q_AddressLine2", "NOT_EQUAL", "String", "")]));
    expect(record(result).Q_AddressLine2).toMatch(/^Unit \d+$/);
    expect(result.failures).toEqual([]);
  });

  it("reports a validator on the copy of the email", () => {
    const result = run(one(q("Q", "Client.Email"), [rule("Q_ConfirmEmail", "NOT_CONTAINS", "String", "example")]));
    expect(result.failures).toEqual([fails("Q_ConfirmEmail", "NOT_CONTAINS example")]);
  });

  it("reports a validator on a part that the generator does not fill", () => {
    const result = run(one(q("Q", "DvlaLookup"), [rule("Q_Make", "NOT_EQUAL", "String", "")]));
    expect(result.failures).toEqual([fails("Q_Make", "NOT_EQUAL")]);
  });

  it("reports each row of a column, the bare name of a part, and a rule that code cannot evaluate", () => {
    const rules = [rule("T_C_Make", "NOT_EQUAL", "String", ""), rule("T_N", "EQUAL", "Field", "Other")];
    const set = setOf([page("Page1", [q("T", "MultiPage", { columns: [col("C", "DvlaLookup"), col("N", "Text")] })], [], { validators: [validator(...rules)] })]);
    const { failures } = run(set, { rows: { T: 2 }, fixed: { "T_N_Row#0": "a", "T_N_Row#1": "b" } });
    expect(failures.map(({ name, problem }) => [name, problem])).toEqual([
      // Core knows no column T_C_Make, so it checks the bare name one time (ValidationData.cs:793-812).
      ["T_C_Make", "fails"],
      ["T_N_Row#0", "not-read"],
      ["T_N_Row#1", "not-read"],
    ]);
  });

  // A page rule carries no page name (ValidationData.cs:793-853), so Core runs it with no regard to the hidden page.
  it("reports a rule on an optional text of a hidden page, and not on a required one", () => {
    const set = {
      ...setOf([
        page("Page1", [q("Gate", "Radio", { options: options("No") })]),
        page("Page2", [q("A", "Text"), q("B", "Text", { required: true })], [], { validators: [validator(rule("A", "NOT_EQUAL", "String", ""), rule("B", "NOT_EQUAL", "String", ""))] }),
      ]),
      pageTriggers: [{ pageName: "Page2", action: "Show" as const, rules: [rule("Gate", "EQUAL", "String", "Yes")] }],
    };
    expect(run(set).failures).toEqual([fails("A", "NOT_EQUAL")]);
  });

  it("reports a rule on a part of an address that a trigger hides", () => {
    const set = setOf([
      page("Page1", [q("Gate", "Radio", { options: options("No") }), q("Q", "Address")], [show("Q", rule("Gate", "EQUAL", "String", "Yes"))], { validators: [validator(rule("Q_AddressLine2", "NOT_EQUAL", "String", ""))] }),
    ]);
    expect(run(set).failures).toEqual([fails("Q_AddressLine2", "NOT_EQUAL")]);
  });

  it("does not report a question that its own trigger hides", () => {
    const set = setOf([
      page("Page1", [q("Gate", "Radio", { options: options("No") }), q("Q", "Text")], [show("Q", rule("Gate", "EQUAL", "String", "Yes"))], { validators: [validator(rule("Q", "NOT_EQUAL", "String", ""))] }),
    ]);
    expect(run(set).failures).toEqual([]);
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

  it("takes the count of rows from the scenario", () => {
    expect(run(table("MultiPage"), { rows: { t: 3 } }).answers).toHaveLength(3);
  });

  it("adds the row of a fixed answer only when the scenario gives no count", () => {
    const fixed = { "T_Item_Row#4": "Lathe" };
    expect(run(table("MultiPage"), { fixed }).answers).toHaveLength(5);
    const result = run(table("MultiPage"), { rows: { T: 1 }, fixed });
    expect(result.answers).toHaveLength(1);
    expect(result.fixedIssues).toEqual([{ name: "T_Item_Row#4", problem: "not-in-play", detail: "The scenario gives 1 for the count of rows of T." }]);
  });

  // Core checks the bare column name of a table with no row after row 0, and row 0 of each multi-page
  // (InternalValidationServiceDataProcessor.cs, GetMultiRowIndexes and EvaluateValidation).
  it.each([
    ["TableControl", 0, 2],
    ["TableControl", 1, 2],
    ["MultiPage", 0, 1],
  ])("reports a %s with %i rows and a required column", (type, count, needed) => {
    const result = run(table(type), { rows: { T: count } });
    expect(result.answers).toHaveLength(count);
    expect(result.unfilled).toEqual([{ name: "T", required: true, reason: "too-few-rows", detail: `${count} of ${needed}: T_Item` }]);
  });

  it("reports a lookup column of a short table, also when it is optional, and no other optional column", () => {
    const short = (type: string) => run(setOf([page("Page1", [q("T", "TableControl", { columns: [col("Item", type, { fileLookup: "9001" })] })])]), { rows: { T: 0 } }).unfilled;
    expect(short("FileLookup")).toEqual([expect.objectContaining({ name: "T", reason: "too-few-rows" })]);
    expect(short("Text")).toEqual([]);
  });

  it("reports a count for a table that the set does not have", () => {
    expect(run(table("MultiPage"), { rows: { Other: 2 } }).fixedIssues).toEqual([{ name: "Other", problem: "unknown-question", detail: "The count of rows names no table." }]);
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
    // One fault stands in one list only.
    expect(result.unfilled).toEqual([]);
    expect(result.verdict).toBe("invalid");
  });

  it("refuses a fixed email that can be real, also in a text question", () => {
    const text = one(q("Q", "Text", { text: "Email address" }));
    expect(run(text, { fixed: { Q: "someone@real.test" } }).fixedIssues).toEqual([expect.objectContaining({ name: "Q", problem: "not-valid" })]);
    expect(valueOf(run(text, { fixed: { Q: "ada.testerby@example.com" } }))).toBe("ada.testerby@example.com");
  });

  it.each(["0161 555 0199", "Call +44 (0)161 555 0199"])("sends the fixed phone number %s of the person, and names it", (value) => {
    const result = run(one(q("Q", "Text", { text: "Remarks" })), { fixed: { Q: value } });
    expect(valueOf(result)).toBe(value);
    expect(result.fixedNotes).toEqual([{ name: "Q", note: "real-phone" }]);
    expect([result.fixedIssues, result.verdict]).toEqual([[], "valid"]);
    expect(run(one(q("Q", "Client.Phone")), { fixed: { Q: "01632 960123" } }).fixedNotes).toEqual([]);
  });

  it("refuses a fixed number that the present validation refuses", () => {
    const result = run(set, { fixed: { Gate: "Yes", Detail: "about ten" } });
    expect(result.fixedIssues).toEqual([expect.objectContaining({ name: "Detail", problem: "not-valid" })]);
    expect(result.unfilled).toEqual([]);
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

describe("a column that the quote type does not show (VD:123-136)", () => {
  const types = [
    ["FirstPremium", { showOnFirstPremiumQuote: false }],
    ["Adjustment", { showOnMtaQuote: false }],
    ["Renewal", { showOnRenewalQuote: false }],
  ] as const;

  it.each(types)("gets no answer for %s, and a page validator on it reads no row", (quoteType, flag) => {
    const set = setOf([
      page("Page1", [q("T", "MultiPage", { columns: [col("G", "Number", flag), col("K", "Text")] })], [], { validators: [validator(rule("T_G", "GREATER_THAN", "Decimal", "5"))] }),
    ]);
    const result = run(set, { quoteType, rows: { T: 1 } });
    expect(Object.keys(record(result))).toEqual(["T_K_Row#0"]);
    expect(result).toMatchObject({ verdict: "invalid", failures: [{ name: "T_G", problem: "fails", rule: "GREATER_THAN 5" }] });
    for (const [other] of types) if (other !== quoteType) expect(run(set, { quoteType: other, rows: { T: 1 } }).verdict).toBe("valid");
  });

  it.each(types)("is not required for %s", (quoteType, flag) => {
    const set = setOf([page("Page1", [q("T", "TableControl", { columns: [col("G", "FileUpload", { required: true, ...flag }), col("K", "Text", { required: true })] })])]);
    expect(run(set, { quoteType, rows: { T: 2 } })).toMatchObject({ verdict: "valid", unfilled: [] });
    for (const [other] of types) if (other !== quoteType) expect(run(set, { quoteType: other, rows: { T: 2 } }).verdict).toBe("invalid");
  });
});

describe("an empty answer over the default of a column", () => {
  // POST /quote puts the default in each cell that has no answer (CRCS:1361-1364).
  it("goes out in each row", () => {
    const set = setOf([page("Page1", [q("T", "MultiPage", { columns: [col("P", "Radio", { options: yesNo(), defaultValue: "Yes" }), col("K", "Text")] })])]);
    const result = run(set, { rows: { T: 3 }, fixed: { "T_P_Row#0": "", "T_P_Row#1": "", "T_P_Row#2": "" } });
    expect(record(result)).toMatchObject({ "T_P_Row#0": "", "T_P_Row#1": "", "T_P_Row#2": "" });
    expect(result.verdict).toBe("valid");
  });

  it("does not go out over a column with no default", () => {
    const set = setOf([page("Page1", [q("T", "MultiPage", { columns: [col("P", "Radio", { options: yesNo() }), col("K", "Text")] })])]);
    expect(Object.keys(record(run(set, { rows: { T: 2 }, fixed: { "T_P_Row#0": "", "T_P_Row#1": "" } })))).toEqual(["T_K_Row#0", "T_K_Row#1"]);
  });
});

describe("an email column", () => {
  // Core compares T_Mail_Email_Row#n with T_Mail_ConfirmEmail, a name with no row (VD:480-488, RES:171-178).
  const set = (required: boolean, defaultValue: string | null = null) => setOf([page("Page1", [q("T", "MultiPage", { columns: [col("Mail", "Client.Email", { required, defaultValue }), col("K", "Text")] })])]);

  it("stays empty, because Core refuses each email there", () => {
    const result = run(set(false), { rows: { T: 2 } });
    expect(Object.keys(record(result))).toEqual(["T_K_Row#0", "T_K_Row#1"]);
    expect(result).toMatchObject({ verdict: "valid", blank: ["T_Mail_Email_Row#0", "T_Mail_Email_Row#1"] });
  });

  it("fails the check with a fixed email", () => {
    const result = run(set(false), { rows: { T: 1 }, fixed: { "T_Mail_Email_Row#0": "ada.testerby@example.com" } });
    expect(result).toMatchObject({ verdict: "invalid", failures: [{ name: "T_Mail_Email_Row#0", problem: "fails", rule: "confirm email" }] });
  });

  it("replaces a default with an empty answer", () => {
    expect(record(run(set(false, "desk@example.com"), { rows: { T: 1 } }))).toMatchObject({ "T_Mail_Email_Row#0": "", "T_Mail_ConfirmEmail_Row#0": "" });
  });

  it("is invalid when it is required, because Core reads the name with no part (VD:712-724)", () => {
    expect(run(set(true), { rows: { T: 1 } })).toMatchObject({ verdict: "invalid", failures: [{ name: "T_Mail_Row#0", problem: "fails", rule: "required" }] });
  });
});

describe("a page validator on a title column", () => {
  const set = setOf([
    page(
      "Page1",
      [q("Gate", "Radio", { options: options("No") }), q("T", "MultiPage", { columns: [col("Head", "SmallTitle"), col("K", "Text")] })],
      [show("T", rule("Gate", "EQUAL", "String", "Yes"))],
      { validators: [validator(rule("T_Head", "EQUAL", "String", "x"))] },
    ),
  ]);

  it("does not run while the table is hidden, and fails while the table shows", () => {
    expect(run(set, { rows: { T: 1 } })).toMatchObject({ verdict: "valid", failures: [] });
    const shown = { ...set, questionPages: set.questionPages.map((item) => ({ ...item, questionTriggers: [] })) };
    expect(run(shown, { rows: { T: 1 } })).toMatchObject({ verdict: "invalid", failures: [{ name: "T_Head_Row#0", problem: "fails", rule: "EQUAL x" }] });
  });
});

describe("triggers that Core cannot work out", () => {
  const yes = { options: options("Yes"), defaultValue: "Yes" };

  it("is invalid for triggers that change each other without end, and names them (IVS:155-162)", () => {
    const set = setOf([
      page("Page1", [q("A", "Radio", yes), q("B", "Radio", yes), q("C", "Text")], [show("B", rule("A", "EQUAL", "String", "Yes")), hide("A", rule("B", "EQUAL", "String", "Yes"))]),
    ]);
    const result = run(set);
    expect(result).toMatchObject({ stable: true, verdict: "invalid", failures: [{ name: "B", problem: "fails", rule: "trigger loop" }] });
    expect(result.failures[0]!.detail).toContain("B, A");
    expect(result.unfilled.map((item) => item.name)).toEqual(["A", "C"]);
  });

  it("is invalid for a page trigger with no page of the set (VD:164-166)", () => {
    const set = setOf([page("Page1", [q("A", "Text")])], [{ action: "Show", pageName: "Page9", rules: [rule("A", "EQUAL", "String", "Yes")] }]);
    expect(run(set)).toMatchObject({ verdict: "invalid", failures: [{ name: "Page9", problem: "fails", rule: "trigger" }] });
  });
});
