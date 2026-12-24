import { bundleText, fileSections } from "../ingest/file-bundle";
import { describe, expect, it } from "vitest";
import { hasRealContact } from "../synthetic/people";
import { findPersonal, type ModelItem } from "./find";
import { readDate } from "./forms";
import { cleanCopy, decide, readSource, reviewValues, type Choice, type ReviewValue } from "./replace";

// The clean copy of a document (slice 13 Task 43). Each value is made up.

const SEED = 7;
function make(text: string, items: ModelItem[] = [], choose: (values: ReviewValue[]) => [ReviewValue, Choice][] = () => [], isConverted = false) {
  const source = readSource(text, isConverted);
  const values = reviewValues(findPersonal(text, items).values, text);
  const choices = new Map(choose(values).map(([{ key }, choice]) => [key, choice]));
  return { source, values, choices, copy: cleanCopy(source, values, choices, SEED) };
}
const person = (quote: string): ModelItem => ({ kind: "Person", quote });
const company = (quote: string): ModelItem => ({ kind: "Company", quote });
const address = (quote: string): ModelItem => ({ kind: "Address", quote });
const other = (quote: string): ModelItem => ({ kind: "Other", quote });
const valueOf = (values: ReviewValue[], text: string) => values.find((value) => value.text === text)!;

