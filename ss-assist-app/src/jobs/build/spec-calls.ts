import type { FetchLike } from "../../client/auth";
import { placeOf, type SpecDraft } from "../../domain/build/spec-assemble";
import { parseSectionReply, type SectionOutcome } from "../../domain/build/spec-build";
import { parseListed, type ListInput, type TextRead } from "../../domain/build/spec-checklist-text";
import { parseCorrectionReply } from "../../domain/build/spec-correct";
import type { CorrectionInput } from "../../domain/build/spec-correct-input";
import type { CorrectionOutcome } from "../../domain/build/spec-correct-loop";
import { MAX_PAGE_TITLE_CHARS, MAX_SECTION_TITLE_CHARS } from "../../domain/build/spec-index";
import { parseSubjects, type SubjectsReply } from "../../domain/build/spec-divide";
import { checkPlanCoverage, parsePlan, planPageTitles, refusedPageTitles, type PlanProblem, type PlanSection, type SpecPlan } from "../../domain/build/spec-plan";
import { coverRowOf } from "../../domain/build/spec-cover-places";
import { referencesOf } from "../../domain/build/spec-references";
import type { SpecSection } from "../../domain/build/spec-sections";
import { parseSuggestReply, type SuggestInput, type SuggestOutcome } from "../../domain/build/spec-suggest";
import type { QuestionSet } from "../../domain/question-set/types";
import { failureOf, sendAct, type ActReply } from "../submission/mapping-run";

// The six model calls of a specification build (slice 11 Tasks 22, 33, 34, and 35). One call finds the sections of a text with no
// heading, and one makes the plan. One builds a section, and one lists the questions in the text of a section. One corrects the faults of
// a section, and one suggests questions. Each goes
// to the act route of the Worker, which stores nothing. The browser reads each reply again with the domain code, and it
// never trusts a plan or an operation that the domain code did not read.

export const CALL_TEXT = {
  ended: "Your session ended. Sign in again.",
  forbidden: "You are not allowed to use the model in Assist.",
  noAnswer: "The call gave no answer. Check the network connection.",
  status: (status: number) => `The call failed with the HTTP status ${status}.`,
  code: (code: number) => `Workers AI error ${code}.`,
  shortenHeadings: `A heading of the specification has more than ${MAX_SECTION_TITLE_CHARS} characters. Shorten it, and load the file again.`,
  shortenPages: `A page title of the reference scheme has more than ${MAX_PAGE_TITLE_CHARS} characters. Shorten it in the reference scheme, and export the scheme again.`,
  unreadableSections: "The model gave a reply that Assist cannot read.",
  unreadableQuestions: "The model gave a list of questions that Assist cannot read.",
  unreadablePlan: "The model gave a plan that Assist cannot read.",
  pageTitle: (places: readonly number[]) =>
    `The model gave a page title of more than ${MAX_PAGE_TITLE_CHARS} characters, or a title with a line end. The calls of that page would fail. ${places.length === 1 ? "The page" : "The pages"} in the plan: ${places.map((place) => place + 1).join(", ")}.`,
} as const;

const PROBLEM_TEXT: Readonly<Record<PlanProblem["kind"], string>> = {
  "no-pages": "The plan has no page.",
  "duplicate-page": "The plan has two pages with the same title.",
  unknown: "The plan names a section that is not in the specification.",
  duplicate: "The plan puts a section in more than one place:",
  missing: "The plan leaves out a section:",
};

type CallFailure = { error: string; message?: string; code?: number };

function messageOf(reply: ActReply | null): string | undefined {
  const body = reply?.body;
  const message = typeof body === "object" && body !== null ? (body as Record<string, unknown>).message : undefined;
  return typeof message === "string" && message.trim() !== "" ? message : undefined;
}

// The failure of a call that gave no usable reply. Each message of the route is fixed text (docs/coding-standards.md, "Error
// Handling").
export function callFailure(reply: ActReply | null): CallFailure {
  const { kind, code } = failureOf(reply, 0);
  const message = kind === "session-ended" ? CALL_TEXT.ended : kind === "forbidden" ? CALL_TEXT.forbidden : (messageOf(reply) ?? (reply === null ? CALL_TEXT.noAnswer : CALL_TEXT.status(reply.status)));
  return { error: reply?.status === 400 ? "bad_request" : kind, message, ...(code === undefined ? {} : { code }) };
}

