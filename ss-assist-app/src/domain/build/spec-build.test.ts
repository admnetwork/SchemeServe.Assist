import { describe, expect, it } from "vitest";
import { validSet } from "../../../test/question-set-builder";
import type { AddOption, AddPage, AddQuestion } from "../change/one-change";
import { ONE_CHANGE_SCHEMA } from "../change/one-change-schema";
import { failed, passed, type Check } from "../checks/types";
import type { QuestionSet } from "../question-set/types";
import {
  BUILD_OPS,
  PAGE_REPLY_SCHEMA,
  buildPage,
  checkPageSections,
  failedPage,
  pageReplySchema,
  parsePageReply,
  recordPage,
  specNameIndex,
  startBuild,
  type PageOperation,
  type PageReply,
} from "./spec-build";
import type { TableOperation } from "./spec-table";

// The page call of a specification build (slice 11 Task 21): the reply of the model, and the apply of one page to the
// set with the slice 2 pipeline. All values are synthetic.

const SECTIONS = ["section-2", "section-3"];

const ADD_PAGE: AddPage = {
  op: "add-page",
  page: { questionPageId: "PageProperty", pageTitle: "Property", stubTitle: "Property", showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true },
  after: "Page1",
};

function addQuestion(formName: string, after: string | null, controlType = "Text"): AddQuestion {
  return {
    op: "add-question",
    page: "PageProperty",
    after,
    question: { formName, controlType, text: `Synthetic ${formName}`, required: false, options: [], showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true },
  };
}

const ADD_SELECT: AddQuestion = {
  op: "add-question",
  page: "PageProperty",
  after: "YearBuilt",
  question: {
    formName: "WallType",
    controlType: "DropDown",
    text: "Wall type",
    required: false,
    options: [{ key: "1", value: "Brick" }],
    showOnFirstPremiumQuote: true,
    showOnMtaQuote: true,
    showOnRenewalQuote: true,
  },
};

const ADD_OPTION: AddOption = { op: "add-option", formName: "WallType", option: { key: "2", value: "Timber" } };

const OPERATIONS: PageOperation[] = [
  { sectionId: "section-2", change: ADD_PAGE },
  { sectionId: "section-2", change: addQuestion("YearBuilt", null, "Number") },
  { sectionId: "section-3", change: ADD_SELECT },
  { sectionId: "section-3", change: ADD_OPTION },
];

const REPLY: PageReply = { operations: OPERATIONS, notBuilt: [] };

const FLAGS = { showOnFirstPremiumQuote: true, showOnMtaQuote: true, showOnRenewalQuote: true };

type TableQuestion = TableOperation["question"];

function tableColumn(sectionId: string, formName: string, controlType = "Text"): TableQuestion["columns"][number] {
  return { sectionId, formName, controlType, text: `Synthetic ${formName}`, required: false, options: [], ...FLAGS };
}

// A table whose specification gives no key question, no link text, and no row limit.
function addTable(columns: TableQuestion["columns"], overrides: Partial<TableQuestion> = {}): TableOperation {
  const table = { formName: "Tenants", controlType: "MultiPage", text: "Tenant", required: false, ...FLAGS, keyColumn: null, linkText: null, rowLimit: null, columns };
  return { op: "add-table", page: "PageProperty", after: null, question: { ...table, ...overrides } };
}

const TENANT_COLUMNS = [tableColumn("section-2", "Rent", "Money"), tableColumn("section-2", "Name"), tableColumn("section-3", "Trade")];

// The JSON form of a reply as the model gives it: each operation is a change with its section id beside the op.
function raw(reply: PageReply): unknown {
  return { operations: reply.operations.map(({ sectionId, change }) => ({ sectionId, ...change })), notBuilt: reply.notBuilt };
}

function pageOf(set: QuestionSet, id: string) {
  return set.questionPages.find((page) => page.questionPageId === id);
}

