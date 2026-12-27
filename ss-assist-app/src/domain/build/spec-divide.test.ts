import { describe, expect, it } from "vitest";
import { SUBMISSION_MAX_CHARACTERS } from "../ingest/submission";
import { LAST_PIECE_CHARS, LONG_SUBJECT_CHARS, MAX_SUBJECT_TITLE_CHARS, SAFE_SECTION_CHARS, divideText, parseSubjects, type Division, type SubjectStart } from "./spec-divide";
import { MAX_PLAN_SECTIONS, MAX_SECTION_TITLE_CHARS } from "./spec-index";
import { specSections, startOnly } from "./spec-sections";
import { specChecklist } from "./spec-checklist";
import { specQuoteFinder, specQuotePlaces } from "./spec-quote";
import { specParts } from "./spec-suggest-parts";
import { specUnits } from "./rules/units";

// The sections of a long specification with no heading (slice 11 Task 35). Synthetic values only.

const start = (quote: string, title = `Title of ${quote}`): SubjectStart => ({ quote, title });
const titles = ({ sections }: Division) => sections.map(({ title }) => title);
const firstLines = ({ sections }: Division) => sections.map(({ text }) => text.trim().split("\n")[0]);

// Every character is in exactly one section, in order, and the ids are in text order.
function expectWhole(text: string, { sections }: Division) {
  expect(sections.map((section) => section.text).join("")).toBe(text);
  expect(sections.map(({ id }) => id)).toEqual(sections.map((_, index) => `section-${index + 1}`));
  expect(sections.filter((section, index) => section.start !== (sections[index - 1]?.end ?? 0) || section.text !== text.slice(section.start, section.end))).toEqual([]);
  expect(sections.filter(({ title }) => title.trim() === "" || /[\u0000-\u001f\u007f]/.test(title) || title.length > MAX_SECTION_TITLE_CHARS)).toEqual([]);
}

const PROSE = [
  "This document tells how the kennel scheme works.",
  "For the owner we need the name and the address.\nWe also need a telephone number.",
  "Each dog needs a breed and an age.\nThe owner gives them.",
  "We never cover a dog that bites.",
].join("\n\n");

