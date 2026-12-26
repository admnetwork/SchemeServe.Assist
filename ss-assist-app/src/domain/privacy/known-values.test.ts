import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import { knownValues, type KnownValue } from "./known-values";
import { createLabels } from "./labels";

// The known values of a case, its client, and its question set. All people and addresses are made up.

const texts = (values: readonly KnownValue[], kind: KnownValue["kind"]) => values.filter((value) => value.kind === kind).map((value) => value.text);
const answer = (questionName: string, value: string | null) => ({ questionName, value });

describe("the client record", () => {
  it("gives the name, its parts, the address, the phones, and the date of birth", () => {
    const values = knownValues({
      client: {
        name: "Mrs Priya Exampleton",
        title: "Mrs",
        firstname: "Priya",
        surname: "Exampleton",
        phoneNo: "020 7946 0958",
        mobileNumber: "07700 900123",
        address1: "12 Willow Lane",
        address2: "Madeupham",
        townCity: "Testerton",
        county: "Mockshire",
        postcode: "ZE1 9ZZ",
        dateOfBirth: "1980-02-01T00:00:00",
      },
    });
    expect(texts(values, "Client name")).toEqual(["Priya Exampleton"]);
    expect(texts(values, "Client first name")).toEqual(["Priya"]);
    expect(texts(values, "Client last name")).toEqual(["Exampleton"]);
    expect(texts(values, "Client phone")).toEqual(["020 7946 0958", "07700 900123"]);
    expect(texts(values, "Client address")).toEqual(["12 Willow Lane", "Madeupham"]);
    expect(texts(values, "Client street")).toEqual(["Willow Lane"]);
    expect(texts(values, "Client town")).toEqual(["Testerton"]);
    expect(texts(values, "Client county")).toEqual(["Mockshire"]);
    expect(texts(values, "Client postcode")).toEqual(["ZE1 9ZZ"]);
    expect(texts(values, "Client date of birth")).toEqual(["1980-02-01"]);
  });

  it("reads a company name, and gives no first or last name for it", () => {
    const values = knownValues({ client: { name: "Zephyrine Roofing Ltd" } });
    expect(texts(values, "Client company")).toEqual(["Zephyrine Roofing Ltd", "Zephyrine"]);
    expect(texts(values, "Client last name")).toEqual([]);
  });

  it("gives nothing for an empty record, a blank field, or the empty date of Core", () => {
    expect(knownValues({})).toEqual([]);
    expect(knownValues({ client: { name: " ", surname: "", dateOfBirth: "0001-01-01T00:00:00", phoneNo: "-" } })).toEqual([]);
  });
});

describe("the answers", () => {
  const set = setWithPages([
    question("Proposer", "Client.ContactName"),
    question("Trading", "Client.CompanyName"),
    question("Where", "Client.Address"),
    question("Born", "Client.DOB"),
    question("Call", "Client.Phone"),
    question("Mail", "Client.Email"),
    question("Risk", "Address"),
    question("RiskCode", "Postcode"),
    question("Director", "Standard.ContactName"),
    question("ShopName", "Text"),
    question("Premises", "MultiPage", [column("Site", "Address")]),
  ]);
  const answers = [
    answer("Proposer_Title", "Mr"),
    answer("Proposer_Firstname", "Tobias"),
    answer("proposer_surname", "Mockley"),
    answer("Trading", "Quillfeather Bakes"),
    answer("Where_AddressLine1", "3 Fable Road"),
    answer("Where_TownCity", "Testerton"),
    answer("Born", "01/02/1980"),
    answer("Call", "020 7946 0101"),
    answer("Mail_Email", "tobias@example.com"),
    answer("Risk_AddressLine1", "9 Sample Close"),
    answer("RiskCode", "ZE2 9ZZ"),
    answer("Director_Firstname", "Odile"),
    answer("Director_Surname", "Fakenham"),
    answer("ShopName", "Synthetic Corner Shop"),
    answer("Premises_Site_AddressLine1_Row#0", "7 Pretend Court"),
    answer("Premises_Site_AddressLine1_Row#1", "8 Pretend Court"),
  ];

  it("finds each value by its control type, with no regard to the case of the name", () => {
    const values = knownValues({ answers, set });
    expect(texts(values, "Client name")).toEqual(["Tobias Mockley"]);
    expect(texts(values, "Client company")).toContain("Quillfeather Bakes");
    expect(texts(values, "Client address")).toEqual(["3 Fable Road"]);
    expect(texts(values, "Client date of birth")).toEqual(["01/02/1980"]);
    expect(texts(values, "Client phone")).toEqual(["020 7946 0101"]);
    expect(texts(values, "Client email")).toEqual(["tobias@example.com"]);
    expect(texts(values, "Address")).toEqual(["9 Sample Close", "7 Pretend Court", "8 Pretend Court"]);
    expect(texts(values, "Postcode")).toEqual(["ZE2 9ZZ"]);
    expect(texts(values, "Contact name")).toEqual(["Odile Fakenham"]);
    expect(values.some((value) => value.text.includes("Synthetic Corner Shop"))).toBe(false);
  });

  it("finds the reserved names, the parts of Core, and clear names with no question set", () => {
    const values = knownValues({
      answers: [
        answer("ClientName", "Tobias Mockley"),
        answer("ClientTelephone", "020 7946 0101"),
        answer("Old_AddressLine1", "9 Sample Close"),
        answer("Drivers_DateOfBirth_Row#0", "1 March 1991"),
        answer("Drivers_Surname_Row#0", "Fakenham"),
        answer("ShopName", "Synthetic Corner Shop"),
        answer("ClientEmail", null),
      ],
    });
    expect(texts(values, "Client name")).toEqual(["Tobias Mockley"]);
    expect(texts(values, "Client phone")).toEqual(["020 7946 0101"]);
    expect(texts(values, "Address")).toEqual(["9 Sample Close"]);
    expect(texts(values, "Date of birth")).toEqual(["1 March 1991"]);
    expect(texts(values, "Contact last name")).toEqual(["Fakenham"]);
    expect(texts(values, "Client email")).toEqual([]);
  });
});

