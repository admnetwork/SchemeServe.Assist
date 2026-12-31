import type { SectionState } from "../../domain/build/spec-build";
import { isToDecide, openFaults, type CorrectionState } from "../../domain/build/spec-correct-loop";
import type { QuestionPage } from "../../domain/question-set/types";
import { specFacts, type SpecChecks } from "./spec-checks";
import { isBuilding, type SpecBuildState } from "./useSpecBuild";

// "I have compared this" (slice 19 Task 16, Nic, 2026-12-31): the person says that they compared a page with the specification, so a build that they
// checked can be green. The answer is about one page. It covers only the points that nothing but a compare can close. It never covers a problem
// that blocks the import, a part that the build does not have, a suggestion, a question that two sections built, or a point of the rules, the
// rates, or the documents.

// The points of a compare by kind. checks: the points of specChecks that are not one of the other kinds.
export type PointKinds = { decide: number; compare: number; faults: number; checks: number };
const NO_POINTS: PointKinds = { decide: 0, compare: 0, faults: 0, checks: 0 };
const countOf = ({ decide, compare, faults, checks }: PointKinds) => decide + compare + faults + checks;

// changed: the person compared it, and then its questions, its text, or its points changed. The points are then open again.
export type Compared = "no" | "yes" | "changed";
// kinds: the points that the answer covers, and count is their sum. sign: what the person sees at that moment. The answer is good only for the
// same sign.
export type ToCompare = { key: string; count: number; kinds: PointKinds; sign: string; compared: Compared };

// The key of the points that no page of the plan has.
export const REST_KEY = "rest";

type Spec = Pick<SpecBuildState, "work" | "corrections" | "compared">;

// The corrections, when the person can compare. Before their end, nobody can know the points.
const comparable = ({ work, corrections }: Spec) => (corrections === undefined || corrections.next !== null || isBuilding(work) ? undefined : corrections);

const answerOf = ({ compared }: Spec, key: string, kinds: PointKinds, signOf: () => string): ToCompare => {
  const count = countOf(kinds);
  const sign = count > 0 ? signOf() : "";
  const old = compared[key];
  return { key, count, kinds, sign, compared: count === 0 || old === undefined ? "no" : old === sign ? "yes" : "changed" };
};

// What the compare says, one time for each state of the corrections. A long specification has 44 pages, and each compare reads the whole build.
type Found = { rows: ReadonlyMap<string, readonly unknown[]>; faults: ReadonlyMap<string, number>; compare: ReadonlyMap<string, number>; allFaults: number; questions: readonly { names: readonly string[]; sign: string }[] };
const known = new WeakMap<CorrectionState, Found>();

function found(corrections: CorrectionState): Found {
  const old = known.get(corrections);
  if (old !== undefined) return old;
  const facts = specFacts(corrections);
  const { decide, compare, besideTable, unclear, unclearGiven, notUsed } = facts.parts;
  // A missing question is a part that is not covered, and a list with no options blocks the import. A compare closes neither of them.
  const faults = openFaults(corrections).filter((fault) => !isToDecide(fault) && !fault.id.startsWith("missing:") && !fault.id.startsWith("no-options:"));
  const rows = new Map<string, unknown[]>();
  const counts = { faults: new Map<string, number>(), compare: new Map<string, number>() };
  const add = (sectionId: string, row: unknown) => rows.set(sectionId, [...(rows.get(sectionId) ?? []), row]);
  const count = (kind: keyof typeof counts, sectionId: string) => counts[kind].set(sectionId, (counts[kind].get(sectionId) ?? 0) + 1);
  for (const [sectionId, state] of facts.states) add(sectionId, state);
  for (const { sectionId, list } of facts.unsure) if (list.length > 0) add(sectionId, list);
  for (const row of [...facts.textLeft, ...facts.notMoved, ...facts.stayed, ...facts.unlisted, ...decide, ...unclear, ...compare, ...besideTable, ...unclearGiven, ...faults]) add(row.sectionId, row);
  for (const row of notUsed) add(row.sectionIds[0] ?? "", row);
  for (const { sectionId } of faults) count("faults", sectionId);
  for (const { sectionId } of [...compare, ...besideTable, ...unclearGiven]) count("compare", sectionId);
  const questions = corrections.build.set.questionPages.flatMap((page) => page.questions).map((question) => ({
    names: [question.formName, question.text, ...question.columns.flatMap((column) => [`${question.formName ?? ""}_${column.formName ?? ""}`, column.text])].flatMap((name) => (name == null || name === "" ? [] : [JSON.stringify(name)])),
    sign: JSON.stringify(question),
  }));
  const made = { rows, ...counts, allFaults: faults.length, questions };
  known.set(corrections, made);
  return made;
}