describe("divideText, with the places of the model", () => {
  it("cuts at the start of each place and uses the titles", () => {
    const division = divideText(PROSE, [start("This document tells", "About the scheme"), start("For the owner we need", "Owner"), start("Each dog needs a breed", "Dogs"), start("We never cover", "Declined risks")]);
    expect(division).toMatchObject({ by: "model", notPlaced: 0 });
    expect(titles(division)).toEqual(["About the scheme", "Owner", "Dogs", "Declined risks"]);
    expect(firstLines(division)).toEqual(["This document tells how the kennel scheme works.", "For the owner we need the name and the address.", "Each dog needs a breed and an age.", "We never cover a dog that bites."]);
    expectWhole(PROSE, division);
  });

  it("finds a quote with other line ends, spaces, and quotation marks", () => {
    const text = "Start of the text.\r\n\r\nThe owner\u2019s name\r\nand address are needed.\r\n";
    const division = divideText(text, [start("The owner's  name and address", "Owner")]);
    expect(firstLines(division)).toEqual(["Start of the text.", "The owner\u2019s name\r"]);
    expectWhole(text, division);
  });

  it("gives the text before the first place a section with its first words", () => {
    const division = divideText(PROSE, [start("Each dog needs", "Dogs")]);
    expect(titles(division)).toEqual(["This document tells how the kennel scheme works. For the…", "Dogs"]);
    expectWhole(PROSE, division);
  });

  it("cuts at the quote itself when it follows a sentence end inside a line", () => {
    const division = divideText("One line here.\nEnd of it. Dogs need a breed.\nMore.", [start("Dogs need a breed", "Dogs")]);
    expect(division.sections.map(({ text }) => text)).toEqual(["One line here.\nEnd of it. ", "Dogs need a breed.\nMore."]);
  });

  it("gives each of the subjects of one paragraph its own section and title", () => {
    const text = "The owner gives a name. Each dog needs a breed. The fence is one of wood or wire. Refer a kennel over 20 dogs.\n";
    const division = divideText(text, [start("The owner gives", "Owner"), start("Each dog needs", "Dogs"), start("The fence is", "Fence"), start("Refer a kennel", "Referral rules")]);
    expect(division).toMatchObject({ by: "model", notPlaced: 0 });
    expect(division.sections.map(({ title, text: own }) => [title, own.trim()])).toEqual([["Owner", "The owner gives a name."], ["Dogs", "Each dog needs a breed."], ["Fence", "The fence is one of wood or wire."], ["Referral rules", "Refer a kennel over 20 dogs."]]);
    expectWhole(text, division);
  });

  it("cuts at the start of the sentence when a quote starts inside a sentence, also over a line end", () => {
    const text = "The owner gives a name. For the kennel\nwe need the breed of each dog. More.\n";
    for (const quote of ["we need the breed", "the breed of each dog"]) {
      expect(divideText(text, [start(quote, "Dogs")]).sections.map(({ text: own }) => own)).toEqual(["The owner gives a name. ", "For the kennel\nwe need the breed of each dog. More.\n"]);
    }
  });

  it("names both subjects and counts the second one when one sentence has both", () => {
    const text = "Start here. The owner gives a name and each dog needs a breed. Then more.\n";
    const division = divideText(text, [start("The owner gives", "Owner"), start("each dog needs", "Dogs")]);
    expect(division.notPlaced).toBe(1);
    expect(titles(division)).toEqual(["Start here.…", "Owner and Dogs"]);
  });

  it("names a subject in a table under its header, and counts it", () => {
    const text = "Intro.\n\n| Ref | Question |\n| --- | --- |\n| Q1 | Breed of the dog |\n| Q2 | Age of the dog |\n";
    const division = divideText(text, [start("Ref | Question", "Questions"), start("Age of the dog", "Age")]);
    expect(division.notPlaced).toBe(1);
    expect(titles(division)[1]).toBe("Questions and Age");
  });

  it("keeps a bold line with the text that it introduces", () => {
    const division = divideText("Some text.\n\n**Dogs**\n\nEach dog needs a breed.", [start("Each dog needs", "Dogs")]);
    expect(division.sections.map(({ text }) => text)).toEqual(["Some text.\n\n", "**Dogs**\n\nEach dog needs a breed."]);
  });

  it("refuses a quote that is not in the text, and one with no words", () => {
    const division = divideText(PROSE, [start("Each cat needs a breed"), start("..."), start("Each dog needs", "Dogs")]);
    expect(division).toMatchObject({ by: "model", notPlaced: 2 });
    expect(division.sections).toHaveLength(2);
  });

  it("places a quote that occurs again by the places around it, and refuses it when two places are left", () => {
    const text = "Alpha part.\n\nAsk the name.\n\nBeta part.\n\nAsk the name.\n\nGamma part.\n\nAsk the name.\n\nAsk the name.\n";
    const division = divideText(text, [start("Alpha part", "Alpha"), start("Beta part", "Beta"), start("Ask the name", "Names"), start("Gamma part", "Gamma")]);
    expect(titles(division)).toEqual(["Alpha", "Beta", "Names", "Gamma"]);
    expect(division.sections[2]!.start).toBe(text.indexOf("Ask the name", text.indexOf("Beta")));
    expect(divideText(text, [start("Gamma part", "Gamma"), start("Ask the name")])).toMatchObject({ notPlaced: 1 });
  });

  it("takes the place at the start of a line before one in the middle of a line", () => {
    const text = "We cover dogs and cats.\n\nDogs and cats\nneed a breed.\n";
    const division = divideText(text, [start("Dogs and cats", "Animals")]);
    expect(division.sections[1]!.text).toBe("Dogs and cats\nneed a breed.\n");
  });

  it("puts places that are not in order in text order, and names both titles of a double place", () => {
    const division = divideText(PROSE, [start("Each dog needs", "Dogs"), start("For the owner", "Owner"), start("For the owner we need", "Address")]);
    expect(titles(division).slice(1)).toEqual(["Owner and Address", "Dogs"]);
    expect(division.notPlaced).toBe(1);
    expectWhole(PROSE, division);
  });

  it("never cuts inside a table with a header", () => {
    const text = "Intro.\n\n| Ref | Question |\n| --- | --- |\n| Q1 | Breed of the dog |\n| Q2 | Age of the dog |\n\nThe end part.\n";
    const division = divideText(text, [start("Ref | Question", "Questions"), start("Age of the dog", "Age"), start("The end part", "End")]);
    expect(division.notPlaced).toBe(1);
    expect(firstLines(division)).toEqual(["Intro.", "| Ref | Question |", "The end part."]);
  });

  it("makes each title one short line, and uses the first words for an empty one", () => {
    const division = divideText(PROSE, [start("This document tells", " About\nthe\u0007 scheme "), start("For the owner", "  "), start("Each dog needs", "word ".repeat(100))]);
    expect(titles(division).slice(0, 2)).toEqual(["About the scheme", "For the owner we need the name and the address. We also need…"]);
    expect(titles(division)[2]!.length).toBeLessThanOrEqual(MAX_SUBJECT_TITLE_CHARS + 1);
    expect(titles(division)[2]).toMatch(/word…$/);
  });

  it("cuts a long subject into parts that keep its title", () => {
    const long = Array.from({ length: 120 }, (_, index) => `Dog ${index} needs a long line of words so that the subject gets too long.`).join("\n\n");
    const text = `The owner gives a name.\n\n${long}`;
    expect(long.length).toBeGreaterThan(LONG_SUBJECT_CHARS);
    const division = divideText(text, [start("The owner gives", "Owner"), start("Dog 0 needs", "Dogs")]);
    expect(titles(division).slice(0, 2)).toEqual(["Owner", `Dogs, part 1 of ${division.sections.length - 1}: Dog 0 needs a long line of words so that the subject gets…`]);
    expect(division.sections.filter(({ text: part }) => part.length > LAST_PIECE_CHARS)).toEqual([]);
    expectWhole(text, division);
  });

  it("uses code for more places than a plan can have sections", () => {
    const text = Array.from({ length: MAX_PLAN_SECTIONS + 5 }, (_, index) => `Word${index} is here.`).join("\n\n");
    const starts = Array.from({ length: MAX_PLAN_SECTIONS + 5 }, (_, index) => start(`Word${index} is`));
    expect(divideText(text, starts).by).toBe("code");
  });
});

