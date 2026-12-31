import type { HandOverBuild } from "../../domain/build/hand-over";
import type { SectionState } from "../../domain/build/spec-build";
import type { ConditionRecord } from "../../domain/build/spec-conditions";
import { pageKey } from "../../domain/build/spec-plan";
import { isOpenSection } from "../../domain/build/spec-result";
import type { QuestionPage } from "../../domain/question-set/types";
import type { SpecChecks } from "./spec-checks";
import { faultsOf, openPartsOf, type NotCoveredSection } from "./spec-not-covered";
import { pageState } from "./spec-outcome";
import type { SpecBuildState } from "./useSpecBuild";

// The one list of pages of a specification build (BU1 of slice 19): each page of the plan with its sections and its built questions, and
// then each other page of the new question set. The pages of the plan keep their place while the results arrive.

// The worst state of a page comes first in this list. "from-start" is for a page that no section of the plan is for.
export type PageState = "failed" | "not-started" | "running" | "waiting" | "open" | "empty" | "left-out" | "built" | "from-start";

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
  // How many sections or points the state is about. 0 for a state with no number.
  count: number;
  // All the open points of the page. The total of the build has each of them.
  points: number;
  // The points of these sections in the compare with the specification, which has its own place on the page.
  compare: number;
  // True when the person must look at the page: it starts open.
  needsPerson: boolean;
};

const columnsOf = ({ questions }: QuestionPage) => questions.reduce((sum, { columns }) => sum + columns.length, 0);

type Options = { spec: SpecBuildState; set: HandOverBuild["set"]; missing: readonly NotCoveredSection[]; conditions: readonly ConditionRecord[]; checks: SpecChecks };

export function pageList({ spec, set, missing, conditions, checks }: Options): PageView[] {
  const { build } = spec;
  if (build === undefined) return [];
  const { other, missing: missingOf } = faultsOf(spec);
  const points = new Map(missing.map((one) => [one.sectionId, openPartsOf(one)]));
  const left = [...set.questionPages];
  const viewOf = (key: string, title: string, sections: readonly SectionState[], page: QuestionPage | undefined): Omit<PageView, "state" | "count" | "points" | "needsPerson" | "compare"> => {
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
    const toCheck = sumOf(checks.bySection);
    const compare = sumOf(other) + sumOf(spec.decideSections);
    return { ...viewOf(`plan:${title}`, title, sections, page), ...pageState(spec, sections, { points: sumOf(points) + compare, toCheck, questions: page?.questions.length ?? 0 }), compare: compare + toCheck + sumOf(missingOf) };
  });
  const others = left.map((page, index) => ({ ...viewOf(`set:${page.questionPageId ?? index}`, page.pageTitle ?? "", [], page), state: "from-start" as const, count: 0, points: 0, compare: 0, needsPerson: false }));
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
