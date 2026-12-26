// The plan of a specification build (slice 11 Task 20). The plan call gives the pages of the built set, each with the
// sections of the specification that it reads, and the sections that no page reads, each with a reason. Spec:
// docs/specs/doing/slice-11-build-from-specification.md, "The model build", step 2.
//
// Code never trusts the reply for coverage. parsePlan reads the shape strictly. checkPlanCoverage then checks that each
// section id of the request is in exactly one page or in notUsed, and that the reply names no other id. The act route,
// the browser, and the E4 runner can each use these functions. The module makes no network call.

import { RESERVED_PAGE_IDS } from "../change/one-change";
import { isBlank } from "../question-set/blank";
import type { QuestionSet } from "../question-set/types";
import { isIndexTitle } from "./spec-index";

// A section as the plan call sees it: its id and its title, never its text. A specification with no heading also has the questions that other
// calls read in the text (planQuestions in spec-early-reads.ts). asks says if the section asks for something, when no call gave them.
export type PlanSection = { id: string; title: string; questions?: { text: string; onlyWhen?: string }[]; asks?: boolean };

// A page of the plan. sectionIds holds the sections that the page reads, in the order of the reply.
export type PlanPage = { title: string; sectionIds: string[] };

// A section that no page reads, with the reason of the model.
export type NotUsedSection = { sectionId: string; reason: string };

// needs holds, for each section of a page, the ids of the sections whose questions or tables its call must see (slice 11
// Task 39). It is as the model gave it, and planNeeds in spec-schedule.ts checks it. It is absent for a plan from before that
// task, and when the reply does not give it for each section.
export type SpecPlan = { pages: PlanPage[]; notUsed: NotUsedSection[]; needs?: Record<string, string[]> };

// What the coverage check finds. Each problem holds an id that code gave, or a place in the reply. It never holds an id
// of the model that is not a section id.
// - missing: no page and no notUsed item names the section.
// - duplicate: the section is in more than one place: two pages, one page twice, or a page and notUsed.
// - unknown: an id that is not a section id. place is "page" or "not-used", and index is the place of the page or the
//   notUsed item in the reply, from 0.
// - no-pages: the plan has no page.
// - duplicate-page: the page at index, from 0, has the same title as a page before it. Case and runs of white space
//   have no effect. The problem holds the place only, never the title of the model.
export type PlanProblem =
  | { kind: "no-pages" }
  | { kind: "duplicate-page"; index: number }
  | { kind: "missing"; sectionId: string }
  | { kind: "duplicate"; sectionId: string }
  | { kind: "unknown"; place: "page" | "not-used"; index: number };

// The page titles that the plan call sees, in the order of the set. Each caller of the plan call must use this function.
// The titles of Core's own pages are left out, because the model uses a title of the list again, and no question can go
// on those pages. In the first E4 run, the plan put the property schedule on "Cover Details", the calculation page. The
// match is by id, so another page with such a title stays in the list. A page with a blank title is left out.
export function planPageTitles(set: QuestionSet): string[] {
  return set.questionPages.flatMap(({ questionPageId, pageTitle }) =>
    pageTitle === null || isBlank(pageTitle) || (questionPageId !== null && RESERVED_PAGE_IDS.includes(questionPageId)) ? [] : [pageTitle],
  );
}

const text = { type: "string", minLength: 1 } as const;

function object(properties: Record<string, unknown>, description: string): Record<string, unknown> {
  return { type: "object", description, properties, required: Object.keys(properties), additionalProperties: false };
}

// sectionId is the schema of a section id: free text in the prompt, and an enum of the section ids in the
// response_format of each call (planSchema). The keywords are only those of the strict schemas of the other act tasks.
function planReplySchema(sectionId: Record<string, unknown>): Record<string, unknown> {
  return object(
    {
      pages: {
        type: "array",
        items: object(
          {
            title: { ...text, description: "The title of the page. Use the title of a page of the reference set when the page is the same." },
            sections: {
              type: "array",
              description: "The sections that the page reads, at least one.",
              items: object(
                { id: sectionId, needs: { type: "array", items: sectionId, description: "The ids of the other sections whose questions or tables the call of this section must see. Most sections need none." } },
                "One section of the page.",
              ),
            },
          },
          "One page of the built set.",
        ),
      },
      notUsed: {
        type: "array",
        items: object({ sectionId, reason: { ...text, description: "Why no page reads the section." } }, "A section that no page reads."),
      },
    },
    "The pages of the built set, and the sections that no page reads. Each section is in exactly one page or in notUsed.",
  );
}

// The prompt form of the schema, with a section id as free text, so that the fixed part of the prompt stays the same
// for each specification.
export const PLAN_SCHEMA = planReplySchema(text);

