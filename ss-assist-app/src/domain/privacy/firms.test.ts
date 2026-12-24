import { describe, expect, it } from "vitest";
import questionSetRaw from "../../../test/fixtures/question-sets/valid.json?raw";
import rulesRaw from "../../../test/fixtures/rules/scheme-rules.json?raw";
import { knownValues, type PersonalData } from "./known-values";
import { createLabels } from "./labels";

// The names of firms, and the words of a scheme beside them (slice 13 Task 12, review). All firms and people are made up.

function labelsOf(client: PersonalData["client"], answers: PersonalData["answers"] = []) {
  const labels = createLabels();
  labels.know(knownValues({ client, answers }));
  return labels;
}

// Words that a scheme of the person can hold as an option, a cover, or a question. Nobody made this list from trade-words.ts.
const SCHEME_WORDS = (
  "Marine Haulage Scaffolding Subsidence Landscaping Lettings Occupancy Management Courier Thatched Defence Nursery Employers Listed Restoration Plastering Asbestos Unoccupied Windscreens Hairdressing " +
  "Carpentry Bricklaying Groundworks Demolition Glazing Tiling Flooring Decorating Welding Fabrication Excavation Paving Drainage Insulation Guttering Joiners Electricians Plumbers Builders Roofers " +
  "Pubs Restaurants Takeaway Hotels Cafes Butchers Bakers Florists Newsagents Grocers Pharmacy Dentists Opticians Vets Kennels Stables Salons Barbers Tattoo Gyms Dance Yoga Taxis Couriers Removals Garages " +
  "Farming Forestry Fishing Quarrying Warehousing Logistics Packaging Printing Publishing Photography Accountancy Recruitment Architects Surveyors Solicitors Charities Churches Schools " +
  "Buildings Contents Stock Theft Fire Flood Storm Escape Liability Indemnity Interruption Breakdown Terrorism Money Glass Transit Goods Tools Plant Cyber Legal Expenses Accident Malicious Damage Impact Explosion " +
  "Lightning Earthquake Riot Landlords Tenants Flats Houses Bungalow Maisonette Timber Brick Slate Concrete Roof Walls Basement Outbuildings Cellar Alarm Locks Sprinklers " +
  "Premium Excess Claims Cover Limit Turnover Wageroll Payroll Commission Endorsement Schedule Proposer Broker Underwriter Insurer Renewal Adjustment Quotation Referral Decline Declaration Warranty Policyholder " +
  "Motorhome Caravan Boat Yacht Cargo Vehicle Trailer Driver Mileage Pets Horses Travel Events Festival Bouncy Weddings Heating Height Depth Hazardous Chemicals Waste Recycling Skip Security Cleaning Catering"
).split(" ");

// "Jane Testley Flood" with no other word of a firm is a person with this last name.
const ALSO_LAST_NAMES = new Set("Dance Stock Flood Storm Money Glass Plant Slate Roof Walls Driver Skip".split(" "));

describe("the words of a firm name", () => {
  it.each(SCHEME_WORDS)("leaves the scheme word %s for a firm with this trade", (word) => {
    for (const labels of [labelsOf({ name: `Zebworth ${word} Ltd` }), labelsOf({ name: `Jane Testley ${word}${ALSO_LAST_NAMES.has(word) ? " Ltd" : ""}` }), labelsOf({ name: `Quillton ${word} Services` })])
      for (const text of [`Is ${word} an option?`, `the ${word.toLowerCase()} question`]) expect(labels.hide(text)).toBe(text);
  });

  it("leaves the words of a scheme for 30 firms", () => {
    const names = "Zebworth Quillcakes Fakenham Testley-Quill Mockley Quillton Zebbery Fakewell Testhaven Quibbleton".split(" ");
    const forms = [
      (name: string, n: number) => `${name} ${SCHEME_WORDS[n * 5]} & ${SCHEME_WORDS[n * 5 + 1]} Ltd`,
      (name: string, n: number) => `The ${name} ${SCHEME_WORDS[n * 5 + 2]} Company (UK) Limited`,
      (name: string, n: number) => `${name} & Sons ${SCHEME_WORDS[n * 5 + 3]}`,
    ];
    const text = SCHEME_WORDS.join(", ");
    for (const [n, name] of names.entries())
      for (const form of forms) {
        const firm = form(name, n);
        const labels = labelsOf({ name: firm });
        expect(labels.hide(text), firm).toBe(text);
        expect(labels.hide(text.toLowerCase()), firm).toBe(text.toLowerCase());
        expect(labels.hideData(questionSetRaw), firm).toBe(questionSetRaw);
        expect(labels.hideData(rulesRaw), firm).toBe(rulesRaw);
        expect(labels.hide(`${firm}, ${name}, and Mrs ${name}`), firm).not.toContain(name);
      }
  });

  it("counts a word with a capital letter, or as the whole text", () => {
    const labels = labelsOf({ name: "Old Zebworth Quibbly Services Ltd" });
    expect(labels.hide("Zebworth has a quibbly roof, and Quibbly")).toBe("[Client company 1] has a quibbly roof, and [Client company 2]");
    expect(labels.hide("quibbly")).toBe("[Client company 2]");
    expect(labels.hide("Old Services")).toBe("Old Services");
  });
});

