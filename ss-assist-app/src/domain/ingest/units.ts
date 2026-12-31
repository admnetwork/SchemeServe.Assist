import { parseControlType, type ControlType } from "../question-set/control-types";
import { foldWhiteSpace, type CoverField, type Destination, type Disposition, type Fact, type Mapping } from "./facts";
import { factListText } from "./extraction";
import { contextOfPages, contextText, type MappingContext } from "./mapping-context";
import { upper } from "./rule-match";
import type { PageBehaviour, QuestionBehaviour, TriggerBehaviour } from "./set-behaviour";

// The units of a map-submission job (slice 5 Tasks 9 and 9b, spec A6). Code slices the curated context into
// units of whole pages. Each unit gets the whole submission, the facts of the extract-facts task with their ids, and
// its own pages. It gives dispositions only for the facts that its pages take. A unit holds at most UNIT_MAX_QUESTIONS
// questions, and it fits the model window with both reserves free. The coverage lists every page once, with its unit.
// Nothing is cut silently: a submission or a page that does not fit gives a refusal, never a shorter text. A page is
// never split and never dropped.

// The most questions in one unit. The number comes from the E3 runs of 2026-12-25, with three runs of each size at the effort
// high (docs/model-results.md). Of 365 answers, 120 questions gave 359 to 361 right, 40 gave 354 to 358, and no limit gave 354
// to 359. The mean wait was 78 to 105 s at 120, 90 to 101 s at 40, and 142 to 168 s with no limit. A run at 120 cost 1.25 to
// 1.46 USD, and a run at 40 cost 1.53 to 1.55 USD. The limit of this proof: it has one question set, so another set can give
// another best number. Measure again with pnpm eval:e3 --unit-questions. Units run at the same time, and a failed unit does not
// lose the other pages. A question is one entry of a page of the context: a column of a multi-row question counts as one
// question. A page with more questions is a unit of its own.
export const UNIT_MAX_QUESTIONS = 120;

// The most unit calls in flight at one time, in the browser and in the E3 runner. A small value, so that a job of
// many units stays at low load on the platform.
export const UNIT_PARALLEL_LIMIT = 4;

// The estimate of the act route: the UTF-8 bytes divided by 3, rounded up. A token of English text or JSON is often
// longer than 3 bytes, so the estimate is usually high.
const BYTES_PER_TOKEN = 3;

export function estimateTokens(text: string): number {
  return Math.ceil(new TextEncoder().encode(text).length / BYTES_PER_TOKEN);
}

// The tokens that a unit keeps free for the text of the prompt that is not the context or the submission: the fixed
// part with the schema, and the labels of the user message. A test of the prompt checks that they fit.
export const UNIT_RESERVED_TOKENS = 16_384;

// The tokens that a unit keeps free for the output of the model. GLM 5.3 has a window of 1,048,576 tokens for the input
// and the output together, states no output maximum, and reasons at "max" by default (docs/specs/doing/model-analysis.md,
// "Platform facts"). The reasoning counts as output. A quarter of the window is an assumption, not a measured value. E3
// records the tokens out of each call. The reserve is room in the window only. It is not a cap: no token limit goes to
// the model.
export const UNIT_OUTPUT_RESERVE_TOKENS = 262_144;

export type Unit = {
  id: string;
  pageIds: string[];
  context: MappingContext;
  // The estimate of the whole prompt of the unit, with the reserve for the fixed part and the reserve for the output.
  tokens: number;
};

// One entry for each page of the context, in page order.
export type CoverageEntry = { pageId: string; unitId: string };

export type SliceRefusal = "submission-too-large" | "page-too-large";

export type Slice = { ok: true; units: Unit[]; coverage: CoverageEntry[] } | { ok: false; reason: SliceRefusal; pageId: string | null };

// submissionTokens counts the submission and the fact list, which each unit of a job gets.
function unitTokens(context: MappingContext, submissionTokens: number): number {
  return submissionTokens + estimateTokens(contextText(context)) + UNIT_RESERVED_TOKENS + UNIT_OUTPUT_RESERVE_TOKENS;
}

function questionCount(pages: MappingContext["pages"]): number {
  return pages.reduce((sum, page) => sum + page.questions.length, 0);
}