export function callFailureText({ error, message, code }: CallFailure): string {
  return [message ?? `The call failed: ${error}.`, ...(code === undefined ? [] : [CALL_TEXT.code(code)])].join(" ");
}

function bodyOf(reply: ActReply): Record<string, unknown> {
  return typeof reply.body === "object" && reply.body !== null ? (reply.body as Record<string, unknown>) : {};
}

function issueIds(body: Record<string, unknown>): string[] {
  return Array.isArray(body.issues) ? body.issues.map((issue: unknown) => String((issue as { id?: unknown } | null)?.id)) : [];
}

// texts holds each reason that the plan is not usable.
export type PlanOutcome = { ok: true; plan: SpecPlan } | { ok: false; ended: boolean; texts: string[] };

function problemTexts(problems: readonly PlanProblem[], sections: readonly PlanSection[]): string[] {
  const titleOf = (id: string) => sections.find((section) => section.id === id)?.title;
  const texts = problems.map((problem) => {
    const title = "sectionId" in problem ? titleOf(problem.sectionId) : undefined;
    return title === undefined ? PROBLEM_TEXT[problem.kind] : `${PROBLEM_TEXT[problem.kind]} "${title}".`;
  });
  return [...new Set(texts)];
}

function isPlanProblem(value: unknown): value is PlanProblem {
  return typeof value === "object" && value !== null && Object.hasOwn(PROBLEM_TEXT, String((value as { kind?: unknown }).kind));
}

// What the person can do about a 400. It names a title only when that title is over a limit of the route
// (readBuildPlanInput in src/worker/prompts/build-plan.ts). For another cause, the text of the route is all that Assist knows.
function advice(sections: readonly PlanSection[], pageTitles: readonly string[]): string[] {
  return [
    ...(sections.some(({ title }) => title.length > MAX_SECTION_TITLE_CHARS) ? [CALL_TEXT.shortenHeadings] : []),
    ...(pageTitles.some((title) => title.length > MAX_PAGE_TITLE_CHARS) ? [CALL_TEXT.shortenPages] : []),
  ];
}

// The call that finds the places where a new subject starts, for a specification with no heading or for one part of its text
// (spec-divide.ts). why says why there is no list of places.
export type SectionsOutcome = ({ ok: true } & Required<SubjectsReply>) | { ok: false; ended: boolean; why: string };

export async function sectionsCall(send: FetchLike, signal: AbortSignal, text: string, part?: { n: number; of: number }): Promise<SectionsOutcome> {
  const reply = await sendAct(send, { task: "build-sections", text, ...(part === undefined ? {} : { part }) }, signal);
  if (reply === null || reply.status !== 200) return { ok: false, ended: reply?.status === 401, why: callFailureText(callFailure(reply)) };
  const { starts, general, changes } = bodyOf(reply);
  const parsed = parseSubjects({ subjects: starts, general: general ?? [], changes: changes ?? [] });
  return parsed.ok ? parsed : { ok: false, ended: false, why: CALL_TEXT.unreadableSections };
}

// general is the part of the body with the sentences about more than one subject (generalOf in spec-general.ts). It is empty for a
// specification with headings.
type General = { general?: string[] };
// For a specification with no heading, a call that builds or corrects a section also gets the mark of it (dividedOf).
type Divided = General & { changes?: string[]; divided?: true };

// sections has the ids and the titles, and for a specification with no heading also the questions (planQuestions in spec-early-reads.ts).
export async function planCall(send: FetchLike, signal: AbortSignal, sections: readonly PlanSection[], base: QuestionSet, general: General = {}): Promise<PlanOutcome> {
  const pageTitles = planPageTitles(base);
  const reply = await sendAct(send, { task: "build-plan", sections, pageTitles, ...general }, signal);
  const refused = (...texts: string[]): PlanOutcome => ({ ok: false, ended: false, texts });
  if (reply === null || reply.status !== 200) {
    const failure = callFailure(reply);
    return { ok: false, ended: reply?.status === 401, texts: [callFailureText(failure), ...(reply?.status === 400 ? advice(sections, pageTitles) : [])] };
  }
  const body = bodyOf(reply);
  // The route found a problem of the coverage.
  const known = Array.isArray(body.problems) ? body.problems.filter(isPlanProblem) : [];
  if (known.length > 0) return refused(...problemTexts(known, sections));
  const parsed = parsePlan(body.plan);
  if (!parsed.ok) return refused(CALL_TEXT.unreadablePlan);
  const problems = checkPlanCoverage(parsed.plan, sections.map(({ id }) => id));
  if (problems.length > 0) return refused(...problemTexts(problems, sections));
  const places = refusedPageTitles(parsed.plan);
  return places.length > 0 ? refused(CALL_TEXT.pageTitle(places)) : { ok: true, plan: parsed.plan };
}