describe("divideText, with no usable place", () => {
  const paragraph = (index: number) => `Paragraph ${index} asks for one fact. ${"It also says why the fact is needed. ".repeat(8)}`.trim();
  const text = Array.from({ length: 60 }, (_, index) => paragraph(index)).join("\n\n");

  it.each<[string, SubjectStart[] | null]>([["a failed call", null], ["an empty list", []], ["only quotes that are not in the text", [start("Nothing like this")]]])("cuts at paragraphs after %s", (_name, starts) => {
    const division = divideText(text, starts);
    expect(division.by).toBe("code");
    expect(division.notPlaced).toBe(starts?.length ?? 0);
    expect(firstLines(division).filter((line) => !line!.startsWith("Paragraph "))).toEqual([]);
    expect(division.sections.filter(({ text: part }) => part.length > LAST_PIECE_CHARS || part.length < SAFE_SECTION_CHARS / 4)).toEqual([]);
    expect(titles(division)[0]).toBe(`Part 1 of ${division.sections.length}: Paragraph 0 asks for one fact. It also says why the fact is…`);
    expectWhole(text, division);
  });

  it("gives the same sections for the same text", () => {
    expect(divideText(text, null)).toEqual(divideText(text, null));
  });

  it.each<[string, string, RegExp]>([
    ["lines with no empty line, after a full stop", Array.from({ length: 300 }, (_, index) => (index % 3 === 2 ? "and this ends the sentence here." : `Line ${index} goes on with some more words`)).join("\n"), /^Line \d*[0369] |^Line \d+ /],
    ["one line, after a sentence", "Ask the name of the dog. ".repeat(500), /^Ask the name/],
    ["one sentence, at a word", "dog ".repeat(3000), /^dog/],
  ])("cuts a long block with %s", (_name, long, begin) => {
    const division = divideText(long, null);
    expect(division.sections.length).toBeGreaterThan(1);
    expect(division.sections.filter(({ text: part }) => part.length > LAST_PIECE_CHARS || !begin.test(part))).toEqual([]);
    expectWhole(long, division);
  });

  // A row with no header above it has lost the meaning of its cells, and slice 18 needs the same units for each way to cut.
  it.each([["with a header", "| Ref | Question |\n| --- | --- |\n"], ["with no header", ""]])("never cuts a long table %s", (_name, header) => {
    const table = `${header}${Array.from({ length: 400 }, (_, index) => `| Q${index} | Ask the name of the dog in the pen |`).join("\n")}\n`;
    const division = divideText(`Some words first.\n\n${table}\nThe text after it.\n\n${"Ask the name of the dog. ".repeat(300)}`, null);
    expect(division.sections.filter(({ text: part }) => part.includes(table))).toHaveLength(1);
    expect(division.sections.length).toBeGreaterThan(2);
    const placed = divideText(`Some words first.\n\n${table}\nThe text after it.`, [start("Q3 | Ask the name", "Pen"), start("The text after it", "End")]);
    expect(placed.sections.filter(({ text: part }) => part.includes(table))).toHaveLength(1);
    expect(placed.notPlaced).toBe(1);
  });

  it("keeps the title row of a table with the table", () => {
    const text = `${"Ask the name of the dog. ".repeat(150)}\n\n| Do not refer | |\n\n| Rule | Trigger |\n| --- | --- |\n${"| R1 | A dog that bites |\n".repeat(100)}`;
    expect(divideText(text, null).sections.filter(({ text: part }) => part.startsWith("| Rule"))).toEqual([]);
  });

  it("never cuts inside a list item", () => {
    const item = (index: number) => `- Item ${index} asks for a fact. ${"It says why. ".repeat(20)}\n  It also has a second line. And more words.`;
    const text = `The list:\n\n${Array.from({ length: 40 }, (_, index) => item(index)).join("\n")}\n\n- ${"One long item goes on. ".repeat(400)}\n\nThe end part.\n`;
    for (const starts of [null, [start("It also has a second line"), start("And more words"), start("The end part")], [start("Item 7 asks"), start("One long item goes on. One long item goes on. One")]]) {
      const division = divideText(text, starts);
      expect(division.sections.slice(1).filter(({ text: part }) => !/^(- |The end part)/.test(part))).toEqual([]);
      expectWhole(text, division);
    }
    const inside = divideText(text, [start("The list", "List"), start("One long item goes on", "Long"), start("Item 7 asks for a fact", "Seven"), start("The end part", "End")]);
    expect(inside.sections.find(({ title }) => title.startsWith("Seven"))!.text).toMatch(/^- Item 7 asks/);
  });

  // A PDF has no empty line after a list, so the next paragraph looks like more words of the last item.
  it("still finds a subject in the paragraph after a list of a PDF", () => {
    const text = "The list:\n- Item one is here.\n- Item two is\nalso here.\nThe owner gives a name. More words.\nEach dog needs a breed.\n";
    const division = divideText(text, [start("The list", "List"), start("The owner gives", "Owner"), start("Each dog needs", "Dogs")]);
    expect(titles(division)).toEqual(["List", "Owner", "Dogs"]);
  });

  it("keeps a row whole when it is longer than a section", () => {
    const row = `| Q1 | ${"word ".repeat(2000)} |`;
    const division = divideText(`Some words first.\n\n${row}\nThe text after the table is here.\n`, null);
    expect(division.sections.filter(({ text: part }) => part.includes("| Q1 |") && !part.includes(row))).toEqual([]);
  });

  it("cuts a run of bold lines at the start of a line, and never inside a question", () => {
    const bold = Array.from({ length: 150 }, (_, index) => `**Question ${index}: what is the value of item ${index}?**`).join("\n");
    const division = divideText(bold, null);
    expect(division.sections.length).toBeGreaterThan(1);
    expect(division.sections.filter(({ text: part }) => !part.startsWith("**Question"))).toEqual([]);
  });

  it("cuts the text of a PDF with no empty line after the last line of a paragraph", () => {
    const paragraph = (index: number) => `${Array.from({ length: 5 }, () => "This line of the paragraph is as long as the page is wide.").join("\n")}\nParagraph ${index} ends here.`;
    const pdf = `Page 1\n${Array.from({ length: 40 }, (_, index) => paragraph(index)).join("\n")}\n`;
    const division = divideText(pdf, null);
    expect(division.sections.length).toBeGreaterThan(1);
    expect(division.sections.slice(0, -1).filter(({ text: part }) => !/Paragraph \d+ ends here\.\n$/.test(part))).toEqual([]);
    expectWhole(pdf, division);
  });

  it("does not put the lines of the convert route or a page mark in a title or in a section of their own", () => {
    const converted = `# submission.docx\n\n${text}`;
    const division = divideText(converted, null);
    expect(titles(division)[0]).toContain(": Paragraph 0 asks");
    expectWhole(converted, division);
    const pages = divideText(`Page 1\nThe owner gives a name.\n\nPage 2\nEach dog needs a breed.\n\nPage 3\n`, [start("The owner gives", "Owner"), start("Each dog", "Dogs"), start("Page 3", "Nothing")]);
    expect(titles(pages)).toEqual(["Owner", "Dogs"]);
    expect(pages.sections[0]!.start).toBe(0);
  });

  it("takes the largest specification and stays under the limit of a plan", () => {
    const large = `${"Ask the name of the dog. ".repeat(40)}\n\n`.repeat(200).slice(0, SUBMISSION_MAX_CHARACTERS);
    const division = divideText(large, null);
    expect(division.sections.length).toBeLessThan(MAX_PLAN_SECTIONS);
    expectWhole(large, division);
  });

  it("gives sections that the other steps of the build can use", () => {
    expect(startOnly(text, specSections(text))).toBe(true);
    const { sections } = divideText(text, null);
    expect(specParts(sections).flatMap(({ pieces }) => pieces).map((piece) => piece.text).join("")).toBe(text);
    // A code title never equals a line, so no unit of slice 18 is taken for a title.
    const { units, leftOut } = specUnits(sections);
    expect(units).toHaveLength(60);
    expect(leftOut).toEqual([]);
  });
});

