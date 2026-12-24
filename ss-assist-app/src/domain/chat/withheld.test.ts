import { describe, expect, it } from "vitest";
import { rawRule, rulesOf } from "../../../test/chat-reads";
import { DEV_TYPE_TABLE } from "../bundle/type-table";
import { ACTION_NAMES, CONDITION_NAMES } from "../change/rating-names";
import { safeAnswer, safeLines, safeRatingItem, safeRule, withheldType, type ItemKind } from "./withheld";
import { cpuTimer } from "../../../test/cpu-time";

// All values are made up.

describe("withheldType", () => {
  it.each<[ItemKind, string | null]>([
    ["action", "API Request"],
    ["action", "send http post"],
    ["action", "SEND HTTP POST"],
    ["action", "Web Service Call"],
    ["action", "Send Welcome Email (username and password)"],
    ["rating action", "GetApiResponse"],
    ["rating action", "getapiresponse"],
    ["rating action", " GETAPIRESPONSE "],
    ["rating action", "apirequest"],
    ["rating action", "PostcodePerilsInsurerLookup"],
    ["rating action", "POSTCODEPERILSINSURERLOOKUP"],
    // Enum.TryParse takes digits, a sign, and a list of names.
    ["rating action", "37"],
    ["rating action", "+37"],
    ["rating action", "SetRate, GetApiResponse"],
    ["rating condition", "3"],
    ["condition", "61"],
    ["action", "Made-up action"],
    ["condition", "Made-up condition"],
    ["rating action", "MadeUpAction"],
    ["condition", ""],
    ["condition", null],
    ["action", null],
    // A name of the other kind is not known.
    ["condition", "Set Rate"],
    ["rating condition", "SetRate"],
  ])("holds back the %s %s", (kind, name) => {
    expect(withheldType(kind, name)).toBe(true);
  });

  it.each([61, 71])("holds back an action with the type id %s, whatever its name", (id) => {
    expect(withheldType("action", "Refer", id)).toBe(true);
    expect(withheldType("action", "Refer", 6)).toBe(false);
  });

  it("holds back no other type that Assist knows", () => {
    const held = (kind: ItemKind, names: Iterable<string>) => [...names].filter((name) => withheldType(kind, name));
    const typesOf = (kind: string) => DEV_TYPE_TABLE.filter((type) => type.kind === kind).map(({ name }) => name);
    expect(held("condition", typesOf("condition-type"))).toEqual([]);
    expect(held("action", typesOf("action-type"))).toEqual(["Send Welcome Email (username and password)", "Send Http Post", "API Request"]);
    expect(held("rating condition", [...CONDITION_NAMES, "GetCover", "answer"])).toEqual([]);
    expect(held("rating action", [...ACTION_NAMES, "setratefromlookup"])).toEqual(["PostcodePerilsInsurerLookup", "GetApiResponse", "ApiRequest"]);
  });
});

const REFER = { type: "Refer", values: { Reason: "Made-up" } };
const ruleOf = (...parts: Parameters<typeof rawRule>) => rulesOf([rawRule(...parts)]).rules[0];