// Slice the context into units of whole pages in set order. A unit takes the next page while it holds at most
// maxQuestions questions and fits the window with both reserves free. A page with more questions than maxQuestions is
// a unit of its own. windowTokens is the model window in tokens. facts are the facts of the extract-facts task: each
// unit prompt holds their list, so the slicer counts it as the act route does (review O4).
export function sliceForModel(
  context: MappingContext,
  submission: string,
  windowTokens: number,
  maxQuestions = UNIT_MAX_QUESTIONS,
  facts: readonly Pick<Fact, "id" | "label" | "value" | "quote">[] = [],
): Slice {
  const submissionTokens = estimateTokens(submission) + (facts.length === 0 ? 0 : estimateTokens(factListText(facts)));
  if (unitTokens(contextOfPages([], {}), submissionTokens) > windowTokens) {
    return { ok: false, reason: "submission-too-large", pageId: null };
  }
  const units: Unit[] = [];
  let index = 0;
  while (index < context.pages.length) {
    let end = index + 1;
    let best = contextOfPages(context.pages.slice(index, end), context.lookups);
    let bestTokens = unitTokens(best, submissionTokens);
    if (bestTokens > windowTokens) return { ok: false, reason: "page-too-large", pageId: context.pages[index]!.pageId };
    while (end < context.pages.length && questionCount(context.pages.slice(index, end + 1)) <= maxQuestions) {
      const next = contextOfPages(context.pages.slice(index, end + 1), context.lookups);
      const nextTokens = unitTokens(next, submissionTokens);
      if (nextTokens > windowTokens) break;
      end += 1;
      best = next;
      bestTokens = nextTokens;
    }
    units.push({ id: `unit-${units.length + 1}`, pageIds: best.pages.map((page) => page.pageId), context: best, tokens: bestTokens });
    index = end;
  }
  const coverage = units.flatMap((unit) => unit.pageIds.map((pageId) => ({ pageId, unitId: unit.id })));
  return { ok: true, units, coverage };
}

export type UnitOutcome = "done" | "failed";

// The state of a page in the coverage: covered when its unit is done, not covered when its unit failed or has no
// outcome, and never shown when code left the page out of the context (never-show.ts). unitId is null for a page that
// never shows.
export type PageCoverage = { pageId: string; unitId: string | null; covered: boolean; state: "covered" | "not covered" | "never shown" };

// The coverage of a job: every page once. The pages of the context come in page order, then each page that never
// shows. A unit that failed or has no outcome leaves its pages not covered, and the review shows them as not mapped.
export function coverageOf(coverage: readonly CoverageEntry[], outcomes: ReadonlyMap<string, UnitOutcome>, neverShownPages: readonly string[] = []): PageCoverage[] {
  return [
    ...coverage.map((entry): PageCoverage => {
      const covered = outcomes.get(entry.unitId) === "done";
      return { ...entry, covered, state: covered ? "covered" : "not covered" };
    }),
    ...neverShownPages.map((pageId): PageCoverage => ({ pageId, unitId: null, covered: false, state: "never shown" })),
  ];
}

// The result of one unit call: the dispositions of a unit that is done, or failed. error is the kind of the failure,
// when the caller knows it.
export type UnitResult = { unitId: string; outcome: "done"; dispositions: Disposition[] } | { unitId: string; outcome: "failed"; error?: string };

// Run the unit calls, at most limit at one time, and give the results in unit order. A call that throws or gives no
// dispositions is failed. The other units still run. Task 11 calls the act route for each unit through it.
export async function runUnits(units: readonly Unit[], call: (unit: Unit) => Promise<Disposition[] | null>, limit = UNIT_PARALLEL_LIMIT): Promise<UnitResult[]> {
  const results: UnitResult[] = new Array(units.length);
  let next = 0;
  const worker = async () => {
    while (next < units.length) {
      const index = next;
      next += 1;
      const unit = units[index]!;
      let dispositions: Disposition[] | null = null;
      try {
        dispositions = await call(unit);
      } catch {
        dispositions = null;
      }
      results[index] = dispositions === null ? { unitId: unit.id, outcome: "failed" } : { unitId: unit.id, outcome: "done", dispositions };
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, units.length)) }, worker));
  return results;
}

// A disposition of a unit reply that names a fact id that code did not give, or a replacement that names such an id.
// index is its place in the unit reply. A drop holds no id of the model (A12).
export type UnknownIdDrop = { index: number; reason: "unknown-fact" | "unknown-replacement" };

