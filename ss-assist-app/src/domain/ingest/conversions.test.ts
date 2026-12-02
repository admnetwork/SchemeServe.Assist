import { describe, expect, it } from "vitest";
import { hasMoneyAmount, provenConversion, provenSplit, splitPart, subLimitOf } from "./conversions";

// Synthetic values only. No value comes from inputs/.

describe("provenSplit", () => {
  it("proves a name split into title, first name, and surname", () => {
    expect(provenSplit("Client.ContactName", "Mr Alan Example", { Title: "Mr", Firstname: "Alan", Surname: "Example" })).toEqual({
      parts: { Title: "Mr", Firstname: "Alan", Surname: "Example" },
      conversion: "Code split the value into Title, Firstname, and Surname.",
    });
  });

  it("proves an address split into its parts, with the commas of the fact left out", () => {
    const parts = { AddressLine1: "1 Sample Road", TownCity: "Testville", County: "Exampleshire", Postcode: "AB1 2CD" };
    expect(provenSplit("Address", "1 Sample Road, Testville,  Exampleshire, AB1 2CD", parts)).toEqual({
      parts,
      conversion: "Code split the value into AddressLine1, TownCity, County, and Postcode.",
    });
  });

  it("gives no proof when a part changes a word of the fact", () => {
    expect(provenSplit("Client.ContactName", "Mr Alan Example", { Title: "Mr", Firstname: "Allan", Surname: "Example" })).toBeNull();
  });

  it("gives no proof when a part adds a word", () => {
    expect(provenSplit("Address", "1 Sample Road, AB1 2CD", { AddressLine1: "1 Sample Road", TownCity: "Testville", Postcode: "AB1 2CD" })).toBeNull();
  });

  it("gives no proof for a part that the type does not have", () => {
    expect(provenSplit("Client.ContactName", "Mr Alan Example", { Title: "Mr", Middle: "Alan", Surname: "Example" })).toBeNull();
  });

  it("gives no proof for a name given as one value", () => {
    expect(provenSplit("Client.ContactName", "Mr Alan Example", "Mr Alan Example")).toBeNull();
  });

  it("copies an email into the email and its confirmation", () => {
    expect(provenSplit("Client.Email", "alan@example.test", "alan@example.test")).toEqual({
      parts: { Email: "alan@example.test", ConfirmEmail: "alan@example.test" },
      conversion: "Code copied the value into Email and ConfirmEmail.",
    });
  });

  it("gives no proof for an email that differs from the fact", () => {
    expect(provenSplit("Client.Email", "alan@example.test", "alan@example.org")).toBeNull();
    expect(provenSplit("Client.Email", "alan@example.test", { Email: "alan@example.test", ConfirmEmail: "other@example.test" })).toBeNull();
  });

  it("gives no proof for a type that is not composite", () => {
    expect(provenSplit("Text", "Mr Alan Example", { Title: "Mr" })).toBeNull();
  });
});

// Task 9g: the map-submission prompt asks for the part in guillemets, Part «3» of the fact, because a raw double quote
// ends a JSON string. Code still reads a part in double quotes from an earlier reply.
describe("splitPart", () => {
  it.each([
    ["Part «3» of the fact, for buildings.", "3"],
    ["Part «9+» of the fact.", "9+"],
    ["Part « 30%  » of the fact.", "30%"],
    ['Part "3" of the fact.', "3"],
    ["Part \u201c9+\u201d of the fact.", "9+"],
  ])("reads the part of %j", (conversion, part) => {
    expect(splitPart(conversion, "3 & 9+ & 30%")).toBe(part);
  });

  it("reads the first named part", () => {
    expect(splitPart('Part «3» of the fact, not "9+".', "3 & 9+")).toBe("3");
  });

  it.each([["Part "], ["Part «» of the fact."], ["Part «13» of the fact."]])("gives no part for %j", (conversion) => {
    expect(splitPart(conversion, "3 & 9+")).toBeNull();
  });
});

