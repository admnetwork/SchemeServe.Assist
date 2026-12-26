import { describe, expect, it } from "vitest";
import { divideText } from "../spec-divide";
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
    ["Standard policy endorsements", "endorsement"],
    ["Endorsement wording", "endorsement"],
    ["Soft warnings", "warning"],
    ["Risks we decline", "decline"],
    ["Referral rules - property", "referral"],
    ["Property referral rules", "referral"],
    ["Mandatory endorsements", "endorsement"],
    ["Special endorsements", "endorsement"],
    ["Auto decline rules", "decline"],
    ["Broker referral rules", "referral"],
    ["Referral thresholds", "referral"],
  ])("places the heading %s", (title, kind) => {
    expect(kindsOf(title)).toEqual([[kind]]);
  });

  it.each(["Appendix B: Endorsements", "Appendix B Endorsements", "APPENDIX 2 - Endorsements", "Section 7: Endorsements", "VII. Endorsements", "7. Appendix B: Endorsements"])("reads the number of the heading %s", (title) => {
    expect(read(`# Dogs\nAsk the name.\n# ${title}\n${table(2)}`).parts.map(({ kinds }) => kinds)).toEqual([["endorsement"]]);
    // A title with a number is not the title of the document.
    expect(read(`# ${title}\n${table(2)}## Triggers\n${table(1)}`).parts.map(({ rows }) => rows)).toEqual([3]);
  });

  it("keeps a section with two kinds as one part, because code cannot count them apart", () => {
    expect(kindsOf("Referral and decline rules")).toEqual([["referral", "decline"]]);
    expect(kindsOf("Referrals, declines & warnings")).toEqual([["referral", "decline", "warning"]]);
  });

  it.each([
    "Underwriting rules", "Previously declined insurance", "Referral questions", "Flood warnings", "Broker reference", "Risks declined by other insurers", "Cover sections and endorsements", "Mid-term endorsements", "Declined?", "Declined", "Referrals?",
    "Existing endorsements", "Pre-existing endorsements", "Endorsements requested", "Endorsements required by the client", "List of endorsements that the client has", "Kennel endorsements", "Kennel endorsements scheme",
    // The client can choose an optional endorsement. A driving licence has endorsement codes. A broker can refer a client.
    "Optional endorsements", "Endorsement codes", "Broker referrals", "Property and endorsements", "Policy and endorsements",
  ])("does not place the heading %s, because it can hold questions", (title) => {
    expect(kindsOf(title)).toEqual([]);
  });

  it("places a section under a heading only when its own heading names no subject", () => {
    const under = (parent: string, ...children: string[]) => read(`1. Dogs\nAsk the name.\n8. ${parent}\n${table(1)}${children.map((child, index) => `8.${index + 1} ${child}\n${table(2)}`).join("")}`).parts;
    expect(under("Endorsements", "Triggers", "Rating factors", "Documents", "Wording")).toEqual([{ kinds: ["endorsement"], rows: 5, items: 0, sectionIds: ["section-2", "section-3", "section-6"] }]);
    expect(under("Referral rules", "Contact details", "Policy", "Questions about cats")).toEqual([{ kinds: ["referral"], rows: 1, items: 0, sectionIds: ["section-2"] }]);
    expect(read(`1. Dogs\nAsk the name.\n2. Decline rules\nDecline these.\n2.1 Criteria\n- Old cats\n- Wild cats\n`).parts).toEqual([{ kinds: ["decline"], rows: 0, items: 2, sectionIds: ["section-2", "section-3"] }]);
  });

  it.each(["Kennel endorsements scheme", "Endorsements", "Endorsements scheme"])("places no section by the title %s of the document", (title) => {
    const text = `# ${title}\nIt is new.\n## Contact details\n${table(1)}## Rules\n${table(1)}# Appendix\nNone.\n`;
    expect(read(text).parts).toEqual([]);
    expect(read(`${text}## Referral rules\n${table(2)}`).parts).toEqual([{ kinds: ["referral"], rows: 2, items: 0, sectionIds: ["section-5"] }]);
  });

  it("does not count a row that is only a title of the rows under it", () => {
    const rowsOf = (rows: string) => read(`1. Referral rules\n| Trigger | Level |\n| --- | --- |\n${rows}`).parts[0]!.rows;
    expect(rowsOf("| Property | |\n| A cat | 9 |\n| Client | |\n| A dog | 9 |\n")).toBe(2);
    // No other cell of these rows has text, so they are the rules.
    expect(rowsOf("| A cat | |\n| A dog | |\n")).toBe(2);
  });
});

describe("the sections that probably need no build", () => {
  const noBuild = (text: string) => read(text).noBuild;

  it("has a purpose or an introduction with paragraphs only", () => {
    expect(noBuild("## 1. Purpose of this Specification\nIt describes a kennel.\n## 2. Introduction\nThe scheme is new.\n## 3. Dogs\nAsk the name.\n")).toEqual(["section-1", "section-2"]);
  });

  it("has a purpose that says what the document describes", () => {
    expect(noBuild("## 1. Purpose\nThis document describes a kennel scheme. It describes what questions should be asked, which dogs should refer or decline, and which endorsements should apply.\n")).toEqual(["section-1"]);
  });

  it.each([
    ["another heading", "## 1. Overview\nThe scheme is new.\n"],
    ["a purpose of something else", "## 1. Purpose of the visit\nBusiness or leisure.\n"],
    ["a question", "## 1. Purpose\nWhat is the kennel for?\n"],
    ["a list", "## 1. Purpose\n- Breeding\n- Boarding\n"],
    ["a table", `## 1. Introduction\n${table(1)}`],
    ["rules", "## 1. Purpose\nThe scheme must refer any kennel over 20 dogs. Decline wolves.\n"],
    ["a rule after a sentence about the document", "## 1. Purpose\nThis document describes which dogs we cover. Wolves are declined.\n"],
    ["a rule after the word which", "## 1. Purpose\nCheck which dogs bite and refer them.\n"],
    ["several short lines", "## 1. Introduction\nName of client\nDate of birth\nNumber of dogs\n"],
    ["one short line", "## 1. Introduction\nName of client\n"],
    ["something to ask", "## 1. About the product\nAsk for the postcode of each property.\n"],
    ["no text", "## 1. Purpose\n## 2. Dogs\nAsk the name.\n"],
  ])("leaves out a section with %s, because the person may want it on a page", (_name, text) => {
    expect(noBuild(text)).toEqual([]);
  });
});

describe("a title that Assist or the model made", () => {
  const LEAD = "This is about the kennel.\n\n";
  const made = (title: string, text: string) => {
    const quote = text.split(" ").slice(0, 4).join(" ");
    const { sections } = divideText(LEAD + text, [{ quote: "This is about", title: "Kennel" }, { quote, title }]);
    expect(sections).toHaveLength(2);
    return notBuilt(sections);
  };

  it("names a part only when the text has the words of the rule too", () => {
    expect(made("Referral rules", "Refer each kennel with more than 20 dogs.\n").parts).toMatchObject([{ kinds: ["referral"], sectionIds: ["section-2"] }]);
    expect(made("Referral rules", "The kennel has a fence and a gate.\n").parts).toEqual([]);
  });

  it.each(["Refer each big kennel. We ask how many dogs it has.\n", "Refer each big kennel. How many dogs does it have?\n", "Refer each big kennel. The broker must tell us the number of dogs.\n", "Refer each big kennel. We need the number of dogs.\n"])("leaves a section that also asks a question in the normal list: %s", (text) => {
    expect(made("Referral rules", text)).toEqual({ parts: [], noBuild: [] });
  });
});