describe("safeRule", () => {
  it("does not change a rule with nothing to hold back, and never changes its input", () => {
    const plain = ruleOf(1, [{ type: "Always Run" }], [REFER]);
    const call = ruleOf(2, [{ type: "Always Run" }], [{ type: "API Request", values: { "Api Key": "synthetic" } }]);
    expect(safeRule(plain)).toEqual({ rule: plain, withheld: new Set() });
    const safe = safeRule(call);
    expect(safe.rule.actions[0].parameters).toEqual([]);
    expect([...safe.withheld]).toEqual([safe.rule.actions[0]]);
    expect(call.actions[0].parameters).toHaveLength(1);
  });

  it("holds back an action by its type id", () => {
    const raw = rawRule(1, [{ type: "Always Run" }], [{ type: "Refer", values: { Reason: "synthetic-secret" } }]);
    raw.actions[0].actionTypeId = 71;
    expect(JSON.stringify(safeRule(rulesOf([raw]).rules[0]).rule)).not.toContain("synthetic-secret");
  });

  it.each([
    ["Set Answer", { QuestionName: "ApiPassword", AnswerValue: "synthetic-secret" }],
    ["Set Answer", { QuestionName: "serviceToken", AnswerValue: "synthetic-secret" }],
    ["Set Cover", { QuestionName: "Contents", QuestionName1: "Api_Key", Cover: "synthetic-secret" }],
    [null, { QuestionName: "Roof", AnswerValue: "synthetic-secret" }],
  ])("holds back the parameters of %s %j", (type, values) => {
    const { rule, withheld } = safeRule(ruleOf(1, [{ type: "Always Run" }], [{ type, values }]));
    // The names of the questions of a known type stay, so that the model can say what the action is about.
    const names = type === null ? [] : Object.entries(values).filter(([name]) => name.startsWith("QuestionName"));
    expect(rule.actions[0].parameters.map(({ name, value }) => [name, value])).toEqual(names);
    expect(withheld.size).toBe(1);
  });

  const condition = (type: string, values: Record<string, string>) => ruleOf(1, [{ type, values, testValue: "synthetic-secret" }], [REFER]);

  it.each([
    ["Get Answer", { QuestionName: "ApiPassword" }, ["ApiPassword"]],
    ["Get Answer", { QuestionName: "PasswordPolicy", TestValueHidden: "synthetic-secret" }, ["PasswordPolicy"]],
    ["Get Table Column (by name)", { QuestionName: "Logins", ColumnName: "Password" }, ["Logins", "Password"]],
    ["Made-up type", { QuestionName: "Roof" }, []],
  ])("holds back the test value of the condition %s %j", (type, values, kept) => {
    const { rule, withheld } = safeRule(condition(type, values));
    expect(rule.conditions[0].testValue).toBeNull();
    expect(rule.conditions[0].parameters.map(({ value }) => value)).toEqual(kept);
    expect(withheld.size).toBe(1);
  });

  it("shows the test value when the question set proves that the question is a choice", () => {
    const choices = new Set(["PasswordPolicy", "Logins_MFATokenUsed"]);
    for (const [type, values] of [["Get Answer", { QuestionName: "PasswordPolicy" }], ["Get Table Column (by name)", { QuestionName: "Logins", ColumnName: "MFATokenUsed" }]] as const) {
      const rule = condition(type, values);
      expect(safeRule(rule, choices)).toEqual({ rule, withheld: new Set() });
      expect(safeRule(rule, new Set(["Other"])).withheld.size).toBe(1);
    }
    // A type that Assist does not know, and a column that has a number only, are not proven.
    expect(safeRule(condition("Made-up type", { QuestionName: "PasswordPolicy" }), choices).withheld.size).toBe(1);
    expect(safeRule(condition("Get Table Column", { QuestionName: "PasswordPolicy", ColumnIndex: "2" }), choices).withheld.size).toBe(1);
  });

  it.each(["FCAAuthorisation", "AuthorisationNumber", "AuthorizationDate"])("shows the value of the normal question %s", (name) => {
    expect(safeRule(condition("Get Answer", { QuestionName: name })).withheld.size).toBe(0);
  });

  const formulaOf = (FormulaOne: string, testValue = "true") => safeRule(ruleOf(1, [{ type: "Formula", values: { FormulaOne }, testValue }], [REFER]));

  // The question is about a secret, so each text and long number in the formula goes. The rest explains the rule.
  it.each([
    ['[ApiPassword] = "synthetic-secret"', '[ApiPassword] = "withheld"'],
    ["IF([PasswordPolicy_Value]='Weak', 1, 0) = 1", 'IF([PasswordPolicy_Value]="withheld", 1, 0) = 1'],
    ["[ApiPassword] = 12345678", '[ApiPassword] = "withheld"'],
    ["[ApiPassword] = 1.23456", '[ApiPassword] = "withheld"'],
    ["[Header_Value] = 'Bearer synthetic-secret'", '[Header_Value] = "withheld"'],
  ])("holds back the values of the formula %s", (text, shown) => {
    const { rule, withheld } = formulaOf(text);
    expect(rule.conditions[0].parameters.map(({ value }) => value)).toEqual([shown]);
    expect(withheld.size).toBe(1);
  });

  it.each(["[ApiPassword] = synthetic", "[ApiPassword] = #synthetic-secret#", "[ApiPassword] = 'synthetic", "[ApiPassword] & 'synthetic'", "[ApiPassword = synthetic] = 1", "MADEUP([ApiPassword])", "[ApiPassword] = 1a2b"])(
    "holds back the whole formula %s, because code cannot find each value in it",
    (text) => {
      const { rule, withheld } = formulaOf(text);
      expect(rule.conditions[0].parameters).toEqual([]);
      expect(withheld.size).toBe(1);
    },
  );

  it.each(["[PasswordPolicy_Rate] > 1", "[PasswordPolicy_Value] <> ''", "[PasswordPolicy_DateValue] < #2026-01-01#", "[Roof_Value] = 'Thatched' AND [Cover_Cover] > 500000"])("keeps the formula %s", (text) => {
    expect(formulaOf(text).withheld.size).toBe(0);
  });

  it("holds back the test value that the result of such a formula must have", () => {
    const { rule, withheld } = formulaOf("[ApiPassword_Value]", "synthetic-secret");
    expect(rule.conditions[0]).toMatchObject({ testValue: null, parameters: [{ value: "[ApiPassword_Value]" }] });
    expect(withheld.size).toBe(1);
  });

  it("does the same for an expression in another parameter, and keeps a reason that names a question", () => {
    const actionOf = (type: string, values: Record<string, string>) => safeRule(ruleOf(1, [{ type: "Always Run" }], [{ type, values }])).rule.actions[0].parameters.map(({ value }) => value);
    expect(actionOf("Set Answer", { QuestionName: "Roof", AnswerValue: "IF([ApiToken]='synthetic-secret', 1, 0)" })).toEqual(["Roof", "IF([ApiToken]=\"withheld\", 1, 0)"]);
    expect(actionOf("Set Fee", { FormulaTwo: "[ApiToken] = synthetic" })).toEqual([]);
    expect(actionOf("Refer", { Reason: "The password policy [PasswordPolicy_Value] is weak" })).toEqual(["The password policy [PasswordPolicy_Value] is weak"]);
  });

  it.each(["Basic c3ludGhldGlj", "bearer synthetic-secret", " BEARER synthetic-secret"])("holds back the value %s, whatever its name", (secret) => {
    const { rule, withheld } = safeRule(ruleOf(1, [{ type: "Get Answer", values: { QuestionName: "Roof" }, testValue: secret }], [{ type: "Set Answer", values: { QuestionName: "Roof", AnswerValue: secret } }]), new Set(["Roof"]));
    expect(rule.conditions[0].testValue).toBeNull();
    expect(rule.conditions[0].parameters).toHaveLength(1);
    expect(rule.actions[0].parameters.map(({ value }) => value)).toEqual(["Roof"]);
    expect(withheld.size).toBe(2);
    expect(safeRatingItem("rating action", { name: "SetValue", parameter: "Roof", value: secret, columnIndex: 0 })).toEqual({ name: "SetValue", parameter: "Roof", withheld: true });
    expect(safeRatingItem("rating action", { name: "SetValue", parameter: secret, value: "1", columnIndex: 0 })).toEqual({ name: "SetValue", withheld: true });
    expect(safeRatingItem("rating action", { name: `SetValue:${secret}`, parameter: null, value: "1", columnIndex: 0 })).toEqual({ name: "SetValue", withheld: true });
  });

  // A login header has one long encoded word after Basic. The name of a cover has a normal word there.
  it.each(["Basic", "Basic cover", "basic cover only", "Basic Buildings", "BASIC CONTENTS", "Basic third-party", "Basic 500"])("keeps the value %s", (testValue) => {
    expect(safeRule(ruleOf(1, [{ type: "Get Answer", values: { QuestionName: "Level" }, testValue }], [REFER])).withheld.size).toBe(0);
  });

  it("keeps a question about a company secretary, and a type with nothing in it", () => {
    const rule = ruleOf(1, [{ type: "Get Answer", values: { QuestionName: "CompanySecretary" } }], [{ type: "Made-up action", values: { Empty: "" } }]);
    expect(safeRule(rule).withheld.size).toBe(0);
  });
});

