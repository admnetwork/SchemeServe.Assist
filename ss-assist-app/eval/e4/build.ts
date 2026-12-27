// The specification build of E4: the plan, the sections, the correction of the faults, and the report. It uses the domain code of the product
// (src/domain/build/spec-*.ts). The state of the build comes only from the lines of the results file. So a run that stopped
// continues from the same state. When the plan has usable needs, the sections run at the same time (Task 39), and the order
// of the lines has no effect. The calls that list the questions in a text run beside them (Task 35). With no needs, as in each run before that task, the lines apply in the order of the file.

import { againRecords, canCall, draftBuild, pendingAgain, placeOf, sectionsToRun, startDraft, startRun, waitsFor, withOutcome, type AgainRecord, type SpecDraft } from "../../src/domain/build/spec-assemble";
import { leftOutConditions } from "../../src/domain/build/spec-compare";
import { parseSectionReply, startBuild, type JoinRecord, type SectionFailure, type SectionOutcome, type SectionState, type SkippedPart, type SpecBuild } from "../../src/domain/build/spec-build";
import { specChecklist, type Checklist } from "../../src/domain/build/spec-checklist";
import { listInput, parseListed, sectionsToRead, withTextReads, type ListInput, type TextRead, type TextReads } from "../../src/domain/build/spec-checklist-text";
import { parseCorrectionReply } from "../../src/domain/build/spec-correct";
import type { CorrectionInput } from "../../src/domain/build/spec-correct-input";
import { correctionInputOf, openFaults, recordCorrection, startCorrections, type CorrectionOutcome, type CorrectionState, type OpenFault } from "../../src/domain/build/spec-correct-loop";
import { checkPlanCoverage, parsePlan, planPageTitles, planSchema, type PlanPage, type PlanProblem, type SpecPlan } from "../../src/domain/build/spec-plan";
import { CALLS_IN_FLIGHT, planNeeds, runPool, type CallEnd } from "../../src/domain/build/spec-schedule";
import { divideParts, partsToDivide, parseSubjects, type Division, type SubjectsReply } from "../../src/domain/build/spec-divide";
import { withConditionNeeds } from "../../src/domain/build/spec-condition-needs";
import { leftOutAsks, placeAsked, planQuestions, type PlacedSection } from "../../src/domain/build/spec-early-reads";
import type { Change } from "../../src/domain/build/spec-changes";
import { withNeeded } from "../../src/domain/build/spec-needed";
import { dividedOf, generalOf, type GeneralSentence } from "../../src/domain/build/spec-general";
import { specSections, startOnly, type SpecSection } from "../../src/domain/build/spec-sections";
import { newSchemeSet } from "../../src/domain/build/new-scheme-set";
import type { QuestionSet } from "../../src/domain/question-set/types";
import type { ModelErrorKind } from "../../src/worker/model";
import type { BuildPageInput } from "../../src/worker/prompts/build-page";
import type { BuildPlanInput } from "../../src/worker/prompts/build-plan";
import type { BuildSectionsInput } from "../../src/worker/prompts/build-sections";
import type { E1Line } from "../runner";
import expectedJson from "./expected-set.json";
import { listId, listedSection } from "./list-id";
import { E4_SECTIONS_ID, isSectionsId, sectionsId } from "./sections-id";
import { scoreSet, type E4Score } from "./score";
import { plainForm } from "./plain-form";
import { scoreKey, type E4KeyScore, type SectionReason } from "./score-key";
import { isSecond } from "./second/name";
import { scoreSecond } from "./second/score";
import { SECOND_TRACE } from "./second/subject";
import motorTradePdf from "./second/specification-pdf.txt?raw";
import type { E4Suggestions } from "./suggest";
import plainPdf from "./specification-plain-pdf.txt?raw";
import plain from "./specification-plain.txt?raw";
import specification from "./specification.txt?raw";

// A cover without an amount for each item is no question to the person (PlaceDoubt).
const POLICY_COVER = "a cover without an amount stays with the policy";

// The specifications. The first three are forms of one specification with the same requirements, so one answer key scores them.
// - tables: numbered sections and tables. It is the default.
// - plain: running text with no table and no heading (slice 11 Task 35).
// - plain-pdf: the transcript of the PDF of plain, as the PDF reader of the product gives it.
// - motor-trade-pdf: the transcript of the PDF of the second specification. It has an answer key and a scorer of its own (README.md, "The second specification").
export const E4_SPECS = { tables: specification, plain, "plain-pdf": plainPdf, "motor-trade-pdf": motorTradePdf } as const;
export type E4SpecName = keyof typeof E4_SPECS;

// spec is absent for the default specification. general has the sentences about more than one subject, which the calls for the sections find.
export type E4Input = { sections: SpecSection[]; base: QuestionSet; expected: Record<string, unknown>; spec?: E4SpecName; general?: readonly GeneralSentence[]; changes?: readonly Change[] };

// The sections of the specification, the set that the build starts from, and the expected set.
export function loadE4(spec: E4SpecName = "tables"): E4Input {
  return { sections: specSections(E4_SPECS[spec]), base: newSchemeSet(), expected: expectedJson, ...(spec === "tables" ? {} : { spec }) };
}

