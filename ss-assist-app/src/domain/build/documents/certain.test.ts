import { describe, expect, it } from "vitest";
import { col, q } from "../../../../test/property-owners-set";
import { validSet } from "../../../../test/question-set-builder";
import type { Question, QuestionSet } from "../../question-set/types";
import { specSections } from "../spec-sections";
import { documentDefaults, NO_CHOICES, reviewDocuments } from "./review";

// The matches that code makes with certainty, and those that it must not. The specifications and the sets are made up.

const setOf = (...questions: Question[]): QuestionSet => ({ ...validSet(), pageTriggers: [], questionPages: [{ ...validSet().questionPages[0]!, pageTitle: "Page", questionPageId: "P", questionTriggers: [], isCalculationPage: false, isUnwritingPage: false, questions }] });
const text = (label: string, type = "Text", name = "A") => q(name, type, { text: label });
const each = (...columns: [label: string, type: string][]) => q("Site", "MultiPage", { text: "Sites", columns: columns.map(([label, type], index) => col(`C${index}`, type, { text: label })) });
const review = (spec: string, ...questions: Question[]) => reviewDocuments(documentDefaults(setOf(...questions), specSections(spec)), NO_CHOICES);
const outcomes = (spec: string, ...questions: Question[]) => review(spec, ...questions).items.map(({ state, isCertain, by }) => [state, isCertain, by]);
const statement = (item: string) => `# 10. Statement of Fact\n\n- ${item}\n`;
const field = (item: string) => `# 10. Statement of Fact\n\n| Field |\n| --- |\n| ${item} |\n`;
const schedule = (...rows: string[]) => `# 11. Policy Schedule\n\n| Section | Required content |\n| --- | --- |\n${rows.map((row) => `| ${row} |\n`).join("")}`;
const BUILT = (...by: string[]) => [["built", true, by]];

describe("the number of a thing", () => {
  it.each(["How many dogs are there?", "How many dogs do you have?", "Number of dogs", "How many dogs?"])("is the question %s", (label) => {
    expect(outcomes(statement("Number of dogs"), text(label, "Number"))).toEqual(BUILT(label));
    expect(outcomes(field("Number of dogs"), each([label, "Number"]))).toEqual(BUILT(label));
  });

  it("is a match to check when the question has more words", () => {
    expect(outcomes(statement("Number of dogs"), text("How many dogs did you sell last year?", "Number"))).toEqual([["built", false, ["How many dogs did you sell last year?"]]]);
    expect(outcomes(statement("Number of dogs"), text("How many cats are there?", "Number"))).toMatchObject([["needs-decision", true, []]]);
    expect(outcomes(statement("Number of dogs"), text("Name of the dogs"))).toMatchObject([["needs-decision", true, []]]);
  });
});

describe("the broker", () => {
  const NAME = text("Broker name", "Text", "Firm");
  const REFERENCE = text("Broker's own reference", "Text", "Ref");
  const spec = schedule("Broker details | Broker name and reference");

  it("is the answers of the build, and not the account", () => {
    expect(outcomes(spec, NAME, REFERENCE)).toEqual([["built", true, ["Broker name"]], ["built", true, ["Broker's own reference"]]]);
    expect(outcomes(statement("Broker details"), NAME, REFERENCE)).toEqual(BUILT("Broker name", "Broker's own reference"));
  });

  it("is the account when the build does not ask, and the reference is then a match to check", () => {
    expect(outcomes(spec, text("Roof"))).toEqual([["built", true, ["Broker"]], ["built", false, ["Broker account reference"]]]);
  });
});

