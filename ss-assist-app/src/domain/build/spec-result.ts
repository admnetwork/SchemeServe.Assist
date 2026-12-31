import type { CheckResult } from "../checks/types";
import type { QuestionSet } from "../question-set/types";
import { RESERVED_PAGE_IDS } from "../change/one-change";
import { failReasons, type ImportReason } from "./acturis-result";
import { coverageOf, type Coverage, type UnitRecord } from "./coverage";
import type { HandOverBuild } from "./hand-over";
import { emptyListsOf } from "./spec-compare";
import type { ConditionRecord } from "./spec-conditions";
import { conditionRecords, specNameIndex, type BuiltItem, type SectionState, type SpecBuild } from "./spec-build";
import { pageKey, type SpecPlan } from "./spec-plan";
import type { SpecSection } from "./spec-sections";
import { withAccepted, type Suggestion, type WithAccepted } from "./spec-suggest";
import type { TableSettingRecords } from "./spec-table";

// The result of a specification build for the build view (slice 11 Task 22): the state of each section, and the answer to
// "can the import go on". handOver() in hand-over.ts adds the reasons outside the build, as for an Acturis build.
//
// The section ids come from the specification only, so a plan or a build that leaves out a section cannot hide it.

// The reason of the person for each section that the build leaves out, by section id.
export type LeftOut = Readonly<Record<string, string>>;

// set: the set of the build without the questions that two sections built (spec-asked-twice.ts). Absent for the set of the build.
// accepted holds the suggestions that the person accepted (spec-suggest.ts). canGiveOptions is true when the view shows the list
// "Faults that stay" with its form for the options.
export type SpecInput = { sections: readonly SpecSection[]; plan: SpecPlan; build: SpecBuild; leftOut: LeftOut; accepted?: readonly Suggestion[]; set?: QuestionSet; canGiveOptions?: boolean };

export type SpecResult = {
  // The set has the accepted suggestions too. The set of SpecBuild does not have them.
  build: HandOverBuild;
  coverage: Coverage;
  // The questions that are in the set because the person accepted them, each with its section, and the suggestions that no
  // longer fit. The coverage counts only what the sections built.
  suggested: Pick<WithAccepted, "added" | "notAdded">;
  // The coverage of the conditions, apart from the sections, as the triggers of an Acturis build have their own coverage
  // (triggers.ts). A condition that is not built has its reason, and it does not block the import.
  conditions: Coverage;
  failedChecks: CheckResult[];
  importState: { canImport: boolean; reasons: ImportReason[] };
};

const quoted = (titles: readonly string[]) => titles.map((title) => `"${title}"`).join(", ");

export const SPEC_REASON = {
  failed: (titles: readonly string[]) => `${titles.length === 1 ? "A section" : `${titles.length} sections`} failed: ${quoted(titles)}. Run ${titles.length === 1 ? "it" : "each one"} again, or give a reason not to build it.`,
  notRun: (titles: readonly string[]) => `Assist did not build ${titles.length === 1 ? "this section" : `these ${titles.length} sections`} yet: ${quoted(titles)}. Go on with the build, or give a reason not to build ${titles.length === 1 ? "it" : "each one"}.`,
  // The list "Faults that stay" has a form for the options (SpecCorrection.tsx). The view has it only after the compare.
  emptyLists: (texts: readonly string[], canGive: boolean) => `${texts.length === 1 ? "This list has" : `These ${texts.length} lists have`} no options: ${quoted(texts)}. SchemeServe refuses each answer to a list with no options, so a person cannot complete a case. ${canGive ? `Add the options under "Faults that stay".` : "Go on with the build first. Assist then shows a field for the options."}`,
  nothing: "No section gave a question, so the build has only the questions that it started from.",
  sectionFailed: "The section failed.",
  sectionNotRun: "Assist did not build this section yet.",
  fault: "Assist has a fault: the plan and the sections of the specification do not agree. Load the specification again.",
} as const;

// True for a section that blocks the hand-over until it is built or the person gives a reason.
export function isOpenSection({ state }: SectionState): boolean {
  return state === "failed" || state === "not-run";
}

function recordOf(section: SectionState, leftOut: LeftOut): UnitRecord {
  const { sectionId: unitId } = section;
  if (section.state === "built") return { unitId, state: "built" };
  if (section.state === "not-built") return { unitId, state: "not-built", reason: section.reason };
  const reason = leftOut[unitId];
  if (reason !== undefined && reason.trim() !== "") return { unitId, state: "not-built", reason };
  return { unitId, state: "failed", reason: section.state === "failed" ? SPEC_REASON.sectionFailed : SPEC_REASON.sectionNotRun };
}

