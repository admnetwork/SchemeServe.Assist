import { memo, useId, useMemo, useRef, useState } from "react";
import type { HandOverBuild } from "../../domain/build/hand-over";
import type { SectionState } from "../../domain/build/spec-build";
import { isOpenSection } from "../../domain/build/spec-result";
import type { ConditionRecord } from "../../domain/build/spec-conditions";
import type { SpecSection } from "../../domain/build/spec-sections";
import { sameContent } from "../../domain/same-content";
import type { BuildTotals, PageView } from "../../jobs/build/spec-page-list";
import { blocksAgain, sectionMarks } from "../../jobs/build/spec-progress";
import type { SpecBuildState } from "../../jobs/build/useSpecBuild";
import { Chevron } from "../icons";
import { plural } from "../text";
import { lookupNames, QuestionTables, SET_TEXT, SetChecks } from "./BuiltSetView";
import { COMPARED_TEXT, ComparedTick } from "./ComparedTick";
import { ReasonStep, type ReasonUse } from "./choice-parts";
import { SPEC_BUILD_TEXT } from "./spec-build-text";
import { TextList } from "./SpecCorrection";
import { itemTexts, oldNoteTexts, SectionRow, setIndex, type SectionRowData } from "./SpecSectionRow";
import { sectionNoteTexts } from "./SpecSectionNotes";

// The one list of pages of a specification build (BU1 of slice 19, artboard A04): one line for each page, with its counts and one state. Its
// sections and its questions are behind the line. The body of a page comes into the DOM at its first opening and then stays, so 40 closed
// pages stay fast, and a page that the person closes keeps the typed words.

export const PAGE_TEXT = {
  list: "Pages of the build",
  states: {
    failed: (count: number) => `${count} failed`,
    "not-started": (count: number) => `${count} not started`,
    running: () => "In progress",
    waiting: () => "Waiting",
    open: (count: number) => plural(count, "open point", "open points"),
    empty: () => "No question",
    "left-out": (count: number) => `${count} left out`,
    compared: () => "Compared by you",
    built: () => "Built",
    "from-start": () => "Not from the specification",
  } satisfies Record<PageView["state"], (count: number) => string>,
  // The state, and then the open points that the number of the state does not have.
  pill: ({ state, count, points }: PageView) => {
    const more = state === "open" ? 0 : points - (state === "failed" || state === "not-started" || state === "empty" ? count : 0);
    return `${PAGE_TEXT.states[state](count)}${more > 0 ? `, ${plural(more, "open point", "open points")}` : ""}`;
  },
  counts: ({ sections, done, questions, columns, conditions }: PageView) =>
    [
      ...(sections.length === 0 ? [] : [done === sections.length ? plural(done, "section", "sections") : `${done} of ${plural(sections.length, "section", "sections")}`]),
      plural(questions, "question", "questions"),
      ...(columns === 0 ? [] : [plural(columns, "column", "columns")]),
      ...(conditions === 0 ? [] : [plural(conditions, "condition", "conditions")]),
    ].join(", "),
  compare: (count: number) => `${plural(count, "point", "points")} of this page ${count === 1 ? "is" : "are"} in the compare with the specification.`,
  toCompare: "Go to the compare",
  leaveOut: (count: number) => (count === 1 ? "Do not build this section" : `Do not build these ${count} sections`),
  noneOpen: "Each section of this page has a result or a reason now, so this reason has no use. Assist keeps your words.",
  empty: "The plan has this page, but no section gave a question to it. Compare its sections with the specification.",
  sectionsOf: (title: string) => `Sections of ${title}`,
  noQuestions: "The page has no question yet.",
  totals: "Size of the build",
} as const;

const TONES: Record<PageView["state"], string> = { failed: "unresolved", "not-started": "unresolved", running: "running", waiting: "", open: "choice", empty: "choice", "left-out": "choice", compared: "matched", built: "matched", "from-start": "" };

// openPoints: the points that the views of the build can count (openPointsOf in spec-outcome.ts).
export function BuildCounts({ totals: { pages, questions, columns, conditions }, openPoints }: { totals: BuildTotals; openPoints: number }) {
  return (
    <ul className="change-tiles build-counts" aria-label={PAGE_TEXT.totals}>
      <Tile count={pages} label={pages === 1 ? "page" : "pages"} />
      <Tile count={questions} label={questions === 1 ? "question" : "questions"} />
      {columns > 0 && <Tile count={columns} label={columns === 1 ? "column of a table" : "columns of tables"} />}
      <Tile count={conditions} label={conditions === 1 ? "condition" : "conditions"} />
      <Tile count={openPoints} label={openPoints === 1 ? "open point" : "open points"} isOpen={openPoints > 0} />
    </ul>
  );
}

