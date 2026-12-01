import { describe, expect, it } from "vitest";
import { page, q, setOf } from "../../../test/property-owners-set";
import type { Question } from "../question-set/types";
import { PROPOSED_CLIENT_TEXT, proposedClient, questionName } from "./proposed-client";
import type { QuoteAnswer } from "./quote-answers";

// Slice 5 Task 20: the client that Core makes from the Client.* answers of a new quote with no ClientId.
// GenerateClientFromAnswers: QA/BLL/CaseRecordCreationService.cs:1130-1236. Synthetic names only.

function setWith(...questions: Question[]) {
  return setOf([page("Page1", questions)]);
}

function answers(values: Record<string, string>): QuoteAnswer[] {
  return Object.entries(values).map(([questionName, value]) => ({ questionName, value }));
}

describe("questionName", () => {
  it("joins the parent and the child with an underscore, as GetQuestionName does (:2118-2143)", () => {
    expect(questionName("Address", "AddressLine1")).toBe("Address_AddressLine1");
  });

  it("keeps a child that already starts with the parent and _ or $", () => {
    expect(questionName("Address", "address_Postcode")).toBe("address_Postcode");
    expect(questionName("Address", "Address$Postcode")).toBe("Address$Postcode");
  });
});

describe("proposedClient", () => {
  it("reads the five address lines of a Client.Address question", () => {
    const set = setWith(q("Addr", "Client.Address"), q("Firm", "Client.CompanyName"));
    const result = proposedClient(
      set,
      answers({
        Addr_AddressLine1: "1 Synthetic Street",
        Addr_AddressLine2: "Test Quarter",
        Addr_TownCity: "Sampletown",
        Addr_County: "Exampleshire",
        Addr_Postcode: "ZZ1 1ZZ",
        Firm: "Synthetic Holdings Ltd",
      }),
    );
    expect(result.client).toMatchObject({
      address1: "1 Synthetic Street",
      address2: "Test Quarter",
      townCity: "Sampletown",
      county: "Exampleshire",
      postcode: "ZZ1 1ZZ",
    });
  });

  it("reads four lines and no postcode for a Client.AddressNoPostCode question", () => {
    const set = setWith(q("Addr", "Client.AddressNoPostCode"), q("Firm", "Client.CompanyName"));
    const result = proposedClient(set, answers({ Addr_AddressLine1: "2 Synthetic Road", Addr_TownCity: "Sampletown", Addr_Postcode: "ZZ9 9ZZ", Firm: "Synthetic Ltd" }));
    expect(result.client.address1).toBe("2 Synthetic Road");
    expect(result.client.townCity).toBe("Sampletown");
    expect(result.client.postcode).toBeNull();
  });

  it("lets a later address question replace each line of an earlier one, also with no answer", () => {
    const set = setWith(q("First", "Client.Address"), q("Second", "Client.AddressNoPostCode"), q("Firm", "Client.CompanyName"));
    const result = proposedClient(
      set,
      answers({ First_AddressLine1: "Old line", First_AddressLine2: "Old line 2", First_Postcode: "ZZ1 1ZZ", Second_AddressLine1: "New line", Firm: "Synthetic Ltd" }),
    );
    expect(result.client.address1).toBe("New line");
    expect(result.client.address2).toBeNull();
    expect(result.client.postcode).toBe("ZZ1 1ZZ");
  });

  it("names the client Title Firstname Surname from a Client.ContactName question", () => {
    const set = setWith(q("Contact", "Client.ContactName"));
    const result = proposedClient(set, answers({ Contact_Title: "Mx", Contact_Firstname: "Sam", Contact_Surname: "Sample" }));
    expect(result.client).toMatchObject({ name: "Mx Sam Sample", title: "Mx", firstname: "Sam", surname: "Sample" });
    expect(result.issue).toBeNull();
    expect(result.notes).toEqual([]);
  });

  it("keeps the spaces of a missing part of the contact name", () => {
    const set = setWith(q("Contact", "Client.ContactName"));
    const result = proposedClient(set, answers({ Contact_Firstname: "Sam", Contact_Surname: "Sample" }));
    expect(result.client.name).toBe(" Sam Sample");
    expect(result.client.title).toBeNull();
  });

  it("matches an answer name with no regard to case", () => {
    const set = setWith(q("Contact", "Client.ContactName"));
    const result = proposedClient(set, answers({ contact_title: "Mx", CONTACT_FIRSTNAME: "Sam", Contact_surname: "Sample" }));
    expect(result.client.name).toBe("Mx Sam Sample");
  });

  it("gives a name of two spaces and the issue client-blank-name when the contact name has no answer", () => {
    const set = setWith(q("Contact", "Client.ContactName"), q("Firm", "Client.CompanyName"));
    const result = proposedClient(set, answers({ Firm: "Synthetic Holdings Ltd" }));
    expect(result.client.name).toBe("  ");
    expect(result.issue).toBe("client-blank-name");
  });

  it("names the client by the contact name and not the company name, with a note", () => {
    for (const order of [
      [q("Contact", "Client.ContactName"), q("Firm", "Client.CompanyName")],
      [q("Firm", "Client.CompanyName"), q("Contact", "Client.ContactName")],
    ]) {
      const result = proposedClient(setWith(...order), answers({ Contact_Title: "Mx", Contact_Firstname: "Sam", Contact_Surname: "Sample", Firm: "Synthetic Holdings Ltd" }));
      expect(result.client.name).toBe("Mx Sam Sample");
      expect(result.issue).toBeNull();
      expect(result.notes).toEqual([PROPOSED_CLIENT_TEXT.contactNotCompany]);
    }
  });

  it("gives no note when the company name question has no answer", () => {
    const set = setWith(q("Contact", "Client.ContactName"), q("Firm", "Client.CompanyName"));
    const result = proposedClient(set, answers({ Contact_Firstname: "Sam", Contact_Surname: "Sample", Firm: "" }));
    expect(result.notes).toEqual([]);
  });

  it("names the client by the company name when the set has no contact name question", () => {
    const set = setWith(q("Firm", "Client.CompanyName"));
    const result = proposedClient(set, answers({ Firm: "Synthetic Holdings Ltd" }));
    expect(result.client.name).toBe("Synthetic Holdings Ltd");
    expect(result.issue).toBeNull();
  });

  it("takes the last company name question of the set", () => {
    const set = setWith(q("FirmA", "Client.CompanyName"), q("FirmB", "Client.CompanyName"));
    expect(proposedClient(set, answers({ FirmA: "Synthetic A Ltd", FirmB: "Synthetic B Ltd" })).client.name).toBe("Synthetic B Ltd");
    expect(proposedClient(set, answers({ FirmA: "Synthetic A Ltd" })).client.name).toBe("TEMP");
  });

  it("names the client TEMP, with the issue client-temp, when no answer gives a name", () => {
    expect(proposedClient(setWith(q("Firm", "Client.CompanyName")), answers({ Firm: "" }))).toMatchObject({ client: { name: "TEMP" }, issue: "client-temp" });
    expect(proposedClient(setWith(q("Other", "Text")), answers({ Other: "Synthetic" }))).toMatchObject({ client: { name: "TEMP" }, issue: "client-temp" });
  });

  it("reads a date of birth in the form yyyy-MM-dd", () => {
    const set = setWith(q("Firm", "Client.CompanyName"), q("Born", "Client.DOB"));
    const result = proposedClient(set, answers({ Firm: "Synthetic Ltd", Born: "1980-05-01" }));
    expect(result.client.dateOfBirth).toBe("1980-05-01");
    expect(result.dateOfBirthUnsure).toBe(false);
  });

  it("gives no date of birth for a date that does not parse in any culture", () => {
    const set = setWith(q("Firm", "Client.CompanyName"), q("Born", "Client.DOB"));
    for (const value of ["1980-02-30", "", "unknown"]) {
      const result = proposedClient(set, answers({ Firm: "Synthetic Ltd", Born: value }));
      expect(result.client.dateOfBirth).toBeNull();
      expect(result.dateOfBirthUnsure).toBe(false);
    }
  });

  it("marks a date of birth in another form as unsure, because Core reads it with the server culture", () => {
    const set = setWith(q("Firm", "Client.CompanyName"), q("Born", "Client.DOB"));
    const result = proposedClient(set, answers({ Firm: "Synthetic Ltd", Born: "01/05/1980" }));
    expect(result.client.dateOfBirth).toBeNull();
    expect(result.dateOfBirthUnsure).toBe(true);
    expect(result.notes).toEqual([PROPOSED_CLIENT_TEXT.dateOfBirthUnsure("01/05/1980")]);
  });

  it("keeps an earlier date of birth when a later question gives none, as Core sets it only when TryParse succeeds", () => {
    const set = setWith(q("Firm", "Client.CompanyName"), q("BornA", "Client.DOB"), q("BornB", "Client.DOB"));
    for (const later of ["", "unknown", "1980-02-30"]) {
      const result = proposedClient(set, answers({ Firm: "Synthetic Ltd", BornA: "1980-05-01", BornB: later }));
      expect(result.client.dateOfBirth).toBe("1980-05-01");
      expect(result.dateOfBirthUnsure).toBe(false);
    }
    // A later date in another form may replace the earlier date, so the date is unsure.
    const unsure = proposedClient(set, answers({ Firm: "Synthetic Ltd", BornA: "1980-05-01", BornB: "01/05/1980" }));
    expect(unsure.client.dateOfBirth).toBeNull();
    expect(unsure.dateOfBirthUnsure).toBe(true);
    // A later sure date replaces the earlier one.
    expect(proposedClient(set, answers({ Firm: "Synthetic Ltd", BornA: "1980-05-01", BornB: "1981-06-02" })).client.dateOfBirth).toBe("1981-06-02");
  });

  it("reads a date of birth with a valid time as sure, and with an out-of-range time as unsure", () => {
    const set = setWith(q("Firm", "Client.CompanyName"), q("Born", "Client.DOB"));
    expect(proposedClient(set, answers({ Firm: "Synthetic Ltd", Born: "1980-05-01 10:30:00" })).client.dateOfBirth).toBe("1980-05-01");
    for (const value of ["1980-05-01 25:00", "1980-05-01T10:61", "1980-05-01T10:30:60"]) {
      const result = proposedClient(set, answers({ Firm: "Synthetic Ltd", Born: value }));
      expect(result.client.dateOfBirth).toBeNull();
      expect(result.dateOfBirthUnsure).toBe(true);
    }
  });

  it("gives client-blank-name from the company name when the company name holds only spaces", () => {
    const result = proposedClient(setWith(q("Firm", "Client.CompanyName")), answers({ Firm: "   " }));
    expect(result.client.name).toBe("   ");
    expect(result.issue).toBe("client-blank-name");
    expect(result.nameFrom).toBe("company");
  });

  it("says where the name came from", () => {
    expect(proposedClient(setWith(q("Contact", "Client.ContactName")), answers({})).nameFrom).toBe("contact");
    expect(proposedClient(setWith(q("Firm", "Client.CompanyName")), answers({ Firm: "Synthetic Ltd" })).nameFrom).toBe("company");
    expect(proposedClient(setWith(q("Firm", "Client.CompanyName")), answers({})).nameFrom).toBe("none");
  });

  it("reads the email of a Client.Email and a Client.EmailAndPassword question", () => {
    const firm = q("Firm", "Client.CompanyName");
    expect(proposedClient(setWith(firm, q("Mail", "Client.Email")), answers({ Firm: "Synthetic Ltd", Mail_Email: "sam@example.invalid" })).client.email).toBe(
      "sam@example.invalid",
    );
    expect(
      proposedClient(setWith(firm, q("Login", "Client.EmailAndPassword")), answers({ Firm: "Synthetic Ltd", Login_Email: "sam@example.invalid" })).client.email,
    ).toBe("sam@example.invalid");
    expect(proposedClient(setWith(firm, q("Mail", "Client.Email")), answers({ Firm: "Synthetic Ltd", Mail_Email: "" })).client.email).toBeNull();
  });

  it("reads the phone, the mobile, and the business description", () => {
    const set = setWith(q("Firm", "Client.CompanyName"), q("Tel", "Client.Phone"), q("Mob", "Client.MobilePhone"), q("Trade", "Client.BusinessDescription"));
    const result = proposedClient(set, answers({ Firm: "Synthetic Ltd", Tel: "01632 960000", Mob: "07700 900000", Trade: "Synthetic trade" }));
    expect(result.client).toMatchObject({ phoneNo: "01632 960000", mobileNumber: "07700 900000", businessDescription: "Synthetic trade" });
  });

  it("follows the pages and then the questions in their order", () => {
    const set = setOf([page("Page1", [q("TelA", "Client.Phone"), q("Firm", "Client.CompanyName")]), page("Page2", [q("TelB", "Client.Phone")])]);
    expect(proposedClient(set, answers({ Firm: "Synthetic Ltd", TelA: "01632 960001", TelB: "01632 960002" })).client.phoneNo).toBe("01632 960002");
  });

  it("reads a Client.* type with no regard to case after the prefix, and skips a prefix in another case", () => {
    expect(proposedClient(setWith(q("Firm", "Client.companyname")), answers({ Firm: "Synthetic Ltd" })).client.name).toBe("Synthetic Ltd");
    expect(proposedClient(setWith(q("Firm", "client.CompanyName")), answers({ Firm: "Synthetic Ltd" })).client.name).toBe("TEMP");
  });
});