export const E4_PLAN_ID = "plan";
export { E4_SECTIONS_ID };

// The whole text of a specification with no heading, or null.
function wholeText({ sections }: E4Input): string | null {
  const text = sections.map((section) => section.text).join("");
  return startOnly(text, sections) ? text : null;
}

// The calls that find the sections: one for each part of the text. A specification with headings has none.
export function sectionsCalls(input: E4Input): { id: string; body: BuildSectionsInput }[] {
  const text = wholeText(input);
  if (text === null) return [];
  const parts = partsToDivide(text);
  return parts.map(({ from, to }, index) => ({ id: sectionsId(index, parts.length), body: { text: text.slice(from, to), ...(parts.length === 1 ? {} : { part: { n: index + 1, of: parts.length } }) } }));
}

// The sections from the lines of these calls, as the browser makes them. Code cuts the part of a failed call. A run from before the parts
// has one line for the whole text.
function divisionOf(input: E4Input, lines: readonly E1Line[]): Division | null {
  const text = wholeText(input);
  const own = lines.filter(({ caseId }) => isSectionsId(caseId));
  if (text === null || own.length === 0) return null;
  const parts = own.some(({ caseId }) => caseId === E4_SECTIONS_ID) ? [{ from: 0, to: text.length, start: 0, end: text.length }] : partsToDivide(text);
  const replyOf = (id: string): SubjectsReply | null => {
    const line = own.filter(({ caseId }) => caseId === id).at(-1);
    if (line === undefined || line.error !== undefined) return null;
    const parsed = parseSubjects(line.value);
    return parsed.ok ? { starts: parsed.starts, general: parsed.general, changes: parsed.changes } : null;
  };
  return divideParts(text, parts, parts.map((_, index) => replyOf(sectionsId(index, parts.length))));
}

type E4Division = Pick<Division, "by" | "notPlaced" | "failedParts" | "generalNotUsed" | "changesNotUsed">;

// The input of each call after these. With headings, it is the same input.
export function dividedInput(input: E4Input, lines: readonly E1Line[]): E4Input & { division?: E4Division } {
  const division = divisionOf(input, lines);
  if (division === null) return input;
  const { sections, by, notPlaced, failedParts, general, generalNotUsed, changes, changesNotUsed } = division;
  return { ...input, sections, division: { by, notPlaced, failedParts, generalNotUsed, changesNotUsed }, ...(general.length === 0 ? {} : { general }), ...(changes.length === 0 ? {} : { changes }) };
}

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

// lines has the calls that listed the questions before the plan call. A specification with headings has no such call, so its body has the titles only.
export function planBody(input: ReturnType<typeof dividedInput>, lines: readonly E1Line[]): BuildPlanInput {
  return { sections: input.division === undefined ? planSections(input) : planQuestions(specChecklist(input.sections), input.sections, readsOf(lines), input.changes), pageTitles: planPageTitles(input.base), ...generalOf(input.general ?? []) };
}

// The plan of the last plan line, or why there is no plan that a section call can use: the error kind of the call,
// "unreadable" for a reply that does not parse, or "coverage" with the problems.
// placed has the sections with questions that the plan left out, and that code put on a page.
export type E4Plan = { ok: true; plan: SpecPlan; placed: PlacedSection[] } | { ok: false; error: ModelErrorKind | "unreadable" | "coverage" | "no-call"; problems: PlanProblem[] };

// The lines of the calls that ended before the start of the plan call, so that the plan call had their questions. In a run from before that
// order, the plan call ran beside them and saw the titles only. Its plan then stays as the model gave it.
function readBefore(plan: TimedLine, lines: readonly TimedLine[]): TimedLine[] {
  const { runAt, startMs } = plan;
  if (runAt === undefined || startMs === undefined) return [];
  return lines.filter((line) => listedSection(line.caseId) !== null && line.runAt !== undefined && line.endMs !== undefined && line.runAt + line.endMs <= runAt + startMs);
}

// The plan without each need that code added, but that the call of its section did not see: the call started before the needed one ended, in a run
// from before code added such needs. The build of that run then has the same names and conditions as at that time.
function withoutUnseen(plan: SpecPlan, { needs: given }: SpecPlan, lines: readonly TimedLine[]): SpecPlan {
  if (given === undefined || plan.needs === undefined) return plan;
  const timesOf = (sectionId: string) => lines.filter(({ caseId }) => caseId.startsWith("page-") && caseId.endsWith(`~${sectionId}`)).map(({ runAt = Number.NaN, startMs = Number.NaN, endMs = Number.NaN }) => ({ start: runAt + startMs, end: runAt + endMs }));
  const isSeen = (id: string, need: string) => {
    const own = timesOf(id).at(-1);
    return own === undefined || given[id]?.includes(need) === true || timesOf(need).some(({ end }) => end <= own.start);
  };
  return { ...plan, needs: Object.fromEntries(Object.entries(plan.needs).map(([id, own]) => [id, own.filter((need) => isSeen(id, need))])) };
}

