import { describe, expect, it } from "vitest";
import { column, question, setWithPages, validSet } from "../../../test/question-set-builder";
import type { AddOption } from "../change/one-change";
import { ONE_CHANGE_SCHEMA } from "../change/one-change-schema";
import { failed, passed, type Check } from "../checks/types";
import type { QuestionSet } from "../question-set/types";
import {
  BUILD_OPS,
  SECTION_REPLY_SCHEMA,
  parseSectionReply,
  recordSection,
  sectionPlace,
  sectionReplySchema,
  specNameIndex,
  startBuild,
  type BuildChange,
  type BuildOptions,
  type SectionReply,
  type SpecBuild,
} from "./spec-build";
import { MAX_INDEX_NAME_CHARS, MAX_PAGE_TITLE_CHARS } from "./spec-index";
import type { ColumnsOperation, TableOperation } from "./spec-table";

// The section call of a specification build (slice 11 Tasks 21, 26, and 28): the reply of the model, and the apply of one
// section to the set of the build with the slice 2 pipeline. All values are synthetic.

const A = "section-2";
const B = "section-3";
const C = "section-4";
const FLAGS = { showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };

type NewPageOperation = Extract<BuildChange, { op: "add-page" }>;
type QuestionOperation = Extract<BuildChange, { op: "add-question" }>;

function addPage(questionPageId = "PageProperty", pageTitle = "Property"): NewPageOperation {
  return { op: "add-page", page: { questionPageId, pageTitle, stubTitle: pageTitle, ...FLAGS } };
}

function addQuestion(formName: string, controlType = "Text", page = "PageProperty"): QuestionOperation {
  return { op: "add-question", page, question: { formName, controlType, text: `Synthetic ${formName}`, required: false, options: [], ...FLAGS } };
}

const ADD_SELECT: QuestionOperation = { ...addQuestion("WallType"), question: { ...addQuestion("WallType", "DropDown").question, options: [{ key: "1", value: "Brick" }] } };
const ADD_OPTION: AddOption = { op: "add-option", formName: "WallType", option: { key: "2", value: "Timber" } };
// The same change after the parser gave the option its answer as the label.
const LABELLED_OPTION: AddOption = { ...ADD_OPTION, option: { key: "Timber", value: "Timber" } };

type TableQuestion = TableOperation["question"];
type Column = TableQuestion["columns"][number];

function newColumn(formName: string, controlType = "Text"): Column {
  return { formName, controlType, text: `Synthetic ${formName}`, required: false, options: [], ...FLAGS };
}

// A table whose specification gives no key question, no link text, and no row limit.
function addTable(columns: Column[], overrides: Partial<TableQuestion> = {}): TableOperation {
  const table = { formName: "Tenants", controlType: "MultiPage", text: "Tenant", required: false, ...FLAGS, keyColumn: null, linkText: null, rowLimit: null, columns };
  return { op: "add-table", page: "PageProperty", question: { ...table, ...overrides } };
}

function addColumns(formName: string, ...columns: Column[]): ColumnsOperation {
  return { op: "add-columns", formName, columns };
}

const TENANT_COLUMNS = [newColumn("Rent", "Money"), newColumn("Name"), newColumn("Trade")];

function reply(...operations: BuildChange[]): SectionReply {
  return { operations, notBuilt: null };
}

const REPLY = reply(addPage(), addQuestion("YearBuilt", "Number"), ADD_SELECT, ADD_OPTION);

// A build of one page with the given sections, on the set.
function start(sectionIds: string[] = [A, B, C], set: QuestionSet = validSet(), title = "Property"): SpecBuild {
  return startBuild(set, [{ title, sectionIds }]);
}

function record(build: SpecBuild, sectionId: string, value: SectionReply, options?: BuildOptions): SpecBuild {
  return recordSection(build, sectionId, { reply: value }, options);
}

function stateOf(build: SpecBuild, sectionId: string) {
  return build.pages.flatMap((page) => page.sections).find((section) => section.sectionId === sectionId)!;
}

// The valid set with a post-quote page at the end that is not one of Core's own pages.
function withPostQuotePage(): QuestionSet {
  const set = validSet();
  set.questionPages.push({ ...set.questionPages[0]!, questionPageId: "PagePost", pageTitle: "After the quote", questions: [], isPostQuote: true });
  return set;
}

function pageOf(set: QuestionSet, id = "PageProperty") {
  return set.questionPages.find((page) => page.questionPageId === id);
}

function namesOf(set: QuestionSet, id?: string) {
  return pageOf(set, id)?.questions.map((item) => item.formName);
}

// The state of one section that the reply builds on a fresh set.
function outcomeOf(value: SectionReply, options?: BuildOptions) {
  return stateOf(record(start(), A, value, options), A);
}

