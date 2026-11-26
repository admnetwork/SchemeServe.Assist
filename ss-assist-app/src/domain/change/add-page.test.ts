import { describe, expect, it } from "vitest";
import { deepFreeze } from "../../../test/deep-freeze";
import { validSet } from "../../../test/question-set-builder";
import { buildNameIndex } from "../question-set/names";
import type { QuestionPage, QuestionSet } from "../question-set/types";
import { applyChange } from "./apply";
import { diffSets } from "./diff";
import { checkOneChange, parseOneChange, type OneChange } from "./one-change";
import { compareReadBack } from "./read-back";

// The operation add-page. Spec: docs/specs/doing/slice-2-scheme-edit.md, "Add a page, and changes in order".
// The valid fixture has three pages: Page1 "Shop details", PageCalculation "Cover Details", and the post-quote page
// PageUnderwriting "Endorsements". All names and values are synthetic.

const addPage = {
  op: "add-page",
  page: { questionPageId: "PageClaims", pageTitle: "Claims history", stubTitle: "Claims" },
  after: "Page1",
} as const;

function check(change: unknown, set: QuestionSet = validSet()) {
  const parsed = parseOneChange(change);
  if (!parsed.ok) throw new Error("The change does not parse.");
  return checkOneChange(parsed.change, set, buildNameIndex(set));
}

function issuePaths(json: unknown): string[] {
  const result = parseOneChange(json);
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

// The page as Core's read gives it after a save. QSA/BLL/QuestionSetSerializerService.cs:259-280 and
// QSA/Models/QuestionSets/QuestionPage.cs:8-43. The key order is Core's. The read gives no pageType.
function coreReadPage(fields: { id: string; title: string; stub: string; flags?: [boolean, boolean, boolean] }): Record<string, unknown> {
  const [first, mta, renewal] = fields.flags ?? [true, true, true];
  return {
    questions: [],
    showOnFirstPremiumQuote: first,
    showOnMtaQuote: mta,
    showOnRenewalQuote: renewal,
    pageTitle: fields.title,
    questionPageId: fields.id,
    stubTitle: fields.stub,
    validators: [],
    questionTriggers: [],
    isPostQuote: false,
    isCalculationPage: false,
    isUnwritingPage: false,
  };
}

describe("parseOneChange for add-page", () => {
  it.each<[string, unknown]>([
    ["add-page after a page", addPage],
    ["add-page at the start", { ...addPage, after: null }],
    ["add-page with the quote-type flags", { ...addPage, page: { ...addPage.page, showOnFirstPremiumQuote: false, showOnMtaQuote: true, showOnRenewalQuote: false } }],
  ])("parses %s and keeps every field", (_name, json) => {
    expect(parseOneChange(json)).toEqual({ ok: true, change: json });
  });

  it("gives an issue for an extra field of the page or the change", () => {
    expect(issuePaths({ ...addPage, page: { ...addPage.page, isPostQuote: true } })).toEqual(["$.page"]);
    expect(issuePaths({ ...addPage, question: {} })).toEqual(["$"]);
  });

  it("gives an issue for a missing field", () => {
    const { after: _after, ...noAfter } = addPage;
    expect(issuePaths(noAfter)).toEqual(["$.after"]);
    const { stubTitle: _stub, ...noStub } = addPage.page;
    expect(issuePaths({ ...addPage, page: noStub })).toEqual(["$.page.stubTitle"]);
  });

  it("gives an issue for an empty page id, title, short title, or after page id", () => {
    expect(issuePaths({ ...addPage, page: { ...addPage.page, questionPageId: "" } })).toEqual(["$.page.questionPageId"]);
    expect(issuePaths({ ...addPage, page: { ...addPage.page, pageTitle: "" } })).toEqual(["$.page.pageTitle"]);
    expect(issuePaths({ ...addPage, page: { ...addPage.page, stubTitle: "" } })).toEqual(["$.page.stubTitle"]);
    expect(parseOneChange({ ...addPage, after: "" })).toEqual({ ok: false, issues: [{ path: "$.after", message: "expected a page id or null" }] });
  });

  it("gives an issue for a flag that is not true or false", () => {
    expect(issuePaths({ ...addPage, page: { ...addPage.page, showOnMtaQuote: "no" } })).toEqual(["$.page.showOnMtaQuote"]);
  });
});

describe("checkOneChange for add-page", () => {
  it("allows a new page after a question page, after the calculation page, and at the start", () => {
    expect(check(addPage)).toEqual([]);
    expect(check({ ...addPage, after: "PageCalculation" })).toEqual([]);
    expect(check({ ...addPage, after: null })).toEqual([]);
  });

  // QuoteApi keys the pages of a quote by id in a Dictionary, and Add throws on a repeat
  // (SchemeServe.QuoteApi/DAL/ValidationData.cs:79).
  it("refuses a page id that exists", () => {
    expect(check({ ...addPage, page: { ...addPage.page, questionPageId: "Page1" } })).toEqual([{ kind: "page-id-exists", page: "Page1" }]);
  });

  it("refuses a page id with whitespace", () => {
    expect(check({ ...addPage, page: { ...addPage.page, questionPageId: "Page Claims" } })).toEqual([{ kind: "page-id-has-whitespace", page: "Page Claims" }]);
    expect(check({ ...addPage, page: { ...addPage.page, questionPageId: " " } })).toEqual([{ kind: "page-id-has-whitespace", page: " " }]);
  });

  // Core computes the calculation page and the underwriting page from the id (QuestionPage.cs:42-43).
  it("refuses the calculation page id and the underwriting page id, also when the set has no such page", () => {
    const set = validSet();
    set.questionPages = set.questionPages.filter((page) => page.questionPageId === "Page1");
    for (const id of ["PageCalculation", "PageUnderwriting"]) {
      expect(check({ ...addPage, page: { ...addPage.page, questionPageId: id } }, set), id).toEqual([{ kind: "page-id-reserved", page: id }]);
    }
  });

  it("refuses an after page that does not exist", () => {
    expect(check({ ...addPage, after: "PageMissing" })).toEqual([{ kind: "after-page-not-found", after: "PageMissing" }]);
  });

  // The save writes a post-quote page to PostQuotePages, and the read gives the question pages first
  // (QuestionSetSerializerService.cs:1407-1414, :135-138).
  it("refuses a position after a post-quote page", () => {
    expect(check({ ...addPage, after: "PageUnderwriting" })).toEqual([{ kind: "page-after-post-quote", page: "PageClaims", after: "PageUnderwriting" }]);
  });

  it("refuses a position that splits the post-quote pages, when the set holds a question page after a post-quote page", () => {
    const set = validSet();
    const [first, calculation, underwriting] = set.questionPages as [QuestionPage, QuestionPage, QuestionPage];
    set.questionPages = [first, underwriting, calculation];
    expect(check({ ...addPage, after: "PageCalculation" }, set)).toEqual([{ kind: "page-after-post-quote", page: "PageClaims", after: "PageCalculation" }]);
  });

  it("returns every problem", () => {
    expect(check({ ...addPage, page: { ...addPage.page, questionPageId: "Page1" }, after: "PageMissing" })).toEqual([
      { kind: "page-id-exists", page: "Page1" },
      { kind: "after-page-not-found", after: "PageMissing" },
    ]);
  });
});

describe("applyChange for add-page", () => {
  it("adds the page in Core's read form after the named page", () => {
    const result = applyChange(validSet(), addPage as OneChange);
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages.map((page) => page.questionPageId)).toEqual(["Page1", "PageClaims", "PageCalculation", "PageUnderwriting"]);
    expect(result.set.questionPages[1]).toEqual(coreReadPage({ id: "PageClaims", title: "Claims history", stub: "Claims" }));
  });

  it("adds the page at the start for null, with the flags of the change", () => {
    const change = { ...addPage, after: null, page: { ...addPage.page, showOnFirstPremiumQuote: false, showOnMtaQuote: false } } as OneChange;
    const result = applyChange(validSet(), change);
    if (!result.ok) throw new Error("The change does not apply.");
    expect(result.set.questionPages[0]).toEqual(coreReadPage({ id: "PageClaims", title: "Claims history", stub: "Claims", flags: [false, false, true] }));
  });

  it("does not change a frozen input set", () => {
    const set = validSet();
    const copy = structuredClone(set);
    expect(applyChange(deepFreeze(set), addPage as OneChange).ok).toBe(true);
    expect(set).toEqual(copy);
  });

  it("returns the problems and no set for a change that does not apply", () => {
    expect(applyChange(validSet(), { ...addPage, after: "PageUnderwriting" } as OneChange)).toEqual({
      ok: false,
      problems: [{ kind: "page-after-post-quote", page: "PageClaims", after: "PageUnderwriting" }],
    });
  });
});