describe("the authors of the notes", () => {
  const labelsOf = (...authors: string[]) => {
    const labels = createLabels();
    labels.know(knownValues({ authors }));
    return labels;
  };
  const field = (author: string) => JSON.stringify({ author, date: "24 December 2026" });
  // The reply as the conversation keeps it, and as the page shows it.
  const reply = (labels: ReturnType<typeof createLabels>, text: string) => {
    const reader = labels.reader((value) => value);
    const parts = [reader.push(text), reader.end()];
    return { text: parts.map((part) => part.text).join(""), show: parts.map((part) => part.show).join("") };
  };

  it.each(["Avery Quillfeather", "aquillfeather", "Mark Field", "Mark", "O'Quill-Feather", "J", "Dr No", "Unknown Other", "None"])("give a label to the author field of %s, and the page puts the name back", (author) => {
    const labels = labelsOf(author);
    expect(labels.hideData(field(author))).toBe(field("[Note author 1]"));
    expect(reply(labels, "[Note author 1] wrote it.").show).toBe(`${author} wrote it.`);
    // What the conversation keeps goes out with no name.
    const kept = reply(labels, "[Note author 1] wrote it.").text;
    expect(labels.hideData(kept)).toBe("[Note author 1] wrote it.");
  });

  // The words can be about the author, so the label must not bring back the full name of the client.
  it.each(["the client", "the author"])("do not give the label of a client to an author with an initial, when code learns %s first", (first) => {
    const labels = createLabels();
    const client = () => labels.know(knownValues({ client: { firstname: "Anna", surname: "Sample" } }));
    if (first === "the client") client();
    labels.know(knownValues({ authors: ["A Sample"] }));
    if (first === "the author") client();
    const hidden = labels.hide("A Sample called.");
    expect(hidden).toMatch(/^\[[^\]]+\] called\.$/);
    expect(reply(labels, hidden).show).toBe("A Sample called.");
    expect(reply(labels, labels.hide("Anna Sample called.")).show).toBe("Anna Sample called.");
  });

  it("hide the full name in a text, and not its parts", () => {
    const labels = labelsOf("Mark Field", "J", "Mark");
    expect(labels.hide("Mark Field asked for it.")).toBe("[Note author 1] asked for it.");
    for (const text of ["Mark the question as required", "Field trials cost more", "J is a grade", '{"value":"Mark"}']) expect(labels.hideData(text)).toBe(text);
  });

  it("do not take the place of a client with the same name", () => {
    const labels = labelsOf("Zephyrine Testley");
    labels.know(knownValues({ client: { firstname: "Zephyrine", surname: "Testley" } }));
    expect(labels.hide("Zephyrine Testley called.")).toBe("[Client name 1] called.");
    expect(labels.hideData(field("Zephyrine Testley"))).toBe(field("[Note author 1]"));
  });
});