describe("parseSectionReply", () => {
  it("gives each option its answer as the label, for a question, a column, a new column, and a new option", () => {
    const names = [{ key: "BlockOfFlats", value: "Block of flats" }, { key: "House", value: "House" }];
    const labels = [{ key: "Block of flats", value: "Block of flats" }, { key: "House", value: "House" }];
    const column = (options: Column["options"]): Column => ({ ...newColumn("Kind", "DropDown"), options });
    const question = addQuestion("WallType", "DropDown");
    const replyWith = (options: typeof names) =>
      reply({ ...question, question: { ...question.question, options } }, addTable([column(options)]), addColumns("Tenants", column(options)), { ...ADD_OPTION, option: options[0] });
    expect(parseSectionReply(structuredClone(replyWith(names)))).toEqual({ ok: true, reply: replyWith(labels) });
  });

  it("reads each operation, a table, and the columns of a table, with no reason when the changes build everything", () => {
    const value = reply(addPage(), addQuestion("YearBuilt"), LABELLED_OPTION, addTable(TENANT_COLUMNS), addColumns("Tenants", newColumn("Email")));
    expect(parseSectionReply(structuredClone(value))).toEqual({ ok: true, reply: value });
  });

  it("gives a condition the answer when it names an option by its key, for a question and for a column", () => {
    const options = [{ key: "BlockOfFlats", value: "Block of flats" }, { key: "House", value: "Flat" }, { key: "Flat", value: "House" }];
    const question = addQuestion("WallType", "DropDown");
    const operations = [{ ...question, question: { ...question.question, options } }, addTable([{ ...newColumn("Kind", "DropDown"), options }])];
    const ask = (question: string, ...answers: string[]) => ({ show: ["Notes"], question, test: "is", answers });
    const conditions = [ask("WallType", "BlockOfFlats", "Flat"), ask("Kind", "blockofflats"), ask("Tenants_Kind", "BlockOfFlats"), ask("Other", "BlockOfFlats")];
    const read = parseSectionReply({ operations, conditions, notBuilt: null });
    // "Flat" is an answer and also the key of another option, so it stays.
    expect(read.ok && read.reply.conditions?.map(({ answers }) => answers)).toEqual([["Block of flats", "Flat"], ["Block of flats"], ["Block of flats"], ["BlockOfFlats"]]);
  });

  it.each([["YesNo", "Yes", "No"], ["YesNoDropDown", "no", "YES"], ["CheckBox", " Yes ", "No"]])("drops the options of a %s that say only %s and %s, for a question, a column, and a new column", (type, ...answers) => {
    const options = answers.map((value, index) => ({ key: String(index + 1), value }));
    const replyWith = (given: typeof options) => {
      const [question, column] = [addQuestion("LiftYN", type), { ...newColumn("HeatYN", type), options: given }];
      return reply({ ...question, question: { ...question.question, options: given } }, addTable([newColumn("Name"), column]), addColumns("Tenants", { ...column, formName: "LetYN" }));
    };
    expect(parseSectionReply(replyWith(options))).toEqual({ ok: true, reply: replyWith([]) });
    // A condition can still name the answer by the key of the option.
    const read = parseSectionReply({ ...replyWith(options), conditions: [{ show: ["Notes"], question: "LiftYN", test: "is", answers: ["1"] }] });
    expect(read.ok && read.reply.conditions?.[0]?.answers).toEqual([answers[0]]);
  });

  it.each([
    ["other answers", "YesNo", ["Yes", "No", "Not known"]],
    ["one of the two answers", "YesNo", ["Yes"]],
    ["Yes and No on a text", "Text", ["Yes", "No"]],
    ["Yes and No on a list", "Radio", ["Yes", "No"]],
  ])("keeps the options for %s", (_name, type, answers) => {
    const question = addQuestion("LiftYN", type);
    const value = reply({ ...question, question: { ...question.question, options: answers.map((answer) => ({ key: answer, value: answer })) } });
    expect(parseSectionReply(structuredClone(value))).toEqual({ ok: true, reply: value });
  });

  it("loses only the question with other options, and the section keeps the rest", () => {
    const question = addQuestion("LiftYN", "YesNo");
    const wrong = { ...question, question: { ...question.question, options: [{ key: "Not known", value: "Not known" }] } };
    const state = outcomeOf(reply(addPage(), wrong, addQuestion("YearBuilt")));
    expect(state).toMatchObject({ state: "built", items: [{ kind: "page" }, { formName: "YearBuilt" }], skipped: [{ what: "question", text: "Synthetic LiftYN", problems: [{ kind: "field-not-allowed", field: "options" }] }] });
  });

  it("names the question when it is the only one of its section, and the section fails", () => {
    const question = addQuestion("LiftYN", "YesNo");
    const wrong = { ...question, question: { ...question.question, options: [{ key: "Not known", value: "Not known" }] } };
    expect(outcomeOf(reply(addPage(), wrong))).toMatchObject({ state: "failed", failure: { kind: "not-applied", skipped: [{ what: "question", text: "Synthetic LiftYN", problems: [{ kind: "field-not-allowed", field: "options" }] }] } });
  });

  it("reads the reason for the part that the section does not build, also beside operations", () => {
    expect(parseSectionReply({ operations: [], notBuilt: " The section is a cover note. " })).toEqual({ ok: true, reply: { operations: [], notBuilt: "The section is a cover note." } });
    const value = { operations: [LABELLED_OPTION], notBuilt: "A trigger." };
    expect(parseSectionReply(value)).toEqual({ ok: true, reply: value });
  });

  it("does not use a position that the reply gives, because code gives the position", () => {
    const value = { operations: [{ ...addPage(), after: "Nowhere" }, { ...addQuestion("YearBuilt"), after: "Nowhere" }, { ...addTable(TENANT_COLUMNS), after: 7 }], notBuilt: null };
    expect(parseSectionReply(value)).toEqual({ ok: true, reply: reply(addPage(), addQuestion("YearBuilt"), addTable(TENANT_COLUMNS)) });
  });

  it("names the place of a fault in a column", () => {
    const columns = [TENANT_COLUMNS[0]!, { ...TENANT_COLUMNS[1]!, required: "no" as never }];
    expect(parseSectionReply(reply(addTable(columns)))).toEqual({ ok: false, issues: [{ path: "$.operations[0].question.columns[1].required", message: "expected true or false" }] });
    expect(parseSectionReply(reply(addColumns("Tenants", ...columns)))).toEqual({ ok: false, issues: [{ path: "$.operations[0].columns[1].required", message: "expected true or false" }] });
  });

  it.each([
    ["a value that is not an object", []],
    ["no operations", { notBuilt: null }],
    ["no notBuilt", { operations: [] }],
    ["an extra field", { operations: [], notBuilt: null, note: "x" }],
    ["an operation that is not a slice 2 change", { operations: [{ op: "add-trigger" }], notBuilt: null }],
    ["an operation with an extra field", { operations: [{ ...ADD_OPTION, note: "x" }], notBuilt: null }],
    ["a slice 2 op that a build does not use", { operations: [{ op: "remove-question", formName: "ShopName" }], notBuilt: null }],
    ["an insurer op", { operations: [{ op: "scheme.add-insurer", insurerName: "Acme" }], notBuilt: null }],
    ["a lookup question, because a built set has no lookups", { operations: [{ ...addQuestion("Trade"), question: { ...addQuestion("Trade", "FileLookup").question, fileLookup: "12" } }], notBuilt: null }],
    ["a table with an extra field in a column", reply(addTable([{ ...TENANT_COLUMNS[0]!, note: "x" } as never]))],
    ["a table with no columns list", reply(addTable(null as never))],
    ["columns with no list", { operations: [{ op: "add-columns", formName: "Tenants" }], notBuilt: null }],
    ["columns with a lookup", reply(addColumns("Tenants", { ...TENANT_COLUMNS[0]!, fileLookup: "12" } as never))],
    ["a blank reason", { operations: [], notBuilt: " " }],
  ])("refuses %s", (_name, value) => {
    expect(parseSectionReply(value).ok).toBe(false);
  });

  it("never throws", () => {
    const value = { get operations(): never { throw new Error("boom"); }, notBuilt: null };
    expect(parseSectionReply(value)).toEqual({ ok: false, issues: expect.any(Array) });
  });
});