describe("parsePageReply", () => {
  it("reads each operation as a slice 2 change with the section id that it came from", () => {
    const result = parsePageReply(raw(REPLY));
    expect(result).toEqual({ ok: true, reply: REPLY });
  });

  it("reads a table, with the section id of each column", () => {
    const reply: PageReply = { operations: [{ sectionId: "section-2", change: addTable(TENANT_COLUMNS) }], notBuilt: [] };
    expect(parsePageReply(raw(reply))).toEqual({ ok: true, reply });
  });

  it("names the place of a fault in a column", () => {
    const columns = [TENANT_COLUMNS[0]!, { ...TENANT_COLUMNS[1]!, required: "no" as never }];
    const result = parsePageReply(raw({ operations: [{ sectionId: "section-2", change: addTable(columns) }], notBuilt: [] }));
    expect(result).toEqual({ ok: false, issues: [{ path: "$.operations[0].question.columns[1].required", message: "expected true or false" }] });
  });

  it("reads the sections that the page does not build, each with a reason", () => {
    const reply = { operations: [], notBuilt: [{ sectionId: "section-2", reason: "The section is a cover note." }] };
    expect(parsePageReply(reply)).toEqual({ ok: true, reply });
  });

  it.each([
    ["a value that is not an object", []],
    ["no operations", { notBuilt: [] }],
    ["an extra field", { operations: [], notBuilt: [], note: "x" }],
    ["an operation with no section id", { operations: [ADD_PAGE], notBuilt: [] }],
    ["an operation with a section id that is not text", { operations: [{ sectionId: 2, ...ADD_PAGE }], notBuilt: [] }],
    ["an operation that is not a slice 2 change", { operations: [{ sectionId: "section-2", op: "add-trigger" }], notBuilt: [] }],
    ["an operation with an extra field", { operations: [{ sectionId: "section-2", ...ADD_OPTION, note: "x" }], notBuilt: [] }],
    ["a slice 2 op that a build does not use", { operations: [{ sectionId: "section-2", op: "remove-question", formName: "ShopName" }], notBuilt: [] }],
    ["an insurer op", { operations: [{ sectionId: "section-2", op: "scheme.add-insurer", insurerName: "Acme" }], notBuilt: [] }],
    [
      "a lookup question, because a built set has no lookups",
      { operations: [{ sectionId: "section-2", ...addQuestion("Trade", null, "FileLookup"), question: { ...addQuestion("Trade", null, "FileLookup").question, fileLookup: "12" } }], notBuilt: [] },
    ],
    ["a table with a column with no section id", { operations: [{ sectionId: "section-2", ...addTable([{ ...TENANT_COLUMNS[0]!, sectionId: "" }]) }], notBuilt: [] }],
    ["a table with an extra field in a column", { operations: [{ sectionId: "section-2", ...addTable([{ ...TENANT_COLUMNS[0]!, note: "x" } as never]) }], notBuilt: [] }],
    ["a table with no columns list", { operations: [{ sectionId: "section-2", ...addTable(null as never) }], notBuilt: [] }],
    ["a not-built section with a blank reason", { operations: [], notBuilt: [{ sectionId: "section-2", reason: " " }] }],
    ["a not-built section with an extra field", { operations: [], notBuilt: [{ sectionId: "section-2", reason: "Notes.", note: "x" }] }],
  ])("refuses %s", (_name, value) => {
    const result = parsePageReply(value);
    expect(result.ok).toBe(false);
  });

  it("never throws", () => {
    const value = { get operations(): never { throw new Error("boom"); }, notBuilt: [] };
    expect(parsePageReply(value)).toEqual({ ok: false, issues: expect.any(Array) });
  });
});