// The dispositions of a unit reply that name an id that code did not give (Task 9h, Nic, 2026-11-27). In E3 run 5,
// GLM 5.3 wrote "1" for "fact-1". Code drops each such disposition, so each such fact got a silent "not mapped". A unit
// reply with any such drop is a failed unit, and its pages are not covered. The act route, the browser, and the E3
// runner each use this list.
export function unknownIdDrops(dispositions: readonly Disposition[], factIds: ReadonlySet<string>): UnknownIdDrop[] {
  const drops: UnknownIdDrop[] = [];
  dispositions.forEach((disposition, index) => {
    if (!factIds.has(disposition.factId)) drops.push({ index, reason: "unknown-fact" });
    else if (disposition.state === "replaced" && !factIds.has(disposition.replacedBy)) drops.push({ index, reason: "unknown-replacement" });
  });
  return drops;
}

// What the join reports. Each report holds ids and places only, never a value of the submission.
// - unknown-fact: a disposition names a fact id that code did not give. index is its place in the unit reply.
// - outside-pages: a destination is not a question of the pages of the unit.
// - unknown-replacement: a replacement names a fact id that code did not give.
// - clarification-set-aside: a clarification with no destination gave way to a mapping of another unit (review O2), or
//   a clarification of a gate gave way to a mapping of the same fact from any unit (review R2 of 2026-11-27).
export type JoinReport =
  | { kind: "unknown-fact"; unitId: string; index: number }
  | { kind: "outside-pages" | "unknown-replacement"; unitId: string; index: number; factId: string }
  | { kind: "clarification-set-aside"; unitId: string; factId: string };

// The fixed reason of "not mapped" for a fact that no unit takes.
export const NO_UNIT_TOOK = "No question of the set takes this fact.";

// The fixed question of a fact that the model gave to a question that no page of the job has. The fact stays open, so the
// person sees that the quote does not have its answer.
export const UNKNOWN_QUESTION = "The model gave this fact to a question that the scheme does not have. Which question takes it?";

const DATE_FIELDS: Record<CoverField, ControlType> = { inceptionDate: "InceptionDate", expiryDate: "ExpiryDate" };

type PageQuestions = readonly { pageId: string; questions: readonly QuestionBehaviour[] }[];

function questionsOf(pages: PageQuestions): QuestionBehaviour[] {
  return pages.flatMap((page) => page.questions);
}

// True when the destination is a question of the pages of the unit. jobPages are the pages of every unit of the job.
// A client destination needs the question of its Client type. A cover date needs the question of its date type. When
// no page of the job asks the date, the first unit of the job takes the cover date, so that one unit gives it.
function inUnit(destination: Destination, unitPages: PageQuestions, jobPages: PageQuestions, firstUnit: boolean): boolean {
  const own = questionsOf(unitPages);
  const top = (name: string) => own.some((question) => question.parent === null && upper(question.name) === upper(name));
  switch (destination.kind) {
    case "question":
    case "part":
      return top(destination.name);
    case "cell":
      return own.some((question) => question.parent !== null && upper(question.parent) === upper(destination.table) && upper(question.name) === upper(`${destination.table}_${destination.column}`));
    case "client":
      return own.some((question) => question.parent === null && upper(question.controlType ?? "") === upper(`Client.${destination.type}`));
    case "cover": {
      const type = DATE_FIELDS[destination.field];
      const asks = (questions: QuestionBehaviour[]) => questions.some((question) => question.parent === null && parseControlType(question.controlType) === type);
      return asks(questionsOf(jobPages)) ? asks(own) : firstUnit;
    }
  }
}

type NamedDestination = Extract<Destination, { kind: "question" | "part" | "cell" }>;

function isNamed(destination: Destination): destination is NamedDestination {
  return destination.kind === "question" || destination.kind === "part" || destination.kind === "cell";
}

// The questions that the name of a destination fits when case and underscores do not count.
function looseMatches(destination: NamedDestination, questions: readonly QuestionBehaviour[]): QuestionBehaviour[] {
  const loose = (name: string) => upper(name).replaceAll("_", "");
  if (destination.kind !== "cell") return questions.filter((question) => question.parent === null && loose(question.name) === loose(destination.name));
  const { table, column } = destination;
  return questions.filter((question) => question.parent !== null && loose(question.parent) === loose(table) && loose(question.name) === loose(`${table}_${column}`));
}