describe("a person inside a firm name", () => {
  it.each(["Jane Testley Services", "Jane Testley Roofing Ltd", "Jane Testley & Co", "Mrs Jane Testley Trading", "Jane Testley Marine", "Jane Testley & Daughter", "Jane Testley's Bakery"])("hides the person of %j", (name) => {
    for (const labels of [labelsOf({ name }), labelsOf({}, [{ questionName: "ClientName", value: name }])]) {
      const text = "Jane Testley, Mrs Testley, J Testley, Testley and Jane";
      const hidden = labels.hide(text);
      expect(hidden).not.toMatch(/testley|jane/i);
      expect(labels.restore(hidden)).toBe(text);
    }
  });

  it.each(["J Testley & Sons", "Testley & Daughter", "Testley Bros", "Testley Brothers Ltd", "Testley and Son Roofing", "Mrs Testley's Nursery"])("hides the last name of %j", (name) => {
    const labels = labelsOf({ name });
    const hidden = labels.hide(`Mrs Testley, J Testley, TESTLEY, and ${name}`);
    expect(hidden).not.toMatch(/testley/i);
    expect(labels.restore(hidden)).toMatch(/^Mrs Testley, J Testley, Testley, and /i);
  });

  it("hides the full name when the last name is also a word of a trade", () => {
    const labels = labelsOf({ name: "Jane Flood Services" });
    expect(labels.hide("Jane Flood and J Flood have the Flood cover")).toBe("[Client name 1] and [Client name 2] have the Flood cover");
  });

  it("hides the last name of a person with a title", () => {
    expect(labelsOf({ name: "Mr Zeb Trust" }).hide("Mr Trust")).toBe("Mr [Client last name 1]");
  });

  it("hides two people of a firm", () => {
    const labels = labelsOf({ name: "John & Jane Testley Services" });
    expect(labels.restore(labels.hide("John Testley told Jane Testley"))).toBe("John Testley told Jane Testley");
    expect(labels.hide("John Testley told Jane")).not.toMatch(/john|testley|jane/i);
  });
});

describe("a last word that is only a word of a trade", () => {
  it.each([["Zebworth Marine", "Marine", "Z Marine"], ["Testley Roofing", "Roofing", "T Roofing"], ["Zeb Tobias Marine", "Marine", "Z Marine"], ["Zebworth Marine (UK)", "Marine", "Z Marine"]])("gives no label to the last word alone of %j", (name, word, initial) => {
    for (const labels of [labelsOf({ name }), labelsOf({}, [{ questionName: "ClientName", value: name }])]) {
      expect(labels.hide(`Is ${word} an option?`)).toBe(`Is ${word} an option?`);
      expect(labels.hide(`${name} is new`)).toMatch(/^\[[^\]]+\] is new$/);
      expect(labels.hide(`Ask ${name.split(" ")[0]} now`)).toMatch(/^Ask \[[^\]]+\] now$/);
      expect(labels.hide(`Ask ${initial} now`)).toMatch(/^Ask \[[^\]]+\] now$/);
    }
  });

  it.each<[PersonalData["client"], string]>([
    [{ name: "Mr Zeb Marine" }, "Marine"],
    [{ firstname: "Zeb", surname: "Marine", name: "Zeb Marine" }, "Marine"],
    [{ name: "Zeb Marine T/A Quillcakes" }, "Marine"],
    [{ name: "Zeb Flood" }, "Flood"],
    [{ name: "Carpenter & Sons" }, "Carpenter"],
    [{ name: "J Carpenter Ltd" }, "Carpenter"],
    [{ name: "Mary Ann Carpenter" }, "Carpenter"],
  ])("keeps the label of the last name for %j", (client, last) => {
    expect(labelsOf(client).hide(`Mrs ${last} said`)).toMatch(/^Mrs \[[^\]]+\] said$/);
  });

  it.each("Tree Trees Hot Works Lets Surgeon Surgeons Control Exhaust Exhausts Pool Pools".split(" "))("leaves the trade word %s", (word) => {
    expect(labelsOf({ name: `Zebworth ${word} Ltd` }).hide(`Is ${word} an option?`)).toBe(`Is ${word} an option?`);
  });
});