describe("the names of a clean copy", () => {
  it("gives the same new name to each writing and each part of a name", () => {
    const { copy } = make("Jane Penworth called. Mrs Penworth and JANE PENWORTH agree. Jane signed. Penworth's van. jane pen-\nworth left.", [person("Jane Penworth"), person("Penworth"), person("Jane")]);
    const [first, last] = copy.text.split(" ") as [string, string];
    expect(copy.text).toBe(
      `${first} ${last} called. Mrs ${last} and ${first.toUpperCase()} ${last.toUpperCase()} agree. ${first} signed. ${last}'s van. ${first.toLowerCase()} ${last.toLowerCase()}\n left.`,
    );
    expect(copy.text).not.toMatch(/jane|penworth/i);
  });

  it("gives the plural of a last name the plural of its new name", () => {
    const { copy } = make("Jane Penworth called. The Penworths own it. PENWORTHS' van. The Joneses and Gwen Jones left.", [person("Penworths"), person("Jane Penworth"), person("Joneses"), person("Gwen Jones")]);
    const [, last, other] = /^\S+ (\S+) called\. The \1s own it\. \S+S' van\. The \S+ and \S+ (\S+) left\.$/.exec(copy.text)!;
    expect(copy.text).toContain(`${last!.toUpperCase()}S' van`);
    expect(copy.text).toContain(`The ${other}s and`);
  });

  it("does not read a last name that ends with an s as the plural of another name", () => {
    const { copy } = make("Tom Roberts met Robert. Sue Robert left.", [person("Tom Roberts"), person("Robert"), person("Sue Robert")]);
    const [, roberts, robert] = /^\S+ (\S+) met (\S+)\. \S+ \2 left\.$/.exec(copy.text)!;
    expect(roberts).not.toBe(`${robert}s`);
  });

  it("gives the plural of a name the text that the person typed for the name", () => {
    const { copy } = make("Jane Penworth called. The Penworths left.", [person("Jane Penworth"), person("Penworths")], (values) => [[valueOf(values, "Jane Penworth"), { typed: "Mary Quillby" }]]);
    expect(copy.text).toBe("Mary Quillby called. The Quillbys left.");
  });

  it("reads a name that marks of bold text break as one word", () => {
    const { copy } = make("Jane left. J**ane** left. **J**ane left. J*an*e left.", [person("Jane")]);
    const [, name] = /^(\S+) left/.exec(copy.text)!;
    expect(copy.text).toBe(`${name} left. **${name}** left. **${name}** left. *${name}* left.`);
  });

  it("keeps the pair of each mark when a name starts or ends outside it", () => {
    const { copy } = make("Jane Penworth left. **Jane Pen**worth left. Jane Pen**worth left**.", [person("Jane Penworth")]);
    const [, first, last] = /^(\S+) (\S+) left/.exec(copy.text)!;
    expect(copy.text).toBe(`${first} ${last} left. **${first} ${last}** left. ${first} **${last} left**.`);
  });

  it("reads an escaped underscore as a mark between two words", () => {
    const { copy } = make("File asha\\_patel sent. Asha Patel left.", [person("asha_patel"), person("Asha Patel")]);
    const [, first, last] = / (\S+) (\S+) left\.$/.exec(copy.text)!;
    expect(copy.text).toContain(`File ${first!.toLowerCase()}\\_${last!.toLowerCase()} sent.`);
  });

  it("shows the text and the count of a value outside longer values", () => {
    const { values, copy } = make("Mrs Jane Penworth called. Mail jane@quillby.example. Jane left. Jane met Mrs Jane Penworth.", [person("Jane"), person("Jane Penworth")]);
    const jane = valueOf(values, "Jane");
    expect(jane.places).toHaveLength(5);
    expect(jane.inLonger).toBe(3);
    expect(copy.newText.get(jane.key)).toMatch(/^[A-Z][a-z]+$/);
    expect(valueOf(values, "Mrs Jane Penworth").inLonger).toBe(0);
  });

  it("gives two values two new values, also for 300 names", () => {
    const names = Array.from({ length: 300 }, (_, index) => `F${"abcdefghijklmnopqrst"[index % 20]}zo L${"abcdefghijklmnopqrst"[Math.floor(index / 20)]}zu`);
    const { copy, values } = make(names.join("\n"), names.map(person));
    expect(new Set(values.map(({ key }) => copy.newText.get(key))).size).toBe(300);
  });

  it("keeps an initial with the name, and keeps two initials apart", () => {
    const { copy } = make("Philippa Vane, P. Vane, and R. Vane.", [person("Philippa Vane"), person("P. Vane"), person("R. Vane")]);
    const [, first, last, initial, second] = /^(\S+) (\S+), (\S)\. \2, and (\S)\. \2\.$/.exec(copy.text)!;
    expect(initial).toBe(first![0]);
    expect(second).not.toBe(initial);
    expect(last).not.toMatch(/vane/i);
  });

  it("uses the new name of a person in a company, and keeps the words of the trade", () => {
    const { copy } = make("Kofi Brandreth runs Brandreth & Daughters. Quality Roofing Ltd is next door.", [person("Kofi Brandreth"), company("Brandreth & Daughters"), company("Quality Roofing Ltd")]);
    const [, last, firm] = /^\S+ (\S+) runs \1 & Daughters\. (\S+) Roofing Ltd is next door\.$/.exec(copy.text)!;
    expect(firm).not.toBe(last);
  });

  it("replaces a company of trade words only", () => {
    const { copy } = make("Ask Roofing Services Ltd. The roofing is new.", [company("Roofing Services Ltd")]);
    expect(copy.text).toMatch(/^Ask \S+ \S+ Ltd\. The roofing is new\.$/);
    expect(copy.text).not.toMatch(/Ask Roofing|Services/);
  });

  it("uses no new name that the document has", () => {
    const { copy } = make("Ada Testerby met Jane Penworth.", [person("Jane Penworth")]);
    expect(copy.text).toMatch(/^Ada Testerby met /);
    expect(copy.text.slice("Ada Testerby met ".length)).not.toMatch(/Ada|Testerby/);
  });

  it("replaces a name with accents, an entity, or bold letters", () => {
    const { copy } = make("Zoë Pènworth, Zoe Penworth, **Zoe** Penworth, and Ostler &amp; Vane", [person("Zoe Penworth"), company("Ostler & Vane")]);
    expect(copy.text).toMatch(/^(\S+) (\S+), \1 \2, \*\*\1\*\* \2, and (?!Ostler)\S+ &amp; (?!Vane)\S+$/);
  });

  it("replaces one letter of a firm or a flat in its own letter case, and a name in a script with no capitals", () => {
    expect(make("A&B Motors", [company("A&B Motors")]).copy.text).toMatch(/^(?!A)[A-Z]&(?!B)[A-Z] Motors$/);
    expect(make("Flat 2A, Marlby Road", [address("Flat 2A, Marlby Road")]).copy.text).toMatch(/^Flat \dA, [A-Z][a-z]+ Road$/);
    expect(make("李小龙 called", [person("李小龙")]).copy.text).toMatch(/^[A-Z][a-z]+ called$/);
  });

  it("replaces each character of two values that share a word", () => {
    const { copy } = make("Kofi Brandreth & Daughters", [person("Kofi Brandreth"), company("Brandreth & Daughters")]);
    expect(copy.text).toMatch(/^(?!Kofi)\S+ (?!Brandreth)\S+ & Daughters$/);
  });

  it("keeps the marks of a table", () => {
    const { copy } = make("| Name | Jane |\n| --- | --- |\n| Penworth | x |\n| Jane | Penworth |", [person("Jane Penworth")]);
    expect(copy.text).toMatch(/^\| Name \| Jane \|\n\| --- \| --- \|\n\| Penworth \| x \|\n\| (?!Jane)\S+ \| (?!Penworth)\S+ \|$/);
  });
});

