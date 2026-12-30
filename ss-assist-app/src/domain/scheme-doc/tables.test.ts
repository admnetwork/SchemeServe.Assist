import { describe, expect, it } from "vitest";
import { rawRule, validSet } from "../../../test/chat-reads";
import { cpuTimer } from "../../../test/cpu-time";
import { endorsement, http, noteFor, notesLookup, ok, readsWith, refer } from "../../../test/scheme-facts";
import { AUTHOR, HARD_INSURERS, INTERNAL_IDS, MUTUAL, OTHERS, stripTags, threeEndorsements, threeFacts, threeRules, threeSet } from "../../../test/three-insurers";
import { columnBack, recordsBack, sheetsOf, type SheetBack } from "../../../test/xlsx-cells";
import type { QuestionSet } from "../question-set/types";
import { schemeFacts } from "./facts";
import { codesOf, insurerVersion, type InsurerChoice } from "./insurer";
import { fieldsOf, keptTexts, notShown, otherInsurerSearch, othersIn, placesOf, placesToSee, xlsxTexts } from "./other-insurer-check";
import { fixedTableTexts, insurerTables, internalTables, TABLE_SHEETS, tableTexts, tablesVersion, tablesXlsx, type TableSheet } from "./tables";
import type { FactReads, SchemeFacts } from "./types";

// The scheme tables as an Excel file (slice 13 Task 46). Each test reads the finished file back. Every name and value is made up.

const MADE = new Date("2026-12-27T08:05:30Z");
const factsWith = (over: Partial<FactReads> = {}) => schemeFacts(readsWith(over), stripTags);
const internal = (over: Partial<FactReads> = {}, sheets: readonly TableSheet[] = TABLE_SHEETS) => sheetsOf(tablesXlsx(internalTables(factsWith(over), MADE, sheets)));
const sheet = (sheets: Map<string, SheetBack>, name: string): SheetBack => {
  const found = sheets.get(name);
  if (found === undefined) throw new Error(`No sheet ${name}`);
  return found;
};
const records = (sheets: Map<string, SheetBack>, name: string) => recordsBack(sheet(sheets, name));
const aboutText = (sheets: Map<string, SheetBack>) => sheet(sheets, "About").rows.map((row) => row.join(" | ")).join("\n");
const aboutLine = (sheets: Map<string, SheetBack>, part: string, item: string) => records(sheets, "About").find((row) => row.Part === part && row.Item === item);

function forInsurer(choice: Partial<InsurerChoice> = {}, over: Partial<FactReads> = {}, sheets: readonly TableSheet[] = TABLE_SHEETS, all: SchemeFacts = threeFacts(over)) {
  const hasValues = choice.ratingValues ?? false;
  const whole = insurerVersion(all, { insurerId: MUTUAL.insurerId, notes: new Set(), ratingValues: false, ...choice });
  const version = tablesVersion(whole);
  const tables = insurerTables(version, MADE, hasValues, all, sheets);
  const fixed = fixedTableTexts(version, MADE, hasValues, all);
  const search = otherInsurerSearch(all, whole, fixed);
  const matches = othersIn(version, all, search);
  const bytes = tablesXlsx(tables);
  return { version, tables, fixed, search, matches, bytes, back: sheetsOf(bytes), texts: [tables.fileName, ...xlsxTexts(bytes)] };
}