// Each text took 5 to 53 seconds on the main thread before.
describe("divideText, with a hostile text", () => {
  const many = (sign: string, count: number) => sign.repeat(count);
  it.each<[string, string, SubjectStart[] | null]>([
    ["spaces before a line end", `Ask this.${many(" ", 100_000)}\nAsk that.`, null],
    ["open image marks", many("![", 50_000), null],
    ["image marks with no end", `${many("![", 50_000)}](a`, null],
    ["signs of a table line", `${many("-|", 50_000)}x`, null],
    ["a quote with thousands of places", many("Ask the name of the dog. ", 8000), Array.from({ length: 300 }, () => start("Ask"))],
  ])("takes a short time for %s", (_name, text, starts) => {
    const before = performance.now();
    const division = divideText(text, starts);
    expect(performance.now() - before).toBeLessThan(3000);
    expectWhole(text, division);
  });
});

// A title of a model or of code is not a part of the specification.
describe("the title of a divided section", () => {
  const TABLE = "| Ref | Question | Type | Required |\n| --- | --- | --- | --- |\n| K2 | Breed of the dog | Text | Yes |\n";
  const text = `| Ref | Question | Type | Required |\n| --- | --- | --- | --- |\n| K1 | Is there a dog? | Yes/No | Yes |\n\nSome words here.\n\n${TABLE}`;
  const divided = (title: string) => divideText(text, [start("Is there a dog", "First"), start("Some words here", title)]).sections;

  it.each(["Asked if K1 is Yes", "Questions to ask when a client has dogs", "Optional breed of the dog"])("gives no condition and no doubt to a question: %s", (title) => {
    const sections = divided(title);
    expect(sections[1]!.title).toBe(title);
    const checklist = specChecklist(sections);
    expect(checklist.sections[1]!.items[0]).toMatchObject({ required: "required", condition: null });
    expect(checklist.sections[1]!.items[0]!.doubt).toBeUndefined();
    expect(checklist.sections.map((section) => section.title)).toEqual(["", ""]);
  });

  it("does not take a line of the text away when it equals the title", () => {
    const sections = divided("Some words here.");
    expect(specChecklist(sections).sections[1]!.notRead).toEqual([{ kind: "text", text: "Some words here." }]);
    expect(specUnits(sections).leftOut.filter(({ reason }) => reason === "title")).toEqual([]);
    expect(specUnits(sections).units.map((unit) => unit.text)).toContain("Some words here.");
  });

  it("still uses the title of a heading", () => {
    const sections = specSections(`1. Dogs\n| Ref | Question | Type | Required |\n| --- | --- | --- | --- |\n| K1 | Is there a dog? | Yes/No | Yes |\n2. Asked if K1 is Yes\n${TABLE}`);
    expect(specChecklist(sections).sections[1]).toMatchObject({ title: "2. Asked if K1 is Yes", items: [{ doubt: { text: "2. Asked if K1 is Yes" } }] });
  });
});

