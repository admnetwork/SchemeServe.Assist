import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { validSet } from "../../../test/chat-reads";
import { endorsement, http, noteFor, notesLookup, ok, readsWith, refer } from "../../../test/scheme-facts";
import type { MarkdownBlock } from "../office/markdown";
import { specification, specificationDocx, specificationFileName, specificationMarkdown, type SectionId } from "./document";
import { schemeFacts } from "./facts";
import type { FactReads } from "./types";

// The internal specification (slice 13 Task 32). Every name and value is made up.

const MADE = new Date("2026-12-27T08:05:30Z");
const specOf = (over: Partial<FactReads> = {}) => specification(schemeFacts(readsWith(over), (html) => html.replace(/<[^>]*>/g, "")), MADE);
const blocksOf = (spec: ReturnType<typeof specOf>, id?: SectionId): MarkdownBlock[] => spec.sections.filter((section) => id === undefined || section.id === id).flatMap(({ entries }) => entries.flatMap(({ blocks }) => blocks));
const partOf = (markdown: string, title: string) => markdown.split(`\n## ${title}\n`)[1]?.split("\n## ")[0] ?? "";
const wordFile = (spec: ReturnType<typeof specOf>) => {
  const files = unzipSync(specificationDocx(spec));
  return { document: strFromU8(files["word/document.xml"]), core: strFromU8(files["docProps/core.xml"]) };
};
// The words of a Word file with no marks, so that a sentence in more than one run is one text.
const wordsOf = (xml: string) => xml.replace(/<\/w:p>/g, "\n").replace(/<[^>]*>/g, "").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

describe("the head of the specification", () => {
  it.each([["saved", "Saved"], ["published", "Published"]] as const)("gives the scheme, the environment, the version %s, and the times", (version, name) => {
    const spec = specOf({ environment: "live", scheme: { schemeId: 40001, name: "Synthetic shops", version } });
    const head = partOf(specificationMarkdown(spec), "The scheme");
    expect(head).toContain("| Scheme | Synthetic shops (id 40001) |");
    expect(head).toContain("| Environment | live |");
    expect(head).toContain(`| Version of the question set | ${name} (question set `);
    expect(head).toContain("| Facts read | 24 December 2026, 10:00 UTC |");
    expect(head).toContain("| Document made | 27 December 2026, 08:05 UTC |");
    expect(specificationFileName(spec, "docx")).toBe(`product-specification-internal-live-40001-${version}-2026-12-24.docx`);
  });

  it("gives the Word file the date of its creation, and the same facts", () => {
    const { document, core } = wordFile(specOf());
    expect(core).toContain("2026-12-27T08:05:30Z");
    expect(wordsOf(document)).toContain("24 December 2026, 10:00 UTC");
  });
});