describe("the sheets", () => {
  it("are the seven of the spec, each with a header row and a filter over its rows", () => {
    const back = internal({ notes: notesLookup(noteFor("rule", "5001")) });
    expect([...back.keys()]).toEqual(["About", "Questions", "Triggers", "Rules", "Rule parts", "Endorsements", "Notes"]);
    for (const [name, { head, rows, xml }] of back) {
      expect(rows.length, name).toBeGreaterThan(0);
      expect(xml, name).toMatch(new RegExp(`<autoFilter ref="A1:[A-Z]+${rows.length + 1}"/>`));
      expect(new Set(head).size, name).toBe(head.length);
    }
  });

  it("have only the sheets that the person picked, and About names the others", () => {
    const back = internal({}, ["rules", "questions"]);
    expect([...back.keys()]).toEqual(["About", "Questions", "Rules"]);
    expect(aboutLine(back, "Sheet", "Triggers")?.Value).toBe("Not in this file");
    expect(aboutLine(back, "File", "Complete")).toMatchObject({ Value: "No", Details: expect.stringContaining("Triggers, Rule parts, Endorsements, Notes") });
  });

  it("have one row for each question and each table column, with its page", () => {
    const rows = records(internal(), "Questions");
    expect(rows.find((row) => row["Question id"] === "ShopType")).toMatchObject({ "Page id": "Page1", "Page title": "Shop details", Question: "Shop type", Type: "DropDown", Required: "Yes", Options: "Retail; Wholesale", "Risk group": "Main", "Column id": "" });
    expect(rows.filter((row) => row["Question id"] === "StockItems").map((row) => [row["Column id"], row.Type])).toEqual([["", "TableControl"], ["Description", "Text"], ["Value", "Money"]]);
  });

  it("have the rules in run order, with the parts in words and as raw values", () => {
    const rules = [rawRule(5001, [{ type: "Get Answer", values: { QuestionName: "ShopType" }, testValue: "Retail" }], [{ type: "Refer", values: { AuthLevel: "2", Reason: "Made-up reason" } }], { priority: 9 }), refer(5002, 41, { priority: 1, enabled: false })];
    const back = internal({ rules: ok(rules) });
    expect(records(back, "Rules").find((row) => row["Rule id"] === "5001")).toMatchObject({ "In words": "Refers when the answer to “Shop type” is Retail", Insurer: "Any insurer", "Record type": "All", Status: "Quotation", Priority: 9, On: "Yes", "Place in the run order": 1, Conditions: "The answer to “Shop type” is Retail", Actions: "Refers the case to an underwriter, at authority level 2" });
    expect(records(back, "Rules").find((row) => row["Rule id"] === "5002")).toMatchObject({ Insurer: "Synthetic Mutual", On: "No", "Place in the run order": "" });
    const parts = records(back, "Rule parts").filter((row) => row["Rule id"] === "5001");
    expect(parts).toEqual([
      expect.objectContaining({ Part: "Condition", Number: 1, Type: "Get Answer", "Question id": "ShopType", Operator: "Equal_To", "Test value": "Retail", Parameters: "QuestionName = ShopType" }),
      expect.objectContaining({ Part: "Action", Number: 1, Type: "Refer", Reason: "Made-up reason", Parameters: "AuthLevel = 2\nReason = Made-up reason" }),
    ]);
  });

  it("have one row for each condition of a trigger, and one for a trigger with none", () => {
    const set = validSet() as QuestionSet;
    set.questionPages[0]!.questionTriggers.push({ ...set.questionPages[0]!.questionTriggers[0]!, targetQuestion: "ShopName", rules: [] });
    const facts = factsWith({ questionSet: ok(set) });
    const rows = recordsBack(sheet(sheetsOf(tablesXlsx(internalTables(facts, MADE))), "Triggers"));
    const triggers = facts.facts.filter(({ kind }) => kind === "trigger");
    expect(new Set(rows.map((row) => row["Trigger id"])).size).toBe(triggers.length);
    expect(rows.find((row) => row["Target id"] === "ShopName")).toMatchObject({ Target: "Question", "Target name": "Shop name", "Question id": "" });
    expect(rows.find((row) => row["Target id"] === "StockItems")?.["Page id"]).toBe("Page1");
  });

  it("have the wording as text, and each note with its author", () => {
    const back = internal({ notes: notesLookup(noteFor("rule", "5001"), noteFor("rule", "5999")) });
    expect(records(back, "Endorsements")[0]).toMatchObject({ "Endorsement id": "1", Code: "SYN1", Title: "Synthetic wording 1", Type: "Conditions", Insurer: "Any insurer", Wording: "Body & text 1" });
    expect(records(back, "Notes")).toEqual([
      expect.objectContaining({ Item: "Rule", "Item id": "5001", Note: "Made-up reason for rule 5001", Author: "synthetic.author", Saved: "2026-12-24 10:15 UTC", State: "Item found" }),
      expect.objectContaining({ "Item id": "5999", State: expect.not.stringContaining("Item found") }),
    ]);
  });
});