export function planOf(lines: readonly E1Line[], input: ReturnType<typeof dividedInput>): E4Plan {
  const line = lines.filter((item) => item.caseId === E4_PLAN_ID).at(-1);
  if (line === undefined) return { ok: false, error: "no-call", problems: [] };
  if (line.error !== undefined) return { ok: false, error: line.error, problems: [] };
  const parsed = parsePlan(line.value);
  if (!parsed.ok) return { ok: false, error: "unreadable", problems: [] };
  const problems = checkPlanCoverage(parsed.plan, input.sections.map(({ id }) => id));
  if (problems.length > 0) return { ok: false, error: "coverage", problems };
  const checklist = specChecklist(input.sections);
  if (input.division === undefined) return { ok: true, plan: withoutUnseen(withConditionNeeds(parsed.plan, checklist), parsed.plan, lines), placed: [] };
  const { plan, placed } = placeAsked(parsed.plan, checklist, input.sections, readsOf(readBefore(line, lines)), input.changes);
  return { ok: true, plan: withoutUnseen(plan, parsed.plan, lines), placed };
}

// What the call of a section gave. The act route refuses a reply that does not parse or that is empty, and recordSection
// gives the same failure for an empty reply.
function outcomeOf(line: E1Line): SectionOutcome {
  // The code of a 400 of the act route, which the product records for the section.
  if (line.refusal !== undefined) return { failure: { kind: "call-failed", error: "bad_request" } };
  if (line.error !== undefined) return { failure: { kind: "call-failed", error: line.error } };
  // The second call of a section can name no section.
  const parsed = parseSectionReply(line.value, isAgainLine(line) ? { unseen: [] } : {});
  return parsed.ok ? { reply: parsed.reply } : { failure: { kind: "unreadable" } };
}

// The id of the second call of a section that named a need (spec-assemble.ts).
const AGAIN = "~again";
const isAgainLine = ({ caseId }: Pick<E1Line, "caseId">) => caseId.endsWith(AGAIN);
const firstId = (caseId: string) => (caseId.endsWith(AGAIN) ? caseId.slice(0, -AGAIN.length) : caseId);

// The draft of the build so far, as the browser has it (useSpecBuild.ts).
export function draftOf(plan: SpecPlan, lines: readonly E1Line[], input: E4Input): SpecDraft {
  const calls = new Map(e4Calls(plan).map(({ id, sectionId }) => [id, sectionId]));
  // The first replies come before the second ones, so the order of the lines has no effect.
  return [...lines.filter((line) => !isAgainLine(line)), ...lines.filter(isAgainLine)].reduce((draft, line) => {
    const sectionId = calls.get(firstId(line.caseId));
    return sectionId === undefined ? draft : withOutcome(draft, sectionId, outcomeOf(line), isAgainLine(line));
  }, startDraft(startBuild(input.base, plan.pages), planNeeds(plan)));
}

export const buildOf = (plan: SpecPlan, lines: readonly E1Line[], input: E4Input): SpecBuild => draftBuild(draftOf(plan, lines, input));

// The body of the call of one section, on the lines so far.
export function sectionBody(plan: SpecPlan, caseId: string, lines: readonly E1Line[], input: ReturnType<typeof dividedInput>): BuildPageInput {
  const call = e4Calls(plan).find(({ id }) => id === firstId(caseId));
  if (call === undefined) throw new Error("The section is not in the plan.");
  const section = input.sections.find(({ id }) => id === call.sectionId);
  if (section === undefined) throw new Error("The plan names a section that is not in the specification.");
  const { others, ...place } = placeOf(draftOf(plan, lines, input), call.sectionId, caseId.endsWith(AGAIN));
  return { ...place, others: planSections(input).filter(({ id }) => others.includes(id)), section: { title: section.title, text: section.text }, ...dividedOf(input.division !== undefined, input.general, section, input.changes) };
}

// The line of a call that can run at the same time as others. runAt is the start of the run of these calls, on the clock of the
// runner. startMs and endMs are the times of the call after it, with each wait for a limit of the rate.
export type TimedLine = E1Line & { runAt?: number; startMs?: number; endMs?: number };

// What the call for the questions in a text gave, as the browser reads it.
function readOf(line: E1Line): TextRead {
  if (line.refusal !== undefined || line.error !== undefined) return { failure: line.refusal ?? line.error ?? "failed" };
  const parsed = parseListed(line.value);
  return parsed.ok ? { questions: parsed.questions } : { failure: "unreadable" };
}

const readsOf = (lines: readonly E1Line[]): TextReads => Object.fromEntries(lines.flatMap((line) => (listedSection(line.caseId) === null ? [] : [[listedSection(line.caseId)!, readOf(line)] as const])));

// The checklist of the specification with the questions of the lines, for the sections on a page. A run from before these calls has none, so
// its checklist is the one of code. The list of a section on no page is in leftOutAsks only, as in the browser.
export function checklistOf(plan: SpecPlan, lines: readonly E1Line[], { sections, general, changes }: E4Input): Checklist {
  const [code, reads] = [specChecklist(sections), readsOf(lines)];
  return withNeeded(withTextReads(code, sections, sectionsToRead(code, plan, sections, changes).filter((id) => reads[id] !== undefined), reads, changes), sections, general);
}