// The destination with the name as the set writes it, or null when not one question of the unit fits. In the live runs of
// 2026-12-31 the model wrote "Indemnity_period" for "IndemnityPeriod". inUnit takes an exact name before this.
function withSetName(destination: Destination, unitPages: PageQuestions): Destination | null {
  if (!isNamed(destination)) return null;
  const [found, second] = looseMatches(destination, questionsOf(unitPages));
  if (found === undefined || second !== undefined) return null;
  if (destination.kind !== "cell") return { ...destination, name: found.name };
  const { parent, name } = found;
  if (parent === null || !upper(name).startsWith(upper(`${parent}_`))) return null;
  return { ...destination, table: parent, column: name.slice(parent.length + 1) };
}

// The order of the states when units give one fact more than one disposition (Nic, 2026-11-27). "mapped" and "needs
// clarification" name a destination and come first. Then "replaced", "not mapped", and "not relevant". One change:
// "replaced" from any unit wins over "mapped" and "needs clarification" (review O1, and the coordinator's decision of
// 2026-11-27). A replaced fact is out of date, so a mapping of it or a question about it has no use.
const RANK: Record<Disposition["state"], number> = { mapped: 0, "needs clarification": 0, replaced: 1, "not mapped": 2, "not relevant": 3 };

// The key of a destination, with no regard to case.
function destinationKey(destination: Destination): string {
  return upper(JSON.stringify(Object.keys(destination).sort().map((key) => [key, (destination as Record<string, unknown>)[key]])));
}

function valueKey(value: Extract<Disposition, { state: "mapped" }>["value"]): string {
  const fold = (text: string) => upper(foldWhiteSpace(text));
  if (typeof value === "string") return fold(value);
  return JSON.stringify(Object.keys(value).map((key) => [upper(key), fold(value[key]!)]).sort());
}

function same(a: Disposition, b: Disposition): boolean {
  if (a.state === "mapped" && b.state === "mapped") return destinationKey(a.destination) === destinationKey(b.destination) && valueKey(a.value) === valueKey(b.value);
  if (a.state === "needs clarification" && b.state === "needs clarification") {
    return a.destination !== undefined && b.destination !== undefined && destinationKey(a.destination) === destinationKey(b.destination);
  }
  return false;
}

// unit is the place of the unit in the slice.
type Claim = { unitId: string; unit: number; disposition: Disposition };

// The control types whose answer is Yes or No with no option list (manual-rows.ts).
const YES_NO_TYPES: readonly ControlType[] = ["YesNo", "YesNoDropDown"];

// True for a Yes or No question: a YesNo type, or a Radio or a CheckBox whose options are a list of Yes and No.
function isYesNo(question: QuestionBehaviour): boolean {
  const type = parseControlType(question.controlType);
  if (type !== null && YES_NO_TYPES.includes(type)) return true;
  if ((type !== "Radio" && type !== "CheckBox") || question.options.kind !== "list") return false;
  const values = question.options.values.map((value) => upper(foldWhiteSpace(value)));
  return values.length === 2 && values.includes("YES") && values.includes("NO");
}

// The gates of the job, by name in upper case, each with its section: the names in upper case of the questions that it
// shows. A gate is a Yes or No question that a rule of a Show trigger tests (second review F1). Its section holds each
// question whose own Show trigger tests it, each question of a page whose page Show trigger tests it, and each column
// of a multi-row question in the section. A Hide trigger makes no gate.
function gateSections(pages: readonly PageBehaviour[]): Map<string, Set<string>> {
  const questions = pages.flatMap((page) => page.questions);
  const yesNo = new Set(questions.filter(isYesNo).map((question) => upper(question.name)));
  // An entry is made only when a rule of a Show trigger tests a Yes or No question (third review R1). A Yes or No
  // question that no trigger tests, or that only a Hide trigger tests, is no gate.
  const sections = new Map<string, Set<string>>();
  const add = (triggers: readonly TriggerBehaviour[], shown: readonly QuestionBehaviour[]) => {
    for (const trigger of triggers) {
      if (trigger.action !== "Show") continue;
      for (const rule of trigger.rules) {
        if (rule.testQuestionName === null) continue;
        const gate = upper(rule.testQuestionName);
        if (!yesNo.has(gate)) continue;
        const section = sections.get(gate) ?? new Set<string>();
        sections.set(gate, section);
        for (const question of shown) section.add(upper(question.name));
      }
    }
  };
  for (const page of pages) {
    add(page.triggers, page.questions);
    for (const question of page.questions) add(question.triggers, [question]);
  }
  for (const section of sections.values()) {
    for (const question of questions) if (question.parent !== null && section.has(upper(question.parent))) section.add(upper(question.name));
  }
  return sections;
}