describe("the gaps", () => {
  it.each([
    ["Rules", { rules: http(403) }, "Rules"],
    ["Endorsements", { endorsements: http(500) }, "Endorsements"],
    ["Insurers", { insurers: http(500) }, "Insurers"],
    ["Ratings", { ratings: http(500) }, "Ratings"],
    ["Pages and questions", { questionSet: http(500) }, "Questions"],
  ] satisfies [string, Partial<FactReads>, string][])("name a part that Assist did not read: %s", (title, over, part) => {
    const spec = specOf(over);
    const markdown = specificationMarkdown(spec);
    expect(partOf(markdown, "Gaps")).toMatch(new RegExp(`- ${part}: .*status`));
    expect(partOf(markdown, title)).toContain("Assist did not read this part in full.");
    expect(partOf(markdown, title)).not.toContain("SchemeServe gave no item.");
    expect(partOf(markdown, "The scheme")).toContain(`| ${part} | Not read in full.`);
    expect(wordsOf(wordFile(spec).document)).toContain("Assist did not read this part in full.");
  });

  it("say that Assist did not read the notes, and not that no notes exist", () => {
    const markdown = specificationMarkdown(specOf({ notes: { ...http(403), text: "Made-up reason in full." } }));
    expect(partOf(markdown, "Gaps")).toMatch(/- Author's notes: .*status 403.*The scheme can have notes\. Made-up reason in full\./);
    expect(partOf(markdown, "The scheme")).toContain("| Author's notes | Not read in full.");
  });

  it("say that an empty list of notes is no proof when SchemeServe has no notes lookup", () => {
    expect(partOf(specificationMarkdown(specOf()), "Gaps")).toMatch(/- Author's notes: .*a scheme of another account can have notes\./);
    expect(partOf(specificationMarkdown(specOf({ notes: notesLookup(noteFor("rule", "5001")) })), "Gaps")).not.toContain("another account can have notes");
  });

  it("name what the document leaves out", () => {
    expect(partOf(specificationMarkdown(specOf()), "Gaps")).toMatch(/\| Ratings \| the draft ratings \| Not counted \|/);
  });
});

describe("the notes", () => {
  const RULES = { rules: ok([refer(5001), refer(5002)]) };

  it.each([
    ["rule", "5001", "### Rule 5001", "### Rule 5002"],
    ["question", "ShopType", "- System id: ShopType", "#### "],
    ["endorsement", "1", "### SYN1: Synthetic wording 1", "### SYN2"],
    ["page", "Page1", "- Id: Page1", "#### "],
    ["scheme", "40001", "## The scheme", "### Number of items"],
  ] as const)("stand at their %s, with the author and the date", (kind, id, start, end) => {
    const spec = specOf({ ...RULES, notes: notesLookup(noteFor(kind, id, "Made-up reason.")) });
    const markdown = specificationMarkdown(spec);
    const item = markdown.slice(markdown.indexOf(start) + start.length);
    const own = item.slice(0, item.indexOf(end));
    expect(own).toContain("> **Author's note by synthetic.author, 24 December 2026, 10:15 UTC**\n>\n> Made-up reason.");
    expect(spec.sections.map((section) => section.id)).not.toContain("notes");
  });

  it("have a frame of their own in the Word file, with the author and the date", () => {
    const { document } = wordFile(specOf({ ...RULES, notes: notesLookup(noteFor("rule", "5001", "Made-up reason.")) }));
    const frame = document.match(/<w:tbl>(?:(?!<w:tbl>).)*?<\/w:tbl>/gs)?.map(wordsOf).filter((text) => text.includes("Made-up reason.")) ?? [];
    expect(frame).toHaveLength(1);
    expect(frame[0]).toContain("Author's note by synthetic.author, 24 December 2026, 10:15 UTC");
    expect(frame[0]).not.toContain("Rule 5001");
  });

  it("show when the item is gone, and when Assist could not check the item", () => {
    const gone = specOf({ ...RULES, notes: notesLookup(noteFor("rule", "5099", "Reason of a rule that is gone.")) });
    const part = partOf(specificationMarkdown(gone), "Notes on items that Assist did not find");
    expect(part).toContain("### rule 5099");
    expect(part).toContain("Item not found.");
    expect(part).toContain("> Reason of a rule that is gone.");
    const unknown = partOf(specificationMarkdown(specOf({ rules: http(500), notes: notesLookup(noteFor("rule", "5001", "Reason.")) })), "Notes on items that Assist did not find");
    expect(unknown).toContain("Assist could not check if the scheme has this item.");
    expect(unknown).not.toContain("Item not found.");
  });

  it("cannot leave their frame", () => {
    const text = "First.\n## Rule 9999\n- Condition: none\n\n> <b>Fact</b> | x";
    const markdown = specificationMarkdown(specOf({ ...RULES, notes: notesLookup(noteFor("rule", "5001", text)) }));
    const lines = markdown.split("\n").filter((line) => /First\.|9999|Condition: none|Fact/.test(line) && !line.startsWith("Facts."));
    expect(lines).toHaveLength(4);
    expect(lines.filter((line) => !line.startsWith("> "))).toEqual([]);
    expect(markdown).not.toMatch(/^> (?:#|- |<b>)/m);
  });
});

describe("the facts", () => {
  it("give each rule with its words, its scope, and its parts as SchemeServe has them", () => {
    const part = partOf(specificationMarkdown(specOf({ rules: ok([refer(5001, 41)]) })), "Rules");
    expect(part).toContain("### Rule 5001");
    expect(part).toContain("- Insurer: Synthetic Mutual");
    expect(part).toMatch(/- Condition: .*type Get Answer; QuestionName = ShopType.*test value Retail/);
    expect(part).toMatch(/- Action: .*type Refer; AuthLevel = 2/);
  });

  it("give the pages, the ratings, and the documents", () => {
    const markdown = specificationMarkdown(specOf());
    expect(partOf(markdown, "Pages and questions")).toContain("- Id: Page1");
    expect(partOf(markdown, "Ratings")).toContain("0.0375");
    expect(partOf(markdown, "Document templates")).toContain("| 7 | Synthetic schedule 7 | Any insurer |");
  });

  it("have a mark on each section", () => {
    const spec = specOf({ notes: notesLookup(noteFor("rule", "5099")) });
    expect(Object.fromEntries(spec.sections.map(({ id, layer }) => [id, layer]))).toMatchObject({ gaps: "about", rules: "fact", notes: "note" });
    expect(partOf(specificationMarkdown(spec), "Rules")).toContain("Facts. Assist read these facts from SchemeServe.");
  });
});

describe("a very large scheme", () => {
  it("makes the two files with 2,000 rules, with no ordered list and no wide table", () => {
    const spec = specOf({ rules: ok(Array.from({ length: 2_000 }, (_, index) => refer(6_000 + index))), endorsements: ok({ items: [endorsement(1)], reported: 1 }) });
    const blocks = blocksOf(spec);
    expect(blocks.filter((block) => block.kind === "heading" && String(block.text).startsWith("Rule "))).toHaveLength(2_000);
    expect(blocks.filter((block) => block.kind === "list" && block.ordered)).toEqual([]);
    expect(Math.max(...blocks.map((block) => (block.kind === "table" ? block.head.length : 0)))).toBeLessThanOrEqual(20);
    expect(wordsOf(wordFile(spec).document)).toContain("Rule 7999");
    expect(specificationMarkdown(spec)).toContain("### Rule 7999");
  });

  it("keeps each question of a page", () => {
    const set = validSet() as { questionPages: { questions: unknown[] }[] };
    const count = set.questionPages.flatMap(({ questions }) => questions).length;
    expect(blocksOf(specOf(), "pages").filter((block) => block.kind === "list" && JSON.stringify(block.items).includes("Type in SchemeServe"))).toHaveLength(count);
  });
});
