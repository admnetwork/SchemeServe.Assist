import { describe, expect, it } from "vitest";
import { provenSplit, splitPart } from "./conversions";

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
