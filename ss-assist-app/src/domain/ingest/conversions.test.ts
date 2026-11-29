import { describe, expect, it } from "vitest";
import { provenSplit, splitPart, subLimitOf } from "./conversions";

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

// Task 9k review (R1, R2, O2): the whole of an "of which" part is only the amount nearest before the marker, and the
// part is only the first amount after it, with no separator between them. Synthetic amounts only.
describe("subLimitOf", () => {
  const value = (text: string, result: string) => subLimitOf([text], result)?.value ?? null;

  it("takes the amount nearest before the marker less the first amount after it", () => {
    expect(value("Contents £40,000 of which electronic equipment £12,000", "28000")).toBe("28000");
    expect(subLimitOf(["Contents £40,000 of which electronic equipment £12,000"], "28000")?.conversion).toBe(
      "Code took the part £12,000 from the amount £40,000: 28000.",
    );
  });

  it("refuses a whole that is not the amount nearest before the marker", () => {
    expect(value("Buildings £500,000; Contents £100,000 of which stock £20,000", "480000")).toBeNull();
    expect(value("Buildings £500,000; Contents £100,000 of which stock £20,000", "80000")).toBe("80000");
  });

  it("refuses a part that is not the first amount after its marker", () => {
    const text = "Stock £100,000 of which £20,000 in transit; Contents £50,000 of which £10,000 electronic";
    expect(value(text, "90000")).toBeNull();
    expect(value(text, "80000")).toBe("80000");
    expect(value(text, "40000")).toBe("40000");
    expect(value("Contents £40,000 of which electronic £12,000, excess £250", "39750")).toBeNull();
  });

  it("refuses a separator between the whole and the marker, or between the marker and the part", () => {
    expect(value("Contents £40,000. Of which electronic £12,000", "28000")).toBeNull();
    expect(value("Contents £40,000 of which, see note; electronic £12,000", "28000")).toBeNull();
    expect(value("Contents £40,000\nof which electronic £12,000", "28000")).toBeNull();
  });

  it("refuses a part larger than the whole, and a year as the whole or the part", () => {
    expect(value("Since 2025 contents £1,000 of which £2,000 stock", "25")).toBeNull();
    expect(value("Built 2025 of which 2000 rebuilt", "25")).toBeNull();
  });

  it("refuses an amount with a unit, a percent, a letter, or a minus sign", () => {
    expect(value("£40k of which £12k", "28")).toBeNull();
    expect(value("£100,000 of which 20% stock", "99980")).toBeNull();
    expect(value("£100,000 of which 20 per cent stock", "99980")).toBeNull();
    expect(value("£2m of which £1m stock", "1")).toBeNull();
    expect(value("£2bn of which £1bn stock", "1")).toBeNull();
    expect(value("£40,000 of which -£2,000 stock", "42000")).toBeNull();
    expect(value("£40,000 of which 12000abc stock", "28000")).toBeNull();
  });

  it("matches the marker across any white space", () => {
    expect(value("Contents £40,000 of\nwhich electronic £12,000", "28000")).toBe("28000");
    expect(value("Contents £40,000 of  which electronic £12,000", "28000")).toBe("28000");
  });

  it("checks that a part value takes the part when the caller gives part values", () => {
    expect(subLimitOf(["£40,000 of which £12,000"], "28000", ["12000"])?.value).toBe("28000");
    expect(subLimitOf(["£40,000 of which £12,000"], "28000", ["10000"])).toBeNull();
  });
});