describe("a state or a disclosure", () => {
  it.each([
    ["Unoccupancy status", "Is the property unoccupied?"],
    ["Building works status", "Is the property undergoing building works?"],
    ["Claims declared", "Any claims or losses at this property in the last 5 years?"],
    ["Flood disclosures", "Any history of flood at the premises or within 250 metres?"],
    ["Subsidence disclosures", "Any history of subsidence, landslip, or heave?"],
  ])("%s is the question %s", (item, label) => {
    expect(outcomes(field(item), each([label, "YesNo"], ["Description of building works", "TextArea"], ["Claims details", "TextArea"]))).toEqual(BUILT(label));
  });

  it.each([
    ["Flood disclosures", "Any flood defences?"],
    ["Building works status", "Is the property insured for building works?"],
    ["Claims declared", "Any claims handler?"],
    ["Subsidence disclosures", "Any history of subsidence at neighbouring properties?"],
    ["Flood disclosures", "Any history of flood within 5 miles?"],
    ["Flood disclosures", "Any history of flood or storm defences?"],
    ["Claims declared", "Any claims or losses in the street?"],
    ["Incidents declared", "Any incidents to add to the diary?"],
  ])("%s is not with certainty the question %s", (item, label) => {
    expect(outcomes(field(item), each([label, "YesNo"]))).toEqual([["built", false, [label]]]);
  });

  it("is a match to check when two questions fit", () => {
    expect(outcomes(field("Flood disclosures"), each(["Any history of flood at the premises?", "YesNo"], ["Any history of flood in the street?", "YesNo"]))[0]![1]).toBe(false);
  });
});

describe("a disclosure with another question about the same thing", () => {
  const SURE: [string, string] = ["Any history of flood?", "YesNo"];
  it.each([["Has the property flooded?", "YesNo"], ["Flood risk", "DropDown"], ["Date of the last flood", "DatePicker"]])("is a match to check beside %s", (label, type) => {
    expect(outcomes(field("Flood disclosures"), each(SURE, [label, type]))[0]![1]).toBe(false);
  });

  it.each([
    ["Claims declared", "Any claims in the last 5 years?", "Claims history", "Text"],
    ["Subsidence disclosures", "Any history of subsidence?", "Subsidence cover required?", "YesNo"],
    ["Flood disclosures", "Any history of flood?", "Flood excess", "Money"],
  ])("shows both questions for %s, the found one first", (item, found, other, type) => {
    // The other question is before the found one in the build.
    expect(outcomes(field(item), each([other, type], [found, "YesNo"]))).toEqual([["built", false, [found, other]]]);
    expect(outcomes(statement(item), text(other, type), text(found, "YesNo", "B"))).toEqual([["built", false, [found, other]]]);
  });

  it.each([
    ["Claims declared", "Any claims?", "Date of claim"],
    ["Claims declared", "Any claims?", "Total value of claims"],
    ["Losses declared", "Any losses?", "Total value of losses"],
    ["Claims declared", "Any claims?", "Cause of the claim"],
  ])("does not ask for %s with %s and the detail %s", (item, found, detail) => {
    expect(outcomes(field(item), each([found, "YesNo"], [detail, "Text"]))).toEqual(BUILT(found));
  });

  it.each(["Any claims in the last five years?", "Any claims in the last ten years?", "Any claims at this venue in the last one year?", "Any claims at the site?", "Any claims for this vehicle?"])("does not ask for %s", (label) => {
    expect(outcomes(field("Claims declared"), each([label, "YesNo"]))).toEqual(BUILT(label));
  });

  it.each(["Flood details", "Details of flood", "Description of flood"])("is certain beside %s, which asks for the details", (label) => {
    expect(outcomes(field("Flood disclosures"), each(SURE, [label, "TextArea"]))).toEqual(BUILT(SURE[0]));
  });
});

