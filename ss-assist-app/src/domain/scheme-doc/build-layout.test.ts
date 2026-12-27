import { describe, expect, it } from "vitest";
import { SCHEMES } from "../../../eval/summary/schemes";
import { roundTripFacts } from "../../../eval/round-trip/scheme";
import { hide, page, propertyOwnersSet, q, col, rule, setOf, show } from "../../../test/property-owners-set";
import { ok, readsWith } from "../../../test/scheme-facts";
import { threeFacts } from "../../../test/three-insurers";
import { answerType } from "../build/spec-answer-types";
import { needsRead } from "../build/spec-checklist-text";
import { sectionLimit, specChecklist, type ChecklistItem } from "../build/spec-checklist";
import { resolveCondition } from "../build/spec-condition-text";
import { specSections } from "../build/spec-sections";
import type { QuestionSet } from "../question-set/types";
import { BUILD_TEXT, buildDocx, buildFileName, buildMarkdown, buildVersion, type BuildVersion } from "./build-layout";
import { INTERNAL_TEXT, LAYER_TEXT, ofKind, specification } from "./document";
import { schemeFacts } from "./facts";
import { docxTexts } from "./other-insurer-check";
import type { SchemeFacts } from "./types";

// The build version against the reader of slice 11, with no model (slice 13 Task 35). All data is made up.

const options = (...values: string[]) => values.map((value) => ({ key: value, value }));
const factsOf = (set: QuestionSet): SchemeFacts => schemeFacts(readsWith({ questionSet: ok(set as unknown), publishedSet: ok(set as unknown) }), (html) => html);
const versionOf = (facts: SchemeFacts): BuildVersion => buildVersion(specification(facts, new Date("2026-12-24T10:05:00Z")));
const evalFacts = (name: string): SchemeFacts => ({ ...factsOf(setOf([])), facts: SCHEMES[name]!().facts });

// Texts and types that are hard for a table of Markdown and for the reader.
const HARD_TEXTS = {
  Pipe: "Is it A | B?",
  Slash: String.raw`Path \ or \| or \*`,
  Lines: "First line\nSecond line",
  Bold: "**Read this** and answer",
  AllBold: "**Do you agree?**",
  Html: "Name<br>of the shop",
  IfYes: "If yes, give the details",
};
const hardSet = (): QuestionSet =>
  setOf([
    page("Page1", [
      ...Object.entries(HARD_TEXTS).map(([name, text]) => q(name, "Text", { text })),
      q("Semi", "DropDown", { text: "Choice with a semicolon", options: options("Red; dark", "Blue, light", "Green") }),
      q("Keys", "Radio", { text: "Choice with keys", options: [{ key: "1", value: "One" }, { key: "2", value: "Two" }] }),
      q("Shown", "Text", { text: "Shown for two", helpText: "Only if the shop is open" }),
      q("Limit", "Number", { text: "Number of shops" }),
      q("Many", "Text", { text: "Names of the shops" }),
      q("Hidden1", "Text", { text: "Hidden by a pattern" }),
      q("Secret", "Hidden", { text: "A hidden value" }),
      q("Blank", "Text", { text: "" }),
      q("Renewal", "YesNo", { text: "Is this a renewal question?", showOnFirstPremiumQuote: false, showOnMtaQuote: false }),
    ], [
      show("Shown", rule("Keys", "EQUAL", "String", "2")),
      show("Many", rule("Limit", "GREATER_THAN", "Decimal", "1")),
      show("Hidden1", rule("Keys", "REGEX", "String", "^T")),
      show("Renewal", rule("Keys", "EQUAL", "String", "One"), rule("Limit", "GREATER_THAN", "Decimal", "1")),
      hide("Pipe", rule("Keys", "EQUAL", "String", "One")),
    ], { pageTitle: "When you trade: the next step." }),
    page("Page2", [
      q("Pipe", "Text", { text: HARD_TEXTS.Pipe }),
      q("Rows", "TableControl", { text: "Shops", columns: [col("Town", "Text", { text: "Town", required: true }), col("Why", "Text", { text: "Why this town?" })] }),
    ], [show("Rows", rule("Keys", "EQUAL", "String", "Two")), show("Rows_Town", rule("Limit", "GREATER_THAN", "Decimal", "1"))], { pageTitle: "lower case" }),
  ]);

const SCHEMES_HERE: Record<string, () => SchemeFacts> = {
  "the shop of the reads": () => schemeFacts(readsWith(), (html) => html),
  "three insurers": () => threeFacts(),
  "property owners": () => factsOf(propertyOwnersSet()),
  "hard texts": () => factsOf(hardSet()),
  "the normal scheme of the summary": () => evalFacts("normal"),
  "the large scheme of the summary": () => evalFacts("large"),
  "the round trip": roundTripFacts,
};
const itemsOf = (version: BuildVersion): ChecklistItem[] => specChecklist(specSections(buildMarkdown(version))).sections.flatMap(({ items }) => items);
const limitOf = ({ limits }: BuildVersion, title: string) => limits.find((one) => one.title === title)?.items ?? [];

