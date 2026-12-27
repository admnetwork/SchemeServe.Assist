import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { validSet } from "../../../test/chat-reads";
import { endorsement, http, noteFor, notesLookup, ok, rawRating, readsWith, refer } from "../../../test/scheme-facts";
import type { MarkdownBlock } from "../office/markdown";
import { specification, specificationDocx, specificationFileName, specificationMarkdown, type SectionId } from "./document";
import { schemeFacts } from "./facts";
import type { Fact, FactKind, FactOf, FactReads, SchemeFacts } from "./types";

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
    expect(head).toContain("| Read started | 24 December 2026, 10:00 UTC |");
    expect(head).toContain("| Read ended | 27 December 2026, 08:05 UTC |");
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

  it("name what the document leaves out, with each item that lost a part", () => {
    const gaps = partOf(specificationMarkdown(specOf({ questionSet: ok({ ...(validSet() as object), newField: 1 }), endorsements: ok({ items: [endorsement(1, 0, { madeUpField: "x" })], reported: 1 }) })), "Gaps");
    expect(gaps).toMatch(/\| Ratings \| the draft ratings \| Not counted \|/);
    expect(gaps).toMatch(/\| Questions \| validators \| 1 \| Items: page Page1 \|/);
    expect(gaps).toMatch(/\| Endorsements \| fields that Assist does not know: madeUpField \| 1 \| .*Items: endorsement 1 \|/);
    expect(gaps).not.toContain("The product specification and the scheme tables do not have it");
  });

  it("say that a rule can show a condition that a person deleted", () => {
    expect(partOf(specificationMarkdown(specOf()), "Gaps")).toContain("- Rules: SchemeServe does not mark a deleted condition. So a rule here can show a condition that a person deleted.");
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
    const part = partOf(specificationMarkdown(gone), "Notes with no item in this document");
    expect(part).toContain("### rule 5099");
    expect(part).toContain("Item not found.");
    expect(part).toContain("> Reason of a rule that is gone.");
    const unknown = partOf(specificationMarkdown(specOf({ rules: http(500), notes: notesLookup(noteFor("rule", "5001", "Reason.")) })), "Notes with no item in this document");
    expect(unknown).toContain("Assist does not know if the scheme has it.");
    expect(unknown).not.toContain("Item not found.");
  });

  it.each([
    ["a question that only the Saved version can have", { scheme: { schemeId: 40001, name: "Synthetic shops", version: "published" }, notes: notesLookup(noteFor("question", "OnlySaved")) }],
    ["a rule, with an empty list of rules", { rules: ok([]), notes: notesLookup(noteFor("rule", "5001")) }],
    ["an endorsement, with an empty list of endorsements", { endorsements: ok({ items: [], reported: 0 }), notes: notesLookup(noteFor("endorsement", "1")) }],
    ["an endorsement of a scheme of another account", { questionSet: ok({ ...(validSet() as object), riskGroups: [] }), notes: notesLookup(noteFor("endorsement", "99")) }],
  ] satisfies [string, Partial<FactReads>][])("do not say that the item is gone when Assist cannot know it: %s", (_label, over) => {
    const part = partOf(specificationMarkdown(specOf(over)), "Notes with no item in this document");
    expect(part).toContain("> Made-up reason");
    expect(part).toContain("Assist does not know if the scheme has it.");
    expect(part).not.toContain("does not have this item now");
  });

  it("say that a question is gone when the Saved version does not have it", () => {
    expect(partOf(specificationMarkdown(specOf({ notes: notesLookup(noteFor("question", "OldQuestion")) })), "Notes with no item in this document")).toContain("The scheme does not have this item now.");
  });

  it("point to the first place of a question that is on two pages", () => {
    const set = validSet() as { questionPages: { questionPageId: string; questions: { formName: string }[] }[] };
    set.questionPages[2].questions = [set.questionPages[0].questions.find(({ formName }) => formName === "ShopType")!];
    const part = partOf(specificationMarkdown(specOf({ questionSet: ok(set), notes: notesLookup(noteFor("question", "ShopType", "Made-up reason.")) })), "Pages and questions");
    expect(part.split("> Made-up reason.")).toHaveLength(2);
    expect(part.split("- System id: ShopType\n")).toHaveLength(3);
    expect(part.split("- System id: ShopType\n")[2]).toContain("The author's note on this question is at its first place, on the page “Shop details” (Page1).");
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

  it("keep the conditions and the actions of a rating row apart", () => {
    const item = (parameter: string, value: string) => ({ name: "Answer", parameter, value });
    const record = rawRating(901, [item("ShopType", "Retail"), item("StockItems", "Tools")], [{ name: "SetRate", value: "0.0375" }, { name: "SetFee", value: "12.5" }]);
    const spec = specOf({ ratingRecords: new Map([[901, ok(record)]]) });
    expect(partOf(specificationMarkdown(spec), "Ratings")).toContain("| 1 | 1 | Answer ShopType = Retail; Answer StockItems = Tools | SetRate = 0.0375; SetFee = 12.5 |");
    expect(wordFile(spec).document).toMatch(/Answer ShopType = Retail;<\/w:t><w:br\/><w:t[^>]*>Answer StockItems = Tools</);
  });

  it("say that a rating has no rows", () => {
    const record = { ...rawRating(901, [], []), tables: [] };
    expect(partOf(specificationMarkdown(specOf({ ratingRecords: new Map([[901, ok(record)]]) })), "Ratings")).toContain("- Rows: None.");
    expect(partOf(specificationMarkdown(specOf()), "Ratings")).not.toContain("- Rows: None.");
  });

  it("say that all the conditions must be true, for a rule with no words", () => {
    const rule = refer(5001);
    const unknown = { ...rule, conditions: rule.conditions.map((condition) => ({ ...condition, conditionTypeName: "Made Up Type" })) };
    expect(partOf(specificationMarkdown(specOf({ rules: ok([unknown]) })), "Rules")).toMatch(/- In words: .*All its conditions must be true\. Read its parts\./);
    expect(partOf(specificationMarkdown(specOf({ rules: ok([rule]) })), "Rules")).not.toContain("All its conditions must be true.");
  });

  it("have the same number in the title of a section as its items", () => {
    const { sections } = specOf();
    const counted = sections.filter(({ count }) => count !== undefined);
    expect(counted.map(({ id }) => id)).toContain("pages");
    expect(counted.map(({ id, count }) => [id, count])).toEqual(counted.map(({ id, entries }) => [id, entries.reduce((sum, { items }) => sum + items, 0)]));
    expect(sections.find(({ id }) => id === "pages")).toMatchObject({ count: 5, unit: "questions" });
  });

  it("have a mark on each section", () => {
    const spec = specOf({ notes: notesLookup(noteFor("rule", "5099")) });
    expect(Object.fromEntries(spec.sections.map(({ id, layer }) => [id, layer]))).toMatchObject({ gaps: "about", rules: "fact", notes: "note" });
    expect(partOf(specificationMarkdown(spec), "Rules")).toContain("Facts. Assist read these facts from SchemeServe.");
  });
});