// Each value of an id column must be in the sheet that has the item, in the same type.
function badJoins(back: Map<string, SheetBack>, word: string): string[] {
  const values = (name: string, column: string) => columnBack(sheet(back, name), `${column} ${word}`).filter((value) => value !== "");
  // A list of numbers is a text. Each single id or number must have the same type in each sheet.
  const list = (cell: string | number): (string | number)[] => (typeof cell === "string" && word === "number" ? cell.split("; ").map(Number) : typeof cell === "string" ? cell.split("; ") : [cell]);
  const questions = new Set(values("Questions", "Question"));
  const pages = new Set(values("Questions", "Page"));
  const rules = new Set(values("Rules", "Rule"));
  const endorsements = new Set(columnBack(sheet(back, "Endorsements"), "Code"));
  const items: Record<string, Set<string | number>> = { Question: questions, Page: pages, Rule: rules, Endorsement: new Set(values("Endorsements", "Endorsement")) };
  const targets = records(back, "Triggers").filter((row) => row.Target === "Question").map((row) => row[`Target ${word}`]!);
  const each = (cells: (string | number)[]) => cells.flatMap(list);
  return [
    ...[...targets, ...values("Triggers", "Question"), ...each(values("Rule parts", "Question"))].filter((id) => !questions.has(id)).map((id) => `question ${id}`),
    ...values("Triggers", "Page").filter((id) => !pages.has(id)).map((id) => `page ${id}`),
    ...values("Rule parts", "Rule").filter((id) => !rules.has(id)).map((id) => `rule ${id}`),
    ...columnBack(sheet(back, "Rule parts"), "Endorsement code").filter((code) => code !== "").flatMap((code) => String(code).split("; ")).filter((code) => !endorsements.has(code)).map((code) => `endorsement ${code}`),
    ...(back.has("Notes") ? records(back, "Notes").filter((row) => row.Item !== "Scheme" && !items[String(row.Item)]?.has(row[`Item ${word}`]!)).map((row) => `note ${row.Item}`) : []),
  ];
}