describe("parseSubjects", () => {
  it("reads the reply", () => {
    expect(parseSubjects({ subjects: [{ quote: "a", title: "b" }] })).toEqual({ ok: true, starts: [{ quote: "a", title: "b" }], general: [], changes: [] });
    expect(parseSubjects({ subjects: [] })).toEqual({ ok: true, starts: [], general: [], changes: [] });
  });

  it.each([["no object", null], ["another key", { subjects: [], more: 1 }], ["no list", { subjects: {} }], ["an item with another key", { subjects: [{ quote: "a", title: "b", text: "c" }] }], ["an item with no title", { subjects: [{ quote: "a" }] }], ["a quote that is not a text", { subjects: [{ quote: 1, title: "b" }] }]])("refuses %s", (_name, value) => {
    expect(parseSubjects(value)).toEqual({ ok: false });
  });
});

describe("specQuotePlaces", () => {
  it("gives each place of a quote, and none inside a word", () => {
    const text = "Dogs bark. The Dogs\nbark. Hotdogs bark.";
    expect(specQuotePlaces(text)("dogs bark").map((place) => text.slice(place.start, place.end))).toEqual(["Dogs bark", "Dogs\nbark"]);
    expect(specQuotePlaces(text)("cats")).toEqual([]);
  });

  it("finds a quote that goes on after a page mark, and the page mark itself", () => {
    const text = "Page 1\nThe owner gives a name\nPage 2\nand an address.\nPage 3\nThe end.";
    const [place] = specQuotePlaces(text)("The owner gives a name and an address");
    expect(text.slice(place!.start, place!.end)).toBe("The owner gives a name\nPage 2\nand an address");
    expect(specQuoteFinder(text)("a name and an address")).not.toBeNull();
    expect(specQuotePlaces(text)("Page 3")).toHaveLength(1);
    expect(specQuotePlaces(text)("a name\nPage 2\nand an address")).toHaveLength(1);
  });

  it("gives no place of a quote that has more places than the limit", () => {
    expect(specQuotePlaces("Ask it. ".repeat(20), 10)("Ask it")).toEqual([]);
    expect(specQuotePlaces("Ask it. ".repeat(10), 10)("Ask it")).toHaveLength(10);
  });
});