describe("checkPageSections", () => {
  it("finds no problem when each section id is a section of the page", () => {
    expect(checkPageSections(REPLY, SECTIONS)).toEqual([]);
  });

  it("finds an operation or a not-built item with a section id that is not of the page", () => {
    const reply: PageReply = {
      operations: [OPERATIONS[0]!, { sectionId: "section-9", change: ADD_OPTION }],
      notBuilt: [{ sectionId: "section-1", reason: "Notes." }],
    };
    expect(checkPageSections(reply, SECTIONS)).toEqual([
      { kind: "unknown", place: "operation", index: 1 },
      { kind: "unknown", place: "not-built", index: 0 },
      { kind: "missing", sectionId: "section-3" },
    ]);
  });

  it("counts a section that gives only a column as built, and finds a column with an unknown section id", () => {
    const table = (columns: TableQuestion["columns"]): PageReply => ({ operations: [{ sectionId: "section-2", change: addTable(columns) }], notBuilt: [] });
    expect(checkPageSections(table(TENANT_COLUMNS), SECTIONS)).toEqual([]);
    expect(checkPageSections({ ...table(TENANT_COLUMNS), notBuilt: [{ sectionId: "section-3", reason: "Notes." }] }, SECTIONS)).toEqual([{ kind: "conflict", sectionId: "section-3" }]);
    expect(checkPageSections(table([...TENANT_COLUMNS, tableColumn("section-9", "Other")]), SECTIONS)).toEqual([{ kind: "unknown", place: "operation", index: 0 }]);
  });

  it("finds each section that has no operation and no not-built item", () => {
    expect(checkPageSections({ operations: [], notBuilt: [] }, SECTIONS)).toEqual([
      { kind: "missing", sectionId: "section-2" },
      { kind: "missing", sectionId: "section-3" },
    ]);
  });

  it("finds a section that has operations and is also not built, and a section that is not built twice", () => {
    const reply: PageReply = {
      operations: [OPERATIONS[0]!],
      notBuilt: [
        { sectionId: "section-2", reason: "Notes." },
        { sectionId: "section-3", reason: "Notes." },
        { sectionId: "section-3", reason: "Notes again." },
      ],
    };
    expect(checkPageSections(reply, SECTIONS)).toEqual([
      { kind: "conflict", sectionId: "section-2" },
      { kind: "conflict", sectionId: "section-3" },
    ]);
  });
});

describe("pageReplySchema", () => {
  it("allows the section ids of the page only, through an enum", () => {
    const schema = pageReplySchema(SECTIONS) as { properties: { operations: { items: { anyOf: { properties: { sectionId: unknown } }[] } } } };
    for (const variant of schema.properties.operations.items.anyOf) expect(variant.properties.sectionId).toEqual({ type: "string", enum: SECTIONS });
  });

  it("refuses a page with no section", () => {
    expect(() => pageReplySchema([])).toThrow();
  });

  it("holds the build ops only, with no lookup variant", () => {
    expect(BUILD_OPS).toEqual(["add-page", "add-question", "add-option", "add-table"]);
    const variants = (PAGE_REPLY_SCHEMA as { properties: { operations: { items: { anyOf: { properties: Record<string, { enum?: string[]; properties?: Record<string, unknown> }> }[] } } } })
      .properties.operations.items.anyOf;
    expect(variants.map((variant) => variant.properties.op!.enum![0]).sort()).toEqual(["add-option", "add-page", "add-question", "add-table", "add-table"]);
    const question = variants.find((variant) => variant.properties.op!.enum![0] === "add-question")!;
    expect(question.properties.question!.properties).not.toHaveProperty("fileLookup");
  });

  it("leaves out the control types that a slice 2 add refuses: multi-row, load, and discount", () => {
    const variants = (PAGE_REPLY_SCHEMA as { properties: { operations: { items: { anyOf: { properties: { op: { enum: string[] } } }[] } } } }).properties.operations.items.anyOf;
    const text = JSON.stringify(variants.filter((variant) => variant.properties.op.enum[0] === "add-question"));
    for (const type of ["MultiPage", "TableControl", "TotalLoad", "TotalDiscount"]) expect(text).not.toContain(`"${type}"`);
    expect(JSON.stringify(ONE_CHANGE_SCHEMA)).toContain('"MultiPage"');
  });

  it("allows the section ids of the page only in each column of a table", () => {
    type Table = { properties: { op: { enum: string[] }; question: { properties: { columns: { items: { properties: { sectionId: unknown } } } } } } };
    const variants = (pageReplySchema(SECTIONS) as { properties: { operations: { items: { anyOf: Table[] } } } }).properties.operations.items.anyOf;
    const tables = variants.filter((variant) => variant.properties.op.enum[0] === "add-table");
    expect(tables).toHaveLength(2);
    for (const table of tables) expect(table.properties.question.properties.columns.items.properties.sectionId).toEqual({ type: "string", enum: SECTIONS });
  });

  it("puts the section id first in each variant and requires it", () => {
    const variants = (PAGE_REPLY_SCHEMA as { properties: { operations: { items: { anyOf: { properties: object; required: string[]; additionalProperties: boolean }[] } } } }).properties
      .operations.items.anyOf;
    for (const variant of variants) {
      expect(Object.keys(variant.properties)[0]).toBe("sectionId");
      expect(variant.required).toContain("sectionId");
      expect(variant.additionalProperties).toBe(false);
    }
  });
});

