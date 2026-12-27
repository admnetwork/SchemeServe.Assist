import { describe, expect, it } from "vitest";
import { SCHEMES } from "../../../test/summary-schemes";
import { roundTripFacts } from "../../../test/round-trip-scheme";
import { hide, page, propertyOwnersSet, q, col, rule, setOf, show } from "../../../test/property-owners-set";
import { ok, readsWith } from "../../../test/scheme-facts";
import { threeFacts } from "../../../test/three-insurers";
import { answerType } from "../build/spec-answer-types";
import { needsRead } from "../build/spec-checklist-text";
import { sectionLimit, specChecklist, type ChecklistItem } from "../build/spec-checklist";
import { resolveCondition } from "../build/spec-condition-text";
import { emptyWords } from "../build/spec-empty-table";
import { neededBySentence, withNeeded } from "../build/spec-needed";
import { specSections } from "../build/spec-sections";
import { HIDDEN_TRIGGER_VALUE } from "../question-set/row-facts";
import type { QuestionSet } from "../question-set/types";
import { BUILD_TEXT, buildDocx, buildFileName, buildListFileName, buildListMarkdown, buildMarkdown, buildVersion, type BuildVersion } from "./build-layout";
import { INTERNAL_TEXT, LAYER_TEXT, ofKind, specification } from "./document";
import { schemeFacts } from "./facts";
import { docxTexts } from "./other-insurer-check";
import type { FactOf, SchemeFacts } from "./types";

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

