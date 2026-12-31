import { useId, useState, type ReactNode } from "react";
import type { HandOverBuild } from "../../domain/build/hand-over";
import { isOpenSection } from "../../domain/build/spec-result";
import type { ConditionRecord } from "../../domain/build/spec-conditions";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { BuildTotals, PageView } from "../../jobs/build/spec-page-list";
import { blocksAgain, sectionMarks } from "../../jobs/build/spec-progress";
import type { SpecBuildState } from "../../jobs/build/useSpecBuild";
import { Chevron } from "../icons";
import { plural } from "../text";
import { lookupNames, QuestionTables, SET_TEXT, SetChecks } from "./BuiltSetView";
import { ReasonStep } from "./choice-parts";
import { SPEC_BUILD_TEXT } from "./spec-build-text";
import { TextList } from "./SpecCorrection";
import { oldNoteTexts, SectionRow } from "./SpecSectionRow";
import { SectionNotes } from "./SpecSectionNotes";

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
    "left-out": (count: number) => `${count} left out`,
    built: () => "Built",
    "from-start": () => "Not from the specification",
  } satisfies Record<PageView["state"], (count: number) => string>,
  counts: ({ sections, done, questions, columns, conditions }: PageView) =>
    [
      ...(sections.length === 0 ? [] : [done === sections.length ? plural(done, "section", "sections") : `${done} of ${plural(sections.length, "section", "sections")}`]),
      plural(questions, "question", "questions"),
      ...(columns === 0 ? [] : [plural(columns, "column", "columns")]),
      ...(conditions === 0 ? [] : [plural(conditions, "condition", "conditions")]),
    ].join(", "),
  compare: (count: number) => `${plural(count, "point", "points")} of this page ${count === 1 ? "is" : "are"} in the compare with the specification.`,
  toCompare: "Go to the compare",
  leaveOut: (count: number) => `Do not build these ${count} sections`,
  noQuestions: "The page has no question yet.",
  totals: "Size of the build",
} as const;

const TONES: Record<PageView["state"], string> = { failed: "unresolved", "not-started": "unresolved", running: "running", waiting: "", open: "choice", "left-out": "choice", built: "matched", "from-start": "" };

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

export function SpecPageList({ spec, pages, build, conditions, sections, off, isOpen, onOpen, onRunAgain, onCompare, noteOf }: Props) {
  const byId = new Map(sections.map((section) => [section.id, section]));
  const lookups = lookupNames(build);
  const marks = sectionMarks(spec);
  const accepted = spec.result?.suggested.added ?? [];
  return (
    <>
      <ul className="page-rows" aria-label={PAGE_TEXT.list}>
        {pages.map((view) => (
          <PageRow key={view.key} view={view} open={isOpen(view.key)} onOpen={(open) => onOpen(view.key, open)}>
            {() => (
              <>
                {view.compare > 0 && (
                  <div className="export-row">
                    <span className="compare__note">{PAGE_TEXT.compare(view.compare)}</span>
                    <button type="button" className="small-button" onClick={onCompare}>
                      {PAGE_TEXT.toCompare}
                    </button>
                  </div>
                )}
                {view.sections.length > 0 && <PageSections {...{ spec, view, byId, marks, conditions, off, onRunAgain, set: build.set }} />}
                {view.page === undefined ? (
                  <p className="compare__note">{PAGE_TEXT.noQuestions}</p>
                ) : (
                  <>
                    <p className="compare__note">{noteOf(view.page.questionPageId)}</p>
                    <QuestionTables page={view.page} lookups={lookups} startsOpen={!view.needsPerson} />
                  </>
                )}
              </>
            )}
          </PageRow>
        ))}
      </ul>
      <TextList title={SPEC_BUILD_TEXT.accepted} texts={accepted.map(({ text, sectionId, quote, more = [] }) => [SPEC_BUILD_TEXT.acceptedFor(text, byId.get(sectionId)?.title ?? "", quote), ...more.map((place) => SPEC_BUILD_TEXT.alsoFor(byId.get(place.sectionId)?.title ?? "", place.quote))].join(""))} />
      <p className="compare__note">{SET_TEXT.checks}</p>
      <SetChecks set={build.set} />
    </>
  );
}

