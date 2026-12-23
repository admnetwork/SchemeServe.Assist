// The specification build of E4: the plan, one page at a time, and the report. It uses the domain code of the product
// (src/domain/build/spec-*.ts). The state of the build comes only from the lines of the results file, in the order of
// the file. So a run that stopped continues from the same state.

import {
  checkPageSections,
  parsePageReply,
  recordPage,
  specNameIndex,
  startBuild,
  type PageFailure,
  type PageOutcome,
  type SpecBuild,
} from "../../src/domain/build/spec-build";
import { checkPlanCoverage, parsePlan, planSchema, type PlanPage, type PlanProblem, type SpecPlan } from "../../src/domain/build/spec-plan";
import { specSections, type SpecSection } from "../../src/domain/build/spec-sections";
import { parseQuestionSet } from "../../src/domain/question-set/parse";
import type { QuestionSet } from "../../src/domain/question-set/types";
import type { ModelErrorKind } from "../../src/worker/model";
import type { BuildPageInput } from "../../src/worker/prompts/build-page";
import type { BuildPlanInput } from "../../src/worker/prompts/build-plan";
import type { E1Line } from "../runner";
import baseJson from "./base-set.json";
import expectedJson from "./expected-set.json";
import { scoreSet, type E4Score } from "./score";
import specification from "./specification.txt?raw";

export type E4Input = { sections: SpecSection[]; base: QuestionSet; expected: Record<string, unknown> };

// The sections of the specification, the set that the build starts from, and the expected set.
export function loadE4(): E4Input {
  const parsed = parseQuestionSet(baseJson);
  if (!parsed.ok) throw new Error("The E4 base set does not parse.");
  return { sections: specSections(specification), base: parsed.set, expected: expectedJson };
}

export const E4_PLAN_ID = "plan";

// The case id of the page at index, from 0: "page-1", "page-2", and so on.
export function e4PageId(index: number): string {
  return `page-${index + 1}`;
}

function planSections(input: E4Input) {
  return input.sections.map(({ id, title }) => ({ id, title }));
}

export function planBody(input: E4Input): BuildPlanInput {
  return { sections: planSections(input), pageTitles: input.base.questionPages.flatMap(({ pageTitle }) => (pageTitle === null || pageTitle.trim() === "" ? [] : [pageTitle])) };
}

// The plan of the last plan line, or why there is no plan that a page call can use: the error kind of the call,
// "unreadable" for a reply that does not parse, or "coverage" with the problems.
export type E4Plan = { ok: true; plan: SpecPlan } | { ok: false; error: ModelErrorKind | "unreadable" | "coverage" | "no-call"; problems: PlanProblem[] };

export function planOf(lines: readonly E1Line[], input: E4Input): E4Plan {
  const line = lines.filter((item) => item.caseId === E4_PLAN_ID).at(-1);
  if (line === undefined) return { ok: false, error: "no-call", problems: [] };
  if (line.error !== undefined) return { ok: false, error: line.error, problems: [] };
  const parsed = parsePlan(line.value);
  if (!parsed.ok) return { ok: false, error: "unreadable", problems: [] };
  const problems = checkPlanCoverage(parsed.plan, input.sections.map(({ id }) => id));
  return problems.length > 0 ? { ok: false, error: "coverage", problems } : { ok: true, plan: parsed.plan };
}

// What the call of a page gave. The act route refuses a reply with a section problem, and the failure is the same.
function outcomeOf(line: E1Line, sectionIds: readonly string[]): PageOutcome {
  // The code of a 400 of the act route, which the product records for the page.
  if (line.refusal !== undefined) return { failure: { kind: "call-failed", error: "bad_request" } };
  if (line.error !== undefined) return { failure: { kind: "call-failed", error: line.error } };
  const parsed = parsePageReply(line.value);
  if (!parsed.ok) return { failure: { kind: "unreadable" } };
  const problems = checkPageSections(parsed.reply, sectionIds);
  return problems.length > 0 ? { failure: { kind: "reply-problems", problems } } : { reply: parsed.reply };
}

// The build so far. The page lines apply in the order of the file, because each page saw the set of the lines before it.
export function buildOf(plan: SpecPlan, lines: readonly E1Line[], input: E4Input): SpecBuild {
  const indexes = new Map(plan.pages.map((_, index) => [e4PageId(index), index]));
  let build = startBuild(input.base, plan.pages.length);
  for (const line of lines) {
    const index = indexes.get(line.caseId);
    if (index === undefined) continue;
    const { sectionIds } = plan.pages[index]!;
    build = recordPage(build, index, sectionIds, outcomeOf(line, sectionIds));
  }
  return build;
}

// The body of the call of one page, on the set so far. The sections are in the order of the plan.
export function pageBody(plan: SpecPlan, caseId: string, lines: readonly E1Line[], input: E4Input): BuildPageInput {
  const page = plan.pages.find((_, index) => e4PageId(index) === caseId);
  if (page === undefined) throw new Error("The page is not in the plan.");
  const byId = new Map(input.sections.map((section) => [section.id, section]));
  const sections = page.sectionIds.map((sectionId) => {
    const section = byId.get(sectionId);
    if (section === undefined) throw new Error("The plan names a section that is not in the specification.");
    return { id: section.id, title: section.title, text: section.text };
  });
  return { pageTitle: page.title, sections, index: specNameIndex(buildOf(plan, lines, input).set) };
}