// The body of the call that lists the questions of a section.
export function listBody(checklist: Checklist, input: E4Input, sectionId: string): ListInput {
  return { ...listInput(checklist, input.sections, sectionId, input.changes), ...generalOf(input.general ?? [], input.sections.find(({ id }) => id === sectionId)) };
}

// Makes one section call, or one call that lists the questions in a text, writes its line, and gives it.
export type SectionRun = (caseId: string, body: BuildPageInput | ListInput, runAt: number) => Promise<TimedLine>;

const NO_REASONS = {};

// A second call that failed with a platform error runs again on a resume, but not after a call that used the first reply.
function withoutFailedAgain(plan: SpecPlan, lines: readonly E1Line[], input: E4Input, hasResult: (line: E1Line) => boolean): E1Line[] {
  if (lines.some(isFixLine)) return [...lines];
  const calls = new Map(e4Calls(plan).map(({ id, sectionId }) => [id, sectionId]));
  return lines.reduceRight<E1Line[]>((kept, line) => {
    if (!isAgainLine(line) || hasResult(line)) return kept;
    const without = kept.filter((one) => one !== line);
    return canCall(draftOf(plan, without, input), NO_REASONS, calls.get(firstId(line.caseId)) ?? "", true) ? without : kept;
  }, [...lines]);
}

// Makes the section calls that have no result, with the scheduler of the product. A section that failed with a platform error runs
// again, and then the ones that waited for it. After maxFailed platform errors in a row, no other call starts, and the
// function throws. The lines are in the file, so another run resumes.
export async function runSections(plan: SpecPlan, saved: readonly E1Line[], input: ReturnType<typeof dividedInput>, hasResult: (line: E1Line) => boolean, now: () => number, maxFailed: number, call: SectionRun): Promise<E1Line[]> {
  const lines: E1Line[] = withoutFailedAgain(plan, saved, input, hasResult);
  const made: E1Line[] = [];
  const needs = planNeeds(plan);
  const done = new Set(saved.filter(hasResult).map(({ caseId }) => caseId));
  const runAt = now();
  let last: string | undefined;
  // The first calls that this run did not make yet. A line of the last run can hold a failure for one of them.
  const toMake = new Map(e4Calls(plan).filter(({ id }) => !done.has(id)).map(({ id, sectionId }) => [id, sectionId]));
  const draftNow = () => startRun(draftOf(plan, lines, input), [...toMake.values()]);
  let draft = draftNow();
  // The calls that list the questions in a text, as in the product. After the first correction call it is too late for them, because
  // that call used the checklist.
  const code = specChecklist(input.sections);
  const textOf = (sectionId: string) => ({ id: listId(sectionId), sectionId, page: "" });
  const texts = saved.some(isFixLine) ? [] : sectionsToRead(code, plan, input.sections, input.changes).map(textOf);
  const isText = ({ id }: { id: string }) => listedSection(id) !== null;
  let failedTexts = 0;
  let building = 0;
  const { stopped } = await runPool(
    [...e4Calls(plan), ...e4Calls(plan).map((one) => ({ ...one, id: `${one.id}${AGAIN}` })), ...texts].filter(({ id }) => !done.has(id)),
    async ({ id, sectionId }): Promise<CallEnd> => {
      if (isText({ id })) {
        const line = await call(id, listBody(code, input, sectionId), runAt);
        lines.push(line);
        made.push(line);
        failedTexts = hasResult(line) ? 0 : failedTexts + 1;
        return "apart";
      }
      building += 1;
      const line = await call(id, sectionBody(plan, id, lines, input), runAt).finally(() => (building -= 1));
      lines.push(line);
      made.push(line);
      toMake.delete(id);
      draft = draftNow();
      if (hasResult(line)) return "next";
      last = line.error;
      return "failed";
    },
    {
      limit: needs === null && texts.length === 0 ? 1 : CALLS_IN_FLIGHT,
      maxFailed,
      isAside: isText,
      waits: ({ id, sectionId }) => !id.endsWith(AGAIN) || pendingAgain(draft, NO_REASONS).some((one) => one.sectionId === sectionId),
      isReady: ({ id, sectionId }) => (isText({ id }) ? failedTexts < maxFailed : (needs !== null || building === 0) && canCall(draft, NO_REASONS, sectionId, id.endsWith(AGAIN))),
    },
  );
  if (stopped === "failures") throw new Error(`The run stops after ${maxFailed === 1 ? "1 error" : `${maxFailed} errors`} in a row of kind ${last ?? "failed"}. Check the eval Worker and the Cloudflare login, then run again to resume.`);
  return [...saved, ...made];
}

// The case id of a correction call: its number in the run, the round, and the section. The number makes each id different,
// because the rounds start again when a section runs again.
const FIX_ID = /^fix-\d+~round-\d+~section-\d+$/;
export const isFixLine = ({ caseId }: Pick<E1Line, "caseId">): boolean => FIX_ID.test(caseId);

