import { describe, expect, it } from "vitest";
import { validSet } from "../../../test/question-set-builder";
import { PLAN_SCHEMA, checkPlanCoverage, parsePlan, planPageTitles, planSchema, type SpecPlan } from "./spec-plan";

// The plan of a specification build (slice 11 Task 20). The model gives pages with the sections that each page reads,
// and a list of the sections that no page reads, each with a reason. Code reads the reply strictly and checks that
// every section is in exactly one place. All values are synthetic.

const IDS = ["section-1", "section-2", "section-3"];

const PLAN: SpecPlan = {
  pages: [
    { title: "Risk Details", sectionIds: ["section-2"] },
    { title: "Cover", sectionIds: ["section-3"] },
  ],
  notUsed: [{ sectionId: "section-1", reason: "The section is a cover note." }],
};

describe("parsePlan", () => {
  it("reads a plan with pages and the sections that no page reads", () => {
    expect(parsePlan(structuredClone(PLAN))).toEqual({ ok: true, plan: PLAN });
  });

  it("trims the page titles and the reasons", () => {
    const parsed = parsePlan({ pages: [{ title: "  Cover ", sectionIds: ["section-1"] }], notUsed: [{ sectionId: "section-2", reason: " Notes. " }] });
    expect(parsed).toEqual({ ok: true, plan: { pages: [{ title: "Cover", sectionIds: ["section-1"] }], notUsed: [{ sectionId: "section-2", reason: "Notes." }] } });
  });

  it.each([
    ["a value that is not an object", "plan"],
    ["no pages", { notUsed: [] }],
    ["no notUsed", { pages: PLAN.pages }],
    ["an extra field", { ...PLAN, note: "x" }],
    ["a page with an extra field", { pages: [{ ...PLAN.pages[0], order: 1 }], notUsed: [] }],
    ["a page with a blank title", { pages: [{ title: " ", sectionIds: ["section-1"] }], notUsed: [] }],
    ["a page with no section", { pages: [{ title: "Cover", sectionIds: [] }], notUsed: [] }],
    ["a section id that is not text", { pages: [{ title: "Cover", sectionIds: [1] }], notUsed: [] }],
    ["a not-used section with no reason", { pages: [], notUsed: [{ sectionId: "section-1", reason: "" }] }],
    ["a not-used item with an extra field", { pages: [], notUsed: [{ sectionId: "section-1", reason: "x", page: "Cover" }] }],
  ])("refuses %s", (_name, value) => {
    expect(parsePlan(value)).toEqual({ ok: false });
  });
});

describe("checkPlanCoverage", () => {
  it("finds no problem when each section is in exactly one page or in notUsed", () => {
    expect(checkPlanCoverage(PLAN, IDS)).toEqual([]);
  });

  it("names each section that the plan leaves out", () => {
    const plan: SpecPlan = { pages: [{ title: "Cover", sectionIds: ["section-2"] }], notUsed: [] };
    expect(checkPlanCoverage(plan, IDS)).toEqual([
      { kind: "missing", sectionId: "section-1" },
      { kind: "missing", sectionId: "section-3" },
    ]);
  });

  it("names each section that is in two places: two pages, one page twice, or a page and notUsed", () => {
    const plan: SpecPlan = {
      pages: [
        { title: "Risk Details", sectionIds: ["section-1", "section-2", "section-2"] },
        { title: "Cover", sectionIds: ["section-1", "section-3"] },
      ],
      notUsed: [{ sectionId: "section-3", reason: "Notes." }],
    };
    expect(checkPlanCoverage(plan, IDS)).toEqual([
      { kind: "duplicate", sectionId: "section-1" },
      { kind: "duplicate", sectionId: "section-2" },
      { kind: "duplicate", sectionId: "section-3" },
    ]);
  });

  it("gives the place of an id that is not a section, never the id itself", () => {
    const plan: SpecPlan = {
      pages: [{ title: "Cover", sectionIds: ["section-1", "section-2", "Section 9"] }],
      notUsed: [{ sectionId: "section-3", reason: "Notes." }, { sectionId: "3", reason: "Notes." }],
    };
    const problems = checkPlanCoverage(plan, IDS);
    expect(problems).toEqual([
      { kind: "unknown", place: "page", index: 0 },
      { kind: "unknown", place: "not-used", index: 1 },
    ]);
    expect(JSON.stringify(problems)).not.toContain("Section 9");
  });
});