describe("the covers", () => {
  it.each(["Tenants liability required?", "Waiver of liability required?", "Exclusion of asbestos liability required?", "Proof of employers liability required?"])("are to check for liability and %s", (label) => {
    expect(outcomes(schedule("Cover summary | Liability"), text(label, "YesNo"))[0]![1]).toBe(false);
    // It does not hide behind a cover that code knows.
    expect(outcomes(schedule("Cover summary | Liability"), text(label, "YesNo"), text("Public liability required?", "YesNo", "B"))).toEqual([["built", false, ["Public liability required?", label]]]);
  });

  it.each([
    ["Stock", "Stock cover required?", "Deterioration of stock cover required?"],
    ["Public liability", "Public liability required?", "Does a contract require public liability?"],
  ])("show each question about %s, the known one first", (cover, known, other) => {
    expect(outcomes(schedule(`Cover summary | ${cover}`), text(other, "YesNo"), text(known, "YesNo", "B"))).toEqual([["built", false, [known, other]]]);
  });

  it("are to check for an amount of the policy before", () => {
    expect(outcomes(schedule("Cover summary | Liability"), text("Expiring public liability sum insured", "Money"))[0]![1]).toBe(false);
  });

  it("know the usual classes of liability", () => {
    for (const name of ["Employers' liability", "Public liability", "Products liability", "Property owners liability"]) expect(outcomes(schedule("Cover summary | Liability"), text(`${name} required?`, "YesNo"))).toEqual(BUILT(`${name} required?`));
  });

  it("need the amount of each cover that has one", () => {
    const spec = `${statement("Sums insured")}\n${schedule("Cover summary | Stock, buildings, terrorism")}`;
    const [stock, buildings] = [text("Stock sum insured", "Money", "S"), text("Buildings sum insured", "Money", "B")];
    expect(outcomes(spec, stock)[0]![1]).toBe(false);
    expect(outcomes(spec, stock, buildings)[0]).toEqual(["built", true, ["Stock sum insured", "Buildings sum insured"]]);
    expect(outcomes(spec, stock, buildings, text("Expiring stock sum insured", "Money", "E"))[0]![1]).toBe(false);
  });

  const COVERS = "Cover summary | Contents, liability, loss of rent";
  const OWN = [text("Contents cover required?", "YesNo", "C"), text("Contents sum insured", "Money", "S"), text("Employers liability required?", "YesNo", "L"), text("Loss of rent required?", "YesNo", "R")];

  it("are the questions that ask for the cover or for its sum insured", () => {
    expect(outcomes(schedule(COVERS), ...OWN)).toEqual([["built", true, ["Contents cover required?", "Contents sum insured"]], ["built", true, ["Employers liability required?"]], ["built", true, ["Loss of rent required?"]]]);
  });

  it.each(["Tenants contents cover required?", "No contents cover required?", "Contents away from home cover required?"])("is a match to check for %s", (label) => {
    expect(outcomes(schedule("Cover summary | Contents"), text(label, "YesNo"))[0]).toEqual(["built", false, [label]]);
  });

  it("are all in the selected covers, and no declaration is", () => {
    const spec = `${statement("Cover selections and sums insured")}\n${schedule(COVERS)}`;
    const declaration = text("The sums insured are adequate.", "YesNo", "D");
    const rent = text("Loss of rent sum insured", "Money", "RS");
    expect(outcomes(spec, ...OWN, rent, declaration)[0]).toEqual(["built", true, ["Contents cover required?", "Employers liability required?", "Loss of rent required?", "Contents sum insured", "Loss of rent sum insured"]]);
    // The build has no question for one of the covers.
    expect(outcomes(spec, ...OWN.slice(0, 3), rent, declaration)[0]![1]).toBe(false);
  });
});