describe("sectionReplySchema", () => {
  type Variant = { properties: { op: { enum: string[] } } & Record<string, unknown>; required: string[]; additionalProperties: boolean };
  const variantsOf = (schema: unknown) => (schema as { properties: { operations: { items: { anyOf: Variant[] } } } }).properties.operations.items.anyOf;
  const opsOf = (schema: unknown) => variantsOf(schema).map((variant) => variant.properties.op.enum[0]);

  it("holds the build ops only, with no lookup variant", () => {
    expect(BUILD_OPS).toEqual(["add-page", "add-question", "add-option", "add-table", "add-columns"]);
    expect(opsOf(SECTION_REPLY_SCHEMA).sort()).toEqual(["add-columns", "add-option", "add-page", "add-question", "add-table", "add-table"]);
    expect(JSON.stringify(SECTION_REPLY_SCHEMA)).not.toContain("fileLookup");
  });

  it("offers no add-page when the page exists", () => {
    expect(opsOf(sectionReplySchema(null))).toEqual(opsOf(SECTION_REPLY_SCHEMA));
    expect(opsOf(sectionReplySchema("PageProperty"))).toEqual(opsOf(SECTION_REPLY_SCHEMA).filter((op) => op !== "add-page"));
  });

  it("asks for no position in any variant, and keeps the position in the schema of the chat", () => {
    for (const variant of variantsOf(SECTION_REPLY_SCHEMA)) {
      expect(variant.properties).not.toHaveProperty("after");
      expect(variant.required).toEqual(Object.keys(variant.properties));
      expect(variant.additionalProperties).toBe(false);
    }
    expect(JSON.stringify(SECTION_REPLY_SCHEMA)).not.toMatch(/\bafter\b/);
    expect(JSON.stringify(ONE_CHANGE_SCHEMA)).toContain('"after"');
    expect(JSON.stringify(ONE_CHANGE_SCHEMA)).not.toContain("add-columns");
  });

  it("leaves out the control types that a slice 2 add refuses: multi-row, load, and discount", () => {
    const text = JSON.stringify(variantsOf(SECTION_REPLY_SCHEMA).filter((variant) => variant.properties.op.enum[0] === "add-question"));
    for (const type of ["MultiPage", "TableControl", "TotalLoad", "TotalDiscount"]) expect(text).not.toContain(`"${type}"`);
    expect(JSON.stringify(ONE_CHANGE_SCHEMA)).toContain('"MultiPage"');
  });
});

describe("specNameIndex", () => {
  it("gives each page with its form names in order, a table with its type and its columns, and the names that are on no listed page", () => {
    expect(specNameIndex(validSet())).toEqual({
      pages: [{ id: "Page1", title: "Shop details", questions: ["ShopName", "ShopType", { table: "StockItems", type: "TableControl", columns: ["Description", "Value"] }, "CoverTerm"] }],
      otherNames: ["BasicPremiumTotal"],
    });
  });

  it("gives the names of the calculation page that Core adds when the set has none", () => {
    expect(specNameIndex(setWithPages([question("Alpha")])).otherNames).toContain("TotalPremiumNet");
  });

  it("leaves out a page with a blank id, because no operation can name it, and keeps its form names", () => {
    const set = setWithPages([question("Alpha")], [question("Beta")]);
    set.questionPages[0] = { ...set.questionPages[0]!, questionPageId: " " };
    const index = specNameIndex(set);
    expect(index.pages.map(({ id }) => id)).toEqual(["Page2"]);
    expect(index.otherNames).toContain("Alpha");
    expect(index.otherNames).not.toContain("Beta");
  });

  it("leaves out Core's own pages by their id, and keeps another page with the same title", () => {
    const set = validSet();
    set.questionPages.push({ ...set.questionPages[0]!, questionPageId: "PageCover", pageTitle: "Cover Details" });
    expect(specNameIndex(set).pages.map(({ id, title }) => [id, title])).toEqual([["Page1", "Shop details"], ["PageCover", "Cover Details"]]);
  });

  it("holds no question text and no option value", () => {
    const set = validSet();
    const text = JSON.stringify(specNameIndex(set));
    for (const item of set.questionPages.flatMap((page) => page.questions)) {
      if (item.text) expect(text).not.toContain(item.text);
      for (const option of item.options ?? []) if (option.value) expect(text).not.toContain(option.value);
    }
  });
});

describe("sectionPlace", () => {
  it("gives no page id until a section builds the page, then the id of that page and the names so far", () => {
    const build = start();
    expect(sectionPlace(build, A)).toEqual({ pageTitle: "Property", pageId: null, index: specNameIndex(validSet()) });
    // The first section fails, so the next section must still be able to make the page.
    const second = recordSection(build, A, { failure: { kind: "call-failed", error: "unavailable" } });
    expect(sectionPlace(second, B).pageId).toBeNull();
    // The model can give the page another title. The place is still the page that the section made.
    const third = record(second, B, reply(addPage("PageProperty", "The property"), addQuestion("YearBuilt")));
    const place = sectionPlace(third, C);
    expect(place).toMatchObject({ pageTitle: "Property", pageId: "PageProperty" });
    expect(place.index.pages.at(-1)).toEqual({ id: "PageProperty", title: "The property", questions: ["YearBuilt"] });
    expect(sectionPlace(third, A).pageId).toBe("PageProperty");
  });

  it("gives the page of the set with the title of the page, with no regard to case, but never one of Core's own pages", () => {
    expect(sectionPlace(start([A], validSet(), "shop  Details"), A).pageId).toBe("Page1");
    expect(sectionPlace(start([A], validSet(), "Cover Details"), A).pageId).toBeNull();
  });

  it("refuses a section that is not in the plan", () => {
    expect(() => sectionPlace(start([A]), B)).toThrow("not in the plan");
  });
});