describe("specNameIndex", () => {
  it("gives the page ids and titles, with the post-quote mark, and the form names of the set", () => {
    const index = specNameIndex(validSet());
    expect(index.pages).toEqual([
      { id: "Page1", title: "Shop details", postQuote: false },
    ]);
    for (const name of ["ShopName", "ShopType", "StockItems", "CoverTerm", "BasicPremiumTotal"]) expect(index.formNames).toContain(name);
    expect(new Set(index.formNames).size).toBe(index.formNames.length);
  });

  it("leaves out a page with a blank id, because no operation can name it", () => {
    const set = validSet();
    set.questionPages[0] = { ...set.questionPages[0]!, questionPageId: " " };
    expect(specNameIndex(set).pages).toEqual([]);
  });

  it("leaves out Core's own pages by their id, and keeps another page with the same title", () => {
    const set = validSet();
    set.questionPages.push({ ...set.questionPages[0]!, questionPageId: "PageCover", pageTitle: "Cover Details" });
    expect(specNameIndex(set).pages.map(({ id, title }) => [id, title])).toEqual([["Page1", "Shop details"], ["PageCover", "Cover Details"]]);
  });

  it("holds no question text and no option value", () => {
    const set = validSet();
    const text = JSON.stringify(specNameIndex(set));
    for (const question of set.questionPages.flatMap((page) => page.questions)) {
      if (question.text) expect(text).not.toContain(question.text);
      for (const option of question.options ?? []) if (option.value) expect(text).not.toContain(option.value);
    }
  });
});