describe("the ids", () => {
  it("join the sheets, and each one is a text", () => {
    const rules = [refer(5001), rawRule(5002, [{ type: "Formula", values: { FormulaOne: "[StockItems_Row#1_Value] > 5" }, testValue: "true" }], [{ type: "Include Endorsement", values: { EndorsementValue: "SYN1,SYN2" } }])];
    const back = internal({ rules: ok(rules), notes: notesLookup(noteFor("rule", "5001"), noteFor("question", "ShopType"), noteFor("page", "Page1"), noteFor("endorsement", "2"), noteFor("scheme", "40001")) });
    expect(badJoins(back, "id")).toEqual([]);
    const part = records(back, "Rule parts").filter((row) => row["Rule id"] === "5002");
    // The question of a formula is there too, so a filter on the question finds the rule.
    expect(part[0]).toMatchObject({ "Question id": "StockItems", "Column id": "Value" });
    expect(part[1]!["Endorsement code"]).toBe("SYN1; SYN2");
    const ids = [...back.values()].flatMap((one) => one.head.filter((head) => / id$/.test(head)).flatMap((head) => columnBack(one, head)));
    expect(ids.length).toBeGreaterThan(20);
    expect(ids.filter((id) => typeof id !== "string")).toEqual([]);
  });

  it("join the sheets of one insurer too, with new numbers and no number missing", () => {
    const { back } = forInsurer({ ratingValues: true, notes: new Set(["rule:5101", "question:ShopType", "page:Page1", "scheme:40001"]) });
    expect(badJoins(back, "number")).toEqual([]);
    const isWhole = (values: (string | number)[]) => [...new Set(values)].map(Number).sort((a, b) => a - b).every((value, index) => value === index + 1);
    expect(isWhole(columnBack(sheet(back, "Questions"), "Question number"))).toBe(true);
    expect(isWhole(columnBack(sheet(back, "Rules"), "Rule number"))).toBe(true);
    expect(isWhole(columnBack(sheet(back, "Endorsements"), "Endorsement number"))).toBe(true);
    expect(isWhole(columnBack(sheet(back, "Rules"), "Place in the run order, in this file"))).toBe(true);
    expect(records(back, "Rule parts").filter((row) => row["Question number"] !== "").length).toBeGreaterThan(0);
  });

  it("are real numbers in the file for one insurer, so that a sort gives 1, 2, 10", () => {
    const { back } = forInsurer({ ratingValues: true, notes: new Set(["rule:5101"]) });
    const cells = [...back].flatMap(([name, one]) => one.head.filter((head) => / number$/.test(head)).flatMap((head) => columnBack(one, head).filter((cell) => cell !== "").map((cell) => [`${name}, ${head}`, typeof cell])));
    expect(new Set(cells.map(([place]) => place))).toEqual(new Set(["Questions, Page number", "Questions, Question number", "Questions, Column number", "Triggers, Trigger number", "Triggers, Target number", "Triggers, Page number", "Triggers, Question number", "Rules, Rule number", "Rule parts, Rule number", "Rule parts, Question number", "Endorsements, Endorsement number", "Notes, Item number"]));
    expect(cells.filter(([, type]) => type !== "number")).toEqual([]);
    expect(typeof columnBack(sheet(back, "Endorsements"), "Code")[0]).toBe("string");
  });

  it("find the tested column also when two columns have the same text", () => {
    const set = threeSet((one) => {
      const page = one.questionPages[0]!;
      const like = page.questionTriggers[0]!;
      const { columns } = page.questions.find(({ formName }) => formName === "StockItems")!;
      for (const column of columns!) {
        column.text = "Amount";
        page.questionTriggers.push({ ...like, targetQuestion: `StockItems_${column.formName}`, rules: [{ ...like.rules[0]!, testQuestionName: `StockItems_${column.formName}` }] });
      }
    });
    const rows = records(forInsurer({}, { questionSet: ok(set), publishedSet: ok(set) }).back, "Triggers").filter((row) => row.Question === "Amount");
    expect(rows.map((row) => [row["Question number"], row["Column number"], row["Target column number"]])).toEqual([[3, 1, 1], [3, 2, 2]]);
  });

  it("find the question of a reference with each suffix, so that a filter on the question finds the rule", () => {
    const formulas = ["[StockItems_RowCount] > 5", "[StockItems_DeletedRowCount] > 5", "[ShopType_Fee] > 5", "[ShopType_CoverBefore] > 5", "[ShopType_value] > 5"];
    const rules = formulas.map((FormulaOne, index) => rawRule(5130 + index, [{ type: "Formula", values: { FormulaOne }, testValue: "true" }], [{ type: "Refer", values: { AuthLevel: "1", Reason: "x" } }]));
    // The parameter of a rule has a whole name, so it has no suffix to remove.
    rules.push(rawRule(5140, [{ type: "Get Answer", values: { QuestionName: "Entry_Fee" }, testValue: "1" }], [{ type: "Refer", values: { AuthLevel: "1", Reason: "x" } }]));
    const ids = records(internal({ rules: ok(rules) }), "Rule parts").filter((row) => row.Part === "Condition").map((row) => row["Question id"]);
    expect(ids).toEqual(["StockItems", "StockItems", "ShopType", "ShopType", "ShopType", "Entry_Fee"]);
  });

  it("name a question of a formula that the scheme does not have now, and no part of the case record", () => {
    const formula = (FormulaOne: string) => rawRule(5130, [{ type: "Formula", values: { FormulaOne }, testValue: "true" }], [{ type: "Refer", values: { AuthLevel: "1", Reason: "x" } }]);
    const idOf = (text: string) => records(internal({ rules: ok([formula(text)]) }), "Rule parts")[0]!["Question id"];
    expect(["_Value", "_value", "_RowCount", "_DeletedRowCount", "_Fee", "_CoverBefore"].map((suffix) => idOf(`[Gone${suffix}] > 5`))).toEqual(Array(6).fill("Gone"));
    expect(idOf('[Record].HasEndorsement("SYN1")')).toBe("");
    expect(idOf('[RiskGroup_1.Insurer.Name] = "x"')).toBe("");
  });
});

