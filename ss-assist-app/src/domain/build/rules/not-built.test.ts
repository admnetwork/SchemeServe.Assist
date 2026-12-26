import { describe, expect, it } from "vitest";
import { specSections } from "../spec-sections";
import { notBuilt } from "./not-built";

// The parts of a specification that Assist does not build yet (slice 18 Task 2). Synthetic values only.

const table = (rows: number) => `| Ref | Text |\n| --- | --- |\n${Array.from({ length: rows }, (_, index) => `| T${index} | Kennel ${index} |\n`).join("")}`;
const read = (text: string) => notBuilt(specSections(text));
const kindsOf = (title: string) => read(`## 1. ${title}\n${table(2)}`).parts.map(({ kinds }) => kinds);

describe("the parts that Assist does not build yet", () => {
  it("counts the rows of each part, in one order, with every section of the part", () => {
    const text = `## 1. Dogs\nAsk the name.\n## 4. Endorsements\n${table(3)}## 4.1 Endorsement triggers\n${table(2)}## 5. Warnings\n${table(1)}## 6. Decline rules\n${table(4)}## 9. Referral rules\nRefer these.\n${table(5)}`;
    expect(read(text).parts).toEqual([
      { kinds: ["referral"], rows: 5, items: 0, sectionIds: ["section-6"] },
      { kinds: ["decline"], rows: 4, items: 0, sectionIds: ["section-5"] },
      { kinds: ["warning"], rows: 1, items: 0, sectionIds: ["section-4"] },
      { kinds: ["endorsement"], rows: 5, items: 0, sectionIds: ["section-2", "section-3"] },
    ]);
  });

  it.each([
    ["Referrals", "referral"],
    ["Refer", "referral"],
    ["Rules and referrals", "referral"],
    ["Risks to refer to the underwriter", "referral"],
    ["REFERRAL CRITERIA", "referral"],
    ["Automatic declines", "decline"],
    ["Declinature rules", "decline"],
    ["Warning messages", "warning"],
    ["Kennel endorsements", "endorsement"],
    ["Endorsement wording", "endorsement"],
  ])("places the heading %s", (title, kind) => {
    expect(kindsOf(title)).toEqual([[kind]]);
  });

  it("keeps a section with two kinds as one part, because code cannot count them apart", () => {
    expect(kindsOf("Referral and decline rules")).toEqual([["referral", "decline"]]);
    expect(kindsOf("Referrals, declines & warnings")).toEqual([["referral", "decline", "warning"]]);
  });

  it.each(["Underwriting rules", "Previously declined insurance", "Referral questions", "Flood warnings", "Broker reference", "Risks declined by other insurers", "Cover sections and endorsements", "Mid-term endorsements", "Declined?"])("does not place the heading %s", (title) => {
    expect(kindsOf(title)).toEqual([]);
  });

  it("places a section with no such word by the heading that it is under, but not a section of questions", () => {
    const text = `# Referral rules\n${table(1)}## Cats\n${table(2)}## Questions about cats\n${table(3)}# Dogs\n${table(4)}`;
    expect(read(text).parts).toEqual([{ kinds: ["referral"], rows: 3, items: 0, sectionIds: ["section-1", "section-2"] }]);
    expect(read(`1. Decline rules\nDecline these.\n1.1 Cats\n- Old cats\n- Wild cats\n2. Dogs\nAsk the age.\n`).parts).toEqual([{ kinds: ["decline"], rows: 0, items: 2, sectionIds: ["section-1", "section-2"] }]);
  });
});

describe("the sections that need no build", () => {
  const noBuild = (text: string) => read(text).noBuild;

  it("has a purpose or an introduction with paragraphs only", () => {
    expect(noBuild("## 1. Purpose of this Specification\nIt describes a kennel.\n## 2. Introduction\nThe scheme is new.\n## 3. Dogs\nAsk the name.\n")).toEqual(["section-1", "section-2"]);
  });

  it.each([
    ["another heading", "## 1. Overview\nThe scheme is new.\n"],
    ["a purpose of something else", "## 1. Purpose of the visit\nBusiness or leisure.\n"],
    ["a question", "## 1. Purpose\nWhat is the kennel for?\n"],
    ["a list", "## 1. Purpose\n- Breeding\n- Boarding\n"],
    ["a table", `## 1. Introduction\n${table(1)}`],
    ["no text", "## 1. Purpose\n## 2. Dogs\nAsk the name.\n"],
  ])("leaves out a section with %s, because the person may want it on a page", (_name, text) => {
    expect(noBuild(text)).toEqual([]);
  });
});