// Task 9k reviews: the whole of an "of which" part is only the amount nearest before the marker, and the part is only
// the first amount after it. Code proves the subtraction only with a part value that takes the part. Synthetic amounts
// only.
describe("subLimitOf", () => {
  const value = (text: string, result: string, part: string) => subLimitOf(text, result, [part])?.value ?? null;

  it("takes the amount nearest before the marker less the first amount after it", () => {
    expect(value("Contents £40,000 of which electronic equipment £12,000", "28000", "12000")).toBe("28000");
    expect(subLimitOf("Contents £40,000 of which electronic equipment £12,000", "28000", ["12000"])?.conversion).toBe(
      "Code took the part £12,000 from the amount £40,000: 28000.",
    );
  });

  it("needs a part value that takes the part", () => {
    expect(subLimitOf("£40,000 of which £12,000", "28000", ["10000"])).toBeNull();
    expect(subLimitOf("£40,000 of which £12,000", "28000", [])).toBeNull();
  });

  it("refuses a whole that is not the amount nearest before the marker", () => {
    expect(value("Buildings £500,000; Contents £100,000 of which stock £20,000", "480000", "20000")).toBeNull();
    expect(value("Buildings £500,000; Contents £100,000 of which stock £20,000", "80000", "20000")).toBe("80000");
  });

  it("refuses a part that is not the first amount after its marker", () => {
    const text = "Stock £100,000 of which £20,000 in transit; Contents £50,000 of which £10,000 electronic";
    expect(value(text, "90000", "10000")).toBeNull();
    expect(value(text, "80000", "20000")).toBe("80000");
    expect(value(text, "40000", "10000")).toBe("40000");
    expect(value("Contents £40,000 of which electronic £12,000, excess £250", "39750", "250")).toBeNull();
  });

  it("refuses a separator between the whole and the marker, or between the marker and the part", () => {
    expect(value("Contents £40,000. Of which electronic £12,000", "28000", "12000")).toBeNull();
    expect(value("Contents £40,000 of which, see note; electronic £12,000", "28000", "12000")).toBeNull();
    expect(value("Contents £40,000\nof which electronic £12,000", "28000", "12000")).toBeNull();
    expect(value("Contents £40,000,, of which electronic £12,000", "28000", "12000")).toBeNull();
  });

  // Second review O5: a single comma right before the marker is allowed.
  it("accepts a single comma right before the marker", () => {
    expect(value("Contents £40,000, of which electronic £12,000", "28000", "12000")).toBe("28000");
  });

  it("refuses a part larger than the whole, and a year as the whole or the part", () => {
    expect(value("Since 2025 contents £1,000 of which £2,000 stock", "25", "2000")).toBeNull();
    expect(value("Built 2025 of which 2000 rebuilt", "25", "2000")).toBeNull();
  });

  it("refuses an amount with a unit, a percent, a letter, or a minus sign", () => {
    expect(value("£40k of which £12k", "28", "12")).toBeNull();
    expect(value("£100,000 of which 20% stock", "99980", "20")).toBeNull();
    expect(value("£100,000 of which 20 per cent stock", "99980", "20")).toBeNull();
    expect(value("£2m of which £1m stock", "1", "1")).toBeNull();
    expect(value("£2bn of which £1bn stock", "1", "1")).toBeNull();
    expect(value("£40,000 of which -£2,000 stock", "42000", "2000")).toBeNull();
    expect(value("£40,000 of which 12000abc stock", "28000", "12000")).toBeNull();
  });

  // Second review R2: spelled-out units.
  it("refuses an amount with a spelled-out unit", () => {
    expect(value("£40 thousand of which £12 thousand stock", "28", "12")).toBeNull();
    expect(value("£4 million of which £1 million stock", "3", "1")).toBeNull();
    expect(value("£4 billion of which £1 billion stock", "3", "1")).toBeNull();
    expect(value("£4 mn of which £1 mn stock", "3", "1")).toBeNull();
  });

  // Second review O1 and O2: the part has the currency form of the whole, and only words stand between the marker and
  // the part.
  it("refuses a part with another currency form, or with digits or a separator before it", () => {
    expect(value("Contents £40,000 of which 3 items over £5,000", "37000", "3")).toBeNull();
    expect(value("Contents £40,000 of which 3 items over £5,000", "35000", "5000")).toBeNull();
    expect(value("Contents USD 40,000 of which £12,000", "28000", "12000")).toBeNull();
    expect(value("Contents 40,000 of which electronic £12,000", "28000", "12000")).toBeNull();
    expect(value("Contents GBP 40,000 of which USD 12,000", "28000", "12000")).toBeNull();
    expect(value("Contents GBP 40,000 of which electronic GBP 12,000", "28000", "12000")).toBe("28000");
    expect(value("Contents 40,000 of which electronic 12,000", "28000", "12000")).toBe("28000");
    expect(value("Contents £40,000 of which hi-fi and electronic £12,000", "28000", "12000")).toBe("28000");
  });

  // Third review O4: a part with no currency takes the currency of the whole.
  it("accepts a part with no currency after a whole with a currency", () => {
    expect(value("Contents £40,000 of which electronic 12,000", "28000", "12000")).toBe("28000");
    expect(value("Contents GBP 40,000 of which 12,000 electronic", "28000", "12000")).toBe("28000");
  });

  // Third review R1: at most 3 words between the marker and the part, and no word that negates the part or names an
  // excess.
  it("refuses more than 3 words, or a word of negation or excess, between the marker and the part", () => {
    expect(value("Contents £40,000 of which none is stock excess £250", "39750", "250")).toBeNull();
    expect(value("Contents £40,000 of which the hi-fi and electronic £12,000", "28000", "12000")).toBeNull();
    for (const word of ["none", "nil", "no", "zero", "excess", "deductible", "deductable", "None", "EXCESS"]) {
      expect(value(`Contents £40,000 of which ${word} £12,000`, "28000", "12000")).toBeNull();
    }
    expect(value("Contents £40,000 of which £12,000 is stock", "28000", "12000")).toBe("28000");
  });

  // Third review R3: only white space and at most one comma between the whole and the marker.
  it("refuses words between the whole and the marker", () => {
    expect(value("Contents £40,000 and buildings of which £12,000 is outbuildings", "28000", "12000")).toBeNull();
    expect(value("Contents £40,000 in total of which £12,000 is stock", "28000", "12000")).toBeNull();
    expect(value("Contents £40,000 , of which £12,000 is stock", "28000", "12000")).toBe("28000");
  });

  // Fourth review R1: code subtracts one part only. A second amount in the clause of the part refuses the proof.
  it("refuses a second amount after the part, up to a separator other than a comma", () => {
    expect(value("Contents £40,000 of which stock £12,000 and electronic equipment £5,000", "28000", "12000")).toBeNull();
    expect(value("Contents £40,000 of which stock £12,000, electronic £5,000", "28000", "12000")).toBeNull();
    expect(value("Contents £40,000 of which stock £12,000 for 2 items", "28000", "12000")).toBeNull();
    expect(value("Contents £40,000 of which stock £12,000; buildings £300,000", "28000", "12000")).toBe("28000");
    expect(value("Contents £40,000 of which stock £12,000. Buildings £300,000", "28000", "12000")).toBe("28000");
  });

  // Fourth review O1: a limit is no part of the whole.
  it("refuses a limit word before the part, or a limit phrase after it", () => {
    for (const words of ["limit", "maximum", "max", "any", "Limit"]) {
      expect(value(`Contents £40,000 of which ${words} £12,000`, "28000", "12000")).toBeNull();
    }
    for (const after of ["any one item", "any  one article", "per item", "per article", "Per Item"]) {
      expect(value(`Contents £40,000 of which stock £12,000 ${after}`, "28000", "12000")).toBeNull();
    }
  });

  it("matches the marker across any white space", () => {
    expect(value("Contents £40,000 of\nwhich electronic £12,000", "28000", "12000")).toBe("28000");
    expect(value("Contents £40,000 of  which electronic £12,000", "28000", "12000")).toBe("28000");
  });
});