describe("the values", () => {
  const HARD = ["=1+1", "+44 20", "-5", "@SUM(A1)", '=HYPERLINK("http://example.test","x")'];

  it("go in as text, the same as in the source", () => {
    const set = validSet() as QuestionSet;
    set.questionPages[0]!.questions[1]!.options = [{ key: "007", value: "1/2" }] as QuestionSet["questionPages"][number]["questions"][number]["options"];
    const rules = [rawRule(5001, [{ type: "Get Answer", values: { QuestionName: "ShopType" }, testValue: "007" }], [{ type: "Set Cover", values: { QuestionName: "ShopType", Cover: "0250000.50" } }])];
    const back = internal({ questionSet: ok(set), rules: ok(rules), endorsements: ok({ items: [endorsement(1, 0, { identifier: "00123" })], reported: 1 }) });
    const [condition, action] = records(back, "Rule parts");
    expect(condition!["Test value"]).toBe("007");
    expect(action!.Parameters).toBe("QuestionName = ShopType\nCover = 0250000.50");
    expect(columnBack(sheet(back, "Endorsements"), "Code")).toEqual(["00123"]);
    expect(records(back, "Questions").find((row) => row["Question id"] === "ShopType")?.Options).toBe("1/2 (key 007)");
  });

  it("cannot run as a formula", () => {
    const rules = HARD.map((text, index) => rawRule(5001 + index, [{ type: "Get Answer", values: { QuestionName: "ShopType" }, testValue: text }], [{ type: "Refer", values: { AuthLevel: "2", Reason: text } }]));
    const items = HARD.map((text, index) => endorsement(index + 1, 0, { identifier: text, title: text, body: text }));
    const bytes = tablesXlsx(internalTables(factsWith({ scheme: { schemeId: 40001, name: "=1+1", version: "saved" }, rules: ok(rules), endorsements: ok({ items, reported: items.length }), notes: notesLookup(noteFor("rule", "5001", "=1+1")) }), MADE));
    const back = sheetsOf(bytes);
    expect(columnBack(sheet(back, "Endorsements"), "Code")).toEqual(HARD);
    expect(columnBack(sheet(back, "Rule parts"), "Reason").filter((text) => text !== "")).toEqual(HARD);
    expect(columnBack(sheet(back, "Notes"), "Note")).toEqual(["=1+1"]);
    for (const { xml } of back.values()) {
      expect(xml).not.toMatch(/<f[ >]/);
      // Each text cell has the format with the apostrophe (3), or the format of the head (1).
      expect([...xml.matchAll(/<c r="[A-Z]+\d+" s="(\d)" t="inlineStr">/g)].filter(([, format]) => format !== "1" && format !== "3")).toEqual([]);
    }
  });
});

describe("the About sheet", () => {
  it("has the time of the read, the reader, and the counts of the items", () => {
    const back = internal();
    expect(aboutLine(back, "File", "Read started")?.Value).toBe("24 December 2026, 10:00 UTC");
    expect(aboutLine(back, "File", "Read ended")?.Value).toBe("27 December 2026, 08:05 UTC");
    expect(aboutLine(back, "File", "Insurers")?.Value).toBe("All insurers");
    expect(aboutLine(back, "File", "Complete")?.Value).toBe("Yes");
    expect(aboutText(back)).toContain("Internal.");
    expect(aboutLine(back, "Count", "Questions")?.Value).toBe(factsWith().counts.questions);
  });

  it("counts the items and not the rows, and says that a text continues in the next row", () => {
    const back = internal({ endorsements: ok({ items: [endorsement(1), endorsement(2, 0, { body: "Made-up wording. ".repeat(4_000) })], reported: 2 }) });
    expect(sheet(back, "Endorsements").rows).toHaveLength(4);
    expect(aboutLine(back, "Count", "Endorsements")?.Value).toBe(2);
    expect(aboutLine(back, "Sheet", "Endorsements")).toMatchObject({ Value: 2, Rows: 4, Details: expect.stringContaining("continues in the next row") });
    // An empty cell can look like missing rows, so an equal number also shows.
    expect(aboutLine(back, "Sheet", "Rules")?.Rows).toBe(sheet(back, "Rules").rows.length);
    expect(aboutLine(back, "Sheet", "Rules")?.Details).not.toContain("continues");
    // The two rows of the long text have the same id.
    expect(columnBack(sheet(back, "Endorsements"), "Endorsement id")).toEqual(["1", "2", "2", "2"]);
  });

  it("lists each read that failed, and gives no number for its part", () => {
    const back = internal({ rules: http(403), endorsements: ok({ items: [endorsement(1)], reported: 3 }) });
    expect(aboutLine(back, "File", "Complete")).toMatchObject({ Value: "No", Details: expect.stringMatching(/Rules, Endorsements|Endorsements, Rules/) });
    expect(aboutLine(back, "Count", "Rules")?.Value).toBe("Not read in full");
    expect(aboutLine(back, "Count", "Conditions of rules")?.Value).toBe("Not read in full");
    expect(aboutLine(back, "Sheet", "Endorsements")).toMatchObject({ Value: "Not read in full", Rows: 1 });
    expect(aboutLine(back, "Gap", "Rules")?.Details).toBe("Assist could not read the rules. SchemeServe did not permit the read.");
    expect(aboutLine(back, "Gap", "Endorsements")?.Details).toContain("SchemeServe reported 3 endorsements, and Assist read 1.");
  });

  it("says that Assist held back a part, and that pages have the same id", () => {
    const set = validSet() as QuestionSet;
    set.questionPages[1]!.questionPageId = set.questionPages[0]!.questionPageId;
    expect(aboutText(internal({ questionSet: ok(set) }))).toContain("More than one page has the id of page Page1");
    expect(aboutText(internal())).not.toMatch(/More than one page|held back/);
    const rules = [rawRule(5130, [{ type: "Always Run" }], [{ type: "Web Call", values: { Url: "https://example.test", ApiKey: "made-up" } }])];
    expect(aboutLine(internal({ rules: ok(rules) }), "File", "Complete")).toMatchObject({ Value: "Yes", Details: "Assist held back a part of 1 item. See the rows “Left out”." });
  });

  it("names what the tables do not have, such as a page with no question and the ratings", () => {
    const text = aboutText(internal());
    expect(text).toContain("page PageUnderwriting");
    // The version for the build has the questions only (build-layout.ts).
    expect(text).toMatch(/no sheet for .*ratings\. The product specification for the people of the account has them\./);
  });

  it("stops the file when a sheet does not have each item that Assist read", () => {
    const facts = factsWith();
    const short = { ...facts, facts: facts.facts.filter(({ kind, source }) => kind !== "endorsement" || source.id !== "2") };
    expect(() => tablesXlsx(internalTables(short, MADE))).toThrow(/Endorsements/);
  });
});

