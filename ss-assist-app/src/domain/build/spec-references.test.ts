import { describe, expect, it } from "vitest";
import { MAX_REFERENCE_CHARS, referencesOf } from "./spec-references";
import { specSections, type SpecSection } from "./spec-sections";

// The parts of a specification that a section names by number. Synthetic text only.

const HULLS = "| Hull | Class |\n| --- | --- |\n| Steel | H1 |\n| Timber | H2 |";
const spec = (own: string, sails = "Sail text.") =>
  specSections(`# Boat scheme\n\n## Part 1. Boats\n\n### 1.1 Hulls\n\n${HULLS}\n\n### 1.2 Engines\n\nEngine text.\n\n## Part 2. The form\n\n### 2.1 The boat\n\n${own}\n\n### 2.2 Sails\n\n${sails}\n\n### 2.10 Masts\n\nMast text.\n\n## Part 3. Boats we refuse\n\nA boat with no engine.\n`);
const own = (sections: readonly SpecSection[]) => sections.find(({ title }) => title === "2.1 The boat")!;
const named = (text: string, sails?: string) => {
  const sections = spec(text, sails);
  return referencesOf(sections, own(sections)).references?.map(({ title }) => title) ?? [];
};

describe("referencesOf", () => {
  it("gives the text of the section that the words name", () => {
    const sections = spec("1. Hull of the boat, one of those in 1.1.\n2. Its engine.");
    expect(referencesOf(sections, own(sections))).toEqual({ references: [{ title: "1.1 Hulls", text: sections.find(({ title }) => title === "1.1 Hulls")!.text }] });
  });

  it.each([
    ["The classes of hull are at 1.1", ["1.1 Hulls"]],
    ["Hull (see 1.1), and engine (see section 1.2).", ["1.1 Hulls", "1.2 Engines"]],
    ["The answers are in sections 1.1 and 1.2.", ["1.1 Hulls", "1.2 Engines"]],
    ["The answers are in 1.1, 1.2 or 2.2 for each boat.", ["1.1 Hulls", "1.2 Engines", "2.2 Sails"]],
    ["The answers are in sections 1.2 to 2.2.", ["1.2 Engines", "2.2 Sails"]],
    ["| Hull | One of table 1.1 |", ["1.1 Hulls"]],
    ["Masts are in 2.10.", ["2.10 Masts"]],
    ["Part 3 says which boats we refuse.", ["Part 3. Boats we refuse"]],
    ["The lists are in Part 1.", ["1.1 Hulls", "1.2 Engines"]],
  ])("reads: %s", (text, titles) => {
    expect(named(text)).toEqual(titles);
  });

  it.each(["Multiply the price by 1.1.", "The rate is 1.1% of the value.", "A mast at 2.2 metres or more.", "Boats in 1.15 and 9.9.", "Charge £1.1 for each boat.", "This is in 2.1.", "It has 1.1 engines.", "Part 9 is not here.", "In 1 of the boats."])("finds nothing in: %s", (text) => {
    expect(named(text)).toEqual([]);
  });

  it("does not take a list of contents for a reference", () => {
    expect(named("| Subject | Place |\n| --- | --- |\n| Hulls | Section 1.1 |\n| Engines | Section 1.2 |")).toEqual([]);
    expect(named("| Question | Answers |\n| --- | --- |\n| Hull | Section 1.1 |\n| Name | Any text |")).toEqual(["1.1 Hulls"]);
  });

  it("does not take a heading for a reference, also one of the next part at the end of the section", () => {
    const sections = spec("The colour of the boat.");
    // The heading "Part 2. The form" is at the end of 1.2.
    const engines = sections.find(({ title }) => title === "1.2 Engines")!;
    expect(engines.text).toContain("Part 2");
    expect(referencesOf(sections, engines)).toEqual({});
  });

  it("names a part that is too long, with no text", () => {
    const sections = spec("The sails are in 2.2.", "a".repeat(MAX_REFERENCE_CHARS));
    expect(referencesOf(sections, own(sections))).toEqual({ references: [{ title: "2.2 Sails", text: null }] });
  });

  it("gives no key with no reference, and none for the titles that a model made", () => {
    const sections = spec("The colour of the boat.");
    expect(referencesOf(sections, own(sections))).toEqual({});
    const made = spec("In 1.1.").map((section): SpecSection => ({ ...section, isMadeTitle: true }));
    expect(referencesOf(made, own(made))).toEqual({});
  });
});