describe("the other values of a clean copy", () => {
  it("replaces the names and numbers of an address, and gives its postcode the same value as alone", () => {
    const { copy } = make("At 3 Slipway Cottages, Marlby, ZE3 9ZZ. Post to ze39zz. Near Marlby.", [address("3 Slipway Cottages, Marlby, ZE3 9ZZ"), address("Marlby")]);
    const [, town, code] = /^At (?!3 )\d (?!Slipway)\S+ Cottages, (\S+), ([QV][A-Z]\d \d[A-Z]{2})\. Post to (\S+)\. Near \1\.$/.exec(copy.text)!;
    expect(town).not.toBe("Marlby");
    expect(copy.text).toContain(`Post to ${code!.replace(" ", "").toLowerCase()}.`);
  });

  it("keeps two houses of one street apart", () => {
    const { copy } = make("11 Tannery Yard and 12 Tannery Yard", [address("11 Tannery Yard"), address("12 Tannery Yard")]);
    const [, one, two] = /^(\d+) \S+ Yard and (\d+) \S+ Yard$/.exec(copy.text)!;
    expect(new Set([one, two, "11", "12"]).size).toBeGreaterThan(2);
    expect(one).not.toBe(two);
  });

  it.each<[string, string, RegExp]>([
    ["phone", "Call (01632) 960 789 now", /^Call \(01632\) 960 \d{3} now$/],
    ["mobile", "Call 07700900789 now", /^Call 07700900\d{3} now$/],
    ["phone with a country code", "Call +44 1632 960789 now", /^Call \+44 1632 960\d{3} now$/],
    ["email", "Mail jane@penworth.example now", /^Mail contact\d+@example\.com now$/],
    ["National Insurance number", "NI ZZ 12 34 56 C now", /^NI QQ \d\d \d\d \d\d [A-D] now$/],
    ["sort code", "Sort code 12-34-56, account 12345678 now", /^Sort code 00-00-\d\d, account 0{4}\d{4} now$/],
    ["VAT number", "VAT GB 999 9999 73 now", /^VAT GB 999 \d{4} 99 now$/],
    ["company number", "Company number 09999991 now", /^Company number 99\d{6} now$/],
    ["plate", "Van reg ZZ99 ZZZ now", /^Van reg ZZ\d\d [A-Z]{3} now$/],
    ["IBAN", "Pay GB85 TEST 1234 5612 3456 78 now", /^Pay GB00 TEST \d{4} \d{4} \d{4} \d\d now$/],
    ["card", "Card 4111 1111 1111 1111 now", /^Card 0000 0000 0000 \d{4} now$/],
    ["website", "See www.penworth.co.uk/jane now", /^See www\.site\d+\.example now$/],
  ])("gives a made-up %s in the same form", (kind, text, expected) => {
    const { copy } = make(text);
    expect(copy.text).toMatch(expected);
    expect(copy.text).not.toBe(text);
    if (/phone|mobile|email/.test(kind)) expect(hasRealContact(copy.text)).toBe(false);
  });

  it("gives the same phone in two writings the same new phone", () => {
    const { copy } = make("07700 900789 or +44 7700 900789 or 07700 900788");
    const [one, two, three] = copy.text.split(" or ").map((phone) => phone.replace("+44 ", "0"));
    expect(one).toBe(two);
    expect(three).not.toBe(one);
  });

  it.each(["POL-000001", "A1", "FSI/2208/0001", "LM-0002-9"])("shares no group of digits with the reference %s", (text) => {
    const made = make(`ref ${text}`, [other(text)]).copy.text;
    const groups = (one: string) => (one.match(/\d+/g) ?? []).map(Number);
    expect(groups(made).filter((group) => groups(text).includes(group))).toEqual([]);
  });

  it("gives a short phone after a slash its own new value", () => {
    expect(make("Tel 01632 960789 / 960790 now").copy.text).toMatch(/^Tel 01632 960(\d{3}) \/ 960(?!\1)(?!790)\d{3} now$/);
  });

  it("replaces a reference in its form, and a free text with a label", () => {
    const { copy } = make("Policy LMU-774201-B, the only left-handed mayor of Marlby", [other("LMU-774201-B"), other("the only left-handed mayor of Marlby")]);
    expect(copy.text).toMatch(/^Policy X{3}-\d{6}-X, \[Removed detail 1\]$/);
  });
});

