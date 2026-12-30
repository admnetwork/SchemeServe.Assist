import { describe, expect, it } from "vitest";
import questionSetRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import rulesRaw from "../../../test/fixtures/rules/scheme-rules.json?raw";
import initialiseRaw from "../../../test/fixtures/quote/initialise.json?raw";
import { RESERVED_NAMES } from "../question-set/reserved-names";
import { fold } from "./fold";
import { findForms } from "./forms";

// The common forms: an email, a UK phone number, an international phone number, and a UK postcode. The numbers are from
// the ranges that Ofcom keeps for drama, and the postcodes do not exist.

const found = (text: string) => findForms(fold(text)).map(({ kind, start, end }) => [kind, text.slice(start, end)]);

describe("findForms", () => {
  it.each([
    ["Write to a.b+c@example.co.uk.", "Email", "a.b+c@example.co.uk"],
    ["<PRIYA@EXAMPLE.COM>", "Email", "PRIYA@EXAMPLE.COM"],
    ["Call 020 7946 0958 today", "Phone", "020 7946 0958"],
    ["(020) 7946 0958", "Phone", "(020) 7946 0958"],
    ["+44 (0)20 7946-0958", "Phone", "+44 (0)20 7946-0958"],
    ["+44 (20) 7946 0958", "Phone", "+44 (20) 7946 0958"],
    ["Tel:02079460958", "Phone", "02079460958"],
    ["0044 20 7946 0958,", "Phone", "0044 20 7946 0958"],
    ["07700 900123 2 people", "Phone", "07700 900123"],
    ["020.7946.0958", "Phone", "020.7946.0958"],
    ["+33 1 99 00 12 34", "Phone", "+33 1 99 00 12 34"],
    ["ref 07700900123", "Phone", "07700900123"],
    ["01632 - 960123", "Phone", "01632 - 960123"],
    ["020 7946 - 0958", "Phone", "020 7946 - 0958"],
    ["phone no 0169772555", "Phone", "0169772555"],
    ["+44 20 7946 - 0958", "Phone", "+44 20 7946 - 0958"],
    ["at ZE1 9ZZ now", "Postcode", "ZE1 9ZZ"],
    ["at ze19zz now", "Postcode", "ze19zz"],
    ["W1A 0ZZ", "Postcode", "W1A 0ZZ"],
    ["NI QQ123456C.", "National Insurance number", "QQ123456C"],
    ["qq 12 34 56 c", "National Insurance number", "qq 12 34 56 c"],
    ["QQ-12-34-56-C", "National Insurance number", "QQ-12-34-56-C"],
  ])("finds the form in %j", (text, kind, value) => {
    expect(found(text)).toEqual([[kind, value]]);
  });

  it.each([
    "Ref ABQQ123456C, QQ123456CD, QQ123456Z, and QQ_123456C",
    "The rate is 0.0123456789 and the load is +12.5%",
    "Sum insured 1,000,000 and 0800",
    "Scheme 0012345678 of site 620001",
    "SCH-0123456789",
    "Version 1.2.80, build 20261224",
    "01/02/1980 09:00 and 01.02.1980 10:30",
    "3f2a9c10-0207-4946-8958-0123456789ab",
    "step b1 2nd choice, item a1 1st",
    "#e12aed and P1Q2AB",
    "InceptionDate+30Days",
    "010 020 030 040",
    "person @ home, @type",
    "S5 page 3 of 10",
    "SIC 01110 - 01190",
    "id 0123456789",
    "Ref: 0123456789, code 0123456789, policy no. 0123456789",
  ])("finds nothing in the scheme text %j", (text) => {
    expect(found(text)).toEqual([]);
  });

  it("finds nothing in the scheme fixtures and in the reserved names", () => {
    for (const text of [questionSetRaw, rulesRaw, initialiseRaw, RESERVED_NAMES.join("\n")]) expect(found(text)).toEqual([]);
  });
});
