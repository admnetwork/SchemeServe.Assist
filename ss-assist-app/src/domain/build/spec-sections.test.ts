import { describe, expect, it } from "vitest";
import { pdfDataWithMetadata } from "../../../test/convert-fixtures";
import { specDocxData, specMarkdown, SPEC_TITLES } from "../../../test/spec-fixture";
import { specSections, startOnly, START_ONLY_NOTE_CHARACTERS, type SpecSection } from "./spec-sections";

// Slice 11 Task 19: code splits the text of a specification into sections by heading. Each section is a source unit.
// Synthetic text only.

// Every character of the text is in exactly one section: the sections are in order, they touch, and together they
// are the text.
function expectEveryCharacterOnce(text: string, sections: readonly SpecSection[]) {
  let at = 0;
  for (const section of sections) {
    expect(section.start).toBe(at);
    expect(section.end).toBeGreaterThan(section.start);
    expect(section.text).toBe(text.slice(section.start, section.end));
    at = section.end;
  }
  expect(at).toBe(text.length);
  expect(sections.map((section) => section.text).join("")).toBe(text);
}

const titles = (text: string) => specSections(text).map((section) => section.title);

describe("specSections", () => {
  it("gives one section Start for a text with no heading", () => {
    const text = "A made-up specification.\nIt has no heading.\n";
    const sections = specSections(text);
    expect(sections).toEqual([{ id: "section-1", title: "Start", start: 0, end: text.length, text }]);
  });

  it("gives no section for an empty text", () => {
    expect(specSections("")).toEqual([]);
  });

  it("splits at numbered headings and puts the part before the first heading in Start", () => {
    const text = "Synthetic Specification\nIntro line.\n1. Purpose\nText one.\n2. Overview\nText two.\n";
    const sections = specSections(text);
    expect(sections.map((section) => [section.id, section.title])).toEqual([
      ["section-1", "Start"],
      ["section-2", "1. Purpose"],
      ["section-3", "2. Overview"],
    ]);
    expect(sections[1]!.text).toBe("1. Purpose\nText one.\n");
    expectEveryCharacterOnce(text, sections);
  });

  it("joins a first part with no content to the first section", () => {
    const pdfText = "Page 1\n1. Purpose\nText one.\n\nPage 2\n2. Overview\nText two.";
    expect(titles(pdfText)).toEqual(["1. Purpose", "2. Overview"]);
    expect(specSections(pdfText)[0]!.start).toBe(0);
    expectEveryCharacterOnce(pdfText, specSections(pdfText));

    const docxText = "# submission.docx\n\n## 1. Purpose\n\nText one.";
    expect(titles(docxText)).toEqual(["1. Purpose"]);
    expectEveryCharacterOnce(docxText, specSections(docxText));
  });

  it("reads Markdown headings, bold headings, and plain heading lines the same way", () => {
    expect(titles("# 1. Purpose\ntext\n### 1.1 Scope ###\ntext")).toEqual(["1. Purpose", "1.1 Scope"]);
    expect(titles("**1. Purpose**\ntext\n__1.1 Scope__\ntext")).toEqual(["1. Purpose", "1.1 Scope"]);
    expect(titles("1.   Purpose\ntext\n1.1\tScope   of  cover\ntext")).toEqual(["1. Purpose", "1.1 Scope of cover"]);
  });

  it("does not split at a line that is not a heading", () => {
    const text = [
      "1. Purpose",
      "  2. An indented line",
      "2. lower case start",
      "2. A sentence that ends with a full stop.",
      "2. A line that ends with a colon:",
      "| 2. Table | cell |",
      "2026 Renewal terms",
      "2.1.",
      "Page 2",
      `2. ${"A".repeat(120)}`,
      "2. Overview",
    ].join("\n");
    expect(titles(text)).toEqual(["1. Purpose", "2. Overview"]);
    expectEveryCharacterOnce(text, specSections(text));
  });

  it("keeps the numbers of the headings in outline order", () => {
    // A numbered list under 3 restarts at 1. Its items are not headings. A step two levels deeper is not a heading.
    const text = ["1. Purpose", "2. Overview", "2.1 Policy", "2.1.1.1 Too deep", "3. Cover", "1. First item", "2. Second item", "3.1 Buildings", "4. Claims", "6. Endorsements"].join("\n");
    expect(titles(text)).toEqual(["1. Purpose", "2. Overview", "2.1 Policy", "3. Cover", "3.1 Buildings", "4. Claims", "6. Endorsements"]);
  });

  it("keeps every character with Windows line ends", () => {
    const text = "Title\r\n1. Purpose\r\nText.\r\n2. Overview\r\nText.\r\n";
    expect(titles(text)).toEqual(["Start", "1. Purpose", "2. Overview"]);
    expectEveryCharacterOnce(text, specSections(text));
  });

  it("gives the same titles for the Markdown text and each form of a converted DOCX", () => {
    for (const text of [specMarkdown(), specDocxData("atx"), specDocxData("bold"), specDocxData("plain")]) {
      expect(titles(text)).toEqual(SPEC_TITLES);
      expectEveryCharacterOnce(text, specSections(text));
    }
  });
  it("keeps a numbered list under heading 1 in its section, in each heading form", () => {
    const list = ["1. Broker enters", "2. Broker gets a quote", "3. Broker binds"];
    const forms = {
      atx: ["## 1. Purpose", ...list, "## 2. Overview", "Text."],
      bold: ["**1. Purpose**", ...list, "**2. Overview**", "Text."],
      plain: ["1. Purpose", ...list.map((item) => `   ${item}`), "2. Overview", "Text."],
    };
    for (const lines of Object.values(forms)) {
      const text = lines.join("\n");
      expect(titles(text)).toEqual(["1. Purpose", "2. Overview"]);
      expect(specSections(text)[0]!.text).toContain("3. Broker binds");
      expectEveryCharacterOnce(text, specSections(text));
    }
  });

  it("takes a plain list at the first column as headings when its numbers continue the outline (a known limit)", () => {
    expect(titles(["1. Purpose", "1. Broker enters", "2. Broker gets a quote", "2. Overview"].join("\n"))).toEqual(["1. Purpose", "2. Broker gets a quote"]);
  });

  it("uses the # headings when no heading has a number", () => {
    const text = "# submission.docx\n\n# Synthetic Specification\n\nIntro.\n\n## Purpose\n\nText one.\n\n## Overview\n\nText two.";
    expect(titles(text)).toEqual(["Synthetic Specification", "Purpose", "Overview"]);
    expect(specSections(text)[0]!.start).toBe(0);
    expectEveryCharacterOnce(text, specSections(text));
  });

  describe("a # heading with no number between numbered headings", () => {
    const BOATS = "# Boat scheme\n\nIntro.\n\n## Part 1. Boats\n\n### 1.1 Hull\n\nHull text.\n\n";

    it("starts its own section when text is directly under it and no lower heading", () => {
      const text = `${BOATS}## Part 2. Boats we refuse\n\n- A boat with no engine.\n\n## Part 3. Reminders\n\nCheck the berth.\n\n## Part 4. Crew\n\n### 4.1 Skipper\n\nCrew text.\n`;
      const sections = specSections(text);
      expect(sections.map(({ title }) => title)).toEqual(["Start", "1.1 Hull", "Part 2. Boats we refuse", "Part 3. Reminders", "4.1 Skipper"]);
      expect(sections[1]!.text).not.toContain("engine");
      expect(sections[2]!.text).toContain("A boat with no engine.");
      expectEveryCharacterOnce(text, sections);
    });

    it("stays in the section before it when it has a lower heading or no text", () => {
      expect(titles(`${BOATS}## Part 2. Crew\n\nIntro of the crew.\n\n### 2.1 Skipper\n\nText.`)).toEqual(["Start", "1.1 Hull", "2.1 Skipper"]);
      expect(titles(`${BOATS}## Part 2. Crew\n\n## Part 3. Sails\n\nText.`)).toEqual(["Start", "1.1 Hull", "Part 3. Sails"]);
    });

    it("stays with its subject at the level of the numbered heading before it", () => {
      expect(titles("## 1. Boats\n\n### 1.1 Hull\n\nText.\n\n### Hull answers\n\n- Steel\n- Timber\n\n### 1.2 Engine\n\nText.")).toEqual(["1. Boats", "1.1 Hull", "1.2 Engine"]);
      expect(titles("## 1. Boats\n\nText.\n\n## Table 1: classes of hull\n\n| a | b |\n| --- | --- |\n| x | y |\n\n## 2. Crew\n\nText.")).toEqual(["1. Boats", "2. Crew"]);
    });

    it("stays in its section when it is a lower heading of that section, or before the first number", () => {
      expect(titles(`${BOATS}#### Note\n\nA note about the hull.\n\n### Mast\n\nMast text.`)).toEqual(["Start", "1.1 Hull"]);
      // Part 2 is another heading, so what is under it is not under 1.1.
      expect(titles(`${BOATS}## Part 2. Crew\n\n### Overview\n\nCrew text.\n\n### 2.1 Skipper\n\nText.`)).toEqual(["Start", "1.1 Hull", "Overview", "2.1 Skipper"]);
      expect(titles("## Welcome\n\nText.\n\n## 1. Boats\n\nText.")).toEqual(["Start", "1. Boats"]);
    });
  });

  it("accepts a no-break space after the number", () => {
    expect(titles("1.\u00a0Purpose\ntext\n2.\u00a0\u00a0Wide\u00a0 title\ntext")).toEqual(["1. Purpose", "2. Wide title"]);
  });

  it("gives no Start for the Metadata section and the headings of the convert route", () => {
    const text = pdfDataWithMetadata(["1. Purpose\nText one.\n2. Overview\nText two."]);
    expect(titles(text)).toEqual(["1. Purpose", "2. Overview"]);
    expect(specSections(text)[0]!.start).toBe(0);
    expectEveryCharacterOnce(text, specSections(text));
  });

  it("notes a long text that gives only the section Start", () => {
    const long = `${"A plain line with no heading.\n".repeat(Math.ceil(START_ONLY_NOTE_CHARACTERS / 20))}`;
    expect(startOnly(long, specSections(long))).toBe(true);
    const short = "A plain line with no heading.\n";
    expect(startOnly(short, specSections(short))).toBe(false);
    const numbered = `1. Purpose\n${long}`;
    expect(startOnly(numbered, specSections(numbered))).toBe(false);
    // A heading with the word "Start" is a heading.
    const named = `# Start\n${long}`;
    expect(specSections(named)).toHaveLength(1);
    expect(startOnly(named, specSections(named))).toBe(false);
  });
});