describe("the dates of a clean copy", () => {
  it("moves a date of birth by less than six months, the same for each writing, and keeps the form", () => {
    const { copy } = make("dob 09.07.84. Born 9 July 1984. Date of birth: 3rd Aug 1990. DOB 010280");
    const [, short, long, , ordinal, compact] = /^dob (\d\d\.\d\d\.\d\d)\. Born (\d{1,2} [A-Z][a-z]+ \d{4})\. (Date of birth): (\d{1,2}(?:st|nd|rd|th) [A-Z][a-z]{2} \d{4})\. DOB (\d{6})$/.exec(copy.text)!;
    expect(readDate(short!)).toBe(readDate(long!));
    const days = Math.abs(Date.parse(readDate(long!)!) - Date.parse("1984-07-09")) / 86_400_000;
    expect(days).toBeGreaterThanOrEqual(30);
    expect(days).toBeLessThanOrEqual(150);
    expect(readDate(ordinal!)).not.toBe("1990-08-03");
    expect(compact).not.toBe("010280");
  });

  it("moves a date of birth to a date that the original does not have, in each writing", () => {
    const start = Date.parse("1984-07-09");
    const near = Array.from({ length: 121 }, (_, index) => [30 + index, -30 - index]).flat().map((days) => new Date(start + days * 86_400_000).toISOString().slice(0, 10));
    // One free day stays. So each seed must find it.
    const [free, ...taken] = near;
    const writings = taken.map((date, index) => (index % 2 === 0 ? date : date.split("-").reverse().join("/")));
    const { copy } = make(`Date of birth: 09/07/1984\n${writings.map((date) => `Loss on ${date}`).join("\n")}`);
    expect(copy.text.split("\n")[0]).toBe(`Date of birth: ${free!.split("-").reverse().join("/")}`);
  });

  it("keeps another date until the person asks for a replacement", () => {
    const text = "Cover starts on 01/03/2027.";
    expect(make(text).copy.text).toBe(text);
    const moved = make(text, [], (values) => [[values[0]!, { action: "replace" }]]).copy.text;
    expect(moved).toMatch(/^Cover starts on \d\d\/\d\d\/20\d\d\.$/);
    expect(moved).not.toBe(text);
  });
});

describe("the choices of the person", () => {
  it("keeps a refused value, and a refused place only at that place", () => {
    const text = "Jane met Tom. Jane left.";
    const items = [person("Jane"), person("Tom")];
    expect(make(text, items, (values) => [[valueOf(values, "Tom"), { action: "keep" }]]).copy.text).toMatch(/^(?!Jane)(\S+) met Tom\. \1 left\.$/);
    expect(make(text, items, (values) => [[valueOf(values, "Jane"), { kept: new Set([14]) }]]).copy.text).toMatch(/^(?!Jane)\S+ met (?!Tom)\S+ Jane left\.$/);
  });

  describe("a value inside a longer value", () => {
    const text = "Jane Penworth called. Jane left. Mrs Penworth and Jane Penworth met.";
    const items = [person("Jane Penworth"), person("Jane"), person("Penworth")];

    it("keeps the whole text of a longer value that the person keeps, and replaces the shorter value at its other places", () => {
      const { copy, values } = make(text, items, (all) => [[valueOf(all, "Jane Penworth"), { action: "keep" }]]);
      expect(copy.text).toMatch(/^Jane Penworth called\. (?!Jane)\S+ left\. Mrs (?!Penworth)\S+ and Jane Penworth met\.$/);
      expect(copy.newText.get(valueOf(values, "Jane").key)).toMatch(/^(?!Jane)\S+$/);
    });

    it("keeps the longer value at one place only", () => {
      const { copy } = make(text, items, (all) => [[valueOf(all, "Jane Penworth"), { kept: new Set([0]) }]]);
      expect(copy.text).toMatch(/^Jane Penworth called\. (?!Jane)(\S+) left\. Mrs (?!Penworth)(\S+) and \1 \2 met\.$/);
    });

    it("replaces the longer value also when the person keeps the shorter one", () => {
      const { copy, values, choices } = make(text, items, (all) => [[valueOf(all, "Jane"), { action: "keep" }]]);
      expect(copy.text).toMatch(/^(?!Jane)(\S+) (?!Penworth)(\S+) called\. Jane left\. Mrs \2 and \1 \2 met\.$/);
      // Only one place of "Jane" stays as it is.
      expect(decide(values, choices).stays.get(valueOf(values, "Jane").key)!.map(({ start }) => start)).toEqual([22]);
    });

    it("keeps the postcode of an address that the person keeps", () => {
      const { copy } = make("At 3 Quill Lane, Marlby, ZE3 9ZZ. Post to ZE3 9ZZ.", [address("3 Quill Lane, Marlby, ZE3 9ZZ")], (all) => [[all.find(({ kind }) => kind === "Address")!, { action: "keep" }]]);
      expect(copy.text).toMatch(/^At 3 Quill Lane, Marlby, ZE3 9ZZ\. Post to (?!ZE3)\S+ \S+\.$/);
    });

    it("keeps the text that a kept value shares with another value", () => {
      const { copy } = make("Kofi Brandreth & Daughters", [person("Kofi Brandreth"), company("Brandreth & Daughters")], (all) => [[valueOf(all, "Kofi Brandreth"), { action: "keep" }]]);
      expect(copy.text).toBe("Kofi Brandreth & Daughters");
    });

    it("replaces a date of birth inside a longer value, and does not read a date with no decision as a kept text", () => {
      const { copy } = make("Jane, inception 01/02/2027, left", [other("Jane, inception 01/02/2027")]);
      expect(copy.text).not.toMatch(/Jane|2027/);
    });
  });

  it("uses the new name of the person in each part", () => {
    const { copy } = make("Jane Penworth. Mrs Penworth. JANE.", [person("Jane Penworth"), person("Penworth"), person("JANE")], (values) => [[valueOf(values, "Jane Penworth"), { typed: "Mary Quillby" }]]);
    expect(copy.text).toBe("Mary Quillby. Mrs Quillby. MARY.");
  });

  it("uses a new text of another length as it is", () => {
    const { copy } = make("Jane Penworth. Mrs Jane Penworth.", [person("Jane Penworth")], (values) => [[values[0]!, { typed: "the client" }]]);
    expect(copy.text).toMatch(/^the client\. (?:Mrs )?the client\.$/);
  });

  it("names two values that got the same new text", () => {
    const { copy, values } = make("Jane Penworth and Tom Ashdown", [person("Jane Penworth"), person("Tom Ashdown")], (all) => all.map((value) => [value, { typed: "Mary Quillby" }]));
    expect(copy.same).toEqual([values.map(({ key }) => key)]);
  });
});

