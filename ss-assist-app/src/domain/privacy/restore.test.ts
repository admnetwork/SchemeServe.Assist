import { describe, expect, it } from "vitest";
import type { Disposition, Fact } from "../ingest/facts";
import { findPersonal, type ModelItem } from "./find";
import { cleanCopy, readSource, reviewValues, type Choice } from "./replace";
import { restorer } from "./restore";

// The real values of a mapping of a clean copy (slice 13 Task 44). Each value is made up.

type Typed = Record<string, Choice>;

// The new text comes from the person, so that each test knows it.
function made(text: string, items: ModelItem[], typed: Typed = {}) {
  const source = readSource(text, false);
  const values = reviewValues(findPersonal(text, items).values, text);
  const choices = new Map(values.flatMap(({ key, text: value }) => (typed[value] === undefined ? [] : [[key, typed[value]!] as const])));
  const copy = cleanCopy(source, values, choices, 7);
  return { copy, back: restorer(text, copy) };
}
const person = (quote: string): ModelItem => ({ kind: "Person", quote });
const jane = person("Jane Penworth");
const JANE: Typed = { "Jane Penworth": { typed: "Rowan Zedley" } };
const factOf = (quote: string | string[], value: string): Fact => {
  const parts = [quote].flat();
  return { id: "fact-1", topic: "submission", label: "Proposer", value, source: "submission", quote: parts.join(" … "), ...(parts.length > 1 ? { quoteParts: parts } : {}) };
};
const mapped = (value: string | Record<string, string>, conversion?: string): Disposition => ({ factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Proposer" }, value, ...(conversion === undefined ? {} : { conversion }) });

function one(back: ReturnType<typeof restorer>, quote: string | string[], factValue: string, disposition: Disposition = mapped(factValue)) {
  const { mapping, changed } = back.restore({ facts: [factOf(quote, factValue)], dispositions: [disposition] });
  const [fact] = mapping.facts;
  const [answer] = mapping.dispositions;
  return { fact: fact!, answer: answer as Extract<Disposition, { state: "mapped" }>, changed };
}

describe("a value that code can put back", () => {
  it.each([
    ["as the copy has it", "Rowan Zedley"],
    ["in capital letters", "ROWAN ZEDLEY"],
    ["with other spaces", "Rowan   Zedley"],
  ])("puts back a name %s", (_, value) => {
    const { copy, back } = made("Ref 7\nProposer: Jane Penworth", [jane], JANE);
    expect(copy.text).toBe("Ref 7\nProposer: Rowan Zedley");
    const { fact, answer, changed } = one(back, "Proposer: Rowan Zedley", value);
    expect([fact.value, answer.value, answer.notRestored]).toEqual(["Jane Penworth", "Jane Penworth", undefined]);
    expect(fact.quote).toBe("Proposer: Jane Penworth");
    expect(fact.place).toEqual({ spans: [{ start: 6, end: 29, line: 2 }], places: 1 });
    expect(changed.has("fact-1")).toBe(true);
  });

  it("puts back one part of a name, and each part of an answer with parts", () => {
    const { back } = made("Proposer: Mrs Jane Penworth", [jane], { "Mrs Jane Penworth": { typed: "Mrs Rowan Zedley" } });
    expect(one(back, "Proposer: Mrs Rowan Zedley", "Rowan Zedley", mapped({ Title: "Mrs", Firstname: "Rowan", Surname: "Zedley" }, "Split")).answer.value).toEqual({ Title: "Mrs", Firstname: "Jane", Surname: "Penworth" });
  });

  it("puts back each value of a longer text, and keeps the other words", () => {
    const text = "Contact Jane Penworth of Quillby Roofs, tel 07700 900123, about the thatch.";
    const { copy, back } = made(text, [jane, { kind: "Company", quote: "Quillby Roofs" }]);
    expect(copy.text).not.toMatch(/Jane|Penworth|Quillby|900123/);
    expect(one(back, copy.text, copy.text).answer.value).toBe(text);
  });

  it("puts back a code with other spaces and a phone with +44", () => {
    const { copy, back } = made("Postcode SW1A 1AA, phone 01632 960789", []);
    const postcode = /Postcode (.*),/.exec(copy.text)![1]!;
    const phone = /phone (.*)/.exec(copy.text)![1]!;
    expect(one(back, copy.text, postcode.replace(" ", "").toLowerCase()).answer.value).toBe("SW1A 1AA");
    expect(one(back, copy.text, `+44 ${phone.slice(1).replace(" ", "")}`).answer.value).toBe("01632 960789");
  });

  it("puts back a moved date of birth in the form of the answer", () => {
    const { copy, back } = made("Date of birth: 14/03/1981", []);
    const [day, month, year] = /(\d+)\/(\d+)\/(\d+)/.exec(copy.text)!.slice(1);
    expect(`${day}/${month}/${year}`).not.toBe("14/03/1981");
    const { fact, answer } = one(back, copy.text, `${day}/${month}/${year}`, mapped(`${year}-${month}-${day}`, "Date"));
    expect([fact.value, answer.value]).toEqual(["14/03/1981", "1981-03-14"]);
  });

  it("puts back the name of a firm that the option list has", () => {
    const { copy, back } = made("Insurer: Quillby Mutual", [{ kind: "Company", quote: "Quillby Mutual" }]);
    const value = copy.text.slice(9);
    expect(one(back, copy.text, value).answer.value).toBe("Quillby Mutual");
  });

  it("keeps a value that has no made-up text beside it, also with a conversion", () => {
    const { back } = made("Proposer: Jane Penworth\nRoof: thatch, £1,500,000", [jane], JANE);
    expect(one(back, "Roof: thatch, £1,500,000", "£1,500,000", mapped("1500000", "Plain number")).answer.value).toBe("1500000");
    expect(one(back, "Roof: thatch, £1,500,000", "thatch", mapped("Yes", "Thatch")).answer.value).toBe("Yes");
  });

  it("keeps a value of the original text that stands beside a made-up value", () => {
    const { back } = made("Jane Penworth has a thatch roof and a turnover of £1,500,000", [jane], JANE);
    const quote = "Rowan Zedley has a thatch roof and a turnover of £1,500,000";
    expect(one(back, quote, "thatch").answer.value).toBe("thatch");
    expect(one(back, quote, "£1,500,000", mapped("1500000", "Plain number")).answer.value).toBe("1500000");
  });

  it("puts back the names in a conversion and in a label", () => {
    const { back } = made("Proposer: Jane Penworth", [jane], JANE);
    const { mapping } = back.restore({ facts: [{ ...factOf("Proposer: Rowan Zedley", "Rowan Zedley"), label: "Director Rowan Zedley" }], dispositions: [mapped("Zedley", "The last name of Rowan Zedley")] });
    expect(mapping.facts[0]!.label).toBe("Director Jane Penworth");
    expect(mapping.dispositions[0]).toMatchObject({ value: "Penworth", conversion: "The last name of Jane Penworth" });
  });

  it("gives the evidence at its own place when two names in the text have the same end", () => {
    const { back } = made("Broker: Ann Penworth\nProposer: Jane Penworth", [person("Ann Penworth"), jane], { "Ann Penworth": { typed: "Una Zedley" }, ...JANE });
    const { fact } = one(back, "Rowan Zedley", "Rowan Zedley");
    expect(fact.place!.spans).toEqual([{ start: 31, end: 44, line: 2 }]);
  });

  it("gives the whole original value when the quote cuts a new value", () => {
    const { copy, back } = made("Phone 01632 960789 now", []);
    const { fact, answer } = one(back, copy.text.slice(0, 11), copy.text.slice(6, 11));
    expect(fact.quote).toBe("Phone 01632 960789");
    expect(answer.notRestored).toBe(true);
  });

  it("finds the quote pieces on their lines", () => {
    const { back } = made("Name: Jane Penworth\nTown: Mockham", [jane, { kind: "Address", quote: "Mockham" }], { ...JANE, Mockham: { typed: "Zedville" } });
    const { fact } = one(back, ["Rowan Zedley", "Zedville"], "Rowan Zedley Zedville");
    expect(fact.quoteParts).toEqual(["Jane Penworth", "Mockham"]);
    expect(fact.place!.spans.map(({ line }) => line)).toEqual([1, 2]);
    expect(fact.value).toBe("Jane Penworth Mockham");
  });
});

describe("a value that code cannot put back for sure", () => {
  const open = (result: ReturnType<typeof one>) => {
    expect(result.answer).toMatchObject({ state: "mapped", value: "", notRestored: true });
    expect(result.answer.conversion).toBeUndefined();
  };

  it("opens a part of a new value", () => {
    const { copy, back } = made("Postcode SW1A 1AA", []);
    const result = one(back, copy.text, copy.text.slice(9), mapped(copy.text.slice(9, 12), "The first part"));
    open(result);
    expect(result.fact).toMatchObject({ value: "SW1A 1AA", quote: "Postcode SW1A 1AA" });
  });

  it("opens two originals with one new value at two places", () => {
    const both: Typed = { "Jane Penworth": { typed: "Rowan Zedley" }, "Ann Mockley": { typed: "Rowan Zedley" } };
    const { back } = made("Director: Jane Penworth\nDirector: Ann Mockley", [jane, person("Ann Mockley")], both);
    open(one(back, "Director: Rowan Zedley", "Rowan Zedley"));
  });

  it("opens two originals with one new value in one quote", () => {
    const both: Typed = { "Jane Penworth": { typed: "Rowan Zedley" }, "Ann Mockley": { typed: "Rowan Zedley" } };
    const { back } = made("Jane Penworth and Ann Mockley", [jane, person("Ann Mockley")], both);
    open(one(back, "Rowan Zedley and Rowan Zedley", "Rowan Zedley"));
  });

  it("knows a new value that is also a normal word by its place", () => {
    const { back } = made("Owner: Penworth\nDoor: Blue\nPenworth has a Blue door", [person("Penworth")], { Penworth: { typed: "Blue" } });
    expect(one(back, "Door: Blue", "Blue").answer.value).toBe("Blue");
    expect(one(back, "Owner: Blue", "Blue").answer.value).toBe("Penworth");
    open(one(back, "Blue has a Blue door", "Blue"));
  });

  it("opens an answer that the model took from a made-up value", () => {
    const { copy, back } = made("Jane Penworth, born 14/03/1981, SW1A 1AA", [jane], JANE);
    for (const value of ["Mr", "44", "London", "Yes"]) open(one(back, copy.text, "Rowan Zedley", mapped(value, "From the text")));
  });

  it("opens a date that is not the moved date", () => {
    const { copy, back } = made("Date of birth: 14/03/1981", []);
    open(one(back, copy.text, copy.text.slice(15), mapped("1981-12-31", "Date")));
  });

  it("opens a made-up value that is not in the quote of the fact", () => {
    const { back } = made("Proposer: Jane Penworth\nRoof: thatch", [jane], JANE);
    const result = one(back, "Roof: thatch", "Rowan Zedley");
    open(result);
    expect(result.fact.value).toBe("Roof: thatch");
  });

  it("opens an answer with parts when one part is not sure", () => {
    const { back } = made("Proposer: Jane Penworth", [jane], JANE);
    open(one(back, "Proposer: Rowan Zedley", "Rowan Zedley", mapped({ Title: "Mr", Firstname: "Rowan", Surname: "Zedley" }, "Split")));
  });

  it("opens a name that a line end or a mark breaks", () => {
    const { copy, back } = made("Proposer: J**ane** Penworth", [person("J**ane** Penworth")]);
    open(one(back, copy.text, copy.text.slice(10)));
  });

  it("leaves no made-up text in a label, a conversion, a question, or a reason", () => {
    const { copy, back } = made("Postcode SW1A 1AA\nProposer: Jane Penworth", [jane], JANE);
    const cut = copy.text.slice(9, 12);
    const fact = { ...factOf("Proposer: Rowan Zedley", "Rowan Zedley"), label: `Area ${cut}` };
    const { mapping } = back.restore({
      facts: [fact, { ...fact, id: "fact-2" }, { ...fact, id: "fact-3" }],
      dispositions: [mapped("Rowan Zedley", `As ${cut}`), { factId: "fact-2", state: "needs clarification", question: `Is it ${cut}?` }, { factId: "fact-3", state: "not relevant", reason: `Only ${cut}` }],
    });
    expect(JSON.stringify(mapping)).not.toContain(cut);
    expect(mapping.facts.map(({ label }) => label)).toEqual(["Fact 1", "Fact 2", "Fact 3"]);
  });
});

// The quote has no made-up value, but its value is not in it. The model can have taken the value from the made-up text of another line.
describe("an answer that its quote does not hold", () => {
  const TEXT = "Proposer: Jane Penworth\nDate of birth: 14/03/1981\nAddress: 27 Mockham Road, SW1A 1AA\nOccupation: baker\nAge band applies\nTerms: Standard terms\nConstruction: timber frame\nTurnover: £1,500,000, 25% abroad\nCover starts on 5 January 2027";
  const { copy, back } = made(TEXT, [jane, { kind: "Address", quote: "27 Mockham Road" }], { "Jane Penworth": { typed: "Standard" }, "27 Mockham Road": { typed: "10 Samplewick Road" } });
  const postcode = /Road, (.*)/.exec(copy.text)![1]!;
  const isOpen = ({ answer }: ReturnType<typeof one>) => answer.notRestored === true && answer.value === "" && answer.conversion === undefined;

  it.each([
    ["Age band applies", "44"],
    ["Occupation: baker", "10"],
    ["Occupation: baker", "London"],
    ["Occupation: baker", "Mr"],
    ["Occupation: baker", "1981"],
    ["Construction: timber frame", "Standard"],
  ])("opens for the quote %s and the value %s", (quote, value) => {
    const result = one(back, quote, value);
    expect(isOpen(result)).toBe(true);
    expect(result.fact.value).toBe(quote);
    expect(result.changed.has("fact-1")).toBe(true);
  });

  it.each([
    ["Occupation: baker", "BAKER"],
    ["Turnover: £1,500,000, 25% abroad", "1500000"],
    ["Turnover: £1,500,000, 25% abroad", "£1,500,000"],
    ["Turnover: £1,500,000, 25% abroad", "25"],
    ["Cover starts on 5 January 2027", "2027-01-05"],
    ["Construction: timber frame", "timber  frame"],
  ])("keeps the value for the quote %s and the value %s", (quote, value) => {
    const { fact, answer, changed } = one(back, quote, value);
    expect([fact.value, answer.value, answer.notRestored, changed.size]).toEqual([value, value, undefined, 0]);
  });

  it("keeps an answer that the quote holds when the value of the fact is not in it", () => {
    const { fact, answer } = one(back, "Occupation: baker", "London", mapped("baker"));
    expect([fact.value, answer.value]).toEqual(["Occupation: baker", "baker"]);
  });

  it("opens when the conversion holds a made-up value that is not in the quote", () => {
    expect(isOpen(one(back, "Age band applies", "applies", mapped("Non-standard", `Postcode ${postcode} is a non-standard area`)))).toBe(true);
    expect(isOpen(one(back, "Age band applies", "applies", mapped("applies", `Postcode ${postcode}`)))).toBe(true);
  });

  it("keeps an answer whose conversion holds a made-up value of the quote", () => {
    const line = copy.text.split("\n")[2]!;
    expect(one(back, line, postcode, mapped(postcode, `The postcode ${postcode}`)).answer).toMatchObject({ value: "SW1A 1AA", conversion: "The postcode SW1A 1AA" });
  });

  it("offers no number that the quote does not hold, and opens for a reason with a made-up number", () => {
    // The check of the mapping decides if this answer opens, because code can prove a calculation from another line.
    expect(one(back, "Occupation: baker", "baker", mapped("44", "The working life")).answer).toMatchObject({ value: "44", notOffered: "number" });
    expect(isOpen(one(back, "Occupation: baker", "baker", mapped("44", "Born 1981, so 44")))).toBe(true);
    expect(isOpen(one(back, "Occupation: baker", "baker", mapped("Senior", "Born 1981")))).toBe(true);
    expect(one(back, "Construction: timber frame", "timber frame", mapped("Yes", "The frame is timber")).answer.value).toBe("Yes");
  });

  it("offers no words that the quote does not hold", () => {
    expect(one(back, "Occupation: baker", "baker", mapped("forty-four", "The working life")).answer).toMatchObject({ value: "forty-four", notOffered: "text" });
    expect(one(back, "Occupation: baker", "baker", mapped("baker", "The same")).answer.notOffered).toBeUndefined();
  });

  it("opens for a word of a replacement that is also a word of the original", () => {
    expect(isOpen(one(back, "Construction: timber frame", "timber frame", mapped("Standard", "The usual construction")))).toBe(true);
    expect(isOpen(one(back, "Construction: timber frame", "timber frame", mapped("Non-standard", "Not the usual construction")))).toBe(true);
    expect(one(back, "Terms: Standard terms", "Standard terms", mapped("Standard", "The terms")).answer).toMatchObject({ value: "Standard" });
  });

  it.each([["The postcode is in London"], ["From the post code"], ["The address is in the capital"], ["The age of the client"], ["Born in the capital"], ["DOB"], ["The title says so"], ["The surname is from there"]])("opens when the reason names replaced data that is not in the quote: %s", (reason) => {
    expect(isOpen(one(back, "Occupation: baker", "baker", mapped("London", reason)))).toBe(true);
  });

  it("keeps an answer whose reason names data of its quote, or no such data", () => {
    expect(one(back, "Age band applies", "applies", mapped("Yes", "The age band applies")).answer.value).toBe("Yes");
    expect(one(back, "Occupation: baker", "baker", mapped("Food", "Bread is a food, and the fact names a baker")).answer.value).toBe("Food");
    expect(one(back, "Occupation: baker", "baker", mapped("baker", "Not the address")).answer.value).toBe("baker");
  });

  it("keeps a reason with a number of the question, which is no made-up number", () => {
    expect(one(back, "Occupation: baker", "baker", mapped("No", "Not over 65")).answer).toMatchObject({ value: "No", conversion: "Not over 65" });
  });

  it("keeps a Yes or a No that the model read from a tick box of the quote", () => {
    const { back: other } = made("Proposer: Jane Penworth\n| Good repair | X | |\nListed building [ ]\nGood access", [jane], JANE);
    expect(one(other, "| Good repair | X | |", "Yes").answer.value).toBe("Yes");
    expect(one(other, "Listed building [ ]", "No", mapped("Yes", "Not listed")).answer.value).toBe("Yes");
    expect(isOpen(one(other, "| Good repair | X | |", "London"))).toBe(true);
    expect(isOpen(one(other, "Good access", "Yes"))).toBe(true);
  });

  it("does not read a plain number of six digits as a date only", () => {
    const { back: other } = made("Proposer: Jane Penworth\nSum insured 121200", [jane], JANE);
    expect(one(other, "Sum insured 121200", "121200").answer.value).toBe("121200");
  });
});

describe("the search of a final answer for a made-up value", () => {
  const { copy, back } = made("Jane Penworth, born 14/03/1981, SW1A 1AA, 01632 960789, Penworth Road 12", [jane, { kind: "Address", quote: "Penworth Road 12" }], JANE);
  const [, birth, postcode, phone] = /born (\S+), (\S+ \S+), (\d+ \d+)/.exec(copy.text)!;
  const [day, month, year] = birth!.split("/");
  it.each([["Zedley"], ["Mrs ZEDLEY"], [postcode!], [postcode!.replace(" ", "")], [postcode!.split(" ")[0]!], [`+44${phone!.slice(1).replace(" ", "")}`], [`${year}-${month}-${day}`]])("finds %s", (answer) => {
    expect(back.madeUpIn(answer)).toBeDefined();
  });
  it.each([["Jane Penworth"], ["SW1A 1AA"], ["1981-03-14"], ["Yes"], ["1"], ["12"], ["Zedleyton"], [""]])("does not find %s", (answer) => {
    expect(back.madeUpIn(answer)).toBeUndefined();
  });
});
