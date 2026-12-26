// The prompt of the plan call of a specification build: the build-plan task of the act route (slice 11 Task 20). It is
// the one source of the fixed part, the user message, and the model request, so that the E4 runner can send the same
// request. Spec: docs/specs/doing/slice-11-build-from-specification.md, "The model build", step 2.
//
// The model sees the section titles of the specification and the page titles of the reference set only, without the
// titles of Core's own pages (planPageTitles in spec-plan.ts). It never sees the text of a section. Each section call
// (build-page.ts) sends the text of one section.
//
// Rules (docs/specs/doing/model-analysis.md, "Rules for GLM 5.3 calls"): the fixed part comes first, so that cached
// input applies (rule 4). The request sets no token cap and no reasoning effort, so the model default applies (spec
// "Boundaries": GLM 5.3 at its default for phase 5).
//
// Order of the text:
// 1. The system message: the task, the JSON schema of the plan with a section id as text, the SchemeServe rules of the
//    plan (schemeserve-rules.ts), and the numbered rules. It is the same for each specification.
// 2. The user message: the page titles of the reference set, then the sections as id and title, in text order.

import { MAX_PAGE_TITLE_CHARS, MAX_PLAN_SECTIONS, MAX_SECTION_TITLE_CHARS } from "../../domain/build/spec-index";
import { promptRules } from "../../domain/build/schemeserve-rules";
import { PLAN_SCHEMA, planSchema, type PlanSection } from "../../domain/build/spec-plan";
import type { ChatMessage, ModelRequest } from "../model";
import { generalBlock, readGeneral } from "./general-sentences";

// The name of the schema for the response_format method.
export const BUILD_PLAN_OUTPUT_NAME = "build_plan";

// The limits of a build-plan body. A section title of a numbered heading has at most 100 characters, but a "#" heading
// with no number has no limit in spec-sections.ts, so the limit is higher. At the limits, the body stays far under the
// body limit and the model window of the act route.
export const MAX_PAGE_TITLES = 500;

// The ids that spec-sections.ts gives: "section-<n>" from 1.
const SECTION_ID = /^section-[1-9]\d*$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

// general has the sentences about more than one subject (spec-general.ts). It is absent when there is none.
export type BuildPlanInput = { sections: PlanSection[]; pageTitles: string[]; general?: string[] };

const TASK = [
  "You plan the build of an insurance question set in SchemeServe Assist from a specification.",
  "A question set has pages. Each page holds questions. Later, each section of a page has its own call. These calls run at the same time, and a call sees only the questions of the sections that its section needs. A section waits for the sections that it needs.",
  "The user message gives the page titles of a reference set, then the sections of the specification, each with its id and its title. You see the titles only, not the text of the sections.",
  "You give one JSON object: the pages of the new set, each with the sections that it reads, the ids of the sections that each of these needs, and the sections that no page reads, each with a reason.",
  "Code checks the plan. A person reviews it and must press Confirm before any page is built. Your reply never writes anything.",
].join("\n");

const RULES = [
  "Rules:",
  '1. Put each section id in exactly one place: in the "sections" of one page, or in "notUsed". Never leave a section out, and never put a section in two places.',
  "2. Use only the section ids of the user message. Do not add an id, and do not change one.",
  "3. A page reads at least one section. Give the pages in the order of the quote form.",
  '4. When a page is the same as a page of the reference set, use the title of that page exactly. Otherwise, give a short title from the titles of its sections, but never "Cover Details".',
  '5. Put a section in "notUsed" only when it asks no question of the person, such as a cover note, a contents list, or a change history. The reason says this in one short sentence.',
  "6. When you cannot tell what a section holds from its title, put it on the page that its neighbours are on.",
  '7. "needs" of a section lists the ids of the other sections whose questions or tables its call must see. A need is real in two cases only. First, the section asks more for each row of a table that another section makes. Second, its questions show only for some answers of a question of another section. For example, a section about crew training needs the section that asks if the boat has a crew, because the training matters only after the answer Yes. The order of the sections, the same page, or a similar subject is not a need. Each need makes the build slower, so most sections have an empty list. When a title shows that the section probably adds to the list of items of another section, name that need, because the questions can otherwise go in the wrong place. Two sections never need each other, also not through a third one: keep only the need of the section that adds to the table. Never name the section itself, or a section of "notUsed".',
  "8. Reply with the JSON object only. Do not add text before or after it.",
].join("\n");