describe("recordSection", () => {
  it("applies each operation in order with the slice 2 apply, and names the section of each built item", () => {
    const build = record(start(), A, REPLY);
    expect(pageOf(build.set)?.pageTitle).toBe("Property");
    expect(namesOf(build.set)).toEqual(["YearBuilt", "WallType"]);
    expect(pageOf(build.set)?.questions[1]?.options?.map((option) => option.value)).toEqual(["Brick", "Timber"]);
    expect(stateOf(build, A)).toEqual({
      sectionId: A,
      state: "built",
      items: [
        { sectionId: A, kind: "page", pageId: "PageProperty" },
        { sectionId: A, kind: "question", pageId: "PageProperty", formName: "YearBuilt" },
        { sectionId: A, kind: "question", pageId: "PageProperty", formName: "WallType" },
        { sectionId: A, kind: "option", formName: "WallType", key: "2" },
      ],
      notBuilt: null,
      checks: expect.any(Array),
    });
    expect(stateOf(build, B)).toEqual({ sectionId: B, state: "not-run" });
  });

  it("never changes the input build", () => {
    const build = start();
    const copy = structuredClone(build);
    record(build, A, REPLY);
    expect(build).toEqual(copy);
  });

  it("records the reason of a section that builds nothing, and of the part that a built section does not build", () => {
    const build = record(start(), A, { operations: [], notBuilt: "The section is a change history." });
    expect(stateOf(build, A)).toEqual({ sectionId: A, state: "not-built", reason: "The section is a change history." });
    expect(stateOf(record(build, B, { ...REPLY, notBuilt: "A trigger." }), B)).toMatchObject({ state: "built", notBuilt: "A trigger." });
  });

  it("fails a section with no operation and no reason, so that it can run again", () => {
    const build = start();
    const empty = record(build, A, reply());
    expect(stateOf(empty, A)).toEqual({ sectionId: A, state: "failed", failure: { kind: "empty-reply" } });
    expect(empty.set).toBe(build.set);
  });

  it("does not build a section that only adds the page, and keeps no page, so that the section can run again", () => {
    const build = start();
    const failedSection = record(build, A, reply(addPage()));
    expect(stateOf(failedSection, A)).toEqual({ sectionId: A, state: "failed", failure: { kind: "empty-reply" } });
    const notBuilt = record(build, A, { operations: [addPage()], notBuilt: "The section holds rules." });
    expect(stateOf(notBuilt, A)).toEqual({ sectionId: A, state: "not-built", reason: "The section holds rules." });
    for (const result of [failedSection, notBuilt]) {
      expect(result.set).toBe(build.set);
      expect(sectionPlace(result, B).pageId).toBeNull();
      expect(stateOf(record(result, A, REPLY), A).state).toBe("built");
    }
  });

  it("keeps the questions of the other sections of a page when one section fails", () => {
    const D = "section-5";
    let build = start([A, B, C, D]);
    build = record(build, A, reply(addPage(), addQuestion("One")));
    const before = build.set;
    build = record(build, B, reply(addQuestion("ShopName")));
    expect(build.set).toBe(before);
    build = record(build, C, reply(addQuestion("Three")));
    build = record(build, D, reply(addQuestion("Four")));
    expect(namesOf(build.set)).toEqual(["One", "Three", "Four"]);
    expect(build.pages[0]!.sections.map(({ state }) => state)).toEqual(["built", "failed", "built", "built"]);
    expect(stateOf(build, B)).toMatchObject({ sectionId: B, state: "failed", failure: { kind: "not-applied", operations: [{ index: 0, problems: [{ kind: "name-refused", formName: "ShopName" }] }] } });
  });

  it("applies a late failure to the set of the build, and never undoes a built section", () => {
    const built = record(start(), A, REPLY);
    const late = recordSection(built, B, { failure: { kind: "call-failed", error: "unavailable" } });
    expect(late.set).toBe(built.set);
    expect(stateOf(late, B)).toEqual({ sectionId: B, state: "failed", failure: { kind: "call-failed", error: "unavailable" } });
    expect(recordSection(late, A, { failure: { kind: "unreadable" } })).toBe(late);
    expect(record(late, A, reply(addQuestion("Other")))).toBe(late);
  });

  it("lets a section that built nothing run again, because the set can have more now", () => {
    let build = record(start(), A, { operations: [], notBuilt: "The set has no table." });
    build = record(build, B, REPLY);
    build = record(build, A, reply(addQuestion("Roof")));
    expect(stateOf(build, A).state).toBe("built");
  });

  it("refuses a section that is not in the plan", () => {
    expect(() => record(start([A]), B, REPLY)).toThrow("not in the plan");
  });

  it("fails the section when a fail check finds a new problem after the apply", () => {
    const noWallType: Check = {
      id: "no-wall-type",
      level: "fail",
      source: "A synthetic check",
      title: "No question is named WallType",
      run: ({ nameIndex }) => (nameIndex.byName.has("WallType") ? failed([{ target: "WallType", message: "Found." }]) : passed()),
    };
    const build = start();
    const result = record(build, A, REPLY, { checks: [noWallType] });
    expect(result.set).toBe(build.set);
    expect(stateOf(result, A)).toMatchObject({ failure: { kind: "check-failed", checkIds: ["no-wall-type"] } });
  });

  it("does not fail the section for a problem that the set had before it, or for a warn check", () => {
    const always: Check = { id: "always", level: "fail", source: "A synthetic check", title: "Always fails", run: () => failed([{ target: "ShopName", message: "Found." }]) };
    const warn: Check = { id: "warn", level: "warn", source: "A synthetic check", title: "A note", run: ({ nameIndex }) => (nameIndex.byName.has("WallType") ? failed([{ target: "WallType", message: "Found." }]) : passed()) };
    expect(outcomeOf(REPLY, { checks: [always, warn] }).state).toBe("built");
  });

  it("does not fail the section when a new page moves the path of a problem that the set had before it", () => {
    // The finding names the place of the calculation page. The new page comes before it, so its path changes.
    const pathCheck: Check = {
      id: "path-check",
      level: "fail",
      source: "A synthetic check",
      title: "A path target",
      run: ({ set }) => failed([{ target: `questionPages[${set.questionPages.findIndex((page) => page.questionPageId === "PageCalculation")}].pageTitle`, message: "Found." }]),
    };
    expect(outcomeOf(REPLY, { checks: [pathCheck] }).state).toBe("built");
  });

  it("fails the section when a check with a path target finds more problems after it", () => {
    const perPage: Check = {
      id: "per-page",
      level: "fail",
      source: "A synthetic check",
      title: "One finding for each page",
      run: ({ set }) => failed(set.questionPages.map((_page, index) => ({ target: `questionPages[${index}].pageTitle`, message: "Found." }))),
    };
    expect(outcomeOf(REPLY, { checks: [perPage] })).toMatchObject({ failure: { kind: "check-failed", checkIds: ["per-page"] } });
  });

  it("runs the slice 1 checks by default", () => {
    const state = outcomeOf(REPLY);
    expect(state.state === "built" && state.checks.map((check) => check.id)).toContain("unique-form-name");
  });
});