// ended is true when the session ended. The caller then makes no more calls.
// sections has all sections, for the titles of the ones that the call does not see and for the parts that the section names by number. again says that it is the second call of the section.
export async function sectionCall(send: FetchLike, signal: AbortSignal, section: SpecSection, draft: SpecDraft, sections: readonly SpecSection[], again: boolean, divided: Divided = {}): Promise<{ outcome: SectionOutcome; ended: boolean }> {
  const { others, ...place } = placeOf(draft, section.id, again);
  const titled = sections.filter(({ id }) => others.includes(id)).map(({ id, title }) => ({ id, title }));
  const reply = await sendAct(send, { task: "build-page", ...place, others: titled, ...divided, ...coverRowOf(sections, section), ...referencesOf(sections, section), section: { title: section.title, text: section.text } }, signal);
  if (reply === null || reply.status !== 200) return { outcome: { failure: { kind: "call-failed", ...callFailure(reply) } }, ended: reply?.status === 401 };
  const body = bodyOf(reply);
  if (issueIds(body).includes("act:build-page-empty")) return { outcome: { failure: { kind: "empty-reply" } }, ended: false };
  const parsed = parseSectionReply(body.reply);
  return { outcome: parsed.ok ? { reply: parsed.reply } : { failure: { kind: "unreadable" } }, ended: false };
}

export type ListResult = { read: TextRead; hasFailed: boolean; ended: boolean };

// The call that lists the questions in the text of one section (spec-checklist-text.ts). hasFailed is true when the platform failed.
export async function listCall(send: FetchLike, signal: AbortSignal, input: ListInput): Promise<ListResult> {
  const reply = await sendAct(send, { task: "build-checklist", ...input }, signal);
  if (reply === null || reply.status !== 200) {
    const failure = callFailure(reply);
    return { read: { failure: callFailureText(failure) }, hasFailed: failure.error !== "too-large" && failure.error !== "bad_request", ended: reply?.status === 401 };
  }
  const parsed = parseListed({ questions: bodyOf(reply).questions });
  return { read: parsed.ok ? { questions: parsed.questions } : { failure: CALL_TEXT.unreadableQuestions }, hasFailed: false, ended: false };
}

// The call that corrects the faults of one section (spec-correct-loop.ts). durationMs is the time that the person waits.
export async function correctionCall(send: FetchLike, signal: AbortSignal, input: CorrectionInput): Promise<{ outcome: CorrectionOutcome; durationMs: number; ended: boolean }> {
  const startedAt = Date.now();
  const reply = await sendAct(send, { task: "build-correct", ...input }, signal);
  const durationMs = Date.now() - startedAt;
  if (reply === null || reply.status !== 200) return { outcome: { failure: "call-failed" }, durationMs, ended: reply?.status === 401 };
  const parsed = parseCorrectionReply(bodyOf(reply).reply);
  return { outcome: parsed.ok ? { reply: parsed.reply } : { failure: "unreadable" }, durationMs, ended: false };
}

// The call of one part that suggests the questions that the specification needs but does not ask for (spec-suggest.ts).
export async function suggestCall(send: FetchLike, signal: AbortSignal, input: SuggestInput): Promise<{ outcome: SuggestOutcome; ended: boolean }> {
  const reply = await sendAct(send, { task: "build-suggest", ...input }, signal);
  if (reply === null || reply.status !== 200) {
    const failure = callFailure(reply);
    return { outcome: { failure: failure.error === "too-large" ? { kind: "too-large" } : { kind: "call-failed", message: callFailureText(failure) } }, ended: reply?.status === 401 };
  }
  const parsed = parseSuggestReply(bodyOf(reply).reply);
  return { outcome: parsed.ok ? { reply: parsed.reply } : { failure: { kind: "unreadable" } }, ended: false };
}