// The settings, the options, and the conditions that the reader gives, against the facts and not against the code of the version.
function expectFacts(facts: SchemeFacts, version: BuildVersion, items: readonly ChecklistItem[]): void {
  const triggers = ofKind(facts.facts, "trigger").map(({ data }) => data);
  type Known = Pick<FactOf<"question">["data"], "name" | "text" | "type" | "required" | "options" | "page"> & { table: string };
  const known = new Map<string | null, Known>(ofKind(facts.facts, "question").flatMap(({ data }) => [[data.name, { ...data, table: "" }] as const, ...(data.columns ?? []).map((column) => [`${data.name}_${column.name}`, { ...column, text: column.text ?? null, page: data.page, table: data.name ?? "" }] as const)]).reverse());
  const named = version.sections.flatMap(({ rows, table }) => rows.map(({ systemId }) => {
    const parent = table === undefined ? undefined : [...known].find(([, one]) => one.table !== "" && one.name === systemId && [...known].some(([name, other]) => name === one.table && (other.text ?? "").trim() === table));
    return parent?.[0] ?? systemId;
  }));
  const unread = limitOf(version, "Options that the build reads in another way");
  for (const [index, item] of items.entries()) {
    const fact = known.get(named[index]!)!;
    const given = (fact.options ?? []).map((option) => (typeof option === "string" ? option : (option?.value ?? ""))).filter((text) => text !== "");
    if (["DropDown", "Radio"].includes(fact.type ?? "") && given.length > 0 && !unread.includes(item.text)) expect(item.options, item.text).toEqual(given);
    const own = triggers.filter(({ target, targetKind, page, hidden }) => !hidden && ((targetKind === "question" && page === fact.page && (target === named[index] || (fact.table !== "" && target === fact.table))) || (targetKind === "page" && target === fact.page)));
    if (own.length === 0) {
      expect(item.condition, item.text).toBeNull();
      expect(item.required, item.text).toBe(fact.required ? "required" : "optional");
    } else if (item.condition === null && own.some(({ target }) => target === named[index])) expect(item.required, item.text).toBe("optional");
    const found = item.condition === null ? null : resolveCondition(item.condition, item, items);
    if (found === null) continue;
    const controller = named[items.findIndex(({ id }) => id === found.itemId)];
    const values = own.filter(({ target }) => target === named[index]).map(({ conditions }) => [conditions[0]!.question, conditions[0]!.value!.replace(/^\^|\$$|\\(?=\W)/g, "")]);
    expect(new Set(values.map(([question]) => question)), item.text).toEqual(new Set([controller]));
    const keys = new Map((known.get(controller!)!.options ?? []).flatMap((option) => (option !== null && typeof option === "object" ? [[option.key, option.value] as const] : [])));
    expect(new Set(values.map(([, value]) => keys.get(value!) ?? value)), item.text).toEqual(new Set(found.answers));
  }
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
    expectFacts(facts, version, items);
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
      // The question that it tests is in another section.
      ["Is there a warranty on repair work?", "Main use of the yard", ["Repair"]],
      ["Is cover needed for stock?", "Limit for public liability", ["£5,000,000"]],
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
    // The call of the section can miss that question. The system ID has a column of its own, so code still reads the cell of the condition.
    const [trade, rooms] = buildMarkdown(version).split("## 2.");
    expect(trade).not.toContain(BUILD_TEXT.testedId);
    expect(rooms).toContain(`| Condition | ${BUILD_TEXT.testedId} |`);
    expect(rooms).toContain("| “What is the trade?” is Cafe | Trade |");
  });

  it("gives the system ID of each tested question of another section, and the joined name of a column", () => {
    const yesNo = (name: string, text: string) => q(name, "YesNo", { text });
    const version = versionOf(factsOf(setOf([
      page("P1", [yesNo("A", "Is it open?"), q("T", "MultiPage", { text: "Rooms", columns: [col("Lock", "YesNo", { text: "Is it locked?" })] })]),
      page("P2", [yesNo("Own", "Is it yours?"), q("X", "Text", { text: "Name" }), q("Y", "Text", { text: "Town" }), q("Z", "Text", { text: "Street" })], [
        show("X", rule("A", "EQUAL", "String", "Yes")),
        show("X", rule("T_Lock", "EQUAL", "String", "Yes")),
        show("Y", rule("Own", "EQUAL", "String", "Yes")),
        show("Z", rule("Own", "EQUAL", "String", "Yes")),
        show("Z", rule("A", "EQUAL", "String", "No")),
      ]),
    ])));
    const rows = version.sections.at(-1)!.rows;
    expect(rows.map(({ testedId }) => testedId)).toEqual(["", "A, T_Lock", "", "A"]);
    expect(rows[1]!.condition).toBe("“Is it open?” is Yes or “Is it locked?” is Yes");
  });

  it("gives the system ID in the condition of a table", () => {
    const losses = versionOf(roundTripFacts()).sections.find(({ table }) => table === "Losses")!;
    expect(losses.after.at(-1)).toBe("Show the table only if “Were there losses in the last five years” (system ID HadLosses) is Yes.");
  });

  it("writes a condition for one answer, and names each other trigger", () => {
    const version = versionOf(factsOf(hardSet()));
    const conditions = Object.fromEntries(version.sections.flatMap(({ rows }) => rows).filter(({ condition }) => condition !== "").map(({ systemId, condition }) => [systemId, condition]));
    expect(conditions).toEqual({ Shown: "Q9 is Two", Many: "Q11 is more than 1" });
    const table = version.sections.find((section) => section.table === "Shops")!;
    // The call of a section does not see the references of another section.
    expect(table.after.at(-1)).toBe("Show the table only if “Choice with keys” (system ID Keys) is Two.");
    expect(limitOf(version, "Triggers")).toHaveLength(4);
    const words = limitOf(version, "Triggers").join("\n");
    expect(words).toContain("Show “Hidden by a pattern” when “Choice with keys” starts with “T”");
    expect(words).toContain("Show “Is this a renewal question?” when “Choice with keys” is “One” and “Number of shops” is more than “1”");
    expect(words).toContain("Hide “Is it A | B?” when “Choice with keys” is “One”");
    expect(words).toContain("Show “Shops, column Town” when “Number of shops” is more than “1”");
    expect(words).not.toMatch(/pattern “|\(column/);
  });

  it("says that the columns of a table repeat, with its settings", () => {
    const boats = versionOf(roundTripFacts()).sections.find(({ table }) => table === "Boats")!;
    expect(boats.title).toBe("Boats: Boats");
    expect(boats.intro).toEqual(["The following questions should be repeated for each item of “Boats”.", "SchemeServe type: MultiPage. System ID: Boats. Link text: “Add a boat”. Row limit: 30."]);
    expect(boats.after).toEqual(["The table is optional."]);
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
    expect(settings.find((text) => text.startsWith("Choice with keys"))).toContain("options that SchemeServe saves as another text");
    expect(settings.find((text) => text.startsWith("Shown for two"))).toContain("help text");
    const trip = versionOf(roundTripFacts());
    expect(limitOf(trip, "Required columns")).toEqual(["Losses, column Date of the loss", "Losses, column Cause of the loss", "Losses, column Amount paid", "Losses, column Is the claim open?"]);
    expect(limitOf(trip, "Risk groups")).toHaveLength(2);
    expect(limitOf(trip, "Triggers")).toHaveLength(2);
    expect(limitOf(trip, "Validators and default values")).toEqual(["Page “The yard”: validators", "“Number of employees”: default value"]);
    expect(limitOf(trip, "Charges, discounts, and loads")).toEqual(["Risk group “Main”: 1 charge, discount, or load", "Risk group “Contents”: 1 charge, discount, or load"]);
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

describe("the conditions of the build version", () => {
  const choice = (name: string, text: string, ...values: string[]) => q(name, "DropDown", { text, options: options(...values) });
  const text = (name: string, own: string, over = {}) => q(name, "Text", { text: own, required: true, ...over });
  const eq = (name: string, value: string) => rule(name, "EQUAL", "String", value);
  const made = (...pages: Parameters<typeof setOf>[0]) => versionOf(factsOf(setOf(pages)));
  const rowOf = (version: BuildVersion, label: string) => version.sections.flatMap(({ rows }) => rows).find((row) => row.text === label);
  const triggersOf = (version: BuildVersion) => limitOf(version, "Triggers");
  const open = (version: BuildVersion) => limitOf(version, "Questions that show in more cases after the build");

  it("makes a question optional when it loses a trigger, and says so", () => {
    const version = versionOf(roundTripFacts());
    expect(rowOf(version, "Wages in the last financial year")).toMatchObject({ required: false, condition: "" });
    expect(open(version)).toEqual(["Percentage of work on the slipway", "Wages in the last financial year (required in the scheme)"]);
  });

  it("does the same for the columns of a table and for the questions of a page that lose a trigger", () => {
    const columns = [col("Town", "Text", { text: "Town", required: true })];
    const pages = [
      page("P1", [choice("A", "Use", "Shop", "Cafe"), q("T", "MultiPage", { text: "Rooms", required: true, columns })], [show("T", eq("A", "Shop"), eq("A", "Cafe"))]),
      page("P2", [text("B", "Name")]),
    ];
    const version = versionOf(factsOf(setOf(pages, [{ action: "Show", pageName: "P2", rules: [eq("A", "Shop")] }])));
    expect(rowOf(version, "Town")!.required).toBe(false);
    expect(rowOf(version, "Name")!.required).toBe(false);
    expect(version.sections.flatMap(({ after }) => after).join(" ")).not.toContain("required");
    expect(open(version)).toEqual(["Rooms (required in the scheme)", "Rooms, column Town (required in the scheme)", "Name (required in the scheme)"]);
  });

  it("leaves out a question that is hidden at all times", () => {
    const never = rule("A", "EQUAL", "String", HIDDEN_TRIGGER_VALUE);
    const version = made(page("P1", [choice("A", "Use", "Shop", "Cafe"), text("B", "Never"), text("C", "Sometimes")], [show("B", never), show("C", never), show("C", eq("A", "Shop"))]));
    expect(rowOf(version, "Never")).toBeUndefined();
    expect(limitOf(version, "Questions that are hidden at all times")).toEqual(["Never"]);
    expect(rowOf(version, "Sometimes")).toMatchObject({ required: true, condition: "Q1 is Shop" });
    expect(triggersOf(version)).toEqual([]);
  });

  it("uses only the triggers on the page of the question", () => {
    const version = made(page("P1", [choice("A", "Use", "Shop", "Cafe"), text("X", "Name")]), page("P2", [text("Y", "Town")], [show("X", eq("A", "Shop"))]));
    expect(rowOf(version, "Name")).toMatchObject({ required: true, condition: "" });
    expect(triggersOf(version)).toEqual(["Show “Name” when “Use” is “Shop”. Reason: SchemeServe ignores it, because the question is on another page."]);
    expect(open(version)).toEqual([]);
  });

  it("writes a condition only when the reader gets the same question and the same answers", () => {
    const use = choice("A", "Use", "Owner", "Tenant", "Owner or Tenant", "Shop, bar");
    const version = made(page("P1", [use, text("B", "First"), text("C", "Second"), text("D", "Third")], [show("B", eq("A", "Owner")), show("B", eq("A", "Tenant")), show("C", eq("A", "Shop, bar")), show("C", eq("A", "Owner")), show("D", eq("A", "Owner or Tenant"))]));
    expect([rowOf(version, "First"), rowOf(version, "Second")]).toMatchObject([{ required: false, condition: "" }, { required: false, condition: "" }]);
    expect(rowOf(version, "Third")).toMatchObject({ required: true, condition: "Q1 is Owner or Tenant" });
    expect(triggersOf(version)).toHaveLength(4);
  });

  it("keeps the forms that only the model of the build reads", () => {
    const version = made(page("P1", [q("K", "CheckBox", { text: "Tick" }), q("N", "Number", { text: "Shops" }), choice("A", "Use", "Shop", "Cafe"), text("B", "First"), text("C", "Second"), text("D", "Third")], [show("B", eq("K", "checked")), show("C", rule("N", "GREATER_THAN", "Decimal", "2")), show("D", eq("K", "checked")), show("D", eq("A", "Shop"))]));
    expect([rowOf(version, "First"), rowOf(version, "Second"), rowOf(version, "Third")].map((row) => row!.condition)).toEqual(["Q1 is ticked", "Q2 is more than 2", "Q1 is ticked or Q3 is Shop"]);
    expect(triggersOf(version)).toEqual([]);
  });

  it("names a question with the same text as another one by its system ID", () => {
    const version = made(page("P1", [q("Same", "YesNo", { text: "Is it open?" }), q("Same2", "YesNo", { text: "Is it open?" })]), page("P2", [text("B", "Name")], [show("B", eq("Same", "Yes"))]));
    expect(rowOf(version, "Name")).toMatchObject({ required: true, condition: "“Is it open?” (system ID Same) is Yes" });
  });

  describe("for a question on two pages", () => {
    const use = choice("A", "Use", "Shop", "Bar", "Cafe");
    const two = (first: ReturnType<typeof show>[], second: ReturnType<typeof show>[], over = {}) => made(page("P1", [use, text("X", "Name")], first), page("P2", [text("Y", "Town"), text("X", "Name")], second, over));
    const never = show("X", rule("A", "EQUAL", "String", HIDDEN_TRIGGER_VALUE));

    it("writes the Show triggers of both pages", () => {
      const version = two([show("X", eq("A", "Shop"))], [show("X", eq("A", "Bar"))]);
      expect(rowOf(version, "Name")).toMatchObject({ required: true, condition: "Q1 is Shop or Bar" });
      expect([triggersOf(version), open(version), version.triggersNotInFile]).toEqual([[], [], []]);
    });
    it("writes the triggers of the second page alone", () => {
      expect(rowOf(two([], [show("X", eq("A", "Bar"))]), "Name")).toMatchObject({ required: true, condition: "Q1 is Bar" });
    });
    it("writes none when the build cannot make one of them", () => {
      const version = two([show("X", eq("A", "Shop"))], [show("X", rule("A", "NOT_EQUAL", "String", "Bar"))]);
      expect(rowOf(version, "Name")).toMatchObject({ required: false, condition: "" });
      expect(triggersOf(version)).toHaveLength(2);
      expect(open(version)).toEqual(["Name (required in the scheme)"]);
    });
    it("writes none when the pages have different quote types", () => {
      const version = two([show("X", eq("A", "Shop"))], [show("X", eq("A", "Bar"))], { showOnMtaQuote: false });
      expect(rowOf(version, "Name")).toMatchObject({ required: false, condition: "" });
      expect(triggersOf(version)).toHaveLength(2);
      expect(triggersOf(version)[0]).toContain("different quote types");
    });
    it("does not say that a question is not in the file when only its first place is hidden", () => {
      const version = two([never], []);
      expect(rowOf(version, "Name")).toMatchObject({ required: false, condition: "" });
      expect(limitOf(version, "Questions that are hidden at all times")).toEqual([]);
      expect(limitOf(version, "Second places of a question")).toEqual(["Name, on the page Synthetic P1"]);
      expect(open(version)).toEqual(["Name (required in the scheme)"]);
      expect(rowOf(two([never], [show("X", eq("A", "Bar"))]), "Name")).toMatchObject({ required: true });
    });
    it("names a question one time when each place is hidden", () => {
      const version = two([never], [never]);
      expect(rowOf(version, "Name")).toBeUndefined();
      expect(limitOf(version, "Questions that are hidden at all times")).toEqual(["Name"]);
    });
  });

  it("gives the system ID when two texts differ only in signs and capital letters", () => {
    const version = made(page("P1", [q("S1", "YesNo", { text: "Staff" }), q("S2", "YesNo", { text: "staff?" })]), page("P2", [text("B", "Name")], [show("B", eq("S1", "Yes"))]));
    expect(rowOf(version, "Name")!.condition).toBe("“Staff” (system ID S1) is Yes");
  });

  it("reads a pattern for one answer as that answer", () => {
    const limit = choice("L", "Limit", "£1,000,000", "3+");
    const version = made(page("P1", [limit, text("B", "First"), text("C", "Second"), text("D", "Third")], [show("B", rule("L", "REGEX", "String", "^£1,000,000$")), show("C", rule("L", "REGEX", "String", "^3\\+$")), show("D", rule("L", "REGEX", "String", "^3+$"))]));
    expect(["First", "Second", "Third"].map((label) => rowOf(version, label)!.condition)).toEqual(["Q1 is £1,000,000", "Q1 is 3+", ""]);
  });
});

describe("the other parts of the build version", () => {
  const made = (...questions: Parameters<typeof page>[1]) => versionOf(factsOf(setOf([page("P1", questions)])));

  it("says that a table is required, and lists the settings of a table", () => {
    const version = made(q("T", "MultiPage", { text: "Rooms", required: true, maxQuestionsPerPage: 3, columns: [col("When", "DatePicker", { text: "Date", includeHour: true })] }), q("U", "MultiPage", { text: "Yards", required: false, columns: [col("Town", "Text", { text: "Town" })] }));
    expect(version.sections.map(({ after }) => after.includes("The table is required."))).toEqual([true, false]);
    const settings = limitOf(version, "Settings of questions and pages");
    expect(settings.find((one) => one.startsWith("Rooms:"))).toContain("questions on a page");
    expect(settings.find((one) => one.startsWith("Rooms, column Date:"))).toContain("hour of the date");
    expect(neededBySentence("The table is required.")).toBeNull();
  });

  it("says that a table is optional, and the sentence changes no column and no other question", () => {
    const table = (name: string, text: string) => q(name, "MultiPage", { text, required: false, columns: [col("Town", "Text", { text: "Table number", required: true }), col("Note", "Text", { text: "Optional note", required: false })] });
    const version = made(q("A", "Text", { text: "Name of the table", required: true }), table("T", "Tables"), table("U", "Pool tables"), table("V", "Losses"));
    expect(version.sections.map(({ after }) => after.includes("The table is optional."))).toEqual([false, true, true, true]);
    const sections = specSections(buildMarkdown(version));
    const checklist = specChecklist(sections);
    const items = checklist.sections.flatMap(({ items: own }) => own);
    expect(items.map(({ required }) => required)).toEqual(["required", ...["T", "U", "V"].flatMap(() => ["required", "optional"])]);
    expect(items.filter(({ doubt, condition }) => doubt !== undefined || condition !== null)).toEqual([]);
    expect(checklist.sections.map(sectionLimit).filter((limit) => limit !== null)).toEqual([]);
    expect(checklist.sections.filter(({ items: own }) => own.length > 0).filter(needsRead)).toEqual([]);
    expect(neededBySentence("The table is optional.")).toBeNull();
    // Another sentence of the text that needs each answer does not use this one as an exception.
    expect(withNeeded(checklist, sections, [{ text: "The broker must answer all questions." }]).sections).toEqual(checklist.sections);
    // Code of slice 11 makes the columns optional when the text says that a table can be empty.
    const tables = version.sections.filter(({ table: own }) => own !== undefined);
    const withItems = checklist.sections.filter(({ items: own }) => own.length > 0).slice(1);
    expect(tables.map(({ table: own, rows }, index) => emptyWords({ text: own!, columns: rows.map(({ text }) => text) }, withItems[index]!, []))).toEqual([null, null, null]);
  });

  it("leaves out a link text that would limit the questions of the table", () => {
    const version = made(q("T", "MultiPage", { text: "Rooms", linkText: "Add this question if needed", columns: [col("Town", "Text", { text: "Town" })] }));
    expect(specChecklist(specSections(buildMarkdown(version))).sections.map(sectionLimit).filter((limit) => limit !== null)).toEqual([]);
    expect(limitOf(version, "Settings of questions and pages").find((one) => one.startsWith("Rooms:"))).toContain("link text");
  });

  it("names each list of options that the reader does not give back", () => {
    const lists = { One: ["Only"], Annex: ["House", "Residential annex"], Last: ["Red", "or Blue"], Open: ["Red", "Blue", "etc."], Line: ["Line one\nline two", "B"], Good: ["Red", "Blue"] };
    const version = made(...Object.entries(lists).map(([name, values]) => q(name, "DropDown", { text: `List ${name}`, options: options(...values) })));
    expect(limitOf(version, "Options that the build reads in another way")).toEqual(["List One", "List Annex", "List Last", "List Open", "List Line"]);
  });

  it("does not count a question with signs only", () => {
    const version = made(q("A", "Text", { text: "---" }), q("B", "Text", { text: "Name" }));
    expect(version.questions).toBe(1);
    expect(limitOf(version, "Questions with no text")).toEqual(["---, on the page Synthetic P1"]);
  });

  it("does not let the text of a table limit its questions", () => {
    const version = made(q("T", "MultiPage", { text: "Losses (if any)", required: true, columns: [col("When", "DatePicker", { text: "Date", required: true })] }));
    const { sections } = specChecklist(specSections(buildMarkdown(version)));
    expect(sections.map(sectionLimit).filter((limit) => limit !== null)).toEqual([]);
    expect(sections.flatMap(({ items }) => items)).toMatchObject([{ condition: null, required: "required" }]);
    expect(sections.flatMap(({ items }) => items)[0]!.doubt).toBeUndefined();
  });

  it("does not let the condition of a table limit its questions", () => {
    const version = versionOf(factsOf(setOf([page("P1", [q("A", "YesNo", { text: "Is this section needed?" }), q("T", "MultiPage", { text: "Losses", columns: [col("When", "DatePicker", { text: "Date" })] })], [show("T", rule("A", "EQUAL", "String", "Yes"))])])));
    const { sections } = specChecklist(specSections(buildMarkdown(version)));
    expect(sections.map(sectionLimit).filter((limit) => limit !== null)).toEqual([]);
    expect(limitOf(version, "Triggers")).toHaveLength(1);
  });

  it("says that the tables come after the other questions of their page", () => {
    expect(versionOf(roundTripFacts()).limits.map(({ title }) => title)).toContain("Order of the tables");
  });
});

describe("the list of what the build cannot take", () => {
  const choice = (name: string, text: string, ...values: string[]) => q(name, "DropDown", { text, options: options(...values) });
  const eq = (name: string, value: string) => rule(name, "EQUAL", "String", value);

  it("gives each trigger its reason", () => {
    const only = (...questionTriggers: ReturnType<typeof show>[]) => {
      const pages = [page("P1", [choice("A", "Use", "Shop", "Cafe"), q("T", "Text", { text: "Town" }), q("N", "Number", { text: "Rooms" }), q("X", "Text", { text: "Name" })], questionTriggers)];
      return limitOf(versionOf(factsOf(setOf(pages))), "Triggers").map((text) => text.replace(/^.* Reason: /, ""));
    };
    expect(only(show("X", eq("A", "Retail")))).toEqual(["“Retail” is not an option of “Use”."]);
    expect(only(show("X", eq("A", "Shop"), eq("A", "Cafe")))).toEqual(["it has 2 conditions, and the build makes a trigger with 1."]);
    expect(only(hide("X", eq("A", "Shop")))).toEqual(["the build cannot hide a question."]);
    expect(only(show("X", rule("A", "NOT_EQUAL", "String", "Shop")))).toEqual(["the build has no test with “is not”."]);
    expect(only(show("X", rule("A", "REGEX", "String", "^S")))).toEqual(["the build cannot test a part of an answer."]);
    expect(only(show("X", eq("T", "Leeds")))).toEqual(["the build cannot test the answer of “Town”, because its type is Text."]);
    expect(only(show("X", eq("Z", "Yes")))).toEqual(["“Z” is not in the file."]);
    expect(only(show("X", rule("N", "EQUAL", "Decimal", "0")))).toEqual(["SchemeServe reads an empty number as 0."]);
    // The question gets all its triggers or none.
    expect(only(show("X", eq("A", "Shop")), show("X", eq("A", "Retail")))).toEqual(["another trigger of the question is not in the file, and one part alone would hide the question too often.", "“Retail” is not an option of “Use”."]);
  });

  it("says that the kind of the table is the reason, and only when it is", () => {
    const reasonsOf = (type: string, ...questionTriggers: ReturnType<typeof show>[]) => {
      const table = (name: string, text: string, kind: string) => q(name, kind, { text, columns: [col("Lock", "YesNo", { text: "Locked?" })] });
      return limitOf(versionOf(factsOf(setOf([page("P1", [table("T", "Trailers", type), table("U", "Yards", "MultiPage"), q("X", "Text", { text: "Name" })], questionTriggers)]))), "Triggers").map((text) => text.replace(/^.* Reason: /, ""));
    };
    expect(reasonsOf("MultiPage", show("X", eq("T_Lock", "Yes")))).toEqual([]);
    const [reason] = reasonsOf("TableControl", show("X", eq("T_Lock", "Yes")));
    expect(reason).toContain("“Trailers” shows its items as rows (TableControl)");
    expect(reason).toContain("(MultiPage)");
    for (const type of ["MultiPage", "TableControl"]) {
      expect(reasonsOf(type, show("U_Lock", eq("T_Lock", "Yes")))).toEqual(["it tests a column of another table."]);
      expect(reasonsOf(type, show("T", eq("T_Lock", "Yes")))).toEqual(["the table would depend on its own column."]);
    }
  });

  it("gives a reason to each trigger of each scheme here", () => {
    for (const make of Object.values(SCHEMES_HERE)) for (const text of limitOf(versionOf(make()), "Triggers")) expect(text).toMatch(/ Reason: .+\.$/);
  });

  it("says which quote types lose a question that is on two pages", () => {
    const text = q("X", "Text", { text: "Name" });
    const version = versionOf(factsOf(setOf([page("P1", [text], [], { showOnMtaQuote: false, showOnRenewalQuote: false }), page("P2", [text], [], { showOnFirstPremiumQuote: false, showOnMtaQuote: false })])));
    expect(limitOf(version, "Second places of a question")).toEqual(["Name, on the page Synthetic P2. The new scheme does not have the question for these quote types: renewal."]);
  });

  it("names a gap only in a part that this version uses", () => {
    const noInsurers = versionOf(schemeFacts(readsWith({ insurers: { ok: false, kind: "http", status: 500 } }), (html) => html));
    expect(noInsurers.document.gapLine).toBeUndefined();
    expect(noInsurers.document.sections.map(({ id }) => id)).not.toContain("gaps");
    const facts = schemeFacts(readsWith({ insurers: { ok: false, kind: "http", status: 500 } }), (html) => html);
    const both = versionOf({ ...facts, gaps: [...facts.gaps, { part: "riskGroups", text: "A made-up gap." }] });
    expect(both.document.gapLine).toContain("1 part was not read in full: Risk groups.");
    expect(JSON.stringify(both.document.sections.find(({ id }) => id === "gaps"))).toContain("A made-up gap.");
  });

  it("names the links to document templates, also of a question that is not in the file", () => {
    const version = versionOf(factsOf(setOf([page("P1", [q("Terms", "CheckBox", { text: "Do you agree?", termsConditionsTemplateId: "71" }), q("Form", "DownloadDocument", { text: "Download the form", downloadDocumentTemplateId: "72" })])])));
    expect(limitOf(version, "Links to document templates")).toEqual(["“Do you agree?”", "“Download the form” (the question is not in the file)"]);
    expect(limitOf(version, "Settings of questions and pages").join()).not.toContain("template");
  });

  it("says in the list which part Assist did not read, as the page does", () => {
    const facts = factsOf(setOf([page("P1", [q("X", "Text", { text: "Name" })])]));
    const gap = "A made-up gap.";
    const without = { ...facts, gaps: [] as SchemeFacts["gaps"] };
    const version = versionOf({ ...without, gaps: [{ part: "riskGroups", text: gap, details: ["A made-up detail."] }, { part: "insurers", text: "Not for this version." }] });
    const text = buildListMarkdown(version);
    expect(text).toContain(version.document.gapLine!.split(":")[0]!);
    expect(text).toMatch(/^- .*Risk groups.*A made-up gap\\?\. A made-up detail/m);
    expect(text).not.toContain("Not for this version");
    expect(buildListMarkdown(versionOf(without))).not.toContain(BUILD_TEXT.listGaps);
  });

  it("says what the chat can change after the import", () => {
    const where = BUILD_TEXT.where.join(" ");
    for (const words of ["add a question or an option", "required or optional", "help text", "information text", "quote types"]) expect(where).toContain(words);
  });

  it("makes a file of its own, and the specification does not change with it", () => {
    const version = versionOf(roundTripFacts());
    const text = buildListMarkdown(version);
    for (const { title, items } of version.limits) {
      expect(text).toContain(title);
      expect((text.match(/^- /gm) ?? []).length).toBeGreaterThanOrEqual(items.length);
    }
    expect(text).toContain("“Number of employees”: default value");
    expect(text).toMatch(/^# Parts to add after the import: Synthetic boat yards\n/);
    expect(buildListFileName(version)).toBe("parts-to-add-after-import-dev-40035-saved-2026-12-24.md");
    expect(buildMarkdown(version)).not.toContain("Reason:");
  });
});