describe("buildPage", () => {
  it("applies each operation in order with the slice 2 apply, and names the section of each built item", () => {
    const set = validSet();
    const result = buildPage(set, SECTIONS, REPLY);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const page = pageOf(result.set, "PageProperty");
    expect(page?.pageTitle).toBe("Property");
    expect(page?.questions.map((question) => question.formName)).toEqual(["YearBuilt", "WallType"]);
    expect(page?.questions[1]?.options?.map((option) => option.value)).toEqual(["Brick", "Timber"]);
    expect(result.sections).toEqual([
      {
        sectionId: "section-2",
        state: "built",
        items: [
          { sectionId: "section-2", kind: "page", pageId: "PageProperty" },
          { sectionId: "section-2", kind: "question", pageId: "PageProperty", formName: "YearBuilt" },
        ],
      },
      {
        sectionId: "section-3",
        state: "built",
        items: [
          { sectionId: "section-3", kind: "question", pageId: "PageProperty", formName: "WallType" },
          { sectionId: "section-3", kind: "option", formName: "WallType", key: "2" },
        ],
      },
    ]);
    expect(result.checks.length).toBeGreaterThan(0);
  });

  it("never changes the input set", () => {
    const set = validSet();
    const copy = structuredClone(set);
    buildPage(set, SECTIONS, REPLY);
    expect(set).toEqual(copy);
  });

  it("records a not-built section with its reason", () => {
    const reply: PageReply = { operations: [OPERATIONS[0]!], notBuilt: [{ sectionId: "section-3", reason: "The section is a change history." }] };
    const result = buildPage(validSet(), SECTIONS, reply);
    expect(result.ok).toBe(true);
    expect(result.sections).toEqual([
      { sectionId: "section-2", state: "built", items: [{ sectionId: "section-2", kind: "page", pageId: "PageProperty" }] },
      { sectionId: "section-3", state: "not-built", reason: "The section is a change history." },
    ]);
  });

  it("fails the page, so that it can run again, when a section has no operation and no not-built item", () => {
    const set = validSet();
    const empty = buildPage(set, SECTIONS, { operations: [], notBuilt: [] });
    expect(empty).toEqual({
      ok: false,
      set,
      failure: { kind: "reply-problems", problems: [{ kind: "missing", sectionId: "section-2" }, { kind: "missing", sectionId: "section-3" }] },
      sections: SECTIONS.map((sectionId) => ({ sectionId, state: "failed", reason: "reply-problems" })),
    });
    const partial = buildPage(set, SECTIONS, { operations: [], notBuilt: [{ sectionId: "section-2", reason: "Notes." }] });
    expect(partial.ok).toBe(false);
    if (partial.ok) return;
    expect(partial.failure).toEqual({ kind: "reply-problems", problems: [{ kind: "missing", sectionId: "section-3" }] });
  });

  it("fails the page, and keeps the set from before the page, when an operation does not apply", () => {
    const set = validSet();
    // The second question has the form name of a question that exists, so the slice 2 check refuses it.
    const reply: PageReply = { operations: [OPERATIONS[0]!, { sectionId: "section-3", change: addQuestion("ShopName", null) }], notBuilt: [] };
    const result = buildPage(set, SECTIONS, reply);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.set).toEqual(set);
    expect(pageOf(result.set, "PageProperty")).toBeUndefined();
    expect(result.failure).toEqual({ kind: "not-applied", index: 1, problems: [{ kind: "name-refused", formName: "ShopName" }] });
    expect(result.sections).toEqual([
      { sectionId: "section-2", state: "failed", reason: "not-applied" },
      { sectionId: "section-3", state: "failed", reason: "not-applied" },
    ]);
  });

  it("fails the page for an add-question with a multi-row type, because add-table gives the columns", () => {
    const reply: PageReply = {
      operations: [OPERATIONS[0]!, { sectionId: "section-2", change: addQuestion("Occupants", null, "MultiPage") }],
      notBuilt: [{ sectionId: "section-3", reason: "Notes." }],
    };
    const result = buildPage(validSet(), SECTIONS, reply);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure).toEqual({ kind: "not-applied", index: 1, problems: [{ kind: "control-type-not-allowed", formName: "Occupants", controlType: "MultiPage" }] });
  });

  it("fails the page for a section id that is not of the page", () => {
    const reply: PageReply = { operations: [{ sectionId: "section-7", change: ADD_PAGE }], notBuilt: [] };
    const result = buildPage(validSet(), SECTIONS, reply);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure).toEqual({
      kind: "reply-problems",
      problems: [
        { kind: "unknown", place: "operation", index: 0 },
        { kind: "missing", sectionId: "section-2" },
        { kind: "missing", sectionId: "section-3" },
      ],
    });
  });

  it("fails the page when a fail check finds a new problem after the apply", () => {
    const noWallType: Check = {
      id: "no-wall-type",
      level: "fail",
      source: "A synthetic check",
      title: "No question is named WallType",
      run: ({ nameIndex }) => (nameIndex.byName.has("WallType") ? failed([{ target: "WallType", message: "Found." }]) : passed()),
    };
    const set = validSet();
    const result = buildPage(set, SECTIONS, REPLY, { checks: [noWallType] });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.set).toEqual(set);
    expect(result.failure).toEqual({ kind: "check-failed", checkIds: ["no-wall-type"] });
  });

  it("does not fail the page for a problem that the set had before the page, or for a warn check", () => {
    const always: Check = { id: "always", level: "fail", source: "A synthetic check", title: "Always fails", run: () => failed([{ target: "ShopName", message: "Found." }]) };
    const warn: Check = { id: "warn", level: "warn", source: "A synthetic check", title: "A note", run: ({ nameIndex }) => (nameIndex.byName.has("WallType") ? failed([{ target: "WallType", message: "Found." }]) : passed()) };
    expect(buildPage(validSet(), SECTIONS, REPLY, { checks: [always, warn] }).ok).toBe(true);
  });

  it("does not fail the page when a page moves the path of a problem that the set had before the page", () => {
    // The finding names the place of the calculation page. The new page comes before it, so its path changes.
    const pathCheck: Check = {
      id: "path-check",
      level: "fail",
      source: "A synthetic check",
      title: "A path target",
      run: ({ set }) => failed([{ target: `questionPages[${set.questionPages.findIndex((page) => page.questionPageId === "PageCalculation")}].pageTitle`, message: "Found." }]),
    };
    expect(buildPage(validSet(), SECTIONS, REPLY, { checks: [pathCheck] }).ok).toBe(true);
  });

  it("fails the page when a check with a path target finds more problems after the page", () => {
    const perPage: Check = {
      id: "per-page",
      level: "fail",
      source: "A synthetic check",
      title: "One finding for each page",
      run: ({ set }) => failed(set.questionPages.map((_page, index) => ({ target: `questionPages[${index}].pageTitle`, message: "Found." }))),
    };
    const result = buildPage(validSet(), SECTIONS, REPLY, { checks: [perPage] });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure).toEqual({ kind: "check-failed", checkIds: ["per-page"] });
  });

  it("runs the slice 1 checks by default", () => {
    const result = buildPage(validSet(), SECTIONS, REPLY);
    expect(result.ok && result.checks.map((check) => check.id)).toContain("unique-form-name");
  });
});