// The fixed part of the prompt: the system message.
export function buildPlanFixedPart(): string {
  return [TASK, "The JSON schema of the plan:", JSON.stringify(PLAN_SCHEMA), promptRules("plan"), RULES].join("\n\n");
}

// The messages for one specification. Each title is a JSON string, so that a title cannot break the list.
export function buildPlanMessages(input: BuildPlanInput): ChatMessage[] {
  const pages =
    input.pageTitles.length === 0
      ? "The reference set has no page."
      : `The page titles of the reference set:\n${input.pageTitles.map((title) => JSON.stringify(title)).join("\n")}`;
  const sections = input.sections.map((section) => JSON.stringify({ id: section.id, title: section.title })).join("\n");
  return [
    { role: "system", content: buildPlanFixedPart() },
    { role: "user", content: `${pages}\n\n${generalBlock(input.general, "Use them to choose the page of each section and its needs.")}The sections of the specification:\n${sections}` },
  ];
}

// The model request of one plan call: response_format with strict on and the section ids in an enum. No effort and no
// token cap, so the model default of GLM 5.3 applies.
export function buildPlanRequest(input: BuildPlanInput): ModelRequest {
  return {
    task: "build-plan",
    messages: buildPlanMessages(input),
    output: { method: "response_format", name: BUILD_PLAN_OUTPUT_NAME, schema: planSchema(input.sections.map((section) => section.id)), strict: true },
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTitle(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= limit && !CONTROL.test(value);
}

// The sections and the page titles of a build-plan body, or the text of a 400. The body holds sections, pageTitles, and
// the keys of extra only. Each section holds exactly id and title, so a body with the text of a section gives 400.
// - sections: 1 to MAX_PLAN_SECTIONS sections. Each id is an id that spec-sections.ts gives, once. Each title is not
//   blank, has at most MAX_SECTION_TITLE_CHARS characters, and has no control character.
// - pageTitles: at most MAX_PAGE_TITLES titles, each not blank, of at most MAX_PAGE_TITLE_CHARS characters, with no
//   control character. The list can be empty.
export function readBuildPlanInput(body: Record<string, unknown>, extra: readonly string[]): BuildPlanInput | string {
  const keys = ["sections", "pageTitles", "general", ...extra];
  if (Object.keys(body).some((key) => !keys.includes(key))) return `The build-plan body can hold only ${keys.join(", ")}.`;
  const { sections, pageTitles } = body;
  if (!Array.isArray(sections) || sections.length === 0 || sections.length > MAX_PLAN_SECTIONS)
    return `sections must be a list of 1 to ${MAX_PLAN_SECTIONS} sections.`;
  const ids = new Set<string>();
  const read: PlanSection[] = [];
  for (const section of sections) {
    if (!isObject(section) || Object.keys(section).some((key) => key !== "id" && key !== "title"))
      return "Each section must be an object with only id and title.";
    const { id, title } = section;
    if (typeof id !== "string" || !SECTION_ID.test(id) || ids.has(id)) return "Each section id must be an id that code gives, once.";
    if (!isTitle(title, MAX_SECTION_TITLE_CHARS)) return `Each section title must be text of no more than ${MAX_SECTION_TITLE_CHARS} characters.`;
    ids.add(id);
    read.push({ id, title });
  }
  if (!Array.isArray(pageTitles) || pageTitles.length > MAX_PAGE_TITLES) return `pageTitles must be a list of no more than ${MAX_PAGE_TITLES} titles.`;
  if (!pageTitles.every((title) => isTitle(title, MAX_PAGE_TITLE_CHARS))) return `Each page title must be text of no more than ${MAX_PAGE_TITLE_CHARS} characters.`;
  const general = readGeneral(body.general);
  return typeof general === "string" ? general : { sections: read, pageTitles: [...pageTitles] as string[], ...general };
}