describe("safeRatingItem", () => {
  const item = (name: string, parameter: string | null = null) => ({ name, parameter, value: "synthetic-secret", columnIndex: 0 });

  it.each([
    [item("getapiresponse : a|b"), "getapiresponse"],
    [item("37", "x"), "37"],
  ])("holds back %j", (given, name) => {
    expect(safeRatingItem("rating action", given)).toEqual({ name, withheld: true });
  });

  it.each([
    [{ name: "Formula", parameter: '[ApiPassword] = "synthetic-secret"', value: "true" }, { name: "Formula", parameter: '[ApiPassword] = "withheld"', value: "true", withheld: true }],
    [{ name: "formula:[ApiPassword]='synthetic-secret'", parameter: null, value: "true" }, { name: 'formula:[ApiPassword]="withheld"', value: "true", withheld: true }],
    [{ name: "TableFormula", parameter: "Logins|[ApiPassword]='synthetic-secret'", value: "1" }, { name: "TableFormula", parameter: 'Logins|[ApiPassword]="withheld"', value: "1", withheld: true }],
    [{ name: "Formula", parameter: "[ApiPassword] = synthetic", value: "true" }, { name: "Formula", value: "true", withheld: true }],
    [{ name: "Formula:[ApiPassword] = synthetic", parameter: null, value: "true" }, { name: "Formula", value: "true", withheld: true }],
    [{ name: "Formula", parameter: "[ApiPassword_Value]", value: "synthetic-secret" }, { name: "Formula", parameter: "[ApiPassword_Value]", withheld: true }],
    [{ name: "Formula", parameter: "[PasswordPolicy_Rate] > 1", value: "true", rangeMin: 1 }, { name: "Formula", parameter: "[PasswordPolicy_Rate] > 1", value: "true", rangeMin: 1 }],
    [{ name: "HasGroup", parameter: "Agent", value: "IF([ApiToken]='synthetic-secret', 1, 0)" }, { name: "HasGroup", parameter: "Agent", value: 'IF([ApiToken]="withheld", 1, 0)', withheld: true }],
  ])("holds back the values of the formula of %j", (given, shown) => {
    expect(safeRatingItem("rating condition", { columnIndex: 0, ...given })).toEqual(shown);
  });

  it("holds back a condition on a secret, and keeps each other item", () => {
    expect(safeRatingItem("rating condition", { ...item("Answer", "PasswordPolicy"), rangeMin: 2 })).toEqual({ name: "Answer", parameter: "PasswordPolicy", withheld: true });
    expect(safeRatingItem("rating action", item("SetValue:ApiToken"))).toEqual({ name: "SetValue:ApiToken", withheld: true });
    expect(safeRatingItem("rating condition", item("Answer", "FCAAuthorisation"))).toMatchObject({ value: "synthetic-secret" });
    expect(safeRatingItem("rating condition", { ...item("answer", "Roof"), value: "Slate", rangeMin: 2 })).toEqual({ name: "answer", parameter: "Roof", value: "Slate", rangeMin: 2 });
  });
});