describe("recordSection: the position", () => {
  it("puts the questions at the end of a page that has questions, in the order of the reply", () => {
    const build = record(start([A], validSet(), "Shop details"), A, reply(addQuestion("One", "Text", "Page1"), { ...addTable([newColumn("Name")]), page: "Page1" }, addQuestion("Two", "Text", "Page1")));
    expect(namesOf(build.set, "Page1")).toEqual(["ShopName", "ShopType", "StockItems", "CoverTerm", "One", "Tenants", "Two"]);
  });

  it("puts the questions of a section that runs again before the first question of a later section", () => {
    let build = record(start(), A, reply(addPage(), addQuestion("One")));
    build = recordSection(build, B, { failure: { kind: "unreadable" } });
    build = record(build, C, reply(addQuestion("Five"), addQuestion("Six")));
    build = record(build, B, reply(addQuestion("Two"), addTable([newColumn("Name")]), addQuestion("Four")));
    expect(namesOf(build.set)).toEqual(["One", "Two", "Tenants", "Four", "Five", "Six"]);
  });

  it("puts them at the start of the page when only later sections built on it", () => {
    let build = record(start(), B, reply(addPage(), addQuestion("Two")));
    build = record(build, A, reply(addQuestion("One")));
    expect(namesOf(build.set)).toEqual(["One", "Two"]);
  });

  it("puts a new page after the last page of questions, and before the page of a later part of the plan", () => {
    const plan = [["Property", A], ["Cover", B], ["Claims", C]].map(([title, id]) => ({ title: title!, sectionIds: [id!] }));
    let build = record(startBuild(validSet(), plan), A, reply(addPage(), addQuestion("One")));
    build = recordSection(build, B, { failure: { kind: "unreadable" } });
    build = record(build, C, reply(addPage("PageClaims", "Claims"), addQuestion("Three", "Text", "PageClaims")));
    build = record(build, B, reply(addPage("PageCover", "Cover"), addQuestion("Two", "Text", "PageCover")));
    expect(build.set.questionPages.map((page) => page.questionPageId)).toEqual(["Page1", "PageProperty", "PageCover", "PageClaims", "PageCalculation", "PageUnderwriting"]);
  });

  it("puts a new page first when the set has only Core's own pages", () => {
    const set = validSet();
    set.questionPages = set.questionPages.slice(1);
    const build = record(start([A], set), A, reply(addPage(), addQuestion("One")));
    expect(build.set.questionPages.map((page) => page.questionPageId)).toEqual(["PageProperty", "PageCalculation", "PageUnderwriting"]);
  });

  it("puts a new page before a post-quote page of the base set", () => {
    const build = record(start([A], withPostQuotePage()), A, reply(addPage(), addQuestion("One")));
    expect(build.set.questionPages.map((page) => page.questionPageId)).toEqual(["Page1", "PageProperty", "PageCalculation", "PageUnderwriting", "PagePost"]);
  });

  it("puts the questions of a section that runs again before a later section that starts with a table", () => {
    let build = record(start(), A, reply(addPage(), addQuestion("One")));
    build = record(build, C, reply(addTable([newColumn("Name")]), addQuestion("Last")));
    build = record(build, B, reply(addQuestion("Two")));
    expect(namesOf(build.set)).toEqual(["One", "Two", "Tenants", "Last"]);
  });
});

describe("recordSection: every problem of a failed section", () => {
  const failureOf = (...operations: BuildChange[]) => {
    const state = outcomeOf(reply(...operations));
    return state.state === "failed" ? state.failure : state.state;
  };

  it("gives the problems of each operation, not only of the first", () => {
    expect(failureOf(addPage(), addQuestion("ShopName"), addQuestion("Crew", "MultiPage"), addQuestion("BrokerName"), addQuestion("ShopName"))).toMatchObject({
      kind: "not-applied",
      operations: [
        { index: 1, problems: [{ kind: "name-refused", formName: "ShopName" }] },
        { index: 2, problems: [{ kind: "control-type-not-allowed", formName: "Crew", controlType: "MultiPage" }] },
        { index: 3, problems: [{ kind: "name-reserved", formName: "BrokerName" }] },
        { index: 4, problems: [{ kind: "name-refused", formName: "ShopName" }] },
      ],
    });
  });

  it("does not report a question for the page that failed, and still reports its own problems", () => {
    expect(failureOf(addPage("Page Property"), addQuestion("Good", "Text", "Page Property"), addQuestion("BrokerName", "Text", "Page Property"))).toMatchObject({
      kind: "not-applied",
      operations: [
        { index: 0, problems: [{ kind: "page-id-has-whitespace", page: "Page Property" }] },
        { index: 2, problems: [{ kind: "name-reserved", formName: "BrokerName" }] },
      ],
    });
    expect(failureOf(addPage("PageCalculation"), addQuestion("Good", "Text", "PageCalculation"))).toMatchObject({
      kind: "not-applied",
      operations: [{ index: 0, problems: [{ kind: "page-id-exists", page: "PageCalculation" }, { kind: "page-id-reserved", page: "PageCalculation" }] }],
    });
  });

  it("puts a page that failed at its normal place, so that a second page gets no false problem", () => {
    const build = record(start([A], withPostQuotePage()), A, reply(addPage("Page Property"), addPage("PageCover", "Cover"), addQuestion("Good", "Text", "PageCover")));
    expect(stateOf(build, A)).toMatchObject({ state: "built", items: [{ kind: "page" }, { kind: "question", formName: "Good" }], skipped: [{ what: "page", text: "Property", problems: [{ kind: "page-id-has-whitespace", page: "Page Property" }] }] });
  });

  const select = (formName: string, controlType = "DropDown"): QuestionOperation => ({ ...ADD_SELECT, question: { ...ADD_SELECT.question, formName, controlType } });
  const option = (formName: string, key: string, value: string): AddOption => ({ op: "add-option", formName, option: { key, value } });
  const problemsAfterFirst = (...operations: BuildChange[]) => {
    const failure = failureOf(addPage(), ...operations);
    return typeof failure === "object" && failure.kind === "not-applied" ? failure.operations.filter(({ index }) => index > 1) : failure;
  };

  it("does not report a good option or a good column of a question that failed", () => {
    const table = addTable([newColumn("Name")], { formName: "BrokerName" });
    expect(problemsAfterFirst(table, addColumns("BrokerName", newColumn("Email")))).toEqual([]);
    expect(problemsAfterFirst(select("Notes"), option("Notes", "2", "Timber"))).toEqual([]);
    // The page does not exist, or it is one of Core's own.
    for (const page of ["PageOther", "PageCalculation"]) {
      expect(problemsAfterFirst({ ...select("WallType"), page }, option("WallType", "2", "Timber"))).toEqual([]);
      expect(problemsAfterFirst({ ...addTable([newColumn("Name")]), page }, addColumns("Tenants", newColumn("Email")))).toEqual([]);
    }
  });

  it("reports the own problems of an option and of a column of a question that failed", () => {
    const table = addTable([newColumn("Name")], { formName: "BrokerName" });
    expect(problemsAfterFirst(table, addColumns("BrokerName", newColumn("Name"), newColumn("Inner", "TableControl"), newColumn("Wall", "Radio")))).toEqual([
      {
        index: 2,
        problems: [
          { kind: "name-refused", formName: "BrokerName_Name" },
          { kind: "new-column-type-not-allowed", formName: "BrokerName", column: "Inner", controlType: "TableControl", parentType: "MultiPage" },
          { kind: "new-column-no-options", formName: "BrokerName", column: "Wall", controlType: "Radio" },
        ],
      },
    ]);
    expect(problemsAfterFirst(select("Notes"), option("Notes", "1", "Timber"))).toEqual([{ index: 2, problems: [{ kind: "option-key-exists", formName: "Notes", key: "1" }] }]);
    expect(problemsAfterFirst(addQuestion("Notes"), option("Notes", "1", "Timber"))).toEqual([{ index: 2, problems: [{ kind: "not-a-select-question", formName: "Notes" }] }]);
  });

  it("checks an option against the question of the reply that failed, not against the question of the set with that name", () => {
    expect(problemsAfterFirst(select("ShopName"), option("ShopName", "2", "Timber"))).toEqual([]);
    expect(problemsAfterFirst(select("ShopName"), option("ShopName", "1", "Timber"))).toEqual([{ index: 2, problems: [{ kind: "option-key-exists", formName: "ShopName", key: "1" }] }]);
  });

  it("does not report the type of a question again when that type is the fault, and still checks its options and columns", () => {
    expect(problemsAfterFirst(select("WallType", "Colour"), option("WallType", "2", "Timber"), option("WallType", "1", "Stone"))).toEqual([{ index: 3, problems: [{ kind: "option-key-exists", formName: "WallType", key: "1" }] }]);
    expect(problemsAfterFirst(select("WallType", "Text"), option("WallType", "2", "Timber"))).toEqual([]);
    expect(problemsAfterFirst(addTable([newColumn("Name")], { controlType: "Text" }), addColumns("Tenants", newColumn("Email"), newColumn("Name")))).toEqual([{ index: 2, problems: [{ kind: "name-refused", formName: "Tenants_Name" }] }]);
  });

  it("keeps the type of a table when only a column has a wrong type", () => {
    const wall: Column = { ...newColumn("Wall", "Radio"), options: [{ key: "1", value: "Brick" }] };
    expect(outcomeOf(reply(addPage(), addTable([newColumn("Name"), newColumn("Site", "Address")], { controlType: "TableControl" }), addColumns("Tenants", wall)))).toMatchObject({
      state: "built",
      skipped: [
        { what: "column", text: "Synthetic Site", problems: [{ kind: "new-column-type-not-allowed", column: "Site", parentType: "TableControl" }] },
        { what: "column", text: "Synthetic Wall", problems: [{ kind: "new-column-type-not-allowed", formName: "Tenants", column: "Wall", controlType: "Radio", parentType: "TableControl" }] },
      ],
    });
  });

  it("does not check an option when two questions of the reply have its form name", () => {
    // Code cannot know which of the two the answer is for, so it leaves out the second question and the answer.
    expect(outcomeOf(reply(addPage(), select("WallType"), addQuestion("WallType"), option("WallType", "2", "Stone")))).toMatchObject({
      state: "built",
      items: [{ kind: "page" }, { kind: "question", formName: "WallType" }],
      skipped: [{ what: "question", text: "Synthetic WallType", problems: [{ kind: "name-refused", formName: "WallType" }] }, { what: "answer", text: "Stone", problems: [] }],
    });
  });

  it("fails an add-question with a multi-row type, because add-table gives the columns", () => {
    expect(failureOf(addPage(), addQuestion("Occupants", "MultiPage"))).toMatchObject({ operations: [{ index: 1, problems: [{ kind: "control-type-not-allowed", formName: "Occupants", controlType: "MultiPage" }] }] });
  });

  it("fails a question on a page that the set does not have", () => {
    expect(failureOf(addQuestion("Good"))).toMatchObject({ operations: [{ index: 0, problems: [{ kind: "page-not-found", page: "PageProperty" }] }] });
  });
});