function correctionOf(line: E1Line): CorrectionOutcome {
  if (line.refusal !== undefined || line.error !== undefined) return { failure: "call-failed" };
  const parsed = parseCorrectionReply(line.value);
  return parsed.ok ? { reply: parsed.reply } : { failure: "unreadable" };
}

// True for a correction call that failed. The run stops after MAX_FAILED_CALLS of them in a row, as the build of the product.
export const isFailedFix = (line: E1Line): boolean => "failure" in correctionOf(line) && (line.refusal !== undefined || line.error !== undefined);

export const timeOf = ({ attemptDurationsMs, durationMs }: E1Line) => (attemptDurationsMs.length > 0 ? attemptDurationsMs.reduce((sum, value) => sum + value, 0) : (durationMs ?? 0));

// The time that the person waits for calls at the same time: from the first start to the last end, for each run. A second run
// adds its own time. A line with no such times has only the time of its call.
export function waitOf(lines: readonly TimedLine[]): number {
  const runs = new Map<number, number[]>();
  let old = 0;
  for (const line of lines) {
    const { runAt, startMs, endMs } = line;
    if (runAt === undefined || startMs === undefined || endMs === undefined) old += timeOf(line);
    else runs.set(runAt, [...(runs.get(runAt) ?? []), startMs, endMs]);
  }
  return [...runs.values()].reduce((sum, times) => sum + Math.max(...times) - Math.min(...times), old);
}

// The correction so far, with the functions of the product. It starts after the lines of the sections, and code sets
// required there, so a run with no correction call also gets the changes of code. The model gets the checklist of the
// specification only. The answer key is not an input.
export function correctionsOf(plan: SpecPlan, lines: readonly E1Line[], input: E4Input): CorrectionState {
  const checklist = checklistOf(plan, lines, input);
  // The reply of a line is for its round and its section. With other code, a section before it can have a new fault. That call
  // is then the next one, and the saved replies apply again after it. The replay stops when the next call has no line.
  let state = startCorrections(buildOf(plan, lines, input), checklist);
  const left = lines.filter(isFixLine);
  while (state.next !== null) {
    const { round, sectionId } = state.next;
    const at = left.findIndex(({ caseId }) => caseId.endsWith(`~round-${round}~${sectionId}`));
    if (at === -1) break;
    const [line] = left.splice(at, 1);
    state = recordCorrection(state, correctionOf(line!), timeOf(line!));
  }
  return state;
}

// The number is one more than the highest number in the file, so a new call never has the id of a saved line.
function nextId({ next }: CorrectionState, lines: readonly E1Line[]): string {
  const numbers = lines.filter(isFixLine).map(({ caseId }) => Number(/^fix-(\d+)/.exec(caseId)![1]));
  return `fix-${Math.max(0, ...numbers) + 1}~round-${next!.round}~${next!.sectionId}`;
}

// True when no section call is left. A section that waits for a failed one stays with no call, as in the product, when the
// failed one has a result: the same call would give the same failure.
function sectionsEnded(plan: SpecPlan, lines: readonly E1Line[], input: E4Input, done: ReadonlySet<string>): boolean {
  const needs = planNeeds(plan);
  if (pendingAgain(draftOf(plan, lines, input), NO_REASONS).length > 0) return false;
  const build = buildOf(plan, lines, input);
  const left = new Set(sectionsToRun(build, needs, {}));
  const ended = new Set(e4Calls(plan).filter(({ id }) => done.has(id)).map(({ sectionId }) => sectionId));
  const waits = (sectionId: string): boolean => left.has(sectionId) && waitsFor(build, needs, {}, sectionId).some((need) => ended.has(need.sectionId) || waits(need.sectionId));
  return e4Calls(plan).every(({ sectionId }) => ended.has(sectionId) || waits(sectionId));
}