describe("buildPage: Core's own pages", () => {
  it.each(["PageCalculation", "PageUnderwriting"])("fails the page for a question or a table on %s, and names the page", (corePage) => {
    const set = validSet();
    const problems = (formName: string) => [{ kind: "core-page-question", page: corePage, formName }];
    const question = { ...addQuestion("YearBuilt", null), page: corePage };
    expect(buildPage(set, ["section-2"], { operations: [{ sectionId: "section-2", change: question }], notBuilt: [] })).toMatchObject({
      ok: false,
      set,
      failure: { kind: "not-applied", index: 0, problems: problems("YearBuilt") },
    });
    const table = { ...addTable([tableColumn("section-2", "Name")]), page: corePage };
    expect(buildPage(set, ["section-2"], { operations: [{ sectionId: "section-2", change: table }], notBuilt: [] })).toMatchObject({
      ok: false,
      failure: { kind: "not-applied", index: 0, problems: problems("Tenants") },
    });
  });

  it.each([["PageCalculation", "Cover Details"], ["PageUnderwriting", "Endorsements"]])("builds a new page with the title of %s, and leaves that page as it was", (corePage, title) => {
    const set = validSet();
    const page = { ...ADD_PAGE, page: { ...ADD_PAGE.page, pageTitle: title, stubTitle: title } };
    const result = buildPage(set, ["section-2"], {
      operations: [{ sectionId: "section-2", change: page }, { sectionId: "section-2", change: addQuestion("YearBuilt", null, "Number") }],
      notBuilt: [],
    });
    expect(result.ok).toBe(true);
    expect(result.set.questionPages.filter((item) => item.pageTitle === title).map((item) => item.questionPageId).sort()).toEqual([corePage, "PageProperty"].sort());
    expect(pageOf(result.set, "PageProperty")?.questions.map((question) => question.formName)).toEqual(["YearBuilt"]);
    expect(pageOf(result.set, corePage)).toEqual(pageOf(set, corePage));
  });
});