describe("recordSection: a part that does not apply", () => {
  it("builds the other questions and their conditions, and names the part with its problem", () => {
    const when = { show: ["Tenure"], question: "WallType", test: "is" as const, answers: ["Brick"] };
    const build = record(start(), A, { ...reply(addPage(), ADD_SELECT, addQuestion("ShopName"), addQuestion("Tenure")), conditions: [when] } as SectionReply);
    expect(namesOf(build.set)).toEqual(["WallType", "Tenure"]);
    expect(stateOf(build, A)).toMatchObject({ state: "built", skipped: [{ what: "question", text: "Synthetic ShopName", problems: [{ kind: "name-refused", formName: "ShopName" }] }] });
    expect(pageOf(build.set)!.questionTriggers).toMatchObject([{ targetQuestion: "Tenure" }]);
  });

  it("does not give an answer or a condition of a question that it left out to another question with that name", () => {
    const set = validSet();
    pageOf(set, set.questionPages[0]!.questionPageId!)!.questions.push({ ...question("WallType", "DropDown"), options: [{ key: "1", value: "Clay" }] });
    const when = { show: ["Tenure"], question: "WallType", test: "is" as const, answers: ["Clay"] };
    const build = record(start([A], set), A, { ...reply(addPage(), ADD_SELECT, ADD_OPTION, addQuestion("Tenure")), conditions: [when] } as SectionReply);
    const state = stateOf(build, A);
    expect(state.state === "built" && state.skipped?.map(({ what }) => what)).toEqual(["question", "answer", "condition"]);
    expect(build.set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "WallType")?.options).toHaveLength(1);
    expect(pageOf(build.set)!.questionTriggers).toEqual([]);
  });

  it.each([["a column that it left out", ["Name", "Vet"]], ["a table that it left out", []]])("does not give the condition of %s to another question with the short name", (_, columns) => {
    const set = validSet();
    pageOf(set, set.questionPages[0]!.questionPageId!)!.questions.push(question("Fee", "YesNo"));
    const wrong = { ...newColumn("Fee", "Slider") };
    const table = addTable([...columns.map((name) => newColumn(name)), wrong]);
    const conditions = [{ show: ["Tenants_Vet"], question: "Fee", test: "is" as const, answers: ["Yes"] }, { show: ["Tenure"], question: "Tenants_Fee", test: "is" as const, answers: ["Yes"] }];
    const build = record(start([A], set), A, { ...reply(addPage(), addQuestion("Tenure"), table), conditions } as SectionReply);
    const state = stateOf(build, A);
    expect(state.state === "built" && state.skipped?.map(({ what }) => what)).toEqual([columns.length === 0 ? "table" : "column", "condition"]);
    const triggersOf = (one: typeof set) => one.questionPages.flatMap(({ questionTriggers }) => questionTriggers);
    expect(triggersOf(build.set)).toEqual(triggersOf(set));
  });

  it("has no skipped part when all parts apply", () => {
    expect(stateOf(record(start(), A, REPLY), A)).not.toHaveProperty("skipped");
  });
});