// Slice 13 Task 14: the answers of a case and the text of a submission.
describe("safeAnswer", () => {
  it.each([
    ["ApiPassword", null, "hunter-two"],
    ["Portal_Password_Row#2", null, "hunter-two"],
    ["Q17", "What is your user name?", "made-up"],
    ["Header", null, "Bearer abcdef123456"],
    ["DD_BankAccountNo", null, "12345678"],
    ["DD_BankSortCode", null, "12-34-56"],
    ["Schedule.BankAccount.AccountNumber", null, "12345678"],
    ["Q18", "Sort code", "123456"],
    ["CardNumber", null, "4000 0000 0000 0000"],
    ["Iban", null, "GB00MADE00000000000000"],
    ["AccNo", "Account no.", "12345678"],
    ["BankAccNo", "Bank acc no", "12345678"],
    ["AcNumber", "A/C number", "12345678"],
    ["Bacs", "Bank details", "12-34-56 12345678"],
    ["PaymentAccount", "Account to pay", "12345678"],
    ["Commission", "Commission account", "12345678"],
    ["AccountManager", "Account manager phone", "12-34-56 12345678"],
    ["CreditCard", "Credit card", "4000 0000 0000 0000"],
    ["Account", "Account", "01-02-19"],
    ["BankStart", "Bank account start date", "01-02-19"],
    ["Q22", "Account manager start date", "01-02-19 12345678"],
    ["Q23", "Account premium", "12-34-56 12345678"],
    ["Q24", "Account premium, account to pay", "12345678"],
    ["Q25", "Bank account policy holder", "12345678"],
    ["Q26", "Account premium", "123456, 12345678"],
    ["Notes", "Notes", "GB82 WEST 1234 5698 7654 32"],
    ["LongNumber", "The number on the front", "4111 1111 1111 1111"],
    ["Q19", "CVV", "123"],
    ["CardSecurityCode", null, "123"],
    ["MemorableWord", null, "bluebird"],
    ["Q20", "What is the answer to your security question?", "bluebird"],
    ["SecurityCode", "Security code", "9876"],
    ["AlarmCode", null, "482"],
    ["Q21", "Alarm PIN", "4821"],
    ["DoorCode", null, "C482"],
    ["Keypad", "Keypad code", "4821"],
    ["Password", null, "123"],
    ["PasswordPolicy", "Describe your password policy", "hunter-two"],
  ])("holds back %s (%s)", (name, text, value) => expect(safeAnswer(name, text, value, false)).toBeNull());

  it.each([
    ["RoofType", "What is the roof made of?", "Thatched"],
    ["Accounts", "Do you audit the accounts?", "Yearly, 3 times"],
    ["DiscountNo", null, "1234"],
    ["Tokens", null, ""],
    ["HasPassword", null, "Yes"],
    ["PasswordPolicy", "Describe your password policy", "Each person changes it after 90 days, and two people check the list"],
    ["PasswordPolicy", "Describe your password policy", "Changed each 90 days"],
    ["BankAccount", "Do you have a bank account?", "Yes"],
    ["BankAccount", "Do you have a bank account?", "Business account"],
    ["Keys", "Private key holders", "The manager and the owner"],
    ["Tokens", "Value of tokens and vouchers", "5000"],
    ["CreditCard", "Credit card turnover", "250000"],
    ["AlarmCode", "Is there an alarm code?", "Yes"],
    ["Discount", "Discount number of items", "1200"],
    ["Discard", "Discard number of items", "1200"],
    ["Long", "Company registration numbers", "4000 0000 0000 0001"],
    ["PaidOnAccount", "Paid on account", "125000"],
    ["Paid_On_Account", null, "125000"],
    ["AccountManager", "Account manager phone", "020 7946 0000"],
    ["BankAccountOpened", "Bank account opened on", "2019-01-20"],
    ["Q22", "Account manager start date", "01-02-19"],
    ["Q23", "Account start date", "01-02-19"],
    ["Q24", "Account period", "01-02-26 - 31-01-27"],
    ["Q25", "Account premium", "1250000"],
    ["Q26", "Account policy number", "12345678"],
  ])("keeps %s (%s)", (name, text, value) => expect(safeAnswer(name, text, value, false)).toBe(value));

  it("keeps an answer of a fixed list", () => expect(safeAnswer("PasswordPolicy", null, "Yes, for each user", true)).toBe("Yes, for each user"));
});

