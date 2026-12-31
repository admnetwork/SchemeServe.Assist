import type { HandOverBuild } from "../../domain/build/hand-over";
import type { SectionState } from "../../domain/build/spec-build";
import type { ConditionRecord } from "../../domain/build/spec-conditions";
import { pageKey } from "../../domain/build/spec-plan";
import { isOpenSection } from "../../domain/build/spec-result";
import type { QuestionPage } from "../../domain/question-set/types";
import { faultsOf, pointsOf, type NotCoveredSection } from "./spec-not-covered";
import { sectionMarks } from "./spec-progress";
import { isBuilding, type SpecBuildState } from "./useSpecBuild";

// The one list of pages of a specification build (BU1 of slice 19): each page of the plan with its sections and its built questions, and
// then each other page of the new question set. The pages of the plan keep their place while the results arrive.

// The worst state of a page comes first in this list. "from-start" is for a page that no section of the plan is for.
export type PageState = "failed" | "not-started" | "running" | "waiting" | "open" | "left-out" | "built" | "from-start";

export type PageView = {
  key: string;
  title: string;
  // The page of the built set. Absent while no section built it.
  page?: QuestionPage;
  sections: readonly SectionState[];
  // The sections that ended.
  done: number;
  questions: number;
  columns: number;
  conditions: number;
  state: PageState;
  // How many sections or points the state is about.
  count: number;
  // The points of these sections in the compare with the specification, which has its own place on the page.
  compare: number;
  // True when the person must look at the page: it starts open.
  needsPerson: boolean;
};

const columnsOf = ({ questions }: QuestionPage) => questions.reduce((sum, { columns }) => sum + columns.length, 0);

function stateOf(spec: SpecBuildState, sections: readonly SectionState[], points: number): Pick<PageView, "state" | "count" | "needsPerson"> {
  const { leftOut, work } = spec;
  const running = new Set(sectionMarks(spec).running);
  const open = sections.filter((section) => isOpenSection(section) && leftOut[section.sectionId] === undefined && !running.has(section.sectionId));
  const failed = open.filter(({ state }) => state === "failed").length;
  const notRun = open.length - failed;
  const inWork = sections.filter(({ sectionId }) => running.has(sectionId)).length;
  if (failed > 0) return { state: "failed", count: failed, needsPerson: true };
  if (notRun > 0 && !isBuilding(work)) return { state: "not-started", count: notRun, needsPerson: true };
  if (inWork > 0) return { state: "running", count: inWork, needsPerson: false };
  if (notRun > 0) return { state: "waiting", count: notRun, needsPerson: false };
  if (points > 0) return { state: "open", count: points, needsPerson: true };
  const out = sections.filter(({ sectionId, state }) => state !== "built" && leftOut[sectionId] !== undefined).length;
  return out > 0 ? { state: "left-out", count: out, needsPerson: false } : { state: "built", count: 0, needsPerson: false };
}

type Options = { spec: SpecBuildState; set: HandOverBuild["set"]; missing: readonly NotCoveredSection[]; conditions: readonly ConditionRecord[] };

export function pageList({ spec, set, missing, conditions }: Options): PageView[] {
  const { build } = spec;
  if (build === undefined) return [];
  const { other, missing: missingOf } = faultsOf(spec);
  // A reason of the person closes the points of its section.
  const points = new Map(missing.map((one) => [one.sectionId, one.parts.some(({ kind }) => kind === "left-out") ? 0 : pointsOf(one)]));
  const left = [...set.questionPages];
  const viewOf = (key: string, title: string, sections: readonly SectionState[], page: QuestionPage | undefined): Omit<PageView, "state" | "count" | "needsPerson" | "compare"> => {
    const ids = new Set(sections.map(({ sectionId }) => sectionId));
    return {
      key,
      title,
      ...(page === undefined ? {} : { page }),
      sections,
      done: sections.filter((section) => !isOpenSection(section)).length,
      questions: page?.questions.length ?? 0,
      columns: page === undefined ? 0 : columnsOf(page),
      conditions: conditions.filter(({ sectionId, state }) => state === "built" && ids.has(sectionId)).length,
    };
  };
  const planned = build.pages.map(({ title, sections }) => {
    const at = left.findIndex((page) => pageKey(page.pageTitle ?? "") === pageKey(title));
    const [page] = at === -1 ? [] : left.splice(at, 1);
    const sumOf = (counts: ReadonlyMap<string, number>) => sections.reduce((sum, { sectionId }) => sum + (counts.get(sectionId) ?? 0), 0);
    const compare = sumOf(other) + sumOf(spec.decideSections);
    return { ...viewOf(`plan:${title}`, title, sections, page), ...stateOf(spec, sections, sumOf(points) + compare), compare: compare + sumOf(missingOf) };
  });
  const others = left.map((page, index) => ({ ...viewOf(`set:${page.questionPageId ?? index}`, page.pageTitle ?? "", [], page), state: "from-start" as const, count: 0, compare: 0, needsPerson: false }));
  return [...planned, ...others];
}

// The size of the build, for the row of counts (BU10).
export type BuildTotals = { pages: number; questions: number; columns: number; conditions: number };

export function totalsOf(set: HandOverBuild["set"], conditions: readonly ConditionRecord[]): BuildTotals {
  return {
    pages: set.questionPages.length,
    questions: set.questionPages.reduce((sum, { questions }) => sum + questions.length, 0),
    columns: set.questionPages.reduce((sum, page) => sum + columnsOf(page), 0),
    conditions: conditions.filter(({ state }) => state === "built").length,
  };
}