// - built: at least one change came from the section.
// - not-built: the page call gave a reason for no change.
// - failed: the page of the section failed.
// - not-used: the plan call gave a reason for no page.
// - not-run: no page call has a line for the section, or there is no usable plan.
const SECTION_STATES = ["built", "not-built", "failed", "not-used", "not-run"] as const;
export type E4SectionState = (typeof SECTION_STATES)[number];

// reason is the text of the model for not-built and not-used, and the kind of the page failure for failed.
export type E4SectionRecord = { sectionId: string; title: string; state: E4SectionState; page?: string; reason?: string };

export type E4Call = {
  id: string;
  error: ModelErrorKind | null;
  durationMs: number | null;
  attemptDurationsMs: number[];
  attempts: number;
  promptTokens: number | null;
  completionTokens: number | null;
  // The text of the eval Worker when it refused the input of the call.
  refusal?: string;
};

export type E4Summary = {
  // True when the run did not stop, the plan is usable, and each page has a result. A page that failed can have one.
  complete: boolean;
  // Why the run stopped before its end, or null.
  stopped: string | null;
  models: string[];
  promptHashes: string[];
  score: E4Score;
  plan: { state: "ok" | "failed"; error?: string; problems: PlanProblem[]; sections: number; schemaBytes: number; pages: PlanPage[] };
  sections: { count: number; byState: Record<E4SectionState, number>; items: E4SectionRecord[] };
  failedPages: { id: string; title: string; sectionIds: string[]; failure: PageFailure }[];
  // One item for each line of the results file, in the order of the file, also for a call that a later call replaced.
  calls: E4Call[];
};

function sectionRecords(input: E4Input, plan: SpecPlan | null, build: SpecBuild | null): E4SectionRecord[] {
  const placed = new Map<string, Omit<E4SectionRecord, "sectionId" | "title">>();
  for (const { sectionId, reason } of plan?.notUsed ?? []) placed.set(sectionId, { state: "not-used", reason });
  plan?.pages.forEach((page, index) => {
    for (const sectionId of page.sectionIds) placed.set(sectionId, { state: "not-run", page: page.title });
    for (const outcome of build?.pages[index]?.sections ?? []) {
      placed.set(outcome.sectionId, { state: outcome.state, page: page.title, ...(outcome.state === "built" ? {} : { reason: outcome.reason }) });
    }
  });
  return input.sections.map(({ id, title }) => ({ sectionId: id, title, ...(placed.get(id) ?? { state: "not-run" }) }));
}

function distinct(values: readonly (string | null)[]): string[] {
  return [...new Set(values.filter((value): value is string => value !== null))];
}

// The report of a run. hasResult tells whether a line has a result (isDone of the runner). stopped is the reason of a
// run that stopped before its end, or null.
export function summarizeE4(lines: readonly E1Line[], input: E4Input, hasResult: (line: E1Line) => boolean, stopped: string | null): E4Summary {
  const read = planOf(lines, input);
  const plan = read.ok ? read.plan : null;
  const build = plan === null ? null : buildOf(plan, lines, input);
  const done = new Set(lines.filter(hasResult).map(({ caseId }) => caseId));
  const items = sectionRecords(input, plan, build);
  const byState = Object.fromEntries(SECTION_STATES.map((state) => [state, items.filter((item) => item.state === state).length])) as Record<E4SectionState, number>;
  return {
    complete: stopped === null && plan !== null && plan.pages.every((_, index) => done.has(e4PageId(index))),
    stopped,
    models: distinct(lines.map(({ model }) => model)),
    promptHashes: distinct(lines.map(({ promptHash }) => promptHash)),
    score: scoreSet(input.expected, build?.set ?? input.base),
    plan: {
      state: read.ok ? "ok" : "failed",
      ...(read.ok ? {} : { error: read.error }),
      problems: read.ok ? [] : read.problems,
      sections: input.sections.length,
      schemaBytes: new TextEncoder().encode(JSON.stringify(planSchema(input.sections.map(({ id }) => id)))).byteLength,
      pages: plan?.pages ?? [],
    },
    sections: { count: items.length, byState, items },
    failedPages: (plan?.pages ?? []).flatMap(({ title, sectionIds }, index) => {
      const result = build?.pages[index];
      return result?.ok === false ? [{ id: e4PageId(index), title, sectionIds, failure: result.failure }] : [];
    }),
    calls: lines.map((line) => ({
      id: line.caseId,
      error: line.error ?? null,
      durationMs: line.durationMs,
      attemptDurationsMs: line.attemptDurationsMs,
      attempts: line.attempts,
      promptTokens: line.promptTokens ?? null,
      completionTokens: line.completionTokens ?? null,
      ...(line.refusal === undefined ? {} : { refusal: line.refusal }),
    })),
  };
}