type Page = { key: string; sections: readonly SectionState[]; page: QuestionPage | undefined };

export function pageToCompare(spec: Spec & Pick<SpecBuildState, "sections" | "decideSections">, { key, sections, page }: Page, checks: SpecChecks): ToCompare {
  const corrections = comparable(spec);
  if (corrections === undefined) return answerOf(spec, key, NO_POINTS, () => "");
  const { rows, faults, compare, questions } = found(corrections);
  const ids = new Set(sections.map(({ sectionId }) => sectionId));
  const sumOf = (counts: ReadonlyMap<string, number>) => [...ids].reduce((sum, id) => sum + (counts.get(id) ?? 0), 0);
  // checks.bySection has the parts to compare too (spec-checks.ts).
  const kinds = { decide: sumOf(spec.decideSections), compare: sumOf(compare), faults: sumOf(faults), checks: sumOf(checks.bySection) - sumOf(compare) };
  return answerOf(spec, key, kinds, () => {
    const points = JSON.stringify([...ids].map((id) => rows.get(id) ?? []));
    // A point can be about a question of another page. A change of that question changes what the person compared.
    const named = questions.filter(({ names }) => names.some((name) => points.includes(name))).map(({ sign }) => sign);
    return JSON.stringify([kinds, points, page, sections, spec.sections.filter(({ id }) => ids.has(id)), corrections.checklist.sections.filter(({ sectionId }) => ids.has(sectionId)), named]);
  });
}

const openTwice = ({ askedTwice }: Pick<SpecBuildState, "askedTwice">) => askedTwice.groups.filter(({ state }) => state === "open").length;

const sumKinds = (items: readonly PointKinds[]): PointKinds =>
  items.reduce((sum, one) => ({ decide: sum.decide + one.decide, compare: sum.compare + one.compare, faults: sum.faults + one.faults, checks: sum.checks + one.checks }), NO_POINTS);

// The points of the compare that no page of the plan has, such as a sentence about all questions. A change of any question opens them again.
export function restToCompare(spec: Spec & Pick<SpecBuildState, "build" | "sections" | "notCheckedCounts" | "askedTwice">, pages: readonly { toCompare?: ToCompare }[], checks: SpecChecks): ToCompare {
  const corrections = comparable(spec);
  if (corrections === undefined) return answerOf(spec, REST_KEY, NO_POINTS, () => "");
  const { rows, allFaults } = found(corrections);
  const own = sumKinds(pages.flatMap(({ toCompare }) => toCompare?.kinds ?? []));
  const { decide, compare } = spec.notCheckedCounts;
  const kinds = { decide: decide - openTwice(spec) - own.decide, compare: compare - own.compare, faults: allFaults - own.faults, checks: checks.total - own.checks };
  return answerOf(spec, REST_KEY, kinds, () => JSON.stringify([kinds, spec.build?.set, spec.sections, corrections.checklist, [...rows]]));
}

// The points that the person compared, by kind.
export const settledOf = (items: readonly ToCompare[]): PointKinds => sumKinds(items.filter(({ compared }) => compared === "yes").map(({ kinds }) => kinds));
export const settledCount = (settled: PointKinds | undefined): number => (settled === undefined ? 0 : countOf(settled));