describe("recordSection: the limits of the name index", () => {
  const long = "A".repeat(MAX_INDEX_NAME_CHARS + 1);
  const max = MAX_INDEX_NAME_CHARS;

  it("refuses a form name that the body of a later section cannot hold, for a question, a table, and a column", () => {
    const problemsOf = (...operations: BuildChange[]) => outcomeOf(reply(addPage(), ...operations));
    const problem = (formName: string) => ({ failure: { operations: [{ problems: [{ kind: "name-not-in-index", formName, max }] }] } });
    expect(problemsOf(addQuestion(long))).toMatchObject(problem(long));
    expect(problemsOf(addQuestion("Year\u0000Built"))).toMatchObject(problem("Year\u0000Built"));
    expect(problemsOf(addTable([newColumn("Name")], { formName: long }))).toMatchObject(problem(long));
    const skipped = { state: "built", skipped: [{ what: "column", problems: [{ kind: "name-not-in-index", formName: `Tenants_${long}`, max }] }] };
    expect(problemsOf(addTable([newColumn("Name"), newColumn(long)]))).toMatchObject(skipped);
    expect(problemsOf(addTable([newColumn("Name")]), addColumns("Tenants", newColumn(long)))).toMatchObject(skipped);
    expect(problemsOf(addQuestion(long.slice(1))).state).toBe("built");
  });

  it("refuses a page id and a page title that the body of a later section cannot hold", () => {
    const problemsOf = (id: string, title: string) => outcomeOf(reply(addPage(id, title), addQuestion("One", "Text", id)));
    const problem = (page: string, part: string) => ({ failure: { operations: [{ index: 0, problems: [{ kind: "page-not-in-index", page, part, max: part === "id" ? max : MAX_PAGE_TITLE_CHARS }] }] } });
    expect(problemsOf(long, "Property")).toMatchObject(problem(long, "id"));
    for (const title of ["Pro\nperty", "A".repeat(MAX_PAGE_TITLE_CHARS + 1)]) expect(problemsOf("PageProperty", title)).toMatchObject(problem("PageProperty", "title"));
    expect(problemsOf("PageProperty", "A".repeat(MAX_PAGE_TITLE_CHARS)).state).toBe("built");
  });
});

describe("recordSection: Core's own pages", () => {
  it.each(["PageCalculation", "PageUnderwriting"])("fails the section for a question, a table, a column, or an option on %s, and names the page", (corePage) => {
    const set = validSet();
    pageOf(set, corePage)!.questions.push(question("CoreTable", "MultiPage", [column("Name")]), { ...question("CoreSelect", "DropDown"), options: [] });
    const problem = (formName: string) => [{ kind: "core-page-question", page: corePage, formName }];
    const build = record(start([A], set), A, reply(addQuestion("YearBuilt", "Text", corePage), { ...addTable([newColumn("Name")]), page: corePage }, addColumns("CoreTable", newColumn("Email")), { ...ADD_OPTION, formName: "CoreSelect" }));
    expect(build.set).toBe(set);
    expect(stateOf(build, A)).toMatchObject({
      failure: { kind: "not-applied", operations: [{ index: 0, problems: problem("YearBuilt") }, { index: 1, problems: problem("Tenants") }, { index: 2, problems: problem("CoreTable") }, { index: 3, problems: problem("CoreSelect") }] },
    });
  });

  it.each(["pagecalculation", "PAGEUNDERWRITING"])("refuses the new page id %s, which differs only in case from one of them", (id) => {
    expect(outcomeOf(reply(addPage(id), addQuestion("YearBuilt", "Text", id)))).toMatchObject({ failure: { kind: "not-applied", operations: [{ index: 0, problems: [{ kind: "page-id-reserved", page: id }] }] } });
  });

  it.each([["PageCalculation", "Cover Details"], ["PageUnderwriting", "Endorsements"]])("builds a new page with the title of %s, and leaves that page as it was", (corePage, title) => {
    const set = validSet();
    const build = record(start([A], set, title), A, reply(addPage("PageProperty", title), addQuestion("YearBuilt", "Number")));
    expect(build.set.questionPages.filter((item) => item.pageTitle === title).map((item) => item.questionPageId).sort()).toEqual([corePage, "PageProperty"].sort());
    expect(namesOf(build.set)).toEqual(["YearBuilt"]);
    expect(pageOf(build.set, corePage)).toEqual(pageOf(set, corePage));
  });
});

describe("recordSection: add-table", () => {
  function build(change: TableOperation) {
    const result = record(start(), A, reply(addPage(), change));
    const state = stateOf(result, A);
    if (state.state !== "built") throw new Error(JSON.stringify(state));
    return { table: pageOf(result.set)!.questions[0]!, items: state.items };
  }

  it("names the section of the table and of each column, and marks each value that code suggests", () => {
    const { table, items } = build(addTable(TENANT_COLUMNS));
    expect(items.slice(1)).toEqual([
      {
        sectionId: A,
        kind: "table",
        pageId: "PageProperty",
        formName: "Tenants",
        keyQuestion: { value: "Name", from: "suggestion" },
        linkText: { value: "Add another Tenant", from: "suggestion" },
        rowLimit: { value: 10, from: "suggestion" },
      },
      ...["Rent", "Name", "Trade"].map((name) => ({ sectionId: A, kind: "column", formName: "Tenants", column: name })),
    ]);
    expect(table).toMatchObject({ linkText: "Add another Tenant", maxPageLimit: 10 });
    expect(table.columns.map((item) => [item.formName, item.key === true])).toEqual([["Rent", false], ["Name", true], ["Trade", false]]);
  });

  it("uses the key question, the link text, and the row limit of the specification", () => {
    const { table, items } = build(addTable(TENANT_COLUMNS, { keyColumn: "Trade", linkText: "Add a tenant", rowLimit: 25 }));
    expect(items[1]).toMatchObject({ keyQuestion: { value: "Trade", from: "specification" }, linkText: { value: "Add a tenant", from: "specification" }, rowLimit: { value: 25, from: "specification" } });
    expect(table).toMatchObject({ linkText: "Add a tenant", maxPageLimit: 25 });
    expect(table.columns.filter((item) => item.key).map((item) => item.formName)).toEqual(["Trade"]);
  });

  it.each([
    ["the first Address", ["Name:Text", "Site:Address"], "Site"],
    ["the first question that is not an amount, a number, or a tick box", ["Rent:Money", "Floors:Number", "Share:Percentage", "Alarm:CheckBox", "Name:Text"], "Name"],
    ["no heading", ["Heading:Title", "Gap:Spacer", "Name:Text"], "Name"],
    ["the first question when none qualifies", ["Heading:Title", "Rent:Money", "Floors:Number"], "Rent"],
    ["no hidden column", ["Token:Hidden", "Name:Text"], "Name"],
    ["no distance in kilometres", ["Distance:Kilometre", "Name:Text"], "Name"],
    ["no distance in metres", ["Distance:Metre", "Name:Text"], "Name"],
    ["no distance in miles", ["Distance:Mile", "Name:Text"], "Name"],
    ["the first visible question when none qualifies", ["Token:Hidden", "Rent:Money"], "Rent"],
    ["a hidden column when the table has no other", ["Token:Hidden", "Heading:Title"], "Token"],
  ])("suggests one key question: %s", (_name, columns, key) => {
    const { table } = build(addTable(columns.map((item) => newColumn(item.split(":")[0]!, item.split(":")[1]))));
    expect(table.columns.filter((item) => item.key).map((item) => item.formName)).toEqual([key]);
  });

  it("does not prefer a column that shows on no quote type when none qualifies", () => {
    const off = { showOnFirstPremiumQuote: false, showOnMtaQuote: false, showOnRenewalQuote: false };
    const { table } = build(addTable([{ ...newColumn("Rent", "Money"), ...off }, newColumn("Floors", "Number")]));
    expect(table.columns.find((item) => item.key)?.formName).toBe("Floors");
  });

  it("suggests a link text with the form name when the table has no text", () => {
    expect(build(addTable(TENANT_COLUMNS, { text: " " })).table.linkText).toBe("Add another Tenants");
  });

  it("refuses a later question whose name differs only in case from a column, in the same section and in a later one", () => {
    const problems = [{ kind: "name-case-only", formName: "tenants_name", existing: "Tenants_Name" }];
    const table = addTable(TENANT_COLUMNS);
    expect(outcomeOf(reply(addPage(), table, addQuestion("tenants_name")))).toMatchObject({ state: "built", skipped: [{ what: "question", text: "Synthetic tenants_name", problems }] });
    const later = record(record(start(), A, reply(addPage(), table)), B, reply(addQuestion("tenants_name")));
    expect(stateOf(later, B)).toMatchObject({ failure: { operations: [{ index: 0, problems }] } });
  });

  it("refuses a question when SchemeServe makes a name for its part that differs only in case from a column", () => {
    const table = addTable([newColumn("county")], { formName: "Office" });
    const problemsOf = (formName: string) => outcomeOf(reply(addPage(), table, addQuestion(formName, "Address")));
    expect(problemsOf("Office")).toMatchObject({ skipped: [{ problems: [{ kind: "name-refused", formName: "Office" }, { kind: "name-case-only", formName: "Office_County", existing: "Office_county" }] }] });
    expect(problemsOf("office")).toMatchObject({
      skipped: [{ problems: [{ kind: "name-case-only", formName: "office", existing: "Office" }, { kind: "name-case-only", formName: "office_County", existing: "Office_county" }] }],
    });
  });

  it("leaves out only the wrong column of a table, and fails the section when no column is left", () => {
    const state = outcomeOf(reply(addPage(), addTable([...TENANT_COLUMNS, newColumn("Claims", "TableControl")], { keyColumn: "Claims" })));
    expect(state).toMatchObject({ state: "built", items: [{ kind: "page" }, { kind: "table", formName: "Tenants" }, { column: "Rent" }, { column: "Name" }, { column: "Trade" }] });
    expect(state.state === "built" && state.skipped?.map(({ what, text }) => [what, text])).toEqual([["column", "Synthetic Claims"]]);
    expect(state.state === "built" && state.skipped?.[0]?.problems).toContainEqual({ kind: "new-column-type-not-allowed", formName: "Tenants", column: "Claims", controlType: "TableControl", parentType: "MultiPage" });
    expect(outcomeOf(reply(addPage(), addTable([])))).toMatchObject({ failure: { operations: [{ index: 1, problems: [{ kind: "table-no-columns", formName: "Tenants" }] }] } });
  });
});