describe("the file for one insurer", () => {
  it.each([false, true])("has no data of another insurer, no id of SchemeServe, and no author, with rating values %s", (ratingValues) => {
    const { texts, back, tables, search } = forInsurer({ ratingValues, notes: new Set(["rule:5101"]) });
    const all = texts.join("\n");
    expect(OTHERS.filter((other) => all.includes(other))).toEqual([]);
    expect([...INTERNAL_IDS, AUTHOR].filter((id) => new RegExp(`(?<![A-Za-z0-9])${id}(?![A-Za-z0-9])`).test(all))).toEqual([]);
    expect(notShown(search, [], texts)).toEqual([]);
    expect(tables.fileName).toBe("scheme-tables-for-synthetic-mutual-limited-2026-12-24.xlsx");
    expect(columnBack(sheet(back, "Notes"), "Note")).toEqual(["Made-up note on the rule"]);
    expect(columnBack(sheet(back, "Rules"), "In words").some((words) => String(words).includes("31.75"))).toBe(ratingValues);
  });

  it("has no column that shows a hole, a type name, or another insurer", () => {
    const { back } = forInsurer({ ratingValues: true });
    const heads = [...back.values()].flatMap(({ head }) => head);
    expect(heads.filter((head) => /\bid\b|insurer|priority|^on$|^type$|author|parameter|operator|environment/i.test(head))).toEqual(["Type"]);
    expect(sheet(back, "Endorsements").head).toContain("Type");
    expect([...back.values()].flatMap(({ rows }) => rows.flat()).filter((cell) => /authority level|Equal_To|Get Answer/.test(String(cell)))).toEqual([]);
  });

  it("has no Notes sheet and no word on it before the person picks a note", () => {
    const { back } = forInsurer();
    expect(back.has("Notes")).toBe(false);
    expect(aboutText(back)).not.toMatch(/note/i);
  });

  it("says that it is not the whole record, and counts only what it has", () => {
    const { back, version } = forInsurer();
    expect(aboutLine(back, "File", "Complete")).toMatchObject({ Value: "No", Details: expect.stringContaining(`This file leaves out ${version.rulesLeft} rules of the scheme.`) });
    expect(aboutLine(back, "Count", "Rules")?.Value).toBe(sheet(back, "Rules").rows.length);
    expect(aboutLine(back, "Count", "Endorsements")?.Value).toBe(2);
    expect(aboutText(back)).not.toMatch(/any insurer|other insurer/i);
  });

  it("keeps the whole name of a document that has the words of Assist in it", () => {
    const name = "Schedule, visible to broker";
    const rules = [rawRule(5130, [{ type: "Always Run" }], [{ type: "Generate Document", values: { DocumentName: name, Visible: "true", SendEmail: "false" } }])];
    const { back } = forInsurer({}, { rules: ok(rules), documents: ok({ items: [{ documentTemplateId: 8201, name, insurerId: 0 }], reported: 1 }) });
    expect(records(back, "Rule parts")[1]!["In words"]).toBe(`Generates document ${name}`);
    expect(records(back, "Rules")[0]!.Actions).toBe(`Generates document ${name}`);
  });

  // Review of Task 46: a code of this scheme is no text of Assist.
  it("asks for a decision on a short code of another insurer that is also in a code of this file", () => {
    const items = [...threeEndorsements(), endorsement(8110, 7005, { identifier: "F9", title: "Heliotrope two" }), endorsement(8111, 0, { identifier: "F9-A", title: "Plain", body: "Plain" })];
    const rules = [rawRule(5130, [{ type: "Always Run" }], [{ type: "Include Endorsement", values: { EndorsementValue: "F9-A" } }]), rawRule(5131, [{ type: "Always Run" }], [{ type: "Refer", values: { AuthLevel: "1", Reason: "Needs F9 first" } }])];
    const over = { endorsements: ok({ items, reported: items.length }), rules: ok(rules) };
    const { fixed, matches, search, texts, back } = forInsurer({}, over);
    const { facts } = threeFacts(over);
    const codes = facts.flatMap((fact) => (fact.kind === "endorsement" ? [fact.data.code!] : fact.kind === "rule" ? codesOf([...fact.data.conditions, ...fact.data.actions]) : []));
    expect(fixed.filter((text) => codes.some((code) => text.includes(code)))).toEqual([]);
    expect(columnBack(sheet(back, "Rule parts"), "Endorsement code")).toContain("F9-A");
    expect(matches.map(({ source }) => source?.id)).toContain("5131");
    expect(notShown(search, [], texts)).toEqual(["endorsement “F9”"]);
  });

  describe("with a risk group that has the name of another insurer", () => {
    const setWith = (name: string) => {
      const set = threeSet((one) => {
        one.riskGroups[1]!.name = name;
        for (const { questions } of one.questionPages) for (const question of questions) if (question.formName !== "ShopType") question.riskGroup = name;
      });
      return { questionSet: ok(set), publishedSet: ok(set) };
    };

    it("asks one time, for the group, and each question stays after “Leave out”", () => {
      const over = setWith("Quillon cover");
      const { matches, back } = forInsurer({}, over);
      expect(matches.map(({ place }) => place)).toEqual(["risk-group"]);
      const after = forInsurer({ leave: [matches[0]!.removes!] }, over);
      expect(after.matches).toEqual([]);
      expect(notShown(after.search, [], after.texts)).toEqual([]);
      expect(sheet(after.back, "Questions").rows).toHaveLength(sheet(back, "Questions").rows.length);
      expect(after.version.left.map(({ kind, why }) => [kind, why])).toContainEqual(["risk-group", "person"]);
      // The person can keep it.
      const first = forInsurer({}, over);
      const kept = keptTexts(first.version, undefined, first.search, first.matches, new Map(first.matches.map(({ key, approval }) => [key, approval])));
      expect(notShown(first.search, kept, first.texts)).toEqual([]);
    });

    it("shows a normal word of the group for a look", () => {
      const { version, tables, search } = forInsurer({}, { ...setWith("Royal cover"), insurers: ok(HARD_INSURERS) });
      const royal = placesOf(search, version.insurer, tableTexts(tables), fieldsOf(version)).find(({ word }) => word === "Royal")!;
      expect(placesToSee(royal).map(({ text }) => text)).toContain("Risk group: Royal cover");
    });

    it("asks nothing on a group that no question has", () => {
      const set = threeSet((one) => void (one.riskGroups[1]!.name = "Quillon cover"));
      set.questionPages.forEach(({ questions }) => questions.forEach((question) => void (question.riskGroup = "Main")));
      expect(forInsurer({}, { questionSet: ok(set), publishedSet: ok(set) }).matches).toEqual([]);
    });
  });

  it("finds a name in a source text that ends like a text that continues", () => {
    const bodies = ["Quillon wording\n[Part 1 of 2. The text continues in the next row.]", "Fabrikant wording\n[Part 1 of 2. The text continues in the next row.]", "Plain"];
    const items = bodies.map((body, index) => endorsement(8101 + index, 0, { identifier: `GEN${index}`, title: "General", body }));
    const { search, texts } = forInsurer({}, { endorsements: ok({ items, reported: items.length }) });
    expect(notShown(search, [], texts)).toEqual(["insurer “Quillon Assurance Ltd”", "insurer “Fabrikant Fire & Marine plc”"]);
  });

  it("names only the part of a gap", () => {
    const { back } = forInsurer({}, { rules: http(403) });
    expect(aboutLine(back, "Gap", "Rules")?.Details).toBe("Assist did not read this part in full. So this file can miss an item of it.");
    expect(aboutText(back)).not.toContain("permit");
  });

  it("asks for a decision on a match in a sheet, and not on a text that no sheet has", () => {
    const rules = ok([...threeRules(), rawRule(5120, [{ type: "Always Run" }], [{ type: "Refer", values: { AuthLevel: "1", Reason: "Ask Quillon first" } }])]);
    const set = threeSet((one) => void (one.questionPages[0]!.questions.find(({ formName }) => formName === "StockItems")!.charges[0]!.name = "Quillon charge"));
    const { matches, texts, search, version, version: { facts } } = forInsurer({ ratingValues: true }, { rules, questionSet: ok(set) });
    expect(matches.map(({ source }) => source?.id)).toEqual(["5120"]);
    expect(facts.facts.some(({ kind }) => kind === "charge" || kind === "rating")).toBe(false);
    // The last look finds the name in the bytes, unless the person kept it.
    expect(notShown(search, [], texts)).toEqual(["insurer “Quillon Assurance Ltd”"]);
    const kept = keptTexts(version, undefined, search, matches, new Map(matches.map(({ key, approval }) => [key, approval])));
    expect(notShown(search, kept, texts)).toEqual([]);
  });

  it("does not hide a name in a text that continues in the next row", () => {
    const filler = "a".repeat(32_667 - 4);
    const items = [endorsement(8101, 0, { identifier: "GEN1", title: "General wording", body: `${filler} Quillon ${"b ".repeat(9_000)}` })];
    const { bytes, texts, search, version, matches } = forInsurer({}, { endorsements: ok({ items, reported: 1 }) });
    expect(columnBack(sheet(sheetsOf(bytes), "Endorsements"), "Wording")).toHaveLength(2);
    expect(notShown(search, [], texts)).toEqual(["insurer “Quillon Assurance Ltd”"]);
    const kept = keptTexts(version, undefined, search, matches, new Map(matches.map(({ key, approval }) => [key, approval])));
    expect(notShown(search, kept, texts)).toEqual([]);
  });
});