const Tile = ({ count, label, isOpen = false }: { count: number; label: string; isOpen?: boolean }) => (
  <li className={`change-tile${isOpen ? " build-counts__open" : ""}`}>
    <strong className="change-tile__n">{count.toLocaleString("en-GB")}</strong> <span className="change-tile__label">{label}</span>
  </li>
);

type Props = {
  spec: SpecBuildState;
  pages: readonly PageView[];
  build: HandOverBuild;
  conditions: readonly ConditionRecord[];
  sections: readonly SpecSection[];
  off: boolean;
  isOpen: (key: string) => boolean;
  onOpen: (key: string, open: boolean) => void;
  onRunAgain: (sectionId: string) => void;
  onCompare: () => void;
  noteOf: (pageId: string | null) => string;
};

// What the body of a page shows, as plain data. open has the sections that wait for a reason of the person.
type PageBody = { rows: readonly SectionRowData[]; open: readonly string[]; note: string; lookups: readonly (readonly [string, string])[]; off: boolean };
type Actions = Pick<Props, "onOpen" | "onRunAgain" | "onCompare"> & { onCompared: SpecBuildState["setCompared"]; onReason: (sectionIds: readonly string[], reason: string | undefined) => void };

export function SpecPageList({ spec, pages, build, conditions, sections, off, isOpen, onOpen, onRunAgain, onCompare, noteOf }: Props) {
  const byId = useMemo(() => new Map(sections.map((section) => [section.id, section])), [sections]);
  const accepted = spec.result?.suggested.added ?? [];
  // The pages that the person or Assist opened. Only they have a body.
  const used = useRef(new Set<string>());
  for (const { key } of pages) if (isOpen(key)) used.current.add(key);
  const bodyOf = usePageBodies({ spec, build, conditions, byId, off });
  // One object for all renders. The actions of a page are then no reason to render it again.
  const latest = useRef<Actions>();
  latest.current = { onOpen, onRunAgain, onCompare, onReason: spec.leaveOut, onCompared: spec.setCompared };
  const [actions] = useState<Actions>(() => ({
    onOpen: (...given) => latest.current?.onOpen(...given),
    onRunAgain: (...given) => latest.current?.onRunAgain(...given),
    onCompare: () => latest.current?.onCompare(),
    onReason: (...given) => latest.current?.onReason(...given),
    onCompared: (...given) => latest.current?.onCompared(...given),
  }));
  return (
    <>
      <ul className="page-rows" aria-label={PAGE_TEXT.list}>
        {pages.map((view) => (
          <PageRow key={view.key} view={view} open={isOpen(view.key)} body={used.current.has(view.key) ? { ...bodyOf(view), note: view.page === undefined ? "" : noteOf(view.page.questionPageId) } : undefined} actions={actions} />
        ))}
      </ul>
      <TextList title={SPEC_BUILD_TEXT.accepted} texts={accepted.map(({ text, sectionId, quote, more = [] }) => [SPEC_BUILD_TEXT.acceptedFor(text, byId.get(sectionId)?.title ?? "", quote), ...more.map((place) => SPEC_BUILD_TEXT.alsoFor(byId.get(place.sectionId)?.title ?? "", place.quote))].join(""))} />
      <p className="compare__note">{SET_TEXT.checks}</p>
      <SetChecks set={build.set} />
    </>
  );
}

type BodyOptions = Pick<Props, "spec" | "build" | "conditions" | "off"> & { byId: ReadonlyMap<string, SpecSection> };