describe("a very large scheme", () => {
  it("makes the two files with 2,000 rules and 1,500 questions, with no ordered list and no wide table", () => {
    const set = validSet() as { questionPages: { questions: object[] }[] };
    const [page] = set.questionPages;
    const questionPages = Array.from({ length: 30 }, (_, at) => ({ ...page, questionPageId: `Page${at}`, questionTriggers: [], questions: Array.from({ length: 50 }, (_unused, index) => ({ ...page.questions[0], formName: `Q${at}x${index}` })) }));
    const spec = specOf({ questionSet: ok({ ...set, questionPages }), rules: ok(Array.from({ length: 2_000 }, (_, index) => refer(6_000 + index))), endorsements: ok({ items: [endorsement(1)], reported: 1 }) });
    const blocks = blocksOf(spec);
    expect(blocks.filter((block) => block.kind === "heading" && String(block.text).startsWith("Rule "))).toHaveLength(2_000);
    expect(spec.sections.find(({ id }) => id === "pages")?.count).toBe(1_500);
    expect(blocks.filter((block) => block.kind === "list" && block.ordered)).toEqual([]);
    expect(Math.max(...blocks.map((block) => (block.kind === "table" ? block.head.length : 0)))).toBeLessThanOrEqual(20);
    const words = wordsOf(wordFile(spec).document);
    const markdown = specificationMarkdown(spec);
    for (const text of ["Rule 6000", "Rule 7999", "System id: Q0x0", "System id: Q29x49"]) {
      expect(words).toContain(text);
      expect(markdown).toContain(text);
    }
  });

  it("keeps each question of a page", () => {
    const set = validSet() as { questionPages: { questions: unknown[] }[] };
    const count = set.questionPages.flatMap(({ questions }) => questions).length;
    expect(blocksOf(specOf(), "pages").filter((block) => block.kind === "list" && JSON.stringify(block.items).includes("Type in SchemeServe"))).toHaveLength(count);
  });
});