describe("safeLines", () => {
  it("reads a long row of numbers in a short time, and finds a card number in it", () => {
    const row = Array.from({ length: 1500 }, (_, index) => 10 + (index % 90)).join(" ");
    const start = cpuTimer();
    const { lines } = safeLines([`${row} 4111 1111 1111 1111 ${row}`]);
    expect(start()).toBeLessThan(1000);
    expect(lines[0]).not.toContain("4111 1111 1111 1111");
  });

  // A line of one part many times, and then text. Each expression must read it in a time that grows with its length.
  it.each(["-", " ", "|", "|-", "| ", ": ", "- ", ":", "\t", "a", "1", "1 ", "12-34-56 ", "2019-01-20, ", "account ", "account: ", "sort code ", "sort code 12-34-56 / ", "password ", "password: ", "alarm code is ", "account 2: ", "on account ", "12-34-56, ", "bearer ", "AB12 ", "GB82 WEST ", "bank: 12-34-56 ", "BACS 12 34 56 ", "sort code 12.", "account premium ", "01-02-26 ", "account from 01-02-26, ", "an 123456 "])("reads a line of 20,000 marks of %j and then text in a short time", (part) => {
    const line = part.repeat(Math.ceil(20_000 / part.length));
    const start = cpuTimer();
    for (const text of [`${line}x`, `password:${line}x`, `| Password | b |\n${line}x\n| a | b |`, `Bank details\n${line}x`, `Phone, Account\n${line}x, ${line}x`]) {
      safeLines(text.split("\n"));
      safeAnswer("Notes", null, text, false);
      safeAnswer("BankDetails", "Bank details of the password", text, false);
    }
    expect(start()).toBeLessThan(1500);
  }, 60_000);

  it("knows the line under the heads of a table with each usual form", () => {
    for (const line of ["|---|---|", "| :-- | --: |", "---|---", "  | ---- | ---- |  "]) expect(safeLines(["| Site | Password |", line, "| Shop | hunter-two |"]).lines[2]).toBe('| Shop | "withheld" |');
    for (const line of ["| - | - |", "| a | -- |"]) expect(safeLines(["| Site | Password |", line]).lines).toEqual(["| Site | Password |", line]);
  });

  it.each([
    ["Sort code: 12-34-56  Account number: 12345678", 'Sort code: "withheld"  Account number: "withheld"'],
    ["Bank account no 12345678", 'Bank account no "withheld"'],
    ["| Password | hunter-two |", '| Password | "withheld"'],
    ["User name = made-up", 'User name = "withheld"'],
    ["Authorization: Bearer abcdef123456", 'Authorization: "withheld"'],
    ["Send Bearer abcdef123456 now", 'Send Bearer "withheld" now'],
    ["Pay to sort code 12-34-56 account 12345678", 'Pay to sort code "withheld" account "withheld"'],
    ["acc 12345678 sc 12-34-56", 'acc "withheld" sc "withheld"'],
    ["Sort 12-34-56", 'Sort "withheld"'],
    ["A/C number 12345678", 'A/C number "withheld"'],
    ["Bank acc no: 12345678", 'Bank acc no: "withheld"'],
    ["Bank details: 12-34-56 12345678", 'Bank details: "withheld"'],
    ["Card 4111 1111 1111 1111 exp 12/29", 'Card "withheld" exp 12/29'],
    ["4111-1111-1111-1111 12/29", '"withheld" 12/29'],
    ["CVV: 123", 'CVV: "withheld"'],
    ["Alarm code: 4821", 'Alarm code: "withheld"'],
    ["Memorable word: bluebird", 'Memorable word: "withheld"'],
    ["The password is hunter22 for the portal", 'The password is "withheld" for the portal'],
    ["Password hunter22", 'Password "withheld"'],
    ["Bank details: 12-34-56 / 12345678", 'Bank details: "withheld" / "withheld"'],
    ["Sort code 12-34-56, 12345678", 'Sort code "withheld", "withheld"'],
    ["SC: 12-34-56 AC: 12345678", 'SC: "withheld" AC: "withheld"'],
    ["Sort 123456, a/c no. 1234567890", 'Sort "withheld", a/c no. "withheld"'],
    ["Account 12345678 / 12-34-56", 'Account "withheld" / "withheld"'],
    ["Commission account 12345678", 'Commission account "withheld"'],
    ["Paid on account 12345678 sort code 12-34-56", 'Paid on account "withheld" sort code "withheld"'],
    ["Account manager 12-34-56 12345678", 'Account manager "withheld"'],
    ["Sort code 12-34-56, 1250000", 'Sort code "withheld", "withheld"'],
    ["Sort code 12-34-56, 125000 premium", 'Sort code "withheld", 125000 premium'],
    ["Sort code 12-34-56 account 123456", 'Sort code "withheld" account "withheld"'],
    ["Account 12345678, 125000 premium", 'Account "withheld", 125000 premium'],
    ["Account 2: 12345678", 'Account 2: "withheld"'],
    ["Account 1: 12-34-56 12345678", 'Account 1: "withheld"'],
    ["The alarm code is 4821", 'The alarm code is "withheld"'],
    ["Alarm code 4821", 'Alarm code "withheld"'],
    ["The PIN is 482199.", 'The PIN is "withheld".'],
    ["Bank: 12-34-56 / 12345678", 'Bank: "withheld" / "withheld"'],
    ["Bank: 01-02-26 / 12345678", 'Bank: "withheld" / "withheld"'],
    ["BACS 12 34 56 12345678", 'BACS "withheld"'],
    ["Bank transfer: 12-34-56 12345678", 'Bank transfer: "withheld"'],
    ["SC 123456 AN 12345678", 'SC "withheld" AN "withheld"'],
    ["AN 12345678 SC 123456", 'AN "withheld" SC "withheld"'],
    ["Sort-code:12.34.56", 'Sort-code:"withheld"'],
    ["Sort code 12/34/56 acc 12345678", 'Sort code "withheld" acc "withheld"'],
    ["Pay GB82 WEST 1234 5698 7654 32 today", 'Pay "withheld" today'],
    ["Pay GB82WEST12345698765432, then DE89370400440532013000", 'Pay "withheld", then "withheld"'],
    // The form of a date and of a sort code: the label or the account number beside it decides.
    ["Sort code 01-02-26", 'Sort code "withheld"'],
    ["Account 01-02-26", 'Account "withheld"'],
    ["Bank account from 01-02-26", 'Bank account from "withheld"'],
    ["Account 12345678, 01-02-26", 'Account "withheld", "withheld"'],
    ["Account 123456, 12-34-56", 'Account "withheld", "withheld"'],
    ["Account manager 01-02-26 12345678", 'Account manager "withheld"'],
    ["Account manager 12345678, 01-02-26", 'Account manager "withheld", "withheld"'],
    ["Account period 01-02-26, 12345678", 'Account period "withheld", "withheld"'],
    // The exclusions do not let these out.
    ["Account opened 12345678", 'Account opened "withheld"'],
    ["Premium account 12345678", 'Premium account "withheld"'],
    ["Account premium, account 12345678", 'Account premium, account "withheld"'],
    ["Account for the premium 12345678", 'Account for the premium "withheld"'],
    ["Account premium 12-34-56 12345678", 'Account premium "withheld"'],
    ["Bank account policy holder 12345678", 'Bank account policy holder "withheld"'],
    ["Bank account premium 12345678", 'Bank account premium "withheld"'],
    ["Bank account policy 12345678", 'Bank account policy "withheld"'],
    ["Bank account period 12345678", 'Bank account period "withheld"'],
    ["Account policy holder 12345678", 'Account policy holder "withheld"'],
    ["Account premium refund to 12345678", 'Account premium refund to "withheld"'],
    ["Account premium 12345678 12-34-56", 'Account premium "withheld"'],
    ["Account premium 123456 12345678", 'Account premium "withheld"'],
    ["Account premium 12345678, 123456", 'Account premium "withheld", "withheld"'],
    ["Account premium 1250000 sort code 12-34-56", 'Account premium "withheld" sort code "withheld"'],
  ])("holds back the value of %s", (line, safe) => expect(safeLines([line])).toEqual({ lines: [safe], held: 1 }));

  it("holds back a value on the line after its label", () => {
    expect(safeLines(["Sort code   Account number", "12-34-56   12345678", "87-65-43   87654321", "Roof: thatch 1987"])).toEqual({ lines: ["Sort code   Account number", '"withheld"   "withheld"', '"withheld"   "withheld"', "Roof: thatch 1987"], held: 2 });
    expect(safeLines(["Name on card, card number, CVV", "A Fake, 4111 1111 1111 1111, 123"]).lines[1]).toBe('A Fake, "withheld", "withheld"');
    expect(safeLines(["| Site | User name | Password |", "|---|---|---|", "| Shop | fakeuser | hunter-two |"]).lines[2]).toBe('| Shop | "withheld" | "withheld" |');
    expect(safeLines(["Site   User name   Password", "Shop   fakeuser   hunter-two"]).lines[1]).not.toMatch(/hunter|fakeuser/);
    expect(safeLines(["Contact phone | Account", "--- | ---", "020 7946 0000 | 12345678"]).lines[2]).not.toContain("12345678");
    expect(safeLines(["Contact phone, Account", "none, 12345678"]).lines[1]).toBe('none, "withheld"');
    expect(safeLines(["Account manager phone", "020 7946 0000"]).lines[1]).toBe("020 7946 0000");
    expect(safeLines(["Bank details:", "12-34-56", "12345678"]).lines).toEqual(["Bank details:", '"withheld"', '"withheld"']);
    expect(safeLines(["Sort code:", "12-34-56", "Password:", "hunter-two", "Roof: thatch"])).toEqual({ lines: ["Sort code:", '"withheld"', "Password:", '"withheld"', "Roof: thatch"], held: 2 });
  });

  it("holds back only the columns of a bank number when a row has the columns of its heads", () => {
    expect(safeLines(["Contact phone, Account, Premium", "02079460000, A1, 1250000", "02079460000, 12345678, 1250000"]).lines.slice(1)).toEqual(["02079460000, A1, 1250000", '02079460000, "withheld", 1250000']);
    expect(safeLines(["| Contact phone | Account | Premium |", "|---|---|---|", "| 020 7946 0000 | 12345678 | 1250000 |"]).lines[2]).toBe('| 020 7946 0000 | "withheld" | 1250000 |');
    // A number of 8 digits can be an account number in each column. A date is not one.
    expect(safeLines(["Contact phone, Account, Reference, Start", "02079460000, A1, 12345678, 20-01-2019"]).lines[1]).toBe('02079460000, A1, "withheld", 20-01-2019');
    // A row with other columns, or with a sort code in another column, can have the number in each place.
    expect(safeLines(["Contact phone, Account, Premium", "A Fake, 02079460000, 12345678, 1250000"]).lines[1]).toBe('A Fake, "withheld", "withheld", "withheld"');
    expect(safeLines(["Account, Branch, Notes", "A1, 12-34-56, 12345678"]).lines[1]).toBe('A1, "withheld", "withheld"');
    expect(safeLines(["Account, Notes", "12345678, acc 87654321"]).lines[1]).toBe('"withheld", acc "withheld"');
    expect(safeLines(["Account, Sort", "12345678, 01-02-26"]).lines[1]).toBe('"withheld", "withheld"');
    expect(safeLines(["Sort code", "12.34.56"]).lines[1]).toBe('"withheld"');
    expect(safeLines(["Card number, Expiry, Code", "4111 1111 1111 1111, 12/29, 123"]).lines[1]).toBe('"withheld", 12/29, "withheld"');
  });

  it.each(["Password policy: Yes", "Do you keep a token? No", "Roof built 1987, 12-34 High Street", "The accounts show 2,000,000", "Bearer of the certificate", "Password policy: changed every 90 days", "Private key holders: the manager and the owner", "Tokens: 500 vouchers", "Number of accounts: 1200000", "Account no longer 20 years old", "Do you have a bank account? Yes, since 2001", "Turnover on account 2023: 1,250,000", "The password is changed each month", "Paid on account 125000 of the premium", "The account ends 2019-01-20", "Account number valid from 20-01-2019", "Account manager phone: 020 7946 0000", "The access code changes on 2026-01-20", "Alarm code 2026-01-20 change", "Account 2: 2019-01-20", "Account 2: 125000", "Paid on account 2: 12345678", "Paid on account 12345678, 125000 premium", "Paid on account 125000, 20-01-26", "AC: 12345678 units", "Client on account 1250000, 01-02-26", "Account 1: 12500000", "Account manager 01-02-26 125000", "Account premium: 1250000", "Account premium 1250000, 01-02-26", "Account period 01-02-26 - 31-01-27", "Account from 01-02-26, 31-01-27", "Account opened 01-02-26", "Account policy number 12345678", "Bank holiday 01-02-26", "Ref GB83 WEST 1234 5698 7654 32", "Plan AB12 with some more words in it"])("keeps %s", (line) =>
    expect(safeLines([line])).toEqual({ lines: [line], held: 0 }));
});