// Review O9 of Task 9n: a money amount is a number with a currency sign or code next to it, or a number in a text whose
// label names a sum insured, a limit, an indemnity, or a premium.
describe("hasMoneyAmount", () => {
  it("finds a money amount", () => {
    for (const text of ["Contents: £40,000", "Contents cover: GBP 40,000", "Sum insured | 250000", "Limit of indemnity 5,000,000", "Premium 1200", "40,000 EUR"]) {
      expect(hasMoneyAmount(text), text).toBe(true);
    }
  });

  it("finds no money amount in a count, a distance, a number of storeys, or a year", () => {
    for (const text of ["Activity | Disco, 1 per week", "Nearest tree | 20 metres from the building", "Storeys | 2", "Year built | 2019", "Roof | 100% pitched", "Limit | none"]) {
      expect(hasMoneyAmount(text), text).toBe(false);
    }
  });
});

// Task 9l (Nic, 2026-12-02): the closed set of conversions that code can prove. A value that differs from its fact
// passes only with a proof. Code gives the conversion text of the proof. Synthetic values only.
describe("provenConversion", () => {
  describe("number", () => {
    it.each([
      ["40000", "£40,000"],
      ["40000", "GBP 40,000.00"],
      ["40000", "40,000 GBP"],
      ["40000", "£ 40 000"],
      ["40000", "£40k"],
      ["1500000", "£1.5m"],
      ["2500.5", "$2,500.50"],
      ["1250000", "£ 1 250 000"],
      ["12", "Staff: 12 employees"],
      ["1990", "Built in 1990"],
    ])("proves %s from %s", (value, text) => {
      expect(provenConversion("number", [text], value)).toEqual(expect.any(String));
    });

    it("names the amount as the text writes it", () => {
      expect(provenConversion("number", ["Contents: £40,000"], "40000")).toBe("Code read the amount £40,000 as 40000.");
    });

    it("proves the value from a quote piece when the fact value does not give it", () => {
      expect(provenConversion("number", ["forty thousand", "Contents (£)", "40,000"], "40000")).toEqual(expect.any(String));
    });

    it.each([
      ["27000", "£40,000"],
      ["40,000", "£40,000"],
      ["-500", "-£500"],
      ["500", "-£500"],
      ["50", "50%"],
      ["40", "£40bn"],
      ["12", "12/05/2026"],
      ["1", "1,5"],
      ["", "£40,000"],
      // Review of Task 9l: a number that is a part of a number with space groups.
      ["250", "£ 1 250 000"],
      ["1", "Turnover £ 1 250 000 last year"],
      ["250", "Turnover £ 1 250 000 last year"],
    ])("refuses %s for %s", (value, text) => {
      expect(provenConversion("number", [text], value)).toBeNull();
    });
  });

  it("removes one trailing % only for a percent", () => {
    expect(provenConversion("percent", ["Rate: 15%"], "15")).toBe("Code read the amount 15% as 15.");
    expect(provenConversion("percent", ["15 %"], "15")).toEqual(expect.any(String));
    expect(provenConversion("number", ["Rate: 15%"], "15")).toBeNull();
  });

  describe("date", () => {
    it.each([
      "1/12/2026",
      "01/12/2026",
      "1-12-2026",
      "1.12.2026",
      "1 December 2026",
      "1 Dec 2026",
      "01 dec 2026",
      "2026-12-01",
      "Cover from 1/12/2026.",
    ])("proves 2026-12-01 from %s", (text) => {
      expect(provenConversion("date", [text], "2026-12-01")).toEqual(expect.any(String));
    });

    it("names the date as the text writes it", () => {
      expect(provenConversion("date", ["Start: 1 Dec 2026"], "2026-12-01")).toBe("Code read the date 1 Dec 2026 as 2026-12-01.");
    });

    // Task 9ak: an ordinal suffix on the day of d Month yyyy, in any case.
    it.each([
      ["2024-09-23", "23rd Sep 2024"],
      ["2024-10-18", "Loss on 18th Oct 2024"],
      ["2026-12-01", "1st December 2026"],
      ["2026-12-02", "2ND dec 2026"],
      ["2026-12-21", "21St Dec. 2026"],
    ])("proves %s from the ordinal date %s", (value, text) => {
      expect(provenConversion("date", [text], value)).toEqual(expect.any(String));
    });

    // Review point: the ordinal suffix must agree with its day. 11, 12, and 13 take th.
    it.each([
      ["2026-12-11", "11th Dec 2026"],
      ["2026-12-12", "12th Dec 2026"],
      ["2026-12-13", "13th Dec 2026"],
      ["2026-12-21", "21st Dec 2026"],
      ["2026-12-22", "22nd Dec 2026"],
      ["2026-12-23", "23rd Dec 2026"],
    ])("proves %s from %s, whose suffix agrees with its day", (value, text) => {
      expect(provenConversion("date", [text], value)).toEqual(expect.any(String));
    });

    it.each([
      ["2026-12-02", "2th Dec 2026"],
      ["2026-12-01", "1nd Dec 2026"],
      ["2026-12-11", "11st Dec 2026"],
      ["2026-12-12", "12nd Dec 2026"],
      ["2026-12-01", "2th Dec 2026 to 1 Dec 2026"],
    ])("refuses %s for %s, whose suffix does not agree with its day", (value, text) => {
      expect(provenConversion("date", [text], value)).toBeNull();
    });

    it("names an ordinal date as the text writes it", () => {
      expect(provenConversion("date", ["Claim: 23rd Sep 2024"], "2024-09-23")).toBe("Code read the date 23rd Sep 2024 as 2024-09-23.");
    });

    // Task 9ak: a value that equals one of several dates of a text, when code reads each date of the text with certainty.
    it.each([
      ["2026-12-07", "07/12/2026 to 06/12/2027", "07/12/2026"],
      ["2027-12-06", "07/12/2026 to 06/12/2027", "06/12/2027"],
      ["2024-10-18", "Claims: 23rd Sep 2024, 18th Oct 2024", "18th Oct 2024"],
      ["2026-12-01", "From 2026-12-01 until 1 Jan 2027", "2026-12-01"],
    ])("proves %s as one of the dates of %s and names that date", (value, text, read) => {
      expect(provenConversion("date", [text], value)).toBe(`Code read the date ${read} as ${value}.`);
    });

    it.each([
      ["2026-12-01", "32nd Dec 2026"],
      ["2027-01-01", "32nd Dec 2026 to 1st Jan 2027"],
      ["2026-12-01", "1/12/2026 to 1/12/27"],
      ["2026-12-01", "1/12/2026 to December 1, 2027"],
      ["2026-12-01", "1/12/2026 to 2027/12/01"],
      ["2026-12-03", "1/12/2026 to 2/12/2026"],
    ])("refuses %s for the text with several dates %s", (value, text) => {
      expect(provenConversion("date", [text], value)).toBeNull();
    });

    it.each([
      ["2026-12-01", "1/12/26"],
      ["2026-12-01", "December 1, 2026"],
      ["2026-12-01", "2026/12/01"],
      ["2026-12-01", "1/12/2026 or 1/12/26"],
      ["2026-12-02", "1/12/2026"],
      ["2026-01-12", "1/12/2026"],
      ["01/12/2026", "1/12/2026"],
      ["2026-02-30", "30/2/2026"],
    ])("refuses %s for %s", (value, text) => {
      expect(provenConversion("date", [text], value)).toBeNull();
    });
  });

  describe("text", () => {
    it("proves a value that is the text after a fold of case, white space, and punctuation at each end", () => {
      expect(provenConversion("text", ["  ACME   TRADING LTD. "], "Acme Trading Ltd")).toBe("Code folded the case, the white space, and the punctuation at each end.");
    });

    it("proves a value that is a run of whole tokens of the text", () => {
      expect(provenConversion("text", ["Acme Trading Ltd, 1 Sample Road"], "1 Sample Road")).toBe("Code found the value as whole words of the fact.");
    });

    it.each([
      ["Acme Holdings Ltd", "Acme Trading Ltd"],
      ["Acme Ltd", "Acme Trading Ltd"],
      ["Acm", "Acme Trading Ltd"],
      ["", "Acme Trading Ltd"],
    ])("refuses %s for %s", (value, text) => {
      expect(provenConversion("text", [text], value)).toBeNull();
    });
  });
});
