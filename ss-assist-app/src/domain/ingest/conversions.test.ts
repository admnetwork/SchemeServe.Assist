import { describe, expect, it } from "vitest";
import { provenSplit } from "./conversions";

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