// The questions and the columns of the facts, without the tables. lost has those that the version names as not in the file.
function countsOf(facts: SchemeFacts, version: BuildVersion) {
  const core = new Set(ofKind(facts.facts, "page").filter(({ data }) => data.kind !== undefined).map(({ source }) => source.id));
  const own = ofKind(facts.facts, "question").filter(({ data }) => !core.has(data.page));
  const isTable = (type: string | null) => type === "TableControl" || type === "MultiPage";
  const asked = own.flatMap(({ data }) => (isTable(data.type) ? (data.columns ?? []).map(({ name }) => name) : [data.name])).length;
  const lost = [...limitOf(version, "Questions with a type that the build cannot make"), ...limitOf(version, "Questions with no text"), ...limitOf(version, "Second places of a question")];
  return { asked, lost };
}

describe("the reader of slice 11 on the build version", () => {
  it.each(Object.entries(SCHEMES_HERE))("finds each question of %s", (name, make) => {
    const facts = make();
    const version = versionOf(facts);
    const sections = specSections(buildMarkdown(version));
    const checklist = specChecklist(sections);
    const items = itemsOf(version);
    const rows = version.sections.flatMap((section) => section.rows);
    const { asked, lost } = countsOf(facts, version);
    console.info(`layout: ${name}: ${items.length} of ${asked} questions and columns, ${version.tables} tables, ${items.filter(({ condition }) => condition !== null).length} conditions. Lost: ${lost.join("; ") || "none"}`);

    // Each question of the facts is in the file, or the page names it.
    expect(items.length + lost.length).toBe(asked);
    expect(version.questions).toBe(items.length);
    // The words of each question stay the same.
    expect(items.map(({ text }) => text)).toEqual(rows.map(({ text }) => text));
    // No table and no row is unread, no section needs a call for its questions, and no text limits all the questions of a section.
    expect(checklist.sections.flatMap(({ notRead }) => notRead).filter(({ kind }) => kind !== "text")).toEqual([]);
    expect(checklist.sections.filter(({ items: own }) => own.length > 0).filter(needsRead)).toEqual([]);
    expect(checklist.sections.map(sectionLimit).filter((limit) => limit !== null)).toEqual([]);
    // One section for each page and each table, after the title.
    expect(checklist.sections.filter(({ items: own }) => own.length > 0)).toHaveLength(version.sections.length);
    expect(items.map(({ required }) => required)).toEqual(rows.map(({ required }) => (required ? "required" : "optional")));
    // The reader knows each type, and it accepts the type of the scheme.
    for (const [index, item] of items.entries()) {
      const { accepted, possible = [] } = answerType(item.type!, item.text);
      expect([...accepted!, ...possible], `${item.text}: ${item.type}`).toContain(rows[index]!.type);
    }
  });

  it("reads the options back, also with a semicolon or a comma in them", () => {
    const items = itemsOf(versionOf(factsOf(hardSet())));
    expect(items.find(({ text }) => text === "Choice with a semicolon")?.options).toEqual(["Red; dark", "Blue, light", "Green"]);
    expect(items.find(({ text }) => text === "Choice with keys")?.options).toEqual(["One", "Two"]);
  });

  it("gives code each condition of the round trip that tests one question", () => {
    const items = itemsOf(versionOf(roundTripFacts()));
    const shown = items.filter(({ condition }) => condition !== null).map((item) => {
      const found = resolveCondition(item.condition!, item, items);
      return [item.text, items.find(({ id }) => id === found?.itemId)?.text, found?.answers];
    });
    expect(shown).toEqual([
      ["Company registration number", "Legal form", ["Limited company"]],
      ["Hours of boat building in a week", "Main use of the yard", ["Boat building"]],
      ["Which controls are there for hot work?", "Is hot work done at the yard?", ["Yes"]],
      ["Length of the pontoon in metres", "Does the yard own a pontoon?", ["Yes", "Shared"]],
      ["Days of hire in a year", "Is the boat for hire?", ["Yes"]],
      ["Value of the stock", "Is cover needed for stock?", ["Yes"]],
      ["Why did the insurer decline it?", "Did an insurer decline the business before?", ["Yes"]],
      ["Details of the other cause", "Cause of the loss", ["Other"]],
    ]);
  });
});