// Each field of each kind of fact, with a value that no other field has. A new field does not compile here until it has a value.
type Full<T> = T extends readonly (infer Item)[] ? readonly Full<Item>[] : T extends object ? { readonly [Key in keyof T]-?: Full<Exclude<T[Key], undefined>> } : T;
let planted = 0;
const word = () => `planted${++planted}x`;
const number = () => 910_000 + ++planted;
const control = () => ({
  ...{ name: word(), text: word(), type: word(), required: true, readOnly: true as const, quoteTypes: [word(), word()], options: [word(), { key: word(), value: word() }] },
  ...{ lookup: word(), help: word(), info: word(), linkText: word(), minDays: number(), maxDays: number(), minMonths: number(), maxMonths: number(), minYears: number(), maxYears: number() },
  ...{ minDateOffset: number(), maxDateOffset: number(), includeTime: true as const, maxWordLength: number(), uploadTypes: word() },
});
const rulePart = () => ({ type: word(), words: word(), noWords: true as const, parameters: [{ name: word(), value: word() }], withheld: true as const });
const ratingItem = () => ({ name: word(), parameter: word(), value: word(), rangeMin: number(), rangeMax: number(), withheld: true as const });
const FULL: { [Kind in FactKind]: Full<FactOf<Kind>["data"]> } = {
  scheme: { schemeId: number(), name: word(), version: "saved", questionSetId: number() },
  insurer: { insurerId: number(), name: word(), onScheme: true },
  page: { id: word(), title: word(), kind: "calculation", isPostQuote: true, quoteTypes: [word()] },
  question: { ...control(), terms: ["90-Day"], maxPageLimit: number(), maxQuestionsPerPage: number(), columns: [{ ...control(), includeHour: true }], page: word(), riskGroup: word() },
  trigger: { action: word(), targetKind: "question", target: word(), page: word(), conditions: [{ question: word(), comparison: word(), value: word(), valueType: word(), parameter: word(), column: number(), withheld: true }], hidden: true },
  "risk-group": { name: word(), reportName: word(), isAddOn: true },
  "default-insurer": { insurerId: number(), insurer: word() },
  charge: { name: word(), systemId: word(), type: word(), basis: word(), riskGroup: word(), coverColumn: word(), insurer: word(), value: number() },
  rule: { ruleId: number(), words: word(), insurer: word(), recordType: word(), status: word(), priority: number(), on: true, position: number(), withheld: true, conditions: [{ ...rulePart(), operator: word(), testValue: word() }], actions: [rulePart()] },
  endorsement: { id: number(), code: word(), title: word(), type: word(), insurer: word(), body: word() },
  document: { id: number(), name: word(), insurer: word() },
  lookup: { id: number(), name: word() },
  rating: { ratingId: number(), insurer: word(), riskGroup: word(), recordTypes: [word()], from: word(), to: word(), factors: [{ kind: "condition", name: word(), questions: [word()], withheld: true }] },
  "rating-values": { ratingId: number(), rows: [{ table: number(), row: number(), conditions: [ratingItem()], actions: [ratingItem()] }] },
  note: { state: "gone", name: word(), text: word(), author: word(), savedAt: "2026-12-24T10:15Z" },
};

// The fields with no value of their own, and the text that shows each one.
const SHOWN_AS: Record<string, string> = {
  "scheme.version": "Saved (question set",
  "insurer.onScheme": "On the scheme",
  "page.kind": "Kind: calculation",
  "page.isPostQuote": "After the quote: Yes",
  "question.required": "Required: Yes",
  "question.readOnly": "Read only: Yes",
  "question.includeTime": "Includes the time: Yes",
  "question.columns.required": "Required: Yes;",
  "question.columns.readOnly": "Read only: Yes;",
  "question.columns.includeTime": "Includes the time: Yes;",
  "question.columns.includeHour": "Includes the hour: Yes",
  "trigger.targetKind": "the question",
  "trigger.hidden": "Hidden: the editor of SchemeServe hides",
  "trigger.conditions.withheld": "Assist held back a part)",
  "risk-group.isAddOn": "Add-on: Yes",
  "rule.on": "State: On",
  "rule.withheld": "Assist held back a part, because",
  "rule.conditions.withheld": "Condition: Assist held back a part, because",
  "rule.conditions.noWords": "Condition: Assist has no words for this part.",
  "rule.actions.withheld": "Action: Assist held back a part, because",
  "rule.actions.noWords": "Action: Assist has no words for this part.",
  "rating.factors.kind": "Condition: planted",
  "rating.factors.withheld": "Assist held back a part, because",
  "rating-values.rows.conditions.withheld": "(Assist held back a part);",
  "rating-values.rows.actions.withheld": "(Assist held back a part)",
  "note.state": "Item not found.",
  "note.savedAt": "24 December 2026, 10:15 UTC",
};
// Left out on purpose: the place of the item in the document gives the same thing.
const NOT_SHOWN = ["question.page", "rating-values.ratingId"];