describe("recordSection: add-columns", () => {
  const first = record(start(), A, reply(addPage(), addTable(TENANT_COLUMNS)));
  const columnsOf = (build: SpecBuild) => pageOf(build.set)!.questions[0]!.columns.map((item) => [item.formName, item.key === true]);

  it("adds the columns of a later section to the table of an earlier one, and names their section", () => {
    const build = record(first, B, reply(addColumns("Tenants", newColumn("Email"), newColumn("Deposit", "Money"))));
    expect(columnsOf(build)).toEqual([["Rent", false], ["Name", true], ["Trade", false], ["Email", false], ["Deposit", false]]);
    expect(stateOf(build, B)).toMatchObject({
      state: "built",
      items: [
        { sectionId: B, kind: "column", formName: "Tenants", column: "Email" },
        { sectionId: B, kind: "column", formName: "Tenants", column: "Deposit" },
      ],
    });
    expect(specNameIndex(build.set).pages.at(-1)?.questions).toEqual([{ table: "Tenants", type: "MultiPage", columns: ["Rent", "Name", "Trade", "Email", "Deposit"] }]);
  });

  it("keeps no page that a section adds with only columns, so that the next section of the page can add it", () => {
    let build = record(startBuild(validSet(), [{ title: "Property", sectionIds: [A] }, { title: "Cover", sectionIds: [B, C] }]), A, reply(addPage(), addTable(TENANT_COLUMNS)));
    build = record(build, B, reply(addPage("PageCover", "Cover"), addColumns("Tenants", newColumn("CoverYN", "YesNo"))));
    expect(stateOf(build, B)).toMatchObject({ state: "built", items: [{ kind: "column", column: "CoverYN" }] });
    expect(build.set.questionPages.map((page) => page.questionPageId)).not.toContain("PageCover");
    expect(sectionPlace(build, C)).toMatchObject({ pageTitle: "Cover", pageId: null });
    build = record(build, C, reply(addPage("PageCover", "Cover"), addQuestion("LegalYN", "YesNo", "PageCover")));
    expect(sectionPlace(build, C).pageId).toBe("PageCover");
  });

  it("puts the columns of a section that runs again before the columns of a later section", () => {
    let build = record(first, C, reply(addColumns("Tenants", newColumn("Last"))));
    build = record(build, B, reply(addColumns("Tenants", newColumn("Email"), newColumn("Phone"))));
    expect(columnsOf(build).map(([name]) => name)).toEqual(["Rent", "Name", "Trade", "Email", "Phone", "Last"]);
  });

  it("does not move a column for a later column of the same name in another table", () => {
    let build = record(start(), A, reply(addPage(), addTable([newColumn("Name")]), addTable([newColumn("Email"), newColumn("Name")], { formName: "Owners" })));
    build = record(build, C, reply(addColumns("Tenants", newColumn("Email"))));
    build = record(build, B, reply(addColumns("Owners", newColumn("Phone"))));
    expect(pageOf(build.set)!.questions[1]!.columns.map((item) => item.formName)).toEqual(["Email", "Name", "Phone"]);
  });

  it("fails the section when the table does not exist, and keeps the table when a column breaks a rule", () => {
    expect(outcomeOf(reply(addColumns("Tenants", newColumn("Email"))))).toMatchObject({ failure: { operations: [{ index: 0, problems: [{ kind: "question-not-found", formName: "Tenants" }] }] } });
    const build = record(first, B, reply(addColumns("Tenants", newColumn("Name"), newColumn("Wall", "Radio"))));
    expect(build.set).toBe(first.set);
    expect(stateOf(build, B)).toMatchObject({
      failure: { operations: [{ index: 0, problems: [{ kind: "name-refused", formName: "Tenants_Name" }, { kind: "new-column-no-options", formName: "Tenants", column: "Wall", controlType: "Radio" }] }] },
    });
  });
});