describe("checkPlanCoverage, pages", () => {
  it("gives no-pages for a plan with no page, even when notUsed holds every section", () => {
    const plan: SpecPlan = { pages: [], notUsed: IDS.map((sectionId) => ({ sectionId, reason: "Notes." })) };
    expect(checkPlanCoverage(plan, IDS)).toEqual([{ kind: "no-pages" }]);
  });

  it("gives duplicate-page for each page with the title of a page before it, with case and white space ignored, and no title", () => {
    const plan: SpecPlan = {
      pages: [
        { title: "Risk  Details", sectionIds: ["section-1"] },
        { title: "Cover", sectionIds: ["section-2"] },
        { title: "risk details", sectionIds: ["section-3"] },
        { title: " RISK\tDETAILS ", sectionIds: [] },
      ],
      notUsed: [],
    };
    const problems = checkPlanCoverage(plan, IDS);
    expect(problems).toEqual([
      { kind: "duplicate-page", index: 2 },
      { kind: "duplicate-page", index: 3 },
    ]);
    expect(JSON.stringify(problems).toLowerCase()).not.toContain("risk");
  });

  it("finds no duplicate page for titles that differ", () => {
    const plan: SpecPlan = { pages: [{ title: "Cover", sectionIds: ["section-1", "section-2"] }, { title: "Cover Extensions", sectionIds: ["section-3"] }], notUsed: [] };
    expect(checkPlanCoverage(plan, IDS)).toEqual([]);
  });
});

describe("planSchema", () => {
  it("lists the section ids in an enum, and allows no extra field", () => {
    const schema = planSchema(IDS) as { properties: Record<string, { items: { properties: Record<string, unknown>; additionalProperties: boolean } }>; additionalProperties: boolean; required: string[] };
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toEqual(["pages", "notUsed"]);
    const page = schema.properties.pages!.items;
    expect(page.additionalProperties).toBe(false);
    const id = { type: "string", enum: IDS };
    expect(page.properties.sections).toMatchObject({ type: "array", items: { properties: { id, needs: { type: "array", items: id } }, required: ["id", "needs"], additionalProperties: false } });
    const notUsed = schema.properties.notUsed!.items;
    expect(notUsed.properties.sectionId).toEqual({ type: "string", enum: IDS });
  });

  it("refuses an empty list of ids, which no reply can satisfy", () => {
    expect(() => planSchema([])).toThrow();
  });

  it("gives the prompt form with a section id as text", () => {
    const text = JSON.stringify(PLAN_SCHEMA);
    expect(text).not.toContain("enum");
    expect(text).toContain('"needs"');
  });
});

describe("planPageTitles", () => {
  it("gives the page titles of the set in order, with no title of Core's own pages", () => {
    expect(validSet().questionPages.map((page) => page.pageTitle)).toEqual(["Shop details", "Cover Details", "Endorsements"]);
    expect(planPageTitles(validSet())).toEqual(["Shop details"]);
  });

  it("finds Core's own pages by their id, so another page keeps such a title, and leaves out a blank title", () => {
    const set = validSet();
    const page = set.questionPages[0]!;
    set.questionPages = [page, { ...page, questionPageId: "PageA", pageTitle: " " }, { ...page, questionPageId: "PageB", pageTitle: null }, { ...page, questionPageId: "PageC", pageTitle: "Endorsements" }];
    expect(planPageTitles(set)).toEqual(["Shop details", "Endorsements"]);
  });
});