export function specResult({ sections, plan, build, leftOut, accepted = [], set: from = build.set, canGiveOptions = false }: SpecInput): SpecResult {
  const { set, ...suggested } = withAccepted(from, accepted);
  const states = build.pages.flatMap((page) => page.sections);
  const records = [...states.map((section) => recordOf(section, leftOut)), ...plan.notUsed.map(({ sectionId, reason }): UnitRecord => ({ unitId: sectionId, state: "not-built", reason }))];
  const coverage = coverageOf(sections.map(({ id }) => id), records);
  const titleOf = new Map(sections.map(({ id, title }) => [id, title]));
  const open = (reason: string) => coverage.units.filter((unit) => unit.state === "failed" && unit.reason === reason).map(({ unitId }) => titleOf.get(unitId) ?? unitId);
  const failed = open(SPEC_REASON.sectionFailed);
  const notRun = open(SPEC_REASON.sectionNotRun);
  const isFault = coverage.errors.length > 0 || coverage.counts.failed > failed.length + notRun.length;
  const { failedChecks, reasons } = failReasons(set);
  const texts = [
    ...(failed.length === 0 ? [] : [SPEC_REASON.failed(failed)]),
    ...(notRun.length === 0 ? [] : [SPEC_REASON.notRun(notRun)]),
    ...(isFault ? [SPEC_REASON.fault] : []),
    ...(coverage.blocked || coverage.counts.built > 0 ? [] : [SPEC_REASON.nothing]),
  ];
  // Only the lists that the sections built. withAccepted refuses such a suggestion.
  const empty = emptyListsOf(build).map(({ text }) => text);
  const all: ImportReason[] = [...texts.map((text) => ({ from: "coverage" as const, text })), ...reasons, ...(empty.length === 0 ? [] : [{ from: "check" as const, text: SPEC_REASON.emptyLists(empty, canGiveOptions) }])];
  const asked = conditionRecords(build);
  const conditions = coverageOf(asked.map(({ id }) => id), asked.map((record): UnitRecord => (record.state === "built" ? { unitId: record.id, state: "built" } : { unitId: record.id, state: "not-built", reason: record.reason })));
  return { build: { set, lookups: [] }, coverage, suggested, conditions, failedChecks, importState: { canImport: all.length === 0, reasons: all } };
}

export function itemsOf(section: SectionState): BuiltItem[] {
  return section.state === "built" ? section.items : [];
}

// What the person must look at after the build:
// - tables: each new table, and where each of its settings came from.
// - addedColumns: the columns that a section added to a table of another section, or of the base set (inBase).
// - addedOptions: the options that a section added to a question of another section, or of the base set (inBase).
// - otherPages: what a section put on a page that is not the page of the plan: a page that it added, or the questions and
//   tables that it added to the page. The model can do this, because a page and a question name their own place.
// - emptyPages: each page with no question, without Core's own pages. A section can add a page and then change only another
//   page.
// - conditions: each condition, with the reason of each one that is not built.
export type SpecReview = {
  tables: ({ sectionId: string; formName: string } & TableSettingRecords)[];
  addedColumns: { sectionId: string; table: string; columns: string[]; inBase: boolean }[];
  addedOptions: { sectionId: string; formName: string; options: string[]; inBase: boolean }[];
  otherPages: OtherPage[];
  emptyPages: { pageId: string; title: string }[];
  conditions: ConditionRecord[];
};

// planned and page are page titles. isNew is true when the section added the page. names holds the form names.
type OtherPage = { sectionId: string; planned: string; page: string; isNew: boolean; names: string[] };

export function specReview(build: SpecBuild, base: QuestionSet): SpecReview {
  const sections = build.pages.flatMap((page) => page.sections);
  const inBase = new Set(base.questionPages.flatMap((page) => page.questions.map(({ formName }) => formName)));
  const tables = sections.flatMap(itemsOf).flatMap((item) => (item.kind === "table" ? [{ sectionId: item.sectionId, formName: item.formName, keyQuestion: item.keyQuestion, linkText: item.linkText, rowLimit: item.rowLimit }] : []));
  const addedColumns = sections.flatMap((section) => {
    const items = itemsOf(section);
    const own = new Set(items.flatMap((item) => (item.kind === "table" ? [item.formName] : [])));
    const byTable = new Map<string, string[]>();
    for (const item of items) {
      if (item.kind === "column" && !own.has(item.formName)) byTable.set(item.formName, [...(byTable.get(item.formName) ?? []), item.column]);
    }
    return [...byTable].map(([table, columns]) => ({ sectionId: section.sectionId, table, columns, inBase: inBase.has(table) }));
  });
  const addedOptions = sections.flatMap((section) => {
    const items = itemsOf(section);
    const own = new Set(items.flatMap((item) => (item.kind === "question" ? [item.formName] : [])));
    const byQuestion = new Map<string, string[]>();
    for (const item of items) {
      if (item.kind === "option" && !own.has(item.formName)) byQuestion.set(item.formName, [...(byQuestion.get(item.formName) ?? []), item.key]);
    }
    return [...byQuestion].map(([formName, options]) => ({ sectionId: section.sectionId, formName, options, inBase: inBase.has(formName) }));
  });
  const emptyPages = build.set.questionPages.flatMap(({ questionPageId, pageTitle, questions }) =>
    questions.length > 0 || RESERVED_PAGE_IDS.includes(questionPageId ?? "") ? [] : [{ pageId: questionPageId ?? "", title: pageTitle ?? "" }],
  );
  return { tables, addedColumns, addedOptions, otherPages: otherPages(build), emptyPages, conditions: conditionRecords(build) };
}

function otherPages({ set, pages }: SpecBuild): OtherPage[] {
  const listed = specNameIndex(set).pages;
  const titleOf = (id: string) => set.questionPages.find(({ questionPageId }) => questionPageId === id)?.pageTitle ?? id;
  return pages.flatMap(({ title: planned, sections }) => {
    const plannedId = listed.find(({ title }) => pageKey(title) === pageKey(planned))?.id;
    return sections.flatMap((section) => {
      const items = itemsOf(section);
      const added = new Set(items.flatMap((item) => (item.kind === "page" ? [item.pageId] : [])));
      const byPage = new Map([...added].map((id) => [id, [] as string[]]));
      for (const item of items) {
        if (item.kind === "question" || item.kind === "table") byPage.set(item.pageId, [...(byPage.get(item.pageId) ?? []), item.formName]);
      }
      return [...byPage].filter(([id]) => id !== plannedId).map(([id, names]) => ({ sectionId: section.sectionId, planned, page: titleOf(id), isNew: added.has(id), names }));
    });
  });
}