// The next correction call, or null at the end of the correction. A run makes no correction call while a section call is
// left, because a second run makes that call first.
export function nextCorrection(plan: SpecPlan, lines: readonly E1Line[], input: ReturnType<typeof dividedInput>, hasResult: (line: E1Line) => boolean): { id: string; body: CorrectionInput } | null {
  const done = new Set(lines.filter(hasResult).map(({ caseId }) => caseId));
  if (!sectionsEnded(plan, lines, input, done)) return null;
  const state = correctionsOf(plan, lines, input);
  const body = correctionInputOf(state, input.sections);
  const section = input.sections.find(({ id }) => id === state.next?.sectionId);
  return body === null ? null : { id: nextId(state, lines), body: { ...body, ...dividedOf(input.division !== undefined, input.general, section, input.changes) } };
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
// asked has the questions of a failed section, which the view gives to the person. It is absent when no call and no table gave them.
// leftOut has the text of each condition of the specification that the build does not have, as the view gives it.
export type E4SectionRecord = { sectionId: string; title: string; state: E4SectionState; page?: string; reason?: string; asked?: string[]; leftOut?: string[] };

export type E4Call = {
  id: string;
  error: ModelErrorKind | null;
  durationMs: number | null;
  attemptDurationsMs: number[];
  attempts: number;
  // The times of the chunks, and of the try before it that gave no sign. A run from before the silence limit has none.
  firstChunkMs?: number | null;
  longestGapMs?: number | null;
  silentTries?: E1Line["silentTries"];
  repeatedTries?: E1Line["repeatedTries"];
  noAnswerTries?: number[];
  promptTokens: number | null;
  completionTokens: number | null;
  // The text of the eval Worker when it refused the input of the call.
  refusal?: string;
};

// state is "not-run" for a run with no correction call that needed one, "stopped" when a call is left, and "ended" in each
// other case. durationMs and the tokens are the sums of the correction calls. replayed is lower than calls when the code
// changed after the run, and the last replies then do not apply.
export type E4Correction = {
  state: "ended" | "stopped" | "not-run";
  rounds: number;
  calls: number;
  replayed: number;
  durationMs: number;
  promptTokens: number;
  completionTokens: number;
  // The covers that code moved to a MultiPage, and the questions that can belong in a table but that it did not move.
  // The texts of the specification that code put back.
  texts: string[];
  moves: string[];
  notMoved: string[];
  requiredChanges: string[];
  corrected: string[];
  open: OpenFault[];
  notKept: { sectionId: string; round: number; why: string }[];
};

export type E4Summary = {
  // The specification of the run. Absent for the default one.
  spec?: E4SpecName;
  // True when the run did not stop, the plan is usable, and each section call has a result. A section that failed can
  // have a result. It is false when a correction call is left, but not for a run from before the correction.
  complete: boolean;
  // Why the run stopped before its end, or null.
  stopped: string | null;
  models: string[];
  promptHashes: string[];
  // How the sections of a specification with no heading were made. Absent for one with headings.
  division?: E4Division;
  // The sentences about more than one subject that the calls got. Absent when there is none.
  general?: string[];
  // The later sentences that change an earlier statement (spec-changes.ts).
  changes?: string[];
  // The sections that the plan leaves out, but that ask for something. questions is null when no call gave them. Absent when there is none.
  leftOutAsks?: { sectionId: string; title: string; questions: string[] | null }[];
  // The sections with questions that the plan left out, and that code put on a page. reason is the one of the plan. Absent when there is none.
  placed?: (PlacedSection & { title: string })[];
  // The calls that list the questions in a text. Absent when there is none. refused and dropped count what code did not take.
  textReads?: { calls: number; questions: number; refused: number; dropped: number; failed: string[] };
  // The last build against the answer key of the specification. It decides the quality.
  keyScore: E4KeyScore;
  // The build of the first replies, before the changes of code and the correction.
  firstKeyScore: E4KeyScore;
  correction: E4Correction;
  // The build against one finished scheme. It is information only.
  score: E4Score;
  // The calls that suggest questions after the build. The runner adds it. No suggestion is in the build of the scores.
  suggestions?: E4Suggestions;
  plan: { state: "ok" | "failed"; error?: string; problems: PlanProblem[]; sections: number; schemaBytes: number; pages: PlanPage[]; needs?: Record<string, readonly string[]> | "one after the other" };
  sections: { count: number; byState: Record<E4SectionState, number>; items: E4SectionRecord[] };
  // What code changed because two sections picked the same system name. Absent when there is none.
  joined?: { sectionId: string; records: JoinRecord[] }[];
  // The parts of the replies that code did not use. Absent when there is none.
  skipped?: { sectionId: string; parts: SkippedPart[] }[];
  // The sections that named a need that the plan missed, and what became of the second call. Absent when there is none.
  again?: AgainRecord[];
  // page is the title of the page in the plan.
  failedSections: (E4SectionCall & { failure: SectionFailure })[];
  // One item for each line of the results file, in the order of the file, also for a call that a later call replaced.
  calls: E4Call[];
};

function needsReport(plan: SpecPlan): NonNullable<E4Summary["plan"]["needs"]> {
  const needs = planNeeds(plan);
  return needs === null ? "one after the other" : Object.fromEntries([...needs].filter(([, own]) => own.length > 0));
}

function statesOf(build: SpecBuild): Map<string, SectionState> {
  return new Map(build.pages.flatMap((page) => page.sections).map((section) => [section.sectionId, section]));
}

function reasonOf(section: SectionState): string | null {
  if (section.state === "built") return section.notBuilt;
  if (section.state === "failed") return section.failure.kind;
  return section.state === "not-built" ? section.reason : null;
}

function sectionRecords(input: E4Input, plan: SpecPlan | null, states: ReadonlyMap<string, SectionState>, checklist: Checklist): E4SectionRecord[] {
  const placed = new Map<string, Omit<E4SectionRecord, "sectionId" | "title">>();
  for (const { sectionId, reason } of plan?.notUsed ?? []) placed.set(sectionId, { state: "not-used", reason });
  for (const { page, sectionId } of plan === null ? [] : e4Calls(plan)) {
    const section = states.get(sectionId) ?? { sectionId, state: "not-run" };
    const reason = reasonOf(section);
    const asked = section.state === "failed" ? (checklist.sections.find((one) => one.sectionId === sectionId)?.items ?? []).map(({ text }) => text) : [];
    placed.set(sectionId, { state: section.state, page, ...(reason === null ? {} : { reason }), ...(asked.length === 0 ? {} : { asked }) });
  }
  return input.sections.map(({ id, title }) => ({ sectionId: id, title, ...(placed.get(id) ?? { state: "not-run" }) }));
}

function distinct(values: readonly (string | null)[]): string[] {
  return [...new Set(values.filter((value): value is string => value !== null))];
}

// The report of a run. hasResult tells whether a line has a result (isDone of the runner). stopped is the reason of a
// run that stopped before its end, or null.
function correctionReport(state: CorrectionState | null, lines: readonly E1Line[]): E4Correction {
  const fixes = lines.filter(isFixLine);
  const sum = (read: (line: E1Line) => number | undefined) => fixes.reduce((total, line) => total + (read(line) ?? 0), 0);
  return {
    state: state === null || state.next === null ? "ended" : fixes.length === 0 ? "not-run" : "stopped",
    rounds: Math.max(0, ...(state?.calls ?? []).map(({ round }) => round)),
    calls: fixes.length,
    replayed: state?.calls.length ?? 0,
    durationMs: sum(timeOf),
    promptTokens: sum(({ promptTokens }) => promptTokens),
    completionTokens: sum(({ completionTokens }) => completionTokens),
    texts: (state?.texts ?? []).map(({ from, text }) => `"${from}" is now "${text}"`),
    moves: (state?.moves ?? []).map(({ from, name, isClear, withCover }) => `${from} is now ${name}${withCover !== undefined ? `, with "${withCover}"` : isClear ? "" : ", and the specification does not say its place clearly"}`),
    notMoved: [...(state?.stayed ?? []).map(({ name, tableText, isPolicyCover, isToCompare }) => `${name}: ${isPolicyCover ? POLICY_COVER : `stays, and others of its section are in "${tableText}"${isToCompare ? ", to compare" : ""}`}`), ...(state?.notMoved ?? []).map(({ name, why, isPolicyCover, dependents = [] }) => `${name}: ${isPolicyCover ? POLICY_COVER : why}${dependents.length === 0 ? "" : `, with ${dependents.map((text) => `"${text}"`).join(", ")}`}`)],
    requiredChanges: (state?.required ?? []).map(({ name, required }) => `${name}: ${required ? "required" : "optional"}`),
    corrected: (state?.corrected ?? []).map(({ text }) => text),
    open: state === null ? [] : openFaults(state),
    notKept: (state?.problems ?? []).map(({ sectionId, round, notKept, refused }) => ({ sectionId, round, why: JSON.stringify(notKept ?? refused) })),
  };
}

// The records with the reasons of the model for the missing questions. The scorer finds a reason by the text of its question.
function withAnswers(items: readonly E4SectionRecord[], correction: E4Correction): E4SectionRecord[] {
  return items.map((item) => {
    const added = correction.open.flatMap(({ sectionId, id, text, reason }) => (sectionId === item.sectionId && id.startsWith("missing:") && reason !== null ? [`${/^The specification asks ("[^"]*")/.exec(text)?.[1] ?? ""}: ${reason}`] : []));
    return added.length === 0 ? item : { ...item, reason: [...(item.reason === undefined ? [] : [item.reason]), ...added].join("\n") };
  });
}

function leftOutOf(plan: SpecPlan | null, lines: readonly E1Line[], input: ReturnType<typeof dividedInput>): Pick<E4Summary, "leftOutAsks"> {
  if (plan === null || input.division === undefined) return {};
  const found = leftOutAsks(specChecklist(input.sections), input.sections, plan, readsOf(lines), input.changes);
  const titleOf = (sectionId: string) => input.sections.find(({ id }) => id === sectionId)?.title ?? sectionId;
  return found.length === 0 ? {} : { leftOutAsks: found.map(({ sectionId, questions }) => ({ sectionId, title: titleOf(sectionId), questions })) };
}

function placedOf(placed: readonly PlacedSection[], input: E4Input): Pick<E4Summary, "placed"> {
  return placed.length === 0 ? {} : { placed: placed.map((one) => ({ ...one, title: input.sections.find(({ id }) => id === one.sectionId)?.title ?? one.sectionId })) };
}

function textReadsOf(plan: SpecPlan | null, lines: readonly E1Line[], input: E4Input): Pick<E4Summary, "textReads"> {
  const calls = lines.filter(({ caseId }) => listedSection(caseId) !== null).length;
  if (calls === 0) return {};
  // With no usable plan, no list is in use.
  const { sections } = plan === null ? specChecklist(input.sections) : checklistOf(plan, lines, input);
  const read = sections.flatMap(({ model }) => (model?.state === "read" ? [model] : []));
  const sum = (counts: readonly number[]) => counts.reduce((total, count) => total + count, 0);
  return {
    textReads: {
      calls,
      questions: sections.flatMap(({ items }) => items).filter(({ from }) => from !== undefined).length,
      refused: sum(read.map(({ refused }) => refused.length)),
      dropped: sum(read.map(({ dropped }) => dropped.length)),
      failed: sections.flatMap(({ sectionId, model }) => (model?.state === "failed" ? [`${sectionId}: ${model.why}`] : [])),
    },
  };
}

// The scorer of the specification of the run.
function scorerOf({ spec, sections }: E4Input): (set: QuestionSet, reasons: readonly SectionReason[]) => E4KeyScore {
  if (isSecond(spec)) return (set, reasons) => scoreSecond(set, reasons, plainForm(sections, SECOND_TRACE));
  const form = spec === undefined ? undefined : plainForm(sections);
  return (set, reasons) => scoreKey(set, reasons, form);
}

export function summarizeE4(lines: readonly E1Line[], input: ReturnType<typeof dividedInput>, hasResult: (line: E1Line) => boolean, stopped: string | null): E4Summary {
  const read = planOf(lines, input);
  const plan = read.ok ? read.plan : null;
  const first = plan === null ? null : buildOf(plan, lines, input);
  const corrections = plan === null ? null : correctionsOf(plan, lines, input);
  const correction = correctionReport(corrections, lines);
  const build = corrections?.build ?? null;
  const done = new Set(lines.filter(hasResult).map(({ caseId }) => caseId));
  const calls = plan === null ? [] : e4Calls(plan);
  const states = build === null ? new Map<string, SectionState>() : statesOf(build);
  const checklist = plan === null ? { sections: [] } : checklistOf(plan, lines, input);
  const firstItems = sectionRecords(input, plan, first === null ? new Map() : statesOf(first), checklist);
  const leftOut = corrections === null ? [] : leftOutConditions(corrections.checklist, corrections.build);
  const items = withAnswers(sectionRecords(input, plan, states, checklist), correction).map((item) => {
    const own = leftOut.filter(({ sectionId }) => sectionId === item.sectionId);
    return own.length === 0 ? item : { ...item, leftOut: own.map(({ text, words }) => `"${text}" always shows. The specification can hide it: "${words}"`) };
  });
  const byState = Object.fromEntries(SECTION_STATES.map((state) => [state, items.filter((item) => item.state === state).length])) as Record<E4SectionState, number>;
  const joined = [...states.values()].flatMap((state) => ("joined" in state && state.joined !== undefined ? [{ sectionId: state.sectionId, records: state.joined }] : []));
  const skipped = [...states.values()].flatMap((state) => (state.state === "built" && state.skipped !== undefined ? [{ sectionId: state.sectionId, parts: state.skipped }] : []));
  const draft = plan === null ? null : draftOf(plan, lines, input);
  const again = draft === null ? [] : againRecords(draft);
  const scoreOf = scorerOf(input);
  return {
    ...(input.spec === undefined ? {} : { spec: input.spec }),
    complete: stopped === null && plan !== null && draft !== null && calls.every(({ id }) => done.has(id)) && pendingAgain(draft, NO_REASONS).length === 0 && correction.state !== "stopped",
    stopped,
    models: distinct(lines.map(({ model }) => model)),
    promptHashes: distinct(lines.map(({ promptHash }) => promptHash)),
    ...(input.division === undefined ? {} : { division: input.division }),
    ...(input.general === undefined ? {} : { general: input.general.map(({ text }) => text) }),
    ...(input.changes === undefined ? {} : { changes: input.changes.map(({ text }) => text) }),
    ...placedOf(read.ok ? read.placed : [], input),
    ...leftOutOf(plan, lines, input),
    ...textReadsOf(plan, lines, input),
    keyScore: scoreOf(build?.set ?? input.base, items),
    firstKeyScore: scoreOf(first?.set ?? input.base, firstItems),
    correction,
    score: scoreSet(input.expected, build?.set ?? input.base),
    plan: {
      state: read.ok ? "ok" : "failed",
      ...(read.ok ? {} : { error: read.error }),
      problems: read.ok ? [] : read.problems,
      sections: input.sections.length,
      schemaBytes: new TextEncoder().encode(JSON.stringify(planSchema(input.sections.map(({ id }) => id)))).byteLength,
      pages: plan?.pages ?? [],
      ...(plan === null ? {} : { needs: needsReport(plan) }),
    },
    sections: { count: items.length, byState, items },
    ...(joined.length === 0 ? {} : { joined }),
    ...(skipped.length === 0 ? {} : { skipped }),
    ...(again.length === 0 ? {} : { again }),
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
      ...(line.firstChunkMs === undefined ? {} : { firstChunkMs: line.firstChunkMs, longestGapMs: line.longestGapMs }),
      ...(line.silentTries === undefined ? {} : { silentTries: line.silentTries }),
      ...(line.repeatedTries === undefined ? {} : { repeatedTries: line.repeatedTries }),
      ...(line.noAnswerTries === undefined ? {} : { noAnswerTries: line.noAnswerTries }),
      ...(line.refusal === undefined ? {} : { refusal: line.refusal }),
    })),
  };
}