it("reads each text of the file: the cells, the heads, the numbers, and the names of the sheets", () => {
  const tables = internalTables(factsWith(), MADE);
  const texts = new Set(xlsxTexts(tablesXlsx(tables)));
  expect(tableTexts(tables).filter((text) => text.trim() !== "" && !texts.has(text.trim()))).toEqual([]);
  expect(texts.has("Rule parts")).toBe(true);
});

it("gives each item of a scheme with 2,000 rules and 1,500 questions, in some seconds", () => {
  const set = threeSet();
  const page = set.questionPages[0]!;
  const like = page.questions[0]!;
  while (page.questions.length < 1_500) page.questions.push({ ...like, formName: `Made${page.questions.length}Up`, text: `Made-up question ${page.questions.length}` });
  const rules = Array.from({ length: 2_000 }, (_, index) => refer(500_001 + index, [0, MUTUAL.insurerId, 7005][index % 3], { priority: index }));
  const over = { questionSet: ok(set), publishedSet: ok(set), rules: ok(rules) };
  const all = threeFacts(over);
  const whole = cpuTimer();
  const back = sheetsOf(tablesXlsx(internalTables(all, MADE)));
  const wholeMs = whole();
  expect(new Set(columnBack(sheet(back, "Rules"), "Rule id")).size).toBe(2_000);
  expect(sheet(back, "Rule parts").rows).toHaveLength(4_000);
  expect(aboutLine(back, "Count", "Rules")?.Value).toBe(2_000);
  expect(aboutLine(back, "Count", "Questions")?.Value).toBe(all.counts.questions);
  const one = cpuTimer();
  const { texts, search, back: own } = forInsurer({}, {}, TABLE_SHEETS, all);
  expect(notShown(search, [], texts)).toEqual([]);
  const oneMs = one();
  expect(sheet(own, "Rules").rows).toHaveLength(1_334);
  expect(wholeMs).toBeLessThan(8_000);
  expect(oneMs).toBeLessThan(20_000);
}, 60_000);