describe("the build version", () => {
  it("names a question of another section by its whole text, and the reader finds it", () => {
    const version = versionOf(factsOf(setOf([
      page("Page1", [q("Trade", "DropDown", { text: "What is the trade?", options: options("Shop", "Cafe") })], [], { pageTitle: "Trade" }),
      page("Page2", [q("Seats", "Number", { text: "Number of seats" })], [show("Seats", rule("Trade", "EQUAL", "String", "Cafe"))], { pageTitle: "Rooms" }),
    ])));
    const items = itemsOf(version);
    expect(items[1]!.condition).toBe("“What is the trade?” is Cafe");
    expect(resolveCondition(items[1]!.condition!, items[1]!, items)).toEqual({ itemId: items[0]!.id, answers: ["Cafe"] });
  });

  it("writes a condition for one answer, and names each other trigger", () => {
    const version = versionOf(factsOf(hardSet()));
    const conditions = Object.fromEntries(version.sections.flatMap(({ rows }) => rows).filter(({ condition }) => condition !== "").map(({ systemId, condition }) => [systemId, condition]));
    expect(conditions).toEqual({ Shown: "Q9 is Two", Many: "Q11 is more than 1" });
    const table = version.sections.find((section) => section.table === "Shops")!;
    // The call of a section does not see the references of another section.
    expect(table.after.at(-1)).toBe("Show the table only if “Choice with keys” is Two.");
    expect(limitOf(version, "Triggers")).toHaveLength(4);
    expect(limitOf(version, "Triggers").join("\n")).toMatch(/Hidden by a pattern[^]*renewal question[^]*Hide[^]*Town/);
  });

  it("says that the columns of a table repeat, with its settings", () => {
    const boats = versionOf(roundTripFacts()).sections.find(({ table }) => table === "Boats")!;
    expect(boats.title).toBe("Boats: Boats");
    expect(boats.intro).toEqual(["The following questions should be repeated for each item of “Boats”."]);
    expect(boats.after).toEqual(["SchemeServe type: MultiPage. System ID: Boats. Link text: “Add a boat”. Row limit: 30."]);
  });

  it("gives a page another title when the reader would misread its words, and says the real one", () => {
    const { sections } = versionOf(factsOf(hardSet()));
    expect(sections.map(({ title }) => title)).toEqual(["Page 1", "Lower case: Shops"]);
    expect(sections[0]!.intro).toEqual(["The title of the page is “When you trade: the next step.”."]);
    expect(sections[1]!.intro).toContain("The title of the page is “lower case”.");
  });

  it("names each part that the build cannot take", () => {
    const version = versionOf(factsOf(hardSet()));
    expect(limitOf(version, "Questions with a type that the build cannot make")).toEqual(["A hidden value (Hidden)"]);
    expect(limitOf(version, "Questions with no text")).toEqual(["Blank, on the page When you trade: the next step."]);
    expect(limitOf(version, "Second places of a question")).toEqual(["Is it A | B?, on the page lower case"]);
    const settings = limitOf(version, "Settings of questions and pages");
    expect(settings.find((text) => text.startsWith("Choice with keys"))).toContain("other keys for the options");
    expect(settings.find((text) => text.startsWith("Shown for two"))).toContain("help text");
    expect(limitOf(version, "Required columns")).toEqual(["Shops, column Town"]);
    const trip = versionOf(roundTripFacts());
    expect(limitOf(trip, "Risk groups")).toHaveLength(2);
    expect(limitOf(trip, "Triggers")).toHaveLength(2);
    expect(trip.limits.map(({ title }) => title)).toContain("Validators and default values");
  });

  it("limits a question to its quote types, only where the scheme does", () => {
    const text = buildMarkdown(versionOf(factsOf(hardSet())));
    expect(text).toMatch(/Is this a renewal question\?.*\| renewal \|/);
    expect(buildMarkdown(versionOf(roundTripFacts()))).not.toContain("Quote types");
  });

  it("has no text for another reader in the page and in the files", () => {
    const facts = threeFacts();
    const version = versionOf(facts);
    const notes = ofKind(facts.facts, "note").map(({ data }) => data.text);
    expect(notes.length).toBeGreaterThan(0);
    const words = [buildMarkdown(version), docxTexts(buildDocx(version)).join("\n"), JSON.stringify(version.document.sections)].join("\n");
    for (const text of [INTERNAL_TEXT, LAYER_TEXT.summary.what, LAYER_TEXT.note.what, ...notes]) expect(words).not.toContain(text);
    expect(version.document.sections.map(({ id }) => id).filter((id) => id !== "gaps")).toEqual(["build", "build-limits", "pages"]);
  });

  it("says that there is nothing to build when Assist did not read the questions", () => {
    const version = versionOf(schemeFacts(readsWith({ questionSet: { ok: false, kind: "http", status: 500 } }), (html) => html));
    expect(version.questions).toBe(0);
    expect(version.document.gapLine).toBeDefined();
    expect(version.document.sections.map(({ id }) => id)).toContain("gaps");
    expect(version.document.sections.at(-1)?.lead).toBe(BUILD_TEXT.none);
  });

  it("gives the same tables in the DOCX, and a name for each file", () => {
    const version = versionOf(roundTripFacts());
    const texts = docxTexts(buildDocx(version));
    for (const { text, answer } of version.sections.flatMap(({ rows }) => rows)) expect(texts).toEqual(expect.arrayContaining([text, answer]));
    expect(buildFileName(version, "md")).toBe("product-specification-build-dev-40035-saved-2026-12-24.md");
  });
});
