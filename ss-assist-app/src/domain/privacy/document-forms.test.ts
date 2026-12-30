import { describe, expect, it } from "vitest";
import { findDocumentForms } from "./document-forms";
import { fold } from "./fold";
import { findForms } from "./forms";
import { cpuTimer } from "../../../test/cpu-time";

// The forms with a fixed shape in a document (slice 13 Task 42). Each value is made up. The phone numbers are from the ranges
// that Ofcom keeps for drama, and the postcodes do not exist.

const found = (text: string) => findDocumentForms(text).map(({ kind, start, end }) => [kind, text.slice(start, end)]);

describe("findDocumentForms", () => {
  it("finds each company number and each short phone of a row", () => {
    expect(found("Company number 01234567, SC123456 and 07654321")).toEqual([["Company number", "01234567"], ["Company number", "SC123456"], ["Company number", "07654321"]]);
    expect(found("Tel 01632 960789 / 960790/791")).toEqual([["Phone", "01632 960789"], ["Phone", "960790"], ["Phone", "791"]]);
    expect(found(`Company number 01234567${" ,".repeat(5000)} x`)).toEqual([["Company number", "01234567"]]);
    expect(found("Tel 01632 960789 / 2026")).toEqual([["Phone", "01632 960789"]]);
  });

  it.each([
    ["Sort code: 12-34-56", "Sort code", "12-34-56"],
    ["sort code 01-02-03", "Sort code", "01-02-03"],
    ["| Sort code | 123456 |", "Sort code", "123456"],
    ["sort code 12.34.56", "Sort code", "12.34.56"],
    ["Sort code: 12/34/56", "Sort code", "12/34/56"],
    ["acc: 12-345-678", "Account number", "12-345-678"],
    ["Acc. Number: 123 45678", "Account number", "123 45678"],
    ["IBAN GB85-TEST-1234-5612-3456-78", "IBAN", "GB85-TEST-1234-5612-3456-78"],
    ["NI no QQ.12.34.56.C", "National Insurance number", "QQ.12.34.56.C"],
    ["VAT 999-9999-73", "VAT number", "999-9999-73"],
    ["V.A.T. 999999973", "VAT number", "999999973"],
    ["Company registration number 9999 9991", "Company number", "9999 9991"],
    ["his van is zz99 zzz", "Vehicle registration", "zz99 zzz"],
    ["zz99 zzz (vehicle 1)", "Vehicle registration", "zz99 zzz"],
    ["The van is ZZ99-ZZZ", "Vehicle registration", "ZZ99-ZZZ"],
    ["dob 010280", "Date of birth", "010280"],
    ["pay 40-50-60 please", "Sort code", "40-50-60"],
    ["Account number: 12345678", "Account number", "12345678"],
    ["a/c no. 1234 5678", "Account number", "1234 5678"],
    ["| Account no | 12345678 |", "Account number", "12345678"],
    ["IBAN GB85 TEST 1234 5612 3456 78 is ours", "IBAN", "GB85 TEST 1234 5612 3456 78"],
    ["SWIFT/BIC: TESTGB2L", "BIC", "TESTGB2L"],
    ["card 4111 1111 1111 1111", "Card number", "4111 1111 1111 1111"],
    ["Company number 99999991", "Company number", "99999991"],
    ["Registered in England and Wales No: 09999991", "Company number", "09999991"],
    ["ltd co, co no 09999991", "Company number", "09999991"],
    ["Companies House ref SC999991", "Company number", "SC999991"],
    ["Company registration number\n99999991", "Company number", "99999991"],
    ["VAT reg no. GB 999 9999 73", "VAT number", "GB 999 9999 73"],
    ["VAT: 999999973", "VAT number", "999999973"],
    ["our number is GB999999973", "VAT number", "GB999999973"],
    ["FCA firm reference number 999991", "FCA number", "999991"],
    ["Registered charity number 9999991", "Charity number", "9999991"],
    ["The van is ZZ99 ZZZ.", "Vehicle registration", "ZZ99 ZZZ"],
    ["reg zz99zzz", "Vehicle registration", "zz99zzz"],
    ["Vehicle: Z99 ZZZ", "Vehicle registration", "Z99 ZZZ"],
    ["licence TESTL801015J99ZZ", "Driving licence number", "TESTL801015J99ZZ"],
    ["Passport no 999999991", "Passport number", "999999991"],
    ["UTR 99999 99991", "Tax reference", "99999 99991"],
    ["see www.testley-foods.example/about.", "Website", "www.testley-foods.example/about"],
    ["at testleyfoods.co.uk now", "Website", "testleyfoods.co.uk"],
    ["DOB: 01/02/1980", "Date of birth", "01/02/1980"],
    ["born on 1 February 1980", "Date of birth", "1 February 1980"],
    ["| Date of birth | 1980-02-01 |", "Date of birth", "1980-02-01"],
    ["dob 01021980", "Date of birth", "01021980"],
    ["The loss was on 3rd March 2024.", "Date", "3rd March 2024"],
    ["Email a@testley.example.com", "Email", "a@testley.example.com"],
    ["Call 07700 900123", "Phone", "07700 900123"],
    ["at ZE1 9ZZ", "Postcode", "ZE1 9ZZ"],
    ["NI QQ123456C", "National Insurance number", "QQ123456C"],
  ])("finds the form in %j", (text, kind, value) => {
    expect(found(text)).toEqual([[kind, value]]);
  });

  it("finds the account number after a sort code with no other words", () => {
    expect(found("Bank: 40-50-60 12345678")).toEqual([["Sort code", "40-50-60"], ["Account number", "12345678"]]);
  });

  it.each([
    "Turnover 1,250,000 and wages 240000",
    "The company has 12 employees and 3 vehicles",
    "Company turnover: 1200000",
    "Smith & Co 240000",
    "Build 20261224 of version 1.2.3",
    "There were 10 vans and at 10 the shop opens",
    "we sent in10 day and up20 men",
    "the van in10 day",
    "company 2026 2027",
    "registered 1998 2026",
    "dob 320280 and part 010280",
    "Order 4111 1111 1111 1112",
    "IBAN GB73 TEST 1234 5612 3456 78",
    "BIC code is with Barclays",
    "The rate is 12.5% e.g. for flood, i.e. water",
    "32/13/2024",
  ])("finds nothing in %j", (text) => {
    expect(found(text)).toEqual([]);
  });

  it("gives the same date the same id in another writing, also with a short year", () => {
    const ids = findDocumentForms("DOB 01/02/1980. Born 1 February 1980. dob 01.02.80. DOB 010280").map(({ id }) => id);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(1);
  });

  it("gives places that do not overlap", () => {
    const text = "VAT GB999999973, www.testley.co.uk, info@testley.co.uk, dob 01/02/80, 07700 900123, sort 01-02-80 account 12345678";
    const places = findDocumentForms(text);
    for (const [index, { start }] of places.slice(1).entries()) expect(start).toBeGreaterThanOrEqual(places[index]!.end);
    expect(places).toHaveLength(7);
  });

  // "Hide personal data" of the chat uses findForms. The forms of a document must not reach it, because they match dates and
  // numbers of a scheme.
  it("does not add a form to the forms of the chat", () => {
    const text = "Sort code 12-34-56, account 12345678, company number 99999991, 3 March 2024, www.testley.example, ZZ99 ZZZ";
    expect(findForms(fold(text))).toEqual([]);
  });

  it("reads a long text in a short time", () => {
    const text = "1234 5678 GB12 reg no company number 01/02 a.b.c.d www ".repeat(3600);
    const started = cpuTimer();
    findDocumentForms(text);
    expect(started()).toBeLessThan(3000);
  }, 20_000);
});