// The response_format schema of one plan call: PLAN_SCHEMA with each section id as an enum of the section ids of the
// request. With strict on, the model cannot write another id. An empty enum is not a schema that a reply can satisfy,
// so a specification with no section gets no call, and this function refuses it.
export function planSchema(sectionIds: readonly string[]): Record<string, unknown> {
  if (sectionIds.length === 0) throw new Error("A plan schema needs at least one section id.");
  return planReplySchema({ type: "string", enum: [...sectionIds] });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactly(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function filledText(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");

type ReadPage = PlanPage & { needs: [string, string[] | null][] };

// A page has sections, each with its id and its needs, or sectionIds. The second form is the one of a plan that code read
// before, and of a reply from before Task 39. Needs that code cannot read do not make the plan unusable.
function readPage(value: unknown): ReadPage | null {
  if (!isObject(value)) return null;
  const title = filledText(value.title);
  if (title === null) return null;
  if (hasExactly(value, ["title", "sectionIds"])) return isTexts(value.sectionIds) && value.sectionIds.length > 0 ? { title, sectionIds: [...value.sectionIds], needs: [] } : null;
  if (!hasExactly(value, ["title", "sections"]) || !Array.isArray(value.sections) || value.sections.length === 0) return null;
  const sections = value.sections.map((section): [string, string[] | null] | null => {
    if (!isObject(section) || typeof section.id !== "string" || Object.keys(section).some((key) => key !== "id" && key !== "needs")) return null;
    return [section.id, isTexts(section.needs) ? [...section.needs] : null];
  });
  if (!sections.every((section) => section !== null)) return null;
  return { title, sectionIds: sections.map(([id]) => id), needs: sections };
}

// The needs of a plan that code read before.
function readNeeds(value: unknown): [string, string[] | null][] {
  return isObject(value) ? Object.entries(value).map(([id, needs]) => [id, isTexts(needs) ? [...needs] : null]) : [];
}

function readNotUsed(value: unknown): NotUsedSection | null {
  if (!isObject(value) || !hasExactly(value, ["sectionId", "reason"])) return null;
  const reason = filledText(value.reason);
  if (typeof value.sectionId !== "string" || reason === null) return null;
  return { sectionId: value.sectionId, reason };
}

// Read a plan reply strictly: exactly pages and notUsed, and needs for a plan that code read before. Each page has a title
// that is not blank and at least one section. Each notUsed item has a section id and a reason that is not blank. No object
// has an extra field. Any other value gives { ok: false }. This function does not check the ids. checkPlanCoverage does, and
// planNeeds checks the ids of the needs.
export function parsePlan(value: unknown): { ok: true; plan: SpecPlan } | { ok: false } {
  if (!isObject(value) || !hasExactly(value, ["pages", "notUsed", ...(Object.hasOwn(value, "needs") ? ["needs"] : [])])) return { ok: false };
  if (!Array.isArray(value.pages) || !Array.isArray(value.notUsed)) return { ok: false };
  const pages = value.pages.map(readPage);
  const notUsed = value.notUsed.map(readNotUsed);
  if (!pages.every((page) => page !== null) || !notUsed.every((item) => item !== null)) return { ok: false };
  const lists = [...pages.flatMap(({ needs }) => needs), ...readNeeds(value.needs)];
  const needs = new Map(lists.flatMap(([id, list]) => (list === null ? [] : [[id, list] as const])));
  const isWhole = lists.every(([, list]) => list !== null) && pages.every(({ sectionIds }) => sectionIds.every((id) => needs.has(id)));
  return { ok: true, plan: { pages: pages.map(({ title, sectionIds }) => ({ title, sectionIds })), notUsed, ...(isWhole && pages.length > 0 ? { needs: Object.fromEntries(needs) } : {}) } };
}

// The places, from 0, of the pages whose title the call of each of their sections refuses: a title over
// MAX_PAGE_TITLE_CHARS characters, or with a line end or another control character. The browser checks a plan with this
// before the person can confirm it (Task 22).
export function refusedPageTitles({ pages }: SpecPlan): number[] {
  return pages.flatMap(({ title }, index) => (isIndexTitle(title) ? [] : [index]));
}

// The title of a page as the duplicate check and the build compare it: trimmed, each run of white space made one space, lower case.
export function pageKey(title: string): string {
  return title.trim().replace(/\s+/g, " ").toLowerCase();
}

// The problems of a plan against the section ids of the request, in this order: no-pages, duplicate pages in reply
// order, unknown ids in reply order, then duplicate sections, then missing sections, each in the order of sectionIds.
// An empty list means that the plan has at least one page, no two pages have the same title, and each section is in
// exactly one place. An unknown id gives one problem for each page or notUsed item that holds it.
export function checkPlanCoverage(plan: SpecPlan, sectionIds: readonly string[]): PlanProblem[] {
  const pages: PlanProblem[] = plan.pages.length === 0 ? [{ kind: "no-pages" }] : [];
  const titles = new Set<string>();
  plan.pages.forEach((page, index) => {
    const key = pageKey(page.title);
    if (titles.has(key)) pages.push({ kind: "duplicate-page", index });
    titles.add(key);
  });
  const known = new Set(sectionIds);
  const counts = new Map<string, number>();
  const unknown: PlanProblem[] = [];
  const count = (id: string): void => {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  };
  plan.pages.forEach((page, index) => {
    if (page.sectionIds.some((id) => !known.has(id))) unknown.push({ kind: "unknown", place: "page", index });
    page.sectionIds.filter((id) => known.has(id)).forEach(count);
  });
  plan.notUsed.forEach((item, index) => {
    if (!known.has(item.sectionId)) unknown.push({ kind: "unknown", place: "not-used", index });
    else count(item.sectionId);
  });
  const duplicate: PlanProblem[] = sectionIds.filter((id) => (counts.get(id) ?? 0) > 1).map((sectionId) => ({ kind: "duplicate", sectionId }));
  const missing: PlanProblem[] = sectionIds.filter((id) => !counts.has(id)).map((sectionId) => ({ kind: "missing", sectionId }));
  return [...pages, ...unknown, ...duplicate, ...missing];
}