// The name in upper case of the question of a destination: the question name, "<table>_<column>" for a cell, or the
// question of the job with the Client type or the date type. Null when no question of the job has that type.
function questionNameOf(destination: Destination, pages: PageQuestions): string | null {
  switch (destination.kind) {
    case "question":
    case "part":
      return upper(destination.name);
    case "cell":
      return upper(`${destination.table}_${destination.column}`);
    case "client": {
      const found = questionsOf(pages).find((question) => question.parent === null && upper(question.controlType ?? "") === upper(`Client.${destination.type}`));
      return found === undefined ? null : upper(found.name);
    }
    case "cover": {
      const type = DATE_FIELDS[destination.field];
      const found = questionsOf(pages).find((question) => question.parent === null && parseControlType(question.controlType) === type);
      return found === undefined ? null : upper(found.name);
    }
  }
}

// The gate of a clarification, in upper case, or null when the disposition is not a clarification of a gate.
function gateOf(disposition: Disposition, sections: ReadonlyMap<string, ReadonlySet<string>>, pages: PageQuestions): string | null {
  if (disposition.state !== "needs clarification" || disposition.destination === undefined) return null;
  const name = questionNameOf(disposition.destination, pages);
  return name !== null && sections.has(name) ? name : null;
}

// The dispositions of one fact from the claims of every unit, in unit order, by the order of the states. sections are
// the gates of the job with their sections (gateSections). pages are the pages of the job.
function chooseClaims(claims: readonly Claim[], reports: JoinReport[], sections: ReadonlyMap<string, ReadonlySet<string>>, pages: PageQuestions): Disposition[] {
  let rest = claims;
  if (rest.some((claim) => claim.disposition.state === "replaced")) {
    rest = rest.filter((claim) => claim.disposition.state !== "mapped" && claim.disposition.state !== "needs clarification");
  }
  const best = Math.min(...rest.map((claim) => RANK[claim.disposition.state]));
  const top = rest.filter((claim) => RANK[claim.disposition.state] === best);
  // Two replacements that name different later facts both stay, so that the check blocks Confirm (review O2). The same
  // replacement is kept once.
  if (top[0]!.disposition.state === "replaced") {
    const later = new Set<string>();
    return top.flatMap((claim) => {
      const disposition = claim.disposition as Extract<Disposition, { state: "replaced" }>;
      if (later.has(disposition.replacedBy)) return [];
      later.add(disposition.replacedBy);
      return [disposition];
    });
  }
  // "not mapped" and "not relevant" hold only a reason, so the first claim stands for each.
  if (best !== 0) return [top[0]!.disposition];
  let kept: Claim[] = [];
  for (const claim of top) if (!kept.some((other) => same(other.disposition, claim.disposition))) kept.push(claim);
  const setAside = (claim: Claim) => reports.push({ kind: "clarification-set-aside", unitId: claim.unitId, factId: claim.disposition.factId });
  // A clarification with no destination gives way to a mapping of another unit, and the join reports it (review O2).
  // A clarification of a gate gives way to a mapping of the fact in the section of that gate, from any unit, also the
  // same unit, and the join reports it (review R2, second review F1). Two dispositions of one fact would block Confirm
  // with no decision. Code still asks the person for the gate. A clarification beside a mapping outside the section
  // stays, and checkMapping reports two dispositions.
  const mapped = kept.flatMap((claim) => (claim.disposition.state === "mapped" ? [questionNameOf(claim.disposition.destination, pages)] : []));
  if (mapped.length > 0) {
    kept = kept.filter((claim) => {
      const disposition = claim.disposition;
      const gate = gateOf(disposition, sections, pages);
      const aside =
        disposition.state === "needs clarification" && (disposition.destination === undefined || (gate !== null && mapped.some((name) => name !== null && sections.get(gate)!.has(name))));
      if (aside) setAside(claim);
      return !aside;
    });
  }
  // One fact gives a clarification for at most one gate (rule 11). The first in unit order stays, and the join sets
  // aside each other one and reports it (second review F2). Code asks the person for any other gate.
  let gateKept = false;
  kept = kept.filter((claim) => {
    if (gateOf(claim.disposition, sections, pages) === null) return true;
    if (!gateKept) return (gateKept = true);
    setAside(claim);
    return false;
  });
  // Two or more dispositions stay. checkMapping reports more than one disposition for the fact, and it blocks Confirm.
  return kept.map((claim) => claim.disposition);
}

