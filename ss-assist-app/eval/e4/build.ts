// The specification build of E4: the plan, one section at a time, and the report. It uses the domain code of the product
// (src/domain/build/spec-*.ts). The state of the build comes only from the lines of the results file, in the order of
// the file. So a run that stopped continues from the same state.

import { parseSectionReply, recordSection, sectionPlace, startBuild, type SectionFailure, type SectionOutcome, type SectionState, type SpecBuild } from "../../src/domain/build/spec-build";
import { checkPlanCoverage, parsePlan, planPageTitles, planSchema, type PlanPage, type PlanProblem, type SpecPlan } from "../../src/domain/build/spec-plan";
import { specSections, type SpecSection } from "../../src/domain/build/spec-sections";
import { newSchemeSet } from "../../src/domain/build/new-scheme-set";
import type { QuestionSet } from "../../src/domain/question-set/types";
import type { ModelErrorKind } from "../../src/worker/model";
import type { BuildPageInput } from "../../src/worker/prompts/build-page";
import type { BuildPlanInput } from "../../src/worker/prompts/build-plan";
import type { E1Line } from "../runner";
import expectedJson from "./expected-set.json";
import { scoreSet, type E4Score } from "./score";
import { scoreKey, type E4KeyScore } from "./score-key";
import specification from "./specification.txt?raw";

export type E4Input = { sections: SpecSection[]; base: QuestionSet; expected: Record<string, unknown> };

// The sections of the specification, the set that the build starts from, and the expected set.
export function loadE4(): E4Input {
  return { sections: specSections(specification), base: newSchemeSet(), expected: expectedJson };
}

export const E4_PLAN_ID = "plan";

// One section call: the page of the plan and the section. The case id is "page-1~section-7": the number of the page in
// the plan, from 1, and the id of the section.
export type E4SectionCall = { id: string; page: string; sectionId: string };

// The section calls of a plan, in plan order.
export function e4Calls(plan: SpecPlan): E4SectionCall[] {
  return plan.pages.flatMap(({ title, sectionIds }, index) => sectionIds.map((sectionId) => ({ id: `page-${index + 1}~${sectionId}`, page: title, sectionId })));
}

function planSections(input: E4Input) {
  return input.sections.map(({ id, title }) => ({ id, title }));
}

export function planBody(input: E4Input): BuildPlanInput {
  return { sections: planSections(input), pageTitles: planPageTitles(input.base) };
}

// The plan of the last plan line, or why there is no plan that a section call can use: the error kind of the call,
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

// What the call of a section gave. The act route refuses a reply that does not parse or that is empty, and recordSection
// gives the same failure for an empty reply.
function outcomeOf(line: E1Line): SectionOutcome {
  // The code of a 400 of the act route, which the product records for the section.
  if (line.refusal !== undefined) return { failure: { kind: "call-failed", error: "bad_request" } };
  if (line.error !== undefined) return { failure: { kind: "call-failed", error: line.error } };
  const parsed = parseSectionReply(line.value);
  return parsed.ok ? { reply: parsed.reply } : { failure: { kind: "unreadable" } };
}

// The build so far. The lines apply in the order of the file, because each section saw the set of the lines before it.
export function buildOf(plan: SpecPlan, lines: readonly E1Line[], input: E4Input): SpecBuild {
  const calls = new Map(e4Calls(plan).map(({ id, sectionId }) => [id, sectionId]));
  return lines.reduce((build, line) => {
    const sectionId = calls.get(line.caseId);
    return sectionId === undefined ? build : recordSection(build, sectionId, outcomeOf(line));
  }, startBuild(input.base, plan.pages));
}

// The body of the call of one section, on the set so far.
export function sectionBody(plan: SpecPlan, caseId: string, lines: readonly E1Line[], input: E4Input): BuildPageInput {
  const call = e4Calls(plan).find(({ id }) => id === caseId);
  if (call === undefined) throw new Error("The section is not in the plan.");
  const section = input.sections.find(({ id }) => id === call.sectionId);
  if (section === undefined) throw new Error("The plan names a section that is not in the specification.");
  return { ...sectionPlace(buildOf(plan, lines, input), call.sectionId), section: { title: section.title, text: section.text } };
}

// - built: at least one change came from the section.
// - not-built: the section call gave a reason for no change.
// - failed: the section call failed, or its changes did not apply.
// - not-used: the plan call gave a reason for no page.
// - not-run: no section call has a line for the section, or there is no usable plan.
const SECTION_STATES = ["built", "not-built", "failed", "not-used", "not-run"] as const;
export type E4SectionState = (typeof SECTION_STATES)[number];

// reason is the text of the model for not-built and not-used, and the kind of the failure for failed. For built, it is
// the text of the model for the part of the section that the call did not build, and it is absent when there is none.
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
  // True when the run did not stop, the plan is usable, and each section call has a result. A section that failed can
  // have a result.
  complete: boolean;
  // Why the run stopped before its end, or null.
  stopped: string | null;
  models: string[];
  promptHashes: string[];
  // The build against the answer key of the specification. It decides the quality.
  keyScore: E4KeyScore;
  // The build against one finished scheme. It is information only.
  score: E4Score;
  plan: { state: "ok" | "failed"; error?: string; problems: PlanProblem[]; sections: number; schemaBytes: number; pages: PlanPage[] };
  sections: { count: number; byState: Record<E4SectionState, number>; items: E4SectionRecord[] };
  // page is the title of the page in the plan.
  failedSections: (E4SectionCall & { failure: SectionFailure })[];
  // One item for each line of the results file, in the order of the file, also for a call that a later call replaced.
  calls: E4Call[];
};

function statesOf(build: SpecBuild): Map<string, SectionState> {
  return new Map(build.pages.flatMap((page) => page.sections).map((section) => [section.sectionId, section]));
}

function reasonOf(section: SectionState): string | null {
  if (section.state === "built") return section.notBuilt;
  if (section.state === "failed") return section.failure.kind;
  return section.state === "not-built" ? section.reason : null;
}

function sectionRecords(input: E4Input, plan: SpecPlan | null, states: ReadonlyMap<string, SectionState>): E4SectionRecord[] {
  const placed = new Map<string, Omit<E4SectionRecord, "sectionId" | "title">>();
  for (const { sectionId, reason } of plan?.notUsed ?? []) placed.set(sectionId, { state: "not-used", reason });
  for (const { page, sectionId } of plan === null ? [] : e4Calls(plan)) {
    const section = states.get(sectionId) ?? { sectionId, state: "not-run" };
    const reason = reasonOf(section);
    placed.set(sectionId, { state: section.state, page, ...(reason === null ? {} : { reason }) });
  }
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
  const calls = plan === null ? [] : e4Calls(plan);
  const states = build === null ? new Map<string, SectionState>() : statesOf(build);
  const items = sectionRecords(input, plan, states);
  const byState = Object.fromEntries(SECTION_STATES.map((state) => [state, items.filter((item) => item.state === state).length])) as Record<E4SectionState, number>;
  return {
    complete: stopped === null && plan !== null && calls.every(({ id }) => done.has(id)),
    stopped,
    models: distinct(lines.map(({ model }) => model)),
    promptHashes: distinct(lines.map(({ promptHash }) => promptHash)),
    keyScore: scoreKey(build?.set ?? input.base, items),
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
    failedSections: calls.flatMap((call) => {
      const section = states.get(call.sectionId);
      return section?.state === "failed" ? [{ ...call, failure: section.failure }] : [];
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