function usePageBodies({ spec, build, conditions, byId, off }: BodyOptions): (view: PageView) => Omit<PageBody, "note"> {
  const set = spec.build?.set ?? build.set;
  const index = useMemo(() => setIndex(set), [set]);
  const lookups = useMemo(() => [...lookupNames(build)], [build]);
  const { given, running, changed } = sectionMarks(spec);
  const titleOf = (sectionId: string) => byId.get(sectionId)?.title ?? sectionId;
  const rowOf = (state: SectionState): SectionRowData[] => {
    const { sectionId } = state;
    const section = byId.get(sectionId);
    if (section === undefined) return [];
    const isRunning = running.includes(sectionId);
    return [
      {
        section,
        state,
        asked: spec.asked?.sections.find((one) => one.sectionId === sectionId)?.items.map(({ text }) => text) ?? [],
        leftOut: spec.leftOutConditions.filter((one) => one.sectionId === sectionId),
        items: itemTexts(state, index, given),
        changedLater: changed.has(sectionId),
        nowTexts: isRunning ? [] : oldNoteTexts(state, spec.corrections),
        openConditions: conditions.filter((record) => record.sectionId === sectionId && record.state === "not-built"),
        running: isRunning,
        notes: sectionNoteTexts(spec, state, isRunning, titleOf),
        cannotRun: state.state === "built" ? !spec.canBuildAgain : blocksAgain(spec, state).length > 0,
        firstStays: spec.firstStays?.sectionId === sectionId ? SPEC_BUILD_TEXT.firstStays[spec.firstStays.why] : undefined,
        given: isOpenSection(state) ? spec.leftOut[sectionId] : undefined,
      },
    ];
  };
  return ({ sections }) => ({ rows: sections.flatMap(rowOf), open: sections.filter((section) => isOpenSection(section) && spec.leftOut[section.sectionId] === undefined).map(({ sectionId }) => sectionId), lookups, off });
}

type RowProps = { view: PageView; open: boolean; body: PageBody | undefined; actions: Actions };

// A result gives new objects for each page. The compare of their content keeps the pages that the result did not change.
const PageRow = memo(function PageRow({ view, open, body, actions }: RowProps) {
  const id = useId();
  const tone = TONES[view.state];
  return (
    <li className={`page-row${tone === "" ? "" : ` page-row--${tone}`}`} aria-label={view.title}>
      <button type="button" className="page-row__head" data-page={view.key} aria-expanded={open} aria-controls={body === undefined ? undefined : id} onClick={() => actions.onOpen(view.key, !open)}>
        <Chevron open={open} size={13} />
        <span className="page-row__title">{view.title}</span>{" "}
        <span className="page-row__counts">{PAGE_TEXT.counts(view)}</span>{" "}
        <span className={`mapping-pill${tone === "" ? "" : ` mapping-pill--${tone}`}`}>{PAGE_TEXT.pill(view)}</span>
      </button>
      {body !== undefined && (
        <div id={id} className="page-row__body" hidden={!open}>
          {view.state === "empty" && <p className="compare__note">{PAGE_TEXT.empty}</p>}
          {view.compare > 0 && (
            <div className="export-row">
              <span className="compare__note">{PAGE_TEXT.compare(view.compare)}</span>
              <button type="button" className="small-button" onClick={actions.onCompare}>
                {PAGE_TEXT.toCompare}
              </button>
            </div>
          )}
          {view.sections.length > 0 && <PageSections title={view.title} body={body} actions={actions} />}
          {view.page === undefined ? (
            view.state !== "empty" && <p className="compare__note">{PAGE_TEXT.noQuestions}</p>
          ) : (
            <>
              <p className="compare__note">{body.note}</p>
              <QuestionTables page={view.page} lookups={new Map(body.lookups)} startsOpen={!view.needsPerson} />
            </>
          )}
          {/* Last, because the person first reads the page. */}
          {view.toCompare !== undefined && <ComparedTick item={view.toCompare} label={COMPARED_TEXT.page} of={view.title} off={body.off} onCompared={actions.onCompared} />}
        </div>
      )}
    </li>
  );
}, sameContent);

const NOT_USED: ReasonUse = { isOpen: false, hasWords: false };

function PageSections({ title, body: { rows, open, off }, actions }: { title: string; body: PageBody; actions: Actions }) {
  // The step for a group stays while its form is open or has words, because a result must not drop typed words.
  const [{ isOpen, hasWords }, setUse] = useState<ReasonUse>(NOT_USED);
  return (
    <>
      <ul className="mapping-list" aria-label={PAGE_TEXT.sectionsOf(title)}>
        {rows.map((row) => (
          <SectionRow key={row.section.id} {...row} off={off} onReason={(reason) => actions.onReason([row.section.id], reason)} onRunAgain={() => actions.onRunAgain(row.section.id)} />
        ))}
      </ul>
      {(open.length > 1 || isOpen || hasWords) && (
        <ReasonStep
          of={open.length === 1 ? `the open section of ${title}` : `the ${open.length} open sections of ${title}`}
          label={PAGE_TEXT.leaveOut(Math.max(1, open.length))}
          disabled={off || open.length === 0}
          onUse={setUse}
          onReason={(reason) => {
            setUse(NOT_USED);
            actions.onReason(open, reason);
          }}
        />
      )}
      {hasWords && open.length === 0 && <p className="compare__note">{PAGE_TEXT.noneOpen}</p>}
    </>
  );
}