// The mapping, the coverage, and the reports of a job (Nic, 2026-11-27, extract once). facts are the facts with the ids
// that code gave. Each unit that is done gives dispositions by those ids. Code drops a disposition with an unknown fact
// id, a destination outside the pages of its unit, or an unknown replacement, and reports each drop. A name that differs
// from one question of the unit only in case or underscores goes to that question. The join merges
// the dispositions by fact id. A fact that no unit takes gets "not mapped" from code, or stays open with a question when
// the model gave it to a question that no page of the job has. The pages of a failed unit show
// as not covered. neverShownPages are the pages that code left out of the context (curatedContext).
export function joinUnits(
  facts: readonly Fact[],
  slice: { units: readonly Unit[]; coverage: readonly CoverageEntry[] },
  results: readonly UnitResult[],
  neverShownPages: readonly string[] = [],
): { mapping: Mapping; coverage: PageCoverage[]; reports: JoinReport[] } {
  const ids = new Set(facts.map((fact) => fact.id));
  const jobPages = slice.units.flatMap((unit) => unit.context.pages);
  const sections = gateSections(jobPages);
  const reports: JoinReport[] = [];
  const claims = new Map<string, Claim[]>(facts.map((fact) => [fact.id, []]));
  // The open item of each fact whose destination no page of the job has. It counts only when no unit takes the fact.
  const unknown = new Map<string, Disposition>();
  for (const result of results) {
    if (result.outcome !== "done") continue;
    const index = slice.units.findIndex((unit) => unit.id === result.unitId);
    const unit = slice.units[index];
    if (unit === undefined) continue;
    result.dispositions.forEach((given, place) => {
      let disposition = given;
      if (!ids.has(disposition.factId)) {
        reports.push({ kind: "unknown-fact", unitId: unit.id, index: place });
        return;
      }
      if ((disposition.state === "mapped" || disposition.state === "needs clarification") && disposition.destination !== undefined) {
        const { destination, factId } = disposition;
        if (!inUnit(destination, unit.context.pages, jobPages, index === 0)) {
          const repaired = isNamed(destination) && inUnit(destination, jobPages, jobPages, false) ? null : withSetName(destination, unit.context.pages);
          if (repaired === null) {
            reports.push({ kind: "outside-pages", unitId: unit.id, index: place, factId });
            // A question of another unit gets its answer from that unit. Each other name leaves the fact open.
            const inOther = !isNamed(destination) || (looseMatches(destination, questionsOf(jobPages)).length > 0 && looseMatches(destination, questionsOf(unit.context.pages)).length === 0);
            if (!inOther && !unknown.has(factId)) unknown.set(factId, { factId, state: "needs clarification", question: disposition.state === "mapped" ? UNKNOWN_QUESTION : disposition.question });
            return;
          }
          disposition = { ...disposition, destination: repaired };
        }
      }
      if (disposition.state === "replaced" && !ids.has(disposition.replacedBy)) {
        reports.push({ kind: "unknown-replacement", unitId: unit.id, index: place, factId: disposition.factId });
        return;
      }
      claims.get(disposition.factId)!.push({ unitId: unit.id, unit: index, disposition });
    });
  }
  const dispositions = facts.flatMap((fact): Disposition[] => {
    // In unit order. The sort is stable, so the reply order stays within a unit. The order also makes the winner of
    // each branch of chooseClaims deterministic: the first claim that stands for "not relevant" or "not mapped", and
    // the order of the kept dispositions, do not depend on the order in which the results come.
    const own = [...(claims.get(fact.id) ?? [])].sort((a, b) => a.unit - b.unit);
    return own.length === 0 ? [unknown.get(fact.id) ?? { factId: fact.id, state: "not mapped", reason: NO_UNIT_TOOK }] : chooseClaims(own, reports, sections, jobPages);
  });
  const outcomes = new Map(results.map((result) => [result.unitId, result.outcome] as const));
  return { mapping: { facts: [...facts], dispositions }, coverage: coverageOf(slice.coverage, outcomes, neverShownPages), reports };
}