const leavesOf = (value: unknown, path: string): [string, string][] =>
  Array.isArray(value) ? value.flatMap((item) => leavesOf(item, path)) : typeof value === "object" && value !== null ? Object.entries(value).flatMap(([key, item]) => leavesOf(item, `${path}.${key}`)) : [[path, String(value)]];
const without = (value: unknown, keys: readonly string[]): unknown =>
  Array.isArray(value) ? value.map((item) => without(item, keys)) : typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)).map(([key, item]) => [key, without(item, keys)])) : value;

describe("each field of each fact", () => {
  // A part that code held back, or that has no words, shows no words. So each fact is there with and without these marks.
  const variants = [["withheld", "noWords", "hidden"], ["withheld", "hidden"], []];
  const twoItems = (kind: string, data: unknown) => (kind === "rating-values" ? { ...FULL["rating-values"], rows: FULL["rating-values"].rows.map((row) => ({ ...row, conditions: [...row.conditions, ...row.conditions] })) } : data);
  const facts = variants.flatMap((keys) => Object.entries(FULL).map(([kind, data]) => ({ kind, source: { kind: kind === "note" ? "rule" : kind, id: "7" }, mark: { insurer: "any" }, data: without(twoItems(kind, data), keys) }) as unknown as Fact));
  const base = schemeFacts(readsWith(), (html) => html);
  const spec = specification({ ...base, facts } satisfies SchemeFacts, MADE);
  const texts = { Markdown: specificationMarkdown(spec).replace(/\\(.)/g, "$1"), DOCX: wordsOf(wordFile(spec).document) };
  const fields = Object.entries(FULL).flatMap(([kind, data]) => leavesOf(data, kind));

  it.each(["Markdown", "DOCX"] as const)("is in the %s, or on the list of the fields that the document leaves out", (format) => {
    const missing = fields.filter(([path, value]) => !texts[format].includes(SHOWN_AS[path] ?? value)).map(([path]) => path);
    expect(missing).toEqual(NOT_SHOWN);
  });

  it("has no old line in the lists of this test", () => {
    const paths = new Set(fields.map(([path]) => path));
    expect([...Object.keys(SHOWN_AS), ...NOT_SHOWN].filter((path) => !paths.has(path))).toEqual([]);
  });
});

describe("markup and control characters", () => {
  const HOSTILE = "A <b>x</b> | [l](https://example.com) *y* ~~z~~ &lt; \u0001\u001B `c`\n## Fake";
  const change = (kind: FactKind, field: string) => {
    const base = schemeFacts(readsWith({ notes: notesLookup(noteFor("rule", "5001")), rules: ok([refer(5001)]) }), (html) => html);
    let isDone = false;
    const facts = base.facts.map((fact) => (fact.kind !== kind || isDone ? fact : ((isDone = true), { ...fact, data: { ...fact.data, [field]: HOSTILE } } as Fact)));
    return specification({ ...base, facts }, MADE);
  };

  it.each([
    ["a question text", "question", "text"],
    ["a page title", "page", "title"],
    ["a cell of a table", "document", "name"],
    ["the name of an author", "note", "author"],
  ] as const)("stay text in the two files, in %s", (_label, kind, field) => {
    const spec = change(kind, field);
    const markdown = specificationMarkdown(spec);
    expect(markdown).toContain("A \\<b\\>x\\</b\\> \\| \\[l\\](https://example.com) \\*y\\* \\~\\~z\\~\\~ \\&lt; \uFFFD\uFFFD \\`c\\` \\#\\# Fake");
    expect(markdown).not.toMatch(/^#+ Fake/m);
    expect(markdown).not.toMatch(/[\u0000-\u0009\u000B-\u001F]/);
    const { document } = wordFile(spec);
    expect(document).toContain("A &lt;b&gt;x&lt;/b&gt; | [l](https://example.com) *y* ~~z~~ &amp;lt; \uFFFD\uFFFD `c`</w:t><w:br/>");
    expect(document).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
  });
});