describe("a mark at the start or the end of a value", () => {
  it.each<[PersonalData["client"], string]>([
    [{ name: "Quill Bakes Ltd." }, "Quill Bakes Ltd."],
    [{ name: "Quillcakes (UK)" }, "Quillcakes (UK)"],
    [{ name: "Jane Testley." }, "Jane Testley."],
    [{ name: "Jane Testley (Decd)" }, "Jane Testley (Decd)"],
    [{ firstname: "Jane", surname: "Testley (Decd)" }, "Jane Testley (Decd)"],
    [{ address1: "14 Willow Lane." }, "14 Willow Lane."],
    [{ name: '"Quillcakes" Ltd' }, '"Quillcakes" Ltd'],
  ])("brings back the value of %j as written", (client, value) => {
    const labels = labelsOf(client);
    const hidden = labels.hide(value);
    expect(hidden).toMatch(/^\[Client [a-z]+ 1\]$/);
    expect(labels.restore(hidden)).toBe(value);
    expect(labels.restoreArguments(JSON.stringify({ text: hidden }))).toEqual({ text: JSON.stringify({ text: value }), unknown: false });
    // The same text does not change in the next requests.
    const text = `Ask ${value} and (${value}) now`;
    expect(labels.restore(labels.hide(text))).toBe(text);
    expect(labels.hide(labels.restore(labels.hide(text)))).toBe(labels.hide(text));
  });

  it("brings back a last name without the mark", () => {
    const labels = labelsOf({ name: "Jane Testley." });
    expect(labels.restore(labels.hide("Mrs Testley said"))).toBe("Mrs Testley said");
  });

  it("hides the earlier name in the brackets", () => {
    expect(labelsOf({ name: "Jane Testley (nee Quibbleton)" }).hide("quibbleton and Jane Testley")).toBe("[Client last name 1] and [Client name 1]");
  });
});

describe("a long list of people", () => {
  const FIRST = "John Jane Zeb Wilma Tobias Odile Priya Orla Xanthe Quentin Zara Milo".split(" ");
  const LAST = "Mockley Fakenham Testley Quillam Quibbleton Exampleton Fakely Zebbery Testworth Fakewell Mockton Quillton".split(" ");
  const names = FIRST.map((first, n) => `Mr ${first} ${LAST[n]}`);

  it.each([", ", "; ", "\n", "\r\n", ",\n"])("hides each of 12 trustees with %j between them", (mark) => {
    for (const labels of [labelsOf({ name: names.join(mark) }), labelsOf({}, [{ questionName: "Trustees_FullName", value: names.join(mark) }])]) {
      const text = names.map((name, n) => `${name.slice(3)} and ${LAST[n].toLowerCase()}`).join(" told ");
      const hidden = labels.hide(text);
      for (const word of [...FIRST, ...LAST]) expect(hidden.toLowerCase()).not.toContain(word.toLowerCase());
      expect(labels.restore(hidden).toLowerCase()).toBe(text.toLowerCase());
    }
  });

  it("hides each address of a long list", () => {
    const labels = labelsOf({}, [{ questionName: "ClientAddress", value: LAST.map((name, n) => `${n + 2} ${name} Lane`).join("; ") }]);
    expect(labels.hide("9 Zebbery Lane and mockton lane")).toBe("[Client address 1] and [Client street 1]");
  });
});