describe("diffSets for add-page", () => {
  it("reports the added page as one entry with the whole page", () => {
    const before = validSet();
    const result = applyChange(before, addPage as OneChange);
    if (!result.ok) throw new Error("The change does not apply.");
    expect(diffSets(before, result.set)).toEqual([
      {
        kind: "added",
        path: { level: "page", page: "PageClaims", formName: null, optionKey: null, field: null, display: "PageClaims" },
        before: undefined,
        after: coreReadPage({ id: "PageClaims", title: "Claims history", stub: "Claims" }),
      },
    ]);
  });
});

describe("compareReadBack for add-page", () => {
  // The save writes the title, the id, the short title, and the three flags as attributes (SER:944-950). The read
  // gives them back as they are, with an empty questions list (TemplateParser.cs:116-127, SER:259-280).
  it("matches Core's read of the saved set with the new page", () => {
    const result = applyChange(validSet(), { ...addPage, page: { ...addPage.page, showOnRenewalQuote: false } } as OneChange);
    if (!result.ok) throw new Error("The change does not apply.");
    const returned = JSON.parse(JSON.stringify(result.set)) as { questionPages: unknown[] };
    returned.questionPages[1] = coreReadPage({ id: "PageClaims", title: "Claims history", stub: "Claims", flags: [true, true, false] });
    expect(compareReadBack(result.set, returned)).toMatchObject({ matches: true, rows: [] });
  });

  it("gives a mismatch row when the title of the new page reads back changed", () => {
    const result = applyChange(validSet(), addPage as OneChange);
    if (!result.ok) throw new Error("The change does not apply.");
    const returned = JSON.parse(JSON.stringify(result.set)) as { questionPages: unknown[] };
    returned.questionPages[1] = coreReadPage({ id: "PageClaims", title: "Claims", stub: "Claims" });
    expect(compareReadBack(result.set, returned)).toMatchObject({
      matches: false,
      rows: [{ field: "PageClaims / pageTitle", intended: "Claims history", readBack: "Claims", matches: false }],
    });
  });
});