function PageRow({ view, open, onOpen, children }: { view: PageView; open: boolean; onOpen: (open: boolean) => void; children: () => ReactNode }) {
  const id = useId();
  const [used, setUsed] = useState(open);
  if (open && !used) setUsed(true);
  const tone = TONES[view.state];
  return (
    <li className={`page-row${tone === "" ? "" : ` page-row--${tone}`}`} aria-label={view.title}>
      <button type="button" className="page-row__head" data-page={view.key} aria-expanded={open} aria-controls={used ? id : undefined} onClick={() => onOpen(!open)}>
        <Chevron open={open} size={13} />
        <span className="page-row__title">{view.title}</span>{" "}
        <span className="page-row__counts">{PAGE_TEXT.counts(view)}</span>{" "}
        <span className={`mapping-pill${tone === "" ? "" : ` mapping-pill--${tone}`}`}>{PAGE_TEXT.states[view.state](view.count)}</span>
      </button>
      {used && (
        <div id={id} className="page-row__body" hidden={!open}>
          {children()}
        </div>
      )}
    </li>
  );
}

type SectionsProps = Pick<Props, "spec" | "conditions" | "off" | "onRunAgain"> & { view: PageView; byId: ReadonlyMap<string, SpecSection>; marks: ReturnType<typeof sectionMarks>; set: HandOverBuild["set"] };

function PageSections({ spec, view, byId, marks: { given, running, changed }, conditions, off, onRunAgain, set }: SectionsProps) {
  const { leftOut, leaveOut } = spec;
  const open = view.sections.filter((section) => isOpenSection(section) && leftOut[section.sectionId] === undefined).map(({ sectionId }) => sectionId);
  return (
    <>
      <ul className="mapping-list" aria-label={`Sections of ${view.title}`}>
        {view.sections.map((state) => {
          const section = byId.get(state.sectionId);
          const isRunning = running.includes(state.sectionId);
          return (
            section && (
              <SectionRow
                key={state.sectionId}
                section={section}
                state={state}
                asked={spec.asked?.sections.find(({ sectionId }) => sectionId === state.sectionId)?.items.map(({ text }) => text) ?? []}
                leftOut={spec.leftOutConditions.filter(({ sectionId }) => sectionId === state.sectionId)}
                set={spec.build?.set ?? set}
                withOptions={given}
                changedLater={changed.has(state.sectionId)}
                nowTexts={isRunning ? [] : oldNoteTexts(state, spec.corrections)}
                openConditions={conditions.filter((record) => record.sectionId === state.sectionId && record.state === "not-built")}
                running={isRunning}
                notes={<SectionNotes spec={spec} state={state} running={isRunning} titleOf={(sectionId) => byId.get(sectionId)?.title ?? sectionId} />}
                off={off}
                cannotRun={state.state === "built" ? !spec.canBuildAgain : blocksAgain(spec, state).length > 0}
                firstStays={spec.firstStays?.sectionId === state.sectionId ? SPEC_BUILD_TEXT.firstStays[spec.firstStays.why] : undefined}
                given={isOpenSection(state) ? leftOut[state.sectionId] : undefined}
                onReason={(reason) => leaveOut([state.sectionId], reason)}
                onRunAgain={() => onRunAgain(state.sectionId)}
              />
            )
          );
        })}
      </ul>
      {open.length > 1 && <ReasonStep of={`the ${open.length} open sections of ${view.title}`} label={PAGE_TEXT.leaveOut(open.length)} disabled={off} onReason={(reason) => leaveOut(open, reason)} />}
    </>
  );
}
