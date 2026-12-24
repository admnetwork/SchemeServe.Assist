import { describe, expect, it } from "vitest";
import { cleanDocument } from "./clean-file";
import { findPersonal, type ModelItem } from "./find";
import { findKeptWords, findLeftovers } from "./leftovers";
import { cleanCopy, readSource, reviewValues, type Choice } from "./replace";

// The search of a clean copy for the original values and their parts (slice 13 Task 43). Each value is made up.

function check(text: string, items: ModelItem[], choice: Choice = {}) {
  const source = readSource(text, false);
  const values = reviewValues(findPersonal(text, items).values, text);
  const choices = new Map(values.map(({ key }) => [key, choice]));
  const copy = cleanCopy(source, values, choices, 7);
  return findLeftovers(source, copy, cleanDocument(copy.text), values, choices).map(({ text: found, line, isWord, inNew }) => [found, line, isWord ? "word" : "value", ...(inNew ? ["new"] : [])]);
}
const jane: ModelItem = { kind: "Person", quote: "Jane Penworth" };

describe("findLeftovers", () => {
  it("finds nothing when each place is replaced", () => {
    expect(check("Jane Penworth called.\nJANE  PENWORTH left.", [jane])).toEqual([]);
  });

  it.each([
    ["a part", "Jane Penworth\nask Penworth", "Penworth"],
    ["another case", "Jane Penworth\nask PENWORTH", "PENWORTH"],
    ["a hyphen", "Jane Penworth\nask Pen-worth", "Pen-worth"],
    ["punctuation", "Jane Penworth\nask P.e.n.w.o.r.t.h", "P.e.n.w.o.r.t.h"],
    ["one word", "Jane Penworth\nask janepenworth", "janepenworth"],
    ["a longer word", "Jane Penworth\nask thepenworths", "penworth"],
    ["a table", "Jane Penworth\nask x|Penworth|y", "Penworth"],
  ])("finds %s", (_, text, found) => {
    expect(check(text, [jane])).toEqual([[found, 2, "value"]]);
  });

  it("finds a value over a line end", () => {
    expect(check("Jane Penworth\nask Pen\nworth", [jane])).toEqual([["Pen\nworth", 2, "value"]]);
  });

  it.each<[string, string, ModelItem[], string]>([
    ["the national digits of a phone", "Call 01632 960789\nor 00 44(1632)960.789x", [], "1632)960.789"],
    ["the name in an email", "Mail penworth@quillby.example\nask penworth", [], "penworth"],
    ["the name of a website", "See www.quillby-roofs.co.uk\nask Quillby Roofs", [], "Quillby Roofs"],
  ])("finds %s", (_, text, items, found) => {
    expect(check(text, items)).toEqual([[found, 2, "value"]]);
  });

  it("finds the last name with no O and no apostrophe", () => {
    expect(check("Pat O'Mockley\nask Mockley", [{ kind: "Person", quote: "Pat O'Mockley" }])).toEqual([["Mockley", 2, "value"]]);
  });

  it.each([
    ["Pia Müller", "ask Mueller", "Mueller"],
    ["Pia Mueller", "ask Müller", "Müller"],
    ["Kim Lee", "from KLee", "KLee"],
    ["Tom Green", "from TGreen", "TGreen"],
    ["Ann Mary Lee", "from amlee", "amlee"],
  ])("finds another form of %s", (name, text, found) => {
    expect(check(`${name}\n${text}`, [{ kind: "Person", quote: name }]).map(([one]) => one)).toEqual([found]);
  });

  it.each<[string, ModelItem, string, string]>([
    ["a file name", { kind: "Person", quote: "asha_patel" }, "File asha\\_patel sent.\nPatel left.", "Patel"],
    ["a file name that is another text", { kind: "Other", quote: "asha\\_patel" }, "File asha\\_patel sent.\nPatel left.", "Patel"],
    ["a mark between two names", { kind: "Person", quote: "ASHAPATEL" }, "ASHA*PATEL* x.\nPatel left.", "Patel"],
    ["a mark in a firm", { kind: "Company", quote: "UNIT 4NORWICH" }, "UNIT 4**NORWICH**.\nNorwich depot", "Norwich"],
  ])("finds each part of a value with a mark in it: %s", (_, item, text, found) => {
    expect(check(text, [item]).map(([one, line]) => [one, line])).toEqual([[found, 2]]);
  });

  it("asks about a last name with an apostrophe and an unknown initial", () => {
    expect(check("Mr O'Neil\nTONeil.", [{ kind: "Person", quote: "Mr O'Neil" }])).toEqual([["TONeil", 2, "word"]]);
  });

  it("asks about a last name with an unknown initial", () => {
    expect(check("Mr Patel\nAPatel. JPatel.", [{ kind: "Person", quote: "Mr Patel" }])).toEqual([["APatel", 2, "word"], ["JPatel", 2, "word"]]);
  });

  it.each([["Sam Cone", "scone"], ["Sam Lade", "slade"]])("lets the person keep a normal word that is also %s with an initial", (name, word) => {
    expect(check(`${name}\na ${word}`, [{ kind: "Person", quote: name }])).toEqual([[word, 2, "word"]]);
  });

  it("reads no initial from another word", () => {
    expect(check("Tom Green\nIt isn't green.", [{ kind: "Person", quote: "Tom Green" }])).toEqual([["green", 2, "word"]]);
  });

  it("says why a place is a question", () => {
    const text = "Rose Baker, account number 12345678, dob 03/05/1980\nthe baker\nending 5678\nRB\non 3 May";
    const source = readSource(text, false);
    const values = reviewValues(findPersonal(text, [{ kind: "Person", quote: "Rose Baker" }]).values, text);
    const copy = cleanCopy(source, values, new Map(), 7);
    expect(findLeftovers(source, copy, cleanDocument(copy.text), values, new Map()).map(({ why }) => why)).toEqual(["word", "number", "initials", "date"]);
  });

  it("takes a normal word as a question for the person, and only as a whole word", () => {
    expect(check("Rose Baker\nThe baker rose early. A bakery.", [{ kind: "Person", quote: "Rose Baker" }])).toEqual([
      ["baker", 2, "word"],
      ["rose", 2, "word"],
    ]);
  });

  it("does not join two words to a short name, and does not read a trade word as a part", () => {
    expect(check("Tomay Roofing Ltd\nthe roofing to may", [{ kind: "Company", quote: "Tomay Roofing Ltd" }])).toEqual([]);
  });

  it("leaves a place that the person refused", () => {
    expect(check("Jane Penworth\nJane Penworth", [jane], { kept: new Set([14]) })).toEqual([]);
    expect(check("Jane Penworth\nask Penworth", [jane], { action: "keep" })).toEqual([]);
  });

  describe("the words of a value that the person keeps", () => {
    function keptWords(text: string, items: ModelItem[], keep: string, choice: Choice = { action: "keep" }) {
      const source = readSource(text, false);
      const values = reviewValues(findPersonal(text, items).values, text);
      const choices = new Map([[values.find((value) => value.text === keep)!.key, choice]]);
      const copy = cleanCopy(source, values, choices, 7);
      const file = cleanDocument(copy.text);
      const leftovers = findLeftovers(source, copy, file, values, choices);
      return { leftovers, words: findKeptWords(source, copy, file, values, choices, leftovers).map(({ text: word, line }) => [word, line]) };
    }

    it("lists a name at another place, and does not block for it", () => {
      expect(keptWords("Jane Penworth\nask Penworth", [jane], "Jane Penworth")).toEqual({ leftovers: [], words: [["Penworth", 2]] });
      const firm = "Penworth Roofing Ltd is the firm.\nMr Penworth phoned.\nThe roofing of a Ltd firm.";
      expect(keptWords(firm, [{ kind: "Company", quote: "Penworth Roofing Ltd" }], "Penworth Roofing Ltd")).toEqual({ leftovers: [], words: [["Penworth", 2]] });
    });

    it("lists the last name and the initials when only the first name goes", () => {
      const text = "Jane Penworth called.\nPenworth left. Mrs Penworth.\nJP. Jane.";
      expect(keptWords(text, [jane, { kind: "Person", quote: "Jane" }], "Jane Penworth")).toEqual({ leftovers: [], words: [["Penworth", 2], ["Penworth", 2], ["JP", 3]] });
    });

    it("leaves out a normal word, but not after a title", () => {
      expect(keptWords("Rose Baker\nthe baker rose\nMrs Baker", [{ kind: "Person", quote: "Rose Baker" }], "Rose Baker").words).toEqual([["Baker", 3]]);
    });

    it("does not list a word that blocks the download", () => {
      expect(keptWords("Jane Penworth\nJane Penworth\nask Penworth", [jane], "Jane Penworth", { kept: new Set([0]) })).toEqual({ leftovers: [expect.objectContaining({ text: "Penworth", line: 3 })], words: [] });
    });
  });

  it.each<[string, (keys: Record<string, string>) => [string, Choice][]]>([
    ["the longer value", (keys) => [[keys["Jane Penworth"]!, { action: "keep" }]]],
    ["the longer value at one place", (keys) => [[keys["Jane Penworth"]!, { kept: new Set([0]) }]]],
    ["the shorter value", (keys) => [[keys["Jane"]!, { action: "keep" }]]],
  ])("does not report a text that the person kept: %s", (_, choose) => {
    const text = "Jane Penworth called.\n\n| Jane | J**ane** Penworth |\n| --- | --- |\n| Jane | Jane Penworth |";
    const source = readSource(text, false);
    const values = reviewValues(findPersonal(text, [jane, { kind: "Person", quote: "Jane" }]).values, text);
    const choices = new Map(choose(Object.fromEntries(values.map((value) => [value.text, value.key]))));
    const copy = cleanCopy(source, values, choices, 7);
    const file = cleanDocument(copy.text);
    expect(findLeftovers(source, copy, file, values, choices)).toEqual([]);
    expect(file.shown.some((one) => one.text.includes("Jane"))).toBe(true);
  });

  it("finds an original value in the new text of the person", () => {
    expect(check("Jane Penworth", [jane], { typed: "Mary Penworth" })).toEqual([["Penworth", 1, "value", "new"]]);
  });

  it("says which normal word stands after a title or beside a name", () => {
    const text = "Rose Baker\nthe baker\nmrs baker rang\nask Jane baker\nthe baker";
    const items: ModelItem[] = [{ kind: "Person", quote: "Rose Baker" }, { kind: "Person", quote: "Jane" }];
    const source = readSource(text, false);
    const values = reviewValues(findPersonal(text, items).values, text);
    const copy = cleanCopy(source, values, new Map(), 7);
    expect(findLeftovers(source, copy, cleanDocument(copy.text), values, new Map()).map(({ line, isName }) => [line, isName])).toEqual([[2, false], [3, true], [4, true], [5, false]]);
  });
});