describe("the client and the policy", () => {
  const CLIENT = [text("Proposer name", "Client.CompanyName", "N"), text("Main contact", "Standard.ContactName", "M"), text("Contact email", "Client.Email", "E")];

  it("takes the questions of the client in SchemeServe for the details of the proposer", () => {
    expect(outcomes(statement("Proposer details"), ...CLIENT)).toEqual(BUILT("Proposer name", "Main contact", "Contact email"));
    expect(outcomes(statement("Proposer details"), text("Proposer name"))).toEqual([["built", false, ["Proposer name"]]]);
  });

  it("takes the contact details of the client only", () => {
    expect(outcomes(schedule("Insured details | contact details"), ...CLIENT)).toEqual(BUILT("Main contact", "Contact email"));
    expect(outcomes(schedule("Broker details | contact details"), ...CLIENT)[0]![1]).toBe(false);
  });

  it.each(["Contact for the survey", "Previous insurer contact", "Accountant contact", "Loss assessor name", "Broker contact"])("does not take %s for a contact of the client", (label) => {
    const other = text(label, "Standard.ContactName", "O");
    for (const spec of [schedule("Insured details | contact details"), statement("Proposer details")]) expect(outcomes(spec, ...CLIENT, other)[0]![2]).not.toContain(label);
    expect(outcomes(schedule("Insured details | contact details"), ...CLIENT, other)[0]![1]).toBe(true);
  });

  it("is to check when \"start date\" can be the date of another thing", () => {
    expect(outcomes(statement("Start date"), text("Business start date", "DatePicker"))[0]![1]).toBe(false);
    expect(outcomes(statement("Policy start date"), text("Business start date", "DatePicker"))).toEqual(BUILT("Cover starts"));
    expect(outcomes(statement("Start date"), text("Required policy start date", "InceptionDate"))).toEqual(BUILT("Cover starts"));
  });

  it("reads each question of the build for the date, also one that the document does not have", () => {
    const [item] = review(schedule("Client details | Start date"), text("Business start date", "DatePicker")).items;
    expect(item).toMatchObject({ state: "built", isCertain: false, by: ["Cover starts"], also: ["Business start date"] });
    const [own] = review(statement("Start date"), text("Business start date", "DatePicker")).items;
    expect(own).toMatchObject({ isCertain: false, by: ["Cover starts", "Business start date"], also: [] });
  });

  it.each([["Accountant email", "Client.Email"], ["Broker telephone", "Client.Phone"], ["Surveyor", "Client.ContactName"]])("asks about %s, because the label names another person", (label, type) => {
    const [found] = outcomes(schedule("Insured details | contact details"), text(label, type, "O"), ...CLIENT);
    expect(found).toEqual(["built", false, ["Main contact", "Contact email", label]]);
  });

  it("knows the usual labels of the contact details", () => {
    for (const label of ["Email address", "Mobile telephone number", "Main contact email", "Client's phone number"]) expect(outcomes(schedule("Insured details | contact details"), text(label, "Client.Email"))).toEqual(BUILT(label));
  });

  it("takes the policy term before a question with only the word", () => {
    expect(outcomes(statement("Policy start date and term"), text("Term"), text("Policy term", "DropDown", "T"))).toEqual(BUILT("Cover starts", "Policy term"));
  });

  it("reads the first word of a list for its later parts", () => {
    const term = text("Policy term", "DropDown", "T");
    expect(outcomes(statement("Policy start date and term"), term, text("Were special terms imposed?", "YesNo"))).toEqual(BUILT("Cover starts", "Policy term"));
  });

  it("keeps the start date of each site for a field", () => {
    expect(outcomes(field("Start date"), each(["Start date", "DatePicker"]))).toEqual(BUILT("Start date"));
  });
});

describe("a section of the specification with the same name", () => {
  const SECTION = "# 5. Assumptions and Declarations\n\n| Ref | Declaration | Answer |\n| --- | --- | --- |\n| D1 | The client told us all facts. | Yes |\n| D2 | Each kennel is safe. | Yes |\n\n";
  const [one, two] = [text("The client told us all facts.", "YesNo", "D1"), text("Each kennel is safe.", "YesNo", "D2")];

  it("gives the questions of the item, when the document has each of them", () => {
    expect(outcomes(SECTION + statement("Assumptions and declarations"), one, two)).toEqual(BUILT("The client told us all facts.", "Each kennel is safe."));
  });

  const ROW = "# 5. Declarations\n\n| Ref | Declaration |\n| --- | --- |\n| D1 | The client told us all facts. |\n\n";
  const isBuilt = (section: string, asked = statement("Declarations")) => outcomes(section + asked, one)[0]![0] === "built";
  it("is complete only when code reads each text of the section", () => {
    expect(isBuilt(`${ROW}Any No answer to these declarations should refer.\n\n`)).toBe(true);
    for (const more of ["- Each kennel is safe.\n\n", "Each kennel is safe.\n\n", "| Other |\n| --- |\n| Each kennel is safe. |\n\n", "## 5.1 More\n\n- Each kennel is safe.\n\n", "# 6. Declarations\n\n- Each kennel is safe.\n\n"]) expect(isBuilt(ROW + more), more).toBe(false);
  });

  it("is not complete with a section below it that has no number", () => {
    const plain = ROW.replace("# 5. ", "# ");
    expect(isBuilt(`# Start\n\nWe insure kennels.\n\n${plain}## More\n\n- Each kennel is safe.\n\n`, "# Statement of Fact\n\n- Declarations\n")).toBe(false);
    expect(isBuilt(plain, "# Statement of Fact\n\n- Declarations\n")).toBe(true);
  });

  it("leaves the item to the person when a question is not in the document", () => {
    expect(outcomes(SECTION + statement("Assumptions and declarations"), one)).toMatchObject([["needs-decision", true, []]]);
  });
});