describe("buildPage: add-table", () => {
  const page: PageOperation = OPERATIONS[0]!;

  function build(change: TableOperation) {
    return buildPage(validSet(), SECTIONS, { operations: [page, { sectionId: "section-2", change }], notBuilt: [] });
  }

  function tableOf(set: QuestionSet) {
    return pageOf(set, "PageProperty")!.questions[0]!;
  }

  it("names the section of the table and of each column, and marks each value that code suggests", () => {
    const result = build(addTable(TENANT_COLUMNS));
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    expect(result.sections).toEqual([
      {
        sectionId: "section-2",
        state: "built",
        items: [
          { sectionId: "section-2", kind: "page", pageId: "PageProperty" },
          {
            sectionId: "section-2",
            kind: "table",
            pageId: "PageProperty",
            formName: "Tenants",
            keyQuestion: { value: "Name", from: "suggestion" },
            linkText: { value: "Add another Tenant", from: "suggestion" },
            rowLimit: { value: 10, from: "suggestion" },
          },
          { sectionId: "section-2", kind: "column", formName: "Tenants", column: "Rent" },
          { sectionId: "section-2", kind: "column", formName: "Tenants", column: "Name" },
        ],
      },
      { sectionId: "section-3", state: "built", items: [{ sectionId: "section-3", kind: "column", formName: "Tenants", column: "Trade" }] },
    ]);
    const table = tableOf(result.set);
    expect(table).toMatchObject({ linkText: "Add another Tenant", maxPageLimit: 10 });
    expect(table.columns.map((column) => [column.formName, column.key === true])).toEqual([["Rent", false], ["Name", true], ["Trade", false]]);
    expect(JSON.stringify(result.set)).not.toContain("section-");
  });

  it("uses the key question, the link text, and the row limit of the specification", () => {
    const result = build(addTable(TENANT_COLUMNS, { keyColumn: "Trade", linkText: "Add a tenant", rowLimit: 25 }));
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    expect(result.sections[0]).toMatchObject({
      items: [{ kind: "page" }, { keyQuestion: { value: "Trade", from: "specification" }, linkText: { value: "Add a tenant", from: "specification" }, rowLimit: { value: 25, from: "specification" } }, {}, {}],
    });
    expect(tableOf(result.set)).toMatchObject({ linkText: "Add a tenant", maxPageLimit: 25 });
    expect(tableOf(result.set).columns.filter((column) => column.key).map((column) => column.formName)).toEqual(["Trade"]);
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
    const result = build(addTable(columns.map((item, index) => tableColumn(SECTIONS[index % 2]!, item.split(":")[0]!, item.split(":")[1]))));
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    expect(tableOf(result.set).columns.filter((column) => column.key).map((column) => column.formName)).toEqual([key]);
  });

  it("does not prefer a column that shows on no quote type when none qualifies", () => {
    const off = { showOnFirstPremiumQuote: false, showOnMtaQuote: false, showOnRenewalQuote: false };
    const result = build(addTable([{ ...tableColumn("section-2", "Rent", "Money"), ...off }, tableColumn("section-3", "Floors", "Number")]));
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    expect(tableOf(result.set).columns.find((column) => column.key)?.formName).toBe("Floors");
  });

  it("suggests a link text with the form name when the table has no text", () => {
    const result = build(addTable(TENANT_COLUMNS, { text: " " }));
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    expect(tableOf(result.set).linkText).toBe("Add another Tenants");
  });

  it("refuses a later question whose name differs only in case from a column, on the same page and on a later page", () => {
    const table: PageOperation = { sectionId: "section-3", change: addTable(TENANT_COLUMNS) };
    const clash: PageOperation = { sectionId: "section-2", change: addQuestion("tenants_name", null) };
    const problems = [{ kind: "name-case-only", formName: "tenants_name", existing: "Tenants_Name" }];
    expect(buildPage(validSet(), SECTIONS, { operations: [page, table, clash], notBuilt: [] })).toMatchObject({ ok: false, failure: { kind: "not-applied", index: 2, problems } });
    let result = recordPage(startBuild(validSet(), 2), 0, SECTIONS, { reply: { operations: [page, table], notBuilt: [] } });
    result = recordPage(result, 1, ["section-2"], { reply: { operations: [clash], notBuilt: [] } });
    expect(result.pages.map((item) => item?.ok)).toEqual([true, false]);
    expect(result.pages[1]).toMatchObject({ failure: { kind: "not-applied", index: 0, problems } });
  });

  it("refuses a question when SchemeServe makes a name for its part that differs only in case from a column", () => {
    const table: PageOperation = { sectionId: "section-3", change: addTable([tableColumn("section-3", "county")], { formName: "Office" }) };
    const clash: PageOperation = { sectionId: "section-2", change: addQuestion("Office", null, "Address") };
    const other: PageOperation = { sectionId: "section-2", change: addQuestion("office", null, "Address") };
    const failureOf = (operation: PageOperation) => buildPage(validSet(), SECTIONS, { operations: [page, table, operation], notBuilt: [] });
    expect(failureOf(clash)).toMatchObject({ failure: { problems: [{ kind: "name-refused", formName: "Office" }, { kind: "name-case-only", formName: "Office_County", existing: "Office_county" }] } });
    expect(failureOf(other)).toMatchObject({
      failure: { problems: [{ kind: "name-case-only", formName: "office", existing: "Office" }, { kind: "name-case-only", formName: "office_County", existing: "Office_county" }] },
    });
  });

  it("fails the page with the reason when the table breaks a rule, and the other pages keep their result", () => {
    let result = startBuild(validSet(), 2);
    result = recordPage(result, 0, SECTIONS, { reply: REPLY });
    const table = { ...addTable([...TENANT_COLUMNS, tableColumn("section-3", "Claims", "TableControl")]), after: "YearBuilt" };
    result = recordPage(result, 1, SECTIONS, { reply: { operations: [{ sectionId: "section-2", change: table }], notBuilt: [] } });
    expect(result.pages[0]?.ok).toBe(true);
    expect(result.pages[1]).toMatchObject({
      ok: false,
      failure: { kind: "not-applied", index: 0, problems: [{ kind: "new-column-type-not-allowed", formName: "Tenants", column: "Claims", controlType: "TableControl", parentType: "MultiPage" }] },
    });
    expect(result.set).toBe(result.pages[0]?.set);
  });

  it("fails the page for a table with no columns", () => {
    const result = buildPage(validSet(), ["section-2"], { operations: [page, { sectionId: "section-2", change: addTable([]) }], notBuilt: [] });
    expect(result).toMatchObject({ ok: false, failure: { kind: "not-applied", index: 1, problems: [{ kind: "table-no-columns", formName: "Tenants" }] } });
  });
});

