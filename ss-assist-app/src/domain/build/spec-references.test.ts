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
    const sections = spec("1. Hull of the boat, see the list in 1.1.\n2. Its engine.");
    expect(referencesOf(sections, own(sections))).toEqual({ references: [{ title: "1.1 Hulls", text: sections.find(({ title }) => title === "1.1 Hulls")!.text }] });
  });

  it.each([
    ["Hull (see 1.1), and engine (see section 1.2).", ["1.1 Hulls", "1.2 Engines"]],
    ["The answers are in sections 1.1 and 1.2.", ["1.1 Hulls", "1.2 Engines"]],
    ["Use the lists in 1.1, 1.2 or 2.2 for each boat.", ["1.1 Hulls", "1.2 Engines", "2.2 Sails"]],
    ["The answers are in sections 1.2 to 2.2.", ["1.2 Engines", "2.2 Sails"]],
    ["| Hull | One of table 1.1 |", ["1.1 Hulls"]],
    ["The table at 1.1 has them.", ["1.1 Hulls"]],
    ["The list of hulls in 1.1.", ["1.1 Hulls"]],
    ["The hull, from our list (1.1).", ["1.1 Hulls"]],
    ["For masts, see 2.10.", ["2.10 Masts"]],
    ["See 1.1 Hulls.", ["1.1 Hulls"]],
    ["The hull, as per 1.1", ["1.1 Hulls"]],
    ["The hull (\u00a71.1)", ["1.1 Hulls"]],
    ["Boats that we refuse: listed in Part 3.", ["Part 3. Boats we refuse"]],
    ["See Part 3 or Part 1.", ["Part 3. Boats we refuse", "1.1 Hulls", "1.2 Engines"]],
    ["The lists are in Part 1.", ["1.1 Hulls", "1.2 Engines"]],
    ["Section 1.1 of this specification has the hulls.", ["1.1 Hulls"]],
  ])("reads: %s", (text, titles) => {
    expect(named(text)).toEqual(titles);
  });

  it.each(["Multiply the price by 1.1.", "The rate is 1.1% of the value.", "A mast at 2.2 metres or more.", "Boats in 1.15 and 9.9.", "Charge £1.1 for each boat.", "See the list in 2.1.", "It has 1.1 engines.", "Part 9 is not here.", "In 1 of the boats.", "Masts are in 2.10.", "The factor in the table is 1.1.", "We often see 1.1 or 1.2.", "See 1.1 metres.", "A list of boats rated at 1.2."])("finds nothing in: %s", (text) => {
    expect(named(text)).toEqual([]);
  });

  // An amount, a date, and a part of another document are no reference. The numbers here are also numbers of sections.
  describe("with sections whose numbers can be amounts", () => {
    const titlesOf = (text: string) => {
      const sections = specSections(`# Boat scheme\n\n${["1. Boats", "1.1 Hulls", "1.2 Engines", "1.5 Sails", "1.15 Rigging", "2. Rating", "2.5 Loads", "3. Crew", "8. Liability"].map((title) => `## ${title}\n\nText.\n\n`).join("")}## 9. Form\n\n${text}\n`);
      return referencesOf(sections, sections.at(-1)!).references?.map(({ title }) => title) ?? [];
    };

    it.each([
      "The loading is at 1.2 for timber hulls.",
      "A ratio under 1.2 is refused.",
      "Rates go from 1.1 to 1.5 for each boat.",
      "The rate is set at 1.15 and the discount at 1.1.",
      "The season runs from 1.1 to 31.12.",
      "Engine (litres): under 1.2, 1.5 or 2.5",
      "Section 3 of the Road Traffic Act applies.",
      "In clause 3 of the policy the crew is defined",
      "Has the client a conviction under sections 2 and 3 of the Boats Act 1988?",
      "The Boats Act 1988, section 3, applies.",
      "Section 3 in the policy wording applies.",
      "A conviction under section 3(2).",
      "The form is part 1 of 3.",
      "Has the landlord served a Section 8 notice?",
      "Is a section 8 notice in force?",
      "Has a notice under the Housing Act 1988 been served under section 8?",
      "Is there a section 3 agreement?",
      "Was it served in section 8 form?",
      "Institute Yacht Clauses, clause 3",
      "See clause 3 (policy wording)",
      "The policy wording says in section 3 what crew means.",
      "Schedule 1 part 2",
      "The parts at 1.5, and labour at 2.5.",
      "Spare parts 1.2",
      "Parts 1.5 and labour 2.5",
      "Section 3 says who is crew.",
      "Complete the proposal form in section 3.",
      "Is any boat registered in section 1?",
      "The letter from the insurer: see section 3.",
      "Send an email as in section 3.",
      "The lease says so in section 1.2",
      "Does the policy wording follow section 1.2?",
      "The lease has a list in 1.2.",
    ])("finds nothing in: %s", (text) => {
      expect(titlesOf(text)).toEqual([]);
    });

    it.each(["For the crew, see section 3.", "For the crew, refer to section 3.", "The crew is in section 3.", "Use the list in section 3 for each boat.", "The table at paragraph 3 has them.", "The crew of section 3 below.", "The crew, as in clause 3.", "As per section 3.", "The policy is for a year. The crew is in section 3."])("reads: %s", (text) => {
      expect(titlesOf(text)).toEqual(["3. Crew"]);
    });

    it("reads only the first number when the next one is an amount", () => {
      const first = ["1. Boats", "1.1 Hulls", "1.2 Engines", "1.5 Sails", "1.15 Rigging"];
      expect(titlesOf("As section 1, 2 boats at most.")).toEqual(first);
      expect(titlesOf("As section 1 and 3 say.")).toEqual([...first, "3. Crew"]);
    });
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
    const sections = spec("The sails are in the list in 2.2.", "a".repeat(MAX_REFERENCE_CHARS));
    expect(referencesOf(sections, own(sections))).toEqual({ references: [{ title: "2.2 Sails", text: null }] });
  });

  it("gives no key with no reference, and none for the titles that a model made", () => {
    const sections = spec("The colour of the boat.");
    expect(referencesOf(sections, own(sections))).toEqual({});
    const made = spec("See 1.1.").map((section): SpecSection => ({ ...section, isMadeTitle: true }));
    expect(referencesOf(made, own(made))).toEqual({});
  });
});