describe("what a clean copy leaves out", () => {
  it("leaves out images, comments, and the properties of a converted file", () => {
    const text = "# submission.docx\n\n## Metadata\n- Author: Jane Penworth\n\n## Contents\nText ![Jane](jane.png) here <!-- Jane\nwrote --> end <img src='jane.png'>.";
    const { copy } = make(text, [], () => [], true);
    expect(copy.text).toContain("Text [Image left out] here ");
    expect(copy.text).not.toMatch(/jane|submission|metadata|wrote|png/i);
    expect(copy.removed).toEqual({ images: 2, comments: 1, properties: true });
    expect(copy.text.split("\n")).toHaveLength(text.split("\n").length);
  });

  it("keeps a heading of the person that has the word Metadata", () => {
    expect(make("## Metadata\nA text").copy.text).toBe("## Metadata\nA text");
  });
});

it("makes the copy of a long document in a short time", () => {
  const names = Array.from({ length: 200 }, (_, index) => `Person${String.fromCharCode(97 + (index % 26))}${String.fromCharCode(97 + Math.floor(index / 26))} Penworth`);
  const text = Array.from({ length: 2500 }, (_, index) => `${names[index % 200]} lives at ${index} Mill Road and has a policy of cover for the shop.`).join("\n");
  const found = findPersonal(text, names.map(person)).values;
  const started = performance.now();
  const copy = cleanCopy(readSource(text, false), reviewValues(found, text), new Map(), SEED);
  expect(performance.now() - started).toBeLessThan(2000);
  expect(copy.text).not.toContain("Penworth");
}, 20_000);

describe("the names of the files of a bundle", () => {
  const { text } = bundleText([
    { name: "Penworth proposal.PDF", kind: "pdf", text: "Roof: thatch" },
    { name: "claims-of-jane", kind: "text", text: "None, says Penworth proposal.PDF" },
  ] as Parameters<typeof bundleText>[0])!;

  it("keeps the number and the kind of each file, and the lines", () => {
    const copy = cleanCopy(readSource(text, false, true), [], new Map(), SEED);
    expect(fileSections(copy.text)?.map(({ name }) => name)).toEqual(["file-1.pdf", "file-2"]);
    expect(copy.text.split("\n")).toHaveLength(text.split("\n").length);
    expect(copy.text).toContain("Roof: thatch");
  });

  it("changes no name in a text that is no bundle", () => {
    expect(cleanCopy(readSource(text, false), [], new Map(), SEED).text).toContain("Penworth proposal.PDF");
  });
});