describe("failedPage", () => {
  it.each([
    ["a time-out or another call failure", { kind: "call-failed", error: "unavailable" }],
    ["a reply that does not parse", { kind: "unreadable" }],
  ] as const)("gives a failed page for %s, with each section failed and the set from before the page", (_name, failure) => {
    const set = validSet();
    const result = failedPage(set, SECTIONS, failure);
    expect(result).toEqual({
      ok: false,
      set,
      failure,
      sections: SECTIONS.map((sectionId) => ({ sectionId, state: "failed", reason: failure.kind })),
    });
  });
});

describe("startBuild and recordPage", () => {
  const second: PageReply = {
    operations: [{ sectionId: "section-4", change: { ...ADD_PAGE, page: { ...ADD_PAGE.page, questionPageId: "PageCover", pageTitle: "Cover", stubTitle: "Cover" }, after: "PageProperty" } }],
    notBuilt: [],
  };
  const third: PageReply = {
    operations: [
      {
        sectionId: "section-5",
        change: { ...ADD_PAGE, page: { ...ADD_PAGE.page, questionPageId: "PageClaims", pageTitle: "Claims", stubTitle: "Claims" }, after: "PageProperty" },
      },
    ],
    notBuilt: [],
  };

  it("keeps the result of the other pages when a page fails or times out", () => {
    let build = startBuild(validSet(), 3);
    build = recordPage(build, 0, SECTIONS, { reply: REPLY });
    build = recordPage(build, 1, ["section-4"], { failure: { kind: "call-failed", error: "unavailable" } });
    build = recordPage(build, 2, ["section-5"], { reply: third });
    expect(build.pages.map((page) => page?.ok)).toEqual([true, false, true]);
    expect(build.set.questionPages.map((page) => page.questionPageId)).toEqual(["Page1", "PageProperty", "PageClaims", "PageCalculation", "PageUnderwriting"]);
    expect(pageOf(build.set, "PageProperty")?.questions.map((question) => question.formName)).toEqual(["YearBuilt", "WallType"]);

    // A run again of the failed page applies to the set of the other pages.
    build = recordPage(build, 1, ["section-4"], { reply: second });
    expect(build.pages.map((page) => page?.ok)).toEqual([true, true, true]);
    expect(pageOf(build.set, "PageCover")).toBeDefined();
    expect(pageOf(build.set, "PageClaims")).toBeDefined();
  });

  it("applies each outcome to the set of the build, so a failure that comes late never undoes the pages built before it", () => {
    const start = startBuild(validSet(), 2);
    // The call of page 2 starts before page 1 is built, and its failure comes after.
    const built = recordPage(start, 0, SECTIONS, { reply: REPLY });
    const late = recordPage(built, 1, ["section-4"], { failure: { kind: "call-failed", error: "unavailable" } });
    expect(late.set).toBe(built.set);
    expect(pageOf(late.set, "PageProperty")).toBeDefined();
    expect(late.pages[0]?.set).toBe(built.set);
    expect(late.pages[1]).toEqual({ ok: false, set: built.set, failure: { kind: "call-failed", error: "unavailable" }, sections: [{ sectionId: "section-4", state: "failed", reason: "call-failed" }] });
  });

  it("starts with no page result", () => {
    expect(startBuild(validSet(), 2).pages).toEqual([null, null]);
  });

  it("keeps a built page, and does not take a second result for it", () => {
    let build = startBuild(validSet(), 1);
    build = recordPage(build, 0, SECTIONS, { reply: REPLY });
    const again = recordPage(build, 0, ["section-4"], { reply: second });
    expect(again).toBe(build);
  });

  it("refuses a page index outside the plan", () => {
    const build = startBuild(validSet(), 1);
    expect(() => recordPage(build, 1, SECTIONS, { failure: { kind: "unreadable" } })).toThrow();
  });
});
