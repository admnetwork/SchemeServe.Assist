import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { EnvironmentName } from "../../domain/environments";
import type { MappingChoice } from "../../domain/bundle/mapping";
import { sourceSchemeName } from "../../domain/bundle/origin";
import { splitLookups, ZIP_READ_MAX_BYTES } from "../../domain/bundle/read";
import { SETTINGS_ACCESS_TEXT } from "../../domain/bundle/settings-access";
import type { BuiltFileKind, Manifest } from "../../domain/bundle/types";
import { fileDocument } from "../../domain/office/file-document";
import { sizeText } from "../../jobs/export/words";
import { withQuestionMapped, withQuestionRenamed, withUnitsLeftOut } from "../../jobs/import/edits";
import { problemView, REFUSAL_TEXT } from "../../jobs/import/problem-words";
import type { ImportChecked } from "../../jobs/import/useImport";
import { useImportChoices, type ImportChoicesInput } from "../../jobs/import/useImportChoices";
import { blockedText, bundleLine, countsList, cutText, IMPORT_RESULT_TEXT, importTitle, newMapQuestion, openKindsText, refusedBundleText, reviewLine, RUN_END_TEXT, runEnd, splitText, targetLine } from "../../jobs/import/words";
import { closeImportQuestion, loadImportQuestion, loadNamesFiles, type ImportWork } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import { Chevron, JobIcon, StageIcon } from "../icons";
import { LoopStrip, type Stage } from "../Proposal";
import { ViewFiles } from "../parts/FileViewer";
import { LeaveBox } from "../parts/LeaveBox";
import { focusTitle, PanelHeader } from "../parts/PanelHeader";
import { useDropZone } from "../parts/useDropZone";
import { WorkingLine } from "../parts/WorkingLine";
import { plural } from "../text";
import { AddedPagesReview } from "./AddedPagesReview";
import { Card, type CardFold } from "./Card";
import { EXPORT_PANEL_TEXT } from "./ExportPanel";
import { EarlierLeftOut, ImportProposal } from "./ImportProposal";
import { ImportMapPart } from "./ImportRunResult";
import { MappingReview } from "./MappingReview";
import { QuestionMapReview } from "./QuestionMapReview";
import { RuleMatchReview } from "./RuleMatchReview";
import { TargetChoice } from "./TargetChoice";
import { useStepFold } from "./useStepFold";

// The import panel, slice 7 Task 6. Artboards E07 (entry and drop), E08 (bundle refused), and E09 (bundle summary).
// The person drops a zip or the JSON files of a bundle. Assist checks the whole bundle against its manifest. A whole
// bundle shows its source, cut, counts, and batches. Each problem shows with what to do, and blocks the next step.
// "Map to <env>" opens the mapping review of Task 7 (MappingReview.tsx). "Build the proposal" opens the import proposal
// of Task 8 (ImportProposal.tsx) under it. The proposal builds again on each choice and each edit. With a runner
// (Task 10), the person's Confirm runs the steps of the proposal. Nothing else writes.
// LoopWorkspace offers the panel only in a session that can write.
// Task 12: the person can load manifest.json with only the batch files to run now. A loaded batch whose earlier batch
// is neither loaded nor done in the import map shows as a problem that names each missing batch file. The person can
// load the import map file of an earlier session. The proposal then adds to the scheme that the map records.
// Slice 2a Task 18: a section list at the top links to each part. The import map has a fixed section. "Close this import"
// drops the bundle and the kept choices. It asks first when the person made choices or edits. It writes nothing.
// Slice 19 Task 8: each finished step folds to one line. The next step then has the focus. The import map shows only when
// a map exists, and the load of a map file is in the drop zone.

export const IMPORT_TEXT = {
  ...IMPORT_RESULT_TEXT,
  dropTitle: "Drop a bundle here: a zip, or its JSON files",
  dropLead: "Assist checks the whole bundle against its manifest, then maps each reference to this environment by name. Nothing is written until you press Confirm.",
  choose: "Choose a file",
  kinds: `A zip from an export, or manifest.json with its batch files. Assist loads a zip whose files have a total size of up to ${ZIP_READ_MAX_BYTES / (1024 * 1024)} MB. Load a larger bundle as its JSON files. Assist does not check summary.md.`,
  later: "For a later batch, load manifest.json with only the batch files to run now. Assist skips each batch that the import map records as done.",
  mapNeedsBundle: "An import map of an earlier run needs its bundle. Load its bundle first.",
  again: "Load another bundle, or an import map",
  mapLead: "Assist reads the import map of this bundle and environment from this browser. On another browser or machine, load the import map file that you downloaded after an earlier run.",
  onlyLoaded: "Import only these batches",
  readAgain: "Read again",
  startNewMap: "Start a new import map",
  confirmNewMap: "Confirm: forget this import map in this browser",
  cancel: "Cancel",
  onlyLoadedNote: "The batch files that are not loaded stay out of this import. A later import can add them to the same scheme.",
  mapLoad: "Load an import map",
  refusedTitle: "Assist cannot use this bundle",
  blocks: "Blocks the next step",
  fromManifest: "From manifest.json",
  cut: "Cut",
  counts: "Counts",
  batches: "Batches",
  // Slice 2a Task 18: the section list, the place of the import map, and Close.
  sections: "Sections of this import",
  mapPlace: "Import map",
  close: "Close this import",
} as const;

// The name of each section in the section list, in the order of the page.
const SECTION_TEXT = {
  bundle: "Bundle",
  target: "Target scheme",
  review: "Mapping review",
  ruleMatch: "Rule match",
  questions: "Question names",
  pages: "New pages",
  proposal: "Import proposal",
  problems: "Problems in the bundle",
  map: IMPORT_TEXT.mapPlace,
  drop: "Load a bundle",
} as const;

type SectionKey = keyof typeof SECTION_TEXT;

// A link of the section list moves the focus to the first heading of its section, or to the section when it has none.
// Each section heading and the drop zone have tabIndex -1 in their markup, so that they can take the focus.
function goToSection(event: MouseEvent<HTMLAnchorElement>, id: string) {
  const section = document.getElementById(id);
  if (!section) return;
  event.preventDefault();
  (section.querySelector<HTMLElement>("h2") ?? section).focus();
}

const BUILT_FILE_KIND_TEXT: Readonly<Record<BuiltFileKind, string>> = { acturis: "Acturis workbook", specification: "Specification" };

function timeText(readAt: string): string {
  const date = new Date(readAt);
  if (Number.isNaN(date.getTime())) return readAt;
  return date.toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
}

// Slice 10 Task 3: the role check at load. `count` is the number of scheme settings that need the person's choice.
type SettingsChoice = { count: number; chosen: boolean; onChoose: (chosen: boolean) => void };

// The rows that say where the bundle comes from. A built bundle has no source environment, source scheme, or
// question-set version (slice 11 Task 9).
function fromFacts({ source, origin }: Manifest): [string, string, boolean][] {
  if (origin) {
    return [
      ["Origin", `Built from ${origin.file}`, false],
      ["File kind", BUILT_FILE_KIND_TEXT[origin.fileKind], false],
      ["Reference bundle", origin.reference?.bundleId ?? "None", origin.reference !== undefined],
      ["Built", timeText(origin.builtAt), false],
    ];
  }
  return [
    ["Source environment", source.environment, false],
    ["Source scheme", `${source.schemeName}, source id ${String(source.schemeId)}`, false],
    ["Question-set version", source.questionSetVersion === "saved" ? "Saved" : "Published", false],
    ["Exported", timeText(source.readAt), false],
  ];
}

type Subset = { all: boolean; notLoaded: readonly string[]; chosen: boolean; onChoose: (chosen: boolean) => void };

function BundleSummary({
  manifest,
  environment,
  onMap,
  reading,
  subset,
  settings,
  fold,
}: {
  manifest: Manifest;
  environment: EnvironmentName;
  onMap: (event: MouseEvent<HTMLButtonElement>) => void;
  reading: boolean;
  subset: Subset;
  settings?: SettingsChoice;
  fold: CardFold | undefined;
}) {
  const chooseId = useId();
  const settingsId = useId();
  const nextNoteId = useId();
  const split = splitLookups(manifest);
  const facts: [string, string, boolean][] = [
    ["Bundle id", manifest.bundleId, true],
    ...fromFacts(manifest),
    ["Format version", String(manifest.format.version), true],
  ];
  return (
    <Card title={`Bundle of ${sourceSchemeName(manifest)}`} fold={fold}>
      {subset.all ? (
        <p className="banner banner--all-done">{IMPORT_TEXT.whole}</p>
      ) : (
        <p className="banner">{`${IMPORT_TEXT.subset} ${subset.notLoaded.length > 0 ? IMPORT_TEXT.notLoaded(subset.notLoaded) : IMPORT_TEXT.restDone}`}</p>
      )}
      {subset.notLoaded.length > 0 && (
        <div className="export-row">
          <input id={chooseId} name="import-only-loaded" type="checkbox" checked={subset.chosen} onChange={(event) => subset.onChoose(event.target.checked)} />
          <label htmlFor={chooseId}>{IMPORT_TEXT.onlyLoaded}</label>
          <span className="compare__note">{IMPORT_TEXT.onlyLoadedNote}</span>
        </div>
      )}
      <div className="export-flags">
        <span className="export-flags__item export-flags__item--warning">
          <JobIcon name="person" size={12} />
          <span className="export-panel__flag export-panel__flag--warning">{EXPORT_PANEL_TEXT.names}</span>
        </span>
      </div>
      <h3 className="export-card__label">{IMPORT_TEXT.fromManifest}</h3>
      <dl className="import-facts import-facts--box">
        {facts.map(([term, value, mono]) => (
          <div key={term} className="import-facts__row">
            <dt>{term}</dt>
            <dd className={mono ? "mono" : undefined}>{value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="export-card__label">{IMPORT_TEXT.cut}</h3>
      <p className="compare__note">{cutText(manifest)}</p>
      <h3 className="export-card__label">{IMPORT_TEXT.counts}</h3>
      <ul className="import-counts" aria-label={IMPORT_TEXT.counts}>
        {countsList(manifest).map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
      <h3 className="export-card__label">{IMPORT_TEXT.batches}</h3>
      <div className="export-table">
        <table aria-label={IMPORT_TEXT.batches}>
          <thead>
            <tr>
              <th scope="col">{EXPORT_PANEL_TEXT.batchFile}</th>
              <th scope="col" className="export-table__number">
                {EXPORT_PANEL_TEXT.batchUnits}
              </th>
              <th scope="col" className="export-table__number">
                {EXPORT_PANEL_TEXT.batchSize}
              </th>
              <th scope="col">{EXPORT_PANEL_TEXT.batchDepends}</th>
            </tr>
          </thead>
          <tbody>
            {manifest.batches.map((batch) => (
              <tr key={batch.file}>
                <td className="mono">{batch.file}</td>
                <td className="export-table__number mono">{batch.unitCount}</td>
                <td className="export-table__number mono">{sizeText(batch.bytes)}</td>
                <td className="mono">{batch.dependsOn.length === 0 ? "-" : batch.dependsOn.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {split.length === 0 ? (
        <p className="compare__note">{IMPORT_TEXT.noSplit}</p>
      ) : (
        split.map((group) => (
          <p key={String(group.sourceId)} className="compare__note">
            {splitText(group)}
          </p>
        ))
      )}
      {settings && settings.count > 0 && (
        <>
          <p className="export-panel__flag export-panel__flag--warning">{SETTINGS_ACCESS_TEXT.load(settings.count)}</p>
          <div className="export-row">
            <input id={settingsId} name="import-without-settings" type="checkbox" checked={settings.chosen} onChange={(event) => settings.onChoose(event.target.checked)} />
            <label htmlFor={settingsId}>{SETTINGS_ACCESS_TEXT.choose}</label>
          </div>
          <p className="compare__note">{settings.chosen ? SETTINGS_ACCESS_TEXT.chosen(settings.count) : SETTINGS_ACCESS_TEXT.stop}</p>
        </>
      )}
      <div className="export-row">
        <button type="button" className="primary-button" disabled={reading} aria-describedby={nextNoteId} onClick={onMap}>
          Map to {environment}
        </button>
        <span id={nextNoteId} className="compare__note import-map-note">
          {`Assist reads the insurers and the lookups of ${environment}, maps each reference by name, and writes nothing.`}
        </span>
      </div>
    </Card>
  );
}

function ProblemList({ checked }: { checked: ImportChecked }) {
  const titleId = useId();
  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title" tabIndex={-1}>
        {IMPORT_TEXT.refusedTitle}
      </h2>
      <p className="compare__note">
        {refusedBundleText(checked)}
      </p>
      <ProblemRows checked={checked} tag={IMPORT_TEXT.blocks} />
    </section>
  );
}

// The problems of a bundle. The reference step of a build shows them too (slice 11 Task 15).
export function ProblemRows({ checked, tag }: { checked: Pick<ImportChecked, "files" | "check" | "format">; tag?: string }) {
  return (
    <ul className="import-problems">
      {checked.check.problems.map((problem, index) => {
        const view = problemView(problem, checked);
        return (
          <li key={index} className={tag !== undefined ? "import-problem import-problem--box" : "import-problem"} aria-label={view.title}>
            <div className="import-problem__head">
              {tag !== undefined && <StageIcon state="stopped" />}
              {tag !== undefined && <span className="import-problem__tag">{tag}</span>}
              <span className="import-problem__title">{view.title}</span>
              {view.file && <span className="mono import-problem__file">{view.file}</span>}
            </div>
            <p className="import-problem__detail">{view.detail}</p>
          </li>
        );
      })}
    </ul>
  );
}

// The parts of the drop zone that a loaded bundle folds away. The zone still takes a file that the person drops on it.
function DropBody({ id, isHidden, children }: { id: string; isHidden: boolean; children: ReactNode }) {
  return (
    <div id={id} className="import-drop__body" hidden={isHidden}>
      {children}
    </div>
  );
}

export type ImportPanelProps = ImportChoicesInput & {
  onLoad: (files: File[]) => void;
  onMap: () => void;
  onChoose: (key: string, choice: MappingChoice | undefined) => void;
  // Load the import map file of an earlier session (Task 12).
  onLoadMap?: (file: File) => void;
  // Told the work of the person in this panel, so that the page asks before a click drops it (slice 19 Task 24).
  onWork?: (work: ImportWork | undefined) => void;
  // False when browser storage does not have the choices.
  areChoicesKept?: () => boolean;
};

export function ImportPanel({ onLoad, onMap, onChoose, onLoadMap, onWork, areChoicesKept, ...input }: ImportPanelProps) {
  const { environment, state, mapping, runner, target } = input;
  const job = useImportChoices(input);
  const { checked, manifest: whole, plan, edits, setEdits, review, targetScheme, fixedId, earlier, runGoing, schemeGone } = job;
  const heading = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const { over, zone } = useDropZone(take);
  // The person pressed Start a new import map after the scheme of the map was not on the target. Confirm forgets it.
  const [forgetting, setForgetting] = useState(false);
  // Slice 2a Task 18: Close asks first when the person has work in the import. A new load and a run that starts drop the
  // question. The person then presses Close again.
  const leaving = useLeave();
  const { stay } = leaving;
  useEffect(() => stay(), [state, runGoing, stay]);
  // The control that has the focus again after "Stay here".
  const asker = useRef<HTMLElement | null>(null);
  const { work } = job;
  useLayoutEffect(() => onWork?.(work));
  useLayoutEffect(() => () => onWork?.(undefined), [onWork]);
  const sectionBase = useId();
  const sectionId = (key: SectionKey) => `${sectionBase}${key}`;
  const closeNoteId = useId();
  const dropBodyId = useId();
  const mapInput = useRef<HTMLInputElement>(null);
  const mapInputId = useId();
  const mapLeadId = useId();
  // The import map file must be of the loaded bundle, so the bundle loads first.
  const canLoadMap = checked?.check.manifest !== undefined;

  // The focus goes to the heading when the panel opens, so a keyboard user starts at the top of the panel.
  useEffect(() => {
    focusTitle(heading.current);
  }, []);

  function take(files: FileList | null) {
    if (state.status === "checking") return;
    // The list of the input is empty after the choice, so the question keeps the files.
    const list = files ? Array.from(files) : [];
    asker.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    leaving.ask(runGoing ? undefined : loadImportQuestion({ ...work, kept: areChoicesKept?.() ?? true }), () => {
      // Without a question that names the files, the person agreed to nothing.
      if (!runGoing && loadNamesFiles(work) > 0) job.agreeToLoad();
      onLoad(list);
    });
  }

  const title = importTitle(runner?.state, plan !== undefined, job.run?.isPlanOfRun ?? false);
  const ended = runEnd(runner?.state);
  const refused = state.status === "refused";
  // The loop strip of E08 and E09. Load ends with the check. Act and Apply wait for the mapping review (Task 7).
  const loadStatus =
    state.status === "checking"
      ? "checking the files"
      : checked
        ? whole
          ? "bundle loaded"
          : plural(checked.check.problems.length, "problem in the bundle", "problems in the bundle")
        : "no bundle loaded";
  const reviewed = job.shown && review;
  const isReviewShown = Boolean(whole && reviewed && mapping.status === "ready");
  const actStatus = plan
    ? `${plural(plan.steps.length, "step", "steps")} drafted`
    : reviewed
      ? blockedText(reviewed)
      : mapping.status === "reading"
        ? "reading the target"
        : "not started";
  const stages: Stage[] = [
    { name: "Load", status: loadStatus, done: whole !== undefined, current: !whole },
    { name: "Act", status: actStatus, done: plan !== undefined, current: whole !== undefined && plan === undefined, state: reviewed && reviewed.counts.unresolved + reviewed.counts.choice > 0 ? "blocked" : undefined },
    {
      name: "Apply",
      status:
        runner?.state.status === "running"
          ? "running"
          : ended
            ? RUN_END_TEXT[ended]
            : plan
              ? job.ready
                ? runner
                  ? "ready"
                  : "ready, Confirm writes nothing yet"
                : "blocked"
              : "nothing to apply",
      done: ended === "finished",
      current: plan !== undefined,
      state: runner?.state.status === "running" ? "busy" : ended === "stopped" ? "stopped" : plan && !job.ready ? "blocked" : undefined,
    },
  ];
  // The parts that show, in the order of the page. The section list links to each one.
  const shows: Record<SectionKey, boolean> = {
    bundle: Boolean(whole && checked),
    target: Boolean(whole && checked && target),
    review: isReviewShown,
    ruleMatch: Boolean(plan?.ruleMatch),
    questions: Boolean(plan?.questions && targetScheme),
    pages: Boolean(plan?.addedPages && plan.addedPages.clashes.length > 0 && targetScheme),
    proposal: Boolean(plan && job.targetInsurers),
    problems: Boolean(checked && !whole),
    map: Boolean((job.shownMap && runner) || earlier),
    drop: true,
  };
  const sections = (Object.keys(SECTION_TEXT) as SectionKey[]).filter((key) => shows[key]);
  const isWhole = whole !== undefined && checked !== undefined && whole.batches.every(({ file }) => checked.files.has(file));
  const needsBatches = job.notLoaded.length > 0 && !job.onlyLoaded;
  const isBuilt = plan !== undefined;
  const openText = job.shown && openKindsText(job.shown);
  const { fold: bundleFold, close: closeBundle } = useStepFold({
    canFold: isReviewShown,
    startsFolded: isReviewShown,
    isHeld: needsBatches || (job.settings.count > 0 && !job.settings.chosen),
    line: whole && checked ? bundleLine(whole, checked.files, job.settings.chosen ? job.settings.count : 0) : "",
  });
  const { fold: targetFold, close: closeTarget } = useStepFold({ canFold: isReviewShown && (!job.existingMode || targetScheme !== undefined), line: targetLine(targetScheme, job.continued) });
  const { fold: reviewFold, open: openReview, close: closeReview } = useStepFold({
    canFold: isBuilt,
    line: job.shown ? reviewLine(job.shown, environment, job.importMapKeys) : "",
    problem: openText,
  });
  // The zone stays open while it can hold the answer: a problem, a batch file that is not loaded, or a map that did not load.
  const mapNote = runner?.mapFile;
  const { fold: dropFold, close: closeDrop } = useStepFold({ canFold: whole !== undefined, startsFolded: whole !== undefined, isHeld: needsBatches || mapNote?.ok === false, line: "" });

  // The next step gets the focus. A step that ends while the person works in it stays open.
  const bundleBox = useRef<HTMLDivElement>(null);
  const reviewBox = useRef<HTMLDivElement>(null);
  const proposalBox = useRef<HTMLDivElement>(null);
  const dropBox = useRef<HTMLDivElement>(null);
  const goesToReview = useRef(false);
  const goesToProposal = useRef(false);
  const wasWhole = useRef(whole);
  useEffect(() => {
    if (wasWhole.current === whole) return;
    wasWhole.current = whole;
    if (!whole) return;
    closeDrop();
    // A person who went on to another control while Assist checks the files keeps the focus there.
    const { activeElement } = document;
    if (!activeElement || activeElement === document.body || activeElement === heading.current || dropBox.current?.contains(activeElement)) bundleBox.current?.querySelector("h2")?.focus();
  }, [whole, closeDrop]);
  useEffect(() => {
    if (!isReviewShown) return;
    if (goesToReview.current) reviewBox.current?.querySelector("h2")?.focus();
    goesToReview.current = false;
    if (!bundleBox.current?.contains(document.activeElement)) closeBundle();
  }, [isReviewShown, closeBundle]);
  useEffect(() => {
    if (!isBuilt || !goesToProposal.current) return;
    goesToProposal.current = false;
    proposalBox.current?.querySelector("h2")?.focus();
  }, [isBuilt]);
  // The box of the open problems in the proposal goes to the mapping review.
  const [asksReview, setAsksReview] = useState(false);
  useEffect(() => {
    if (!asksReview) return;
    setAsksReview(false);
    reviewBox.current?.querySelector("h2")?.focus();
  }, [asksReview]);
  // A person who went on to another control while Assist reads keeps the focus there.
  const mapToTarget = (event: MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    goesToReview.current = true;
    const forget = ({ target: next }: FocusEvent) => {
      if (next !== button) goesToReview.current = false;
      document.removeEventListener("focusin", forget);
    };
    document.addEventListener("focusin", forget);
    onMap();
  };
  const close = () => {
    if (runGoing) return;
    job.close();
    focusTitle(heading.current);
  };
  const zoneClass = ["submission-drop__zone import-drop", dropFold?.open === false && "import-drop--folded", over && "submission-drop__zone--over", refused && "submission-drop__zone--refused"].filter(Boolean).join(" ");

  return (
    <article className="proposal compare export-panel">
      <PanelHeader>
        <h1 ref={heading} className="proposal__title" tabIndex={-1}>
          {title}
        </h1>
        <LoopStrip stages={stages} />
        {job.canClose && (
          <div className="export-row">
            <button
              type="button"
              className="small-button"
              disabled={runGoing}
              {...(runGoing ? { "aria-describedby": closeNoteId } : {})}
              onClick={(event) => {
                asker.current = event.currentTarget;
                if (!runGoing) leaving.ask(closeImportQuestion(work, IMPORT_TEXT.closeLead), close);
              }}
            >
              {IMPORT_TEXT.close}
            </button>
            {runGoing && (
              <span id={closeNoteId} className="compare__note">
                {IMPORT_TEXT.closeOff}
              </span>
            )}
          </div>
        )}
      </PanelHeader>
      <LeaveBox leaving={leaving} opener={asker} onNoOpener={() => focusTitle(heading.current)} />
      <nav aria-label={IMPORT_TEXT.sections}>
        <ul className="import-sections">
          {sections.map((key) => (
            <li key={key}>
              <a href={`#${sectionId(key)}`} onClick={(event) => goToSection(event, sectionId(key))}>
                {SECTION_TEXT[key]}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {state.status === "checking" && (
        <WorkingLine text={IMPORT_TEXT.checking} className="compare__note" />
      )}
      {shows.bundle && whole && checked && (
        <div id={sectionId("bundle")} ref={bundleBox} className="import-section">
          <BundleSummary
            manifest={whole}
            environment={environment}
            onMap={mapToTarget}
            fold={bundleFold}
            reading={mapping.status === "reading"}
            subset={{ all: isWhole, notLoaded: job.notLoaded, chosen: job.onlyLoaded, onChoose: job.chooseOnlyLoaded }}
            settings={job.settings}
          />
        </div>
      )}
      {shows.target && target && (
        <div id={sectionId("target")} className="import-section">
          <TargetChoice
            fold={targetFold}
            environment={environment}
            mode={job.existingMode ? "existing" : "new"}
            onMode={job.chooseTarget}
            continued={job.continued}
            {...(fixedId !== undefined ? { fixedId } : {})}
            search={target.search}
            onFind={(text) => void target.find(text)}
            onPick={(id) => void target.readScheme(id)}
            read={target.read}
            onReadAgain={() => {
              if (target.read) void target.readScheme(target.read.schemeId);
            }}
            hasRules={whole?.units.some(({ kind }) => kind === "rule") ?? true}
          />
        </div>
      )}
      {whole && mapping.status === "reading" && (
        <WorkingLine text={`Assist is reading the insurers and the lookups of ${environment}.`} className="compare__note" />
      )}
      {whole && mapping.status === "failed" && (
        <p className="error" role="alert">
          {mapping.reason}
        </p>
      )}
      {shows.review && whole && job.shown && (
        <div id={sectionId("review")} ref={reviewBox} className="import-section">
          <MappingReview
            schemeName={sourceSchemeName(whole)}
            {...(whole.source ? { sourceEnvironment: whole.source.environment } : {})}
            environment={environment}
            review={job.shown}
            insurers={job.offered.insurers}
            lookups={job.offered.lookups}
            {...(job.offered.templates ? { templates: job.offered.templates } : {})}
            mappedTemplates={job.mappedTemplates}
            importMapKeys={job.importMapKeys}
            onChoose={onChoose}
            fold={reviewFold}
            {...(job.buildOff
              ? { buildOff: job.buildOff }
              : {
                  onBuild: () => {
                    // The press ends the target and the review. A review with an open item stays open.
                    closeTarget();
                    if (openText === undefined) closeReview();
                    // A press with a proposal on the page has the proposal as its next step too.
                    if (isBuilt) proposalBox.current?.querySelector("h2")?.focus();
                    else goesToProposal.current = true;
                    job.build();
                  },
                })}
          />
        </div>
      )}
      {schemeGone && (
        <div className="export-row">
          <p className="error" role="alert">
            {(schemeGone.existing ? IMPORT_TEXT.targetGone : IMPORT_TEXT.schemeGone)(schemeGone.id, environment)}
          </p>
          {runner &&
            (forgetting ? (
              <>
                <button
                  type="button"
                  className="small-button"
                  disabled={runner.state.status === "running"}
                  onClick={() => {
                    setForgetting(false);
                    job.startNewMap();
                  }}
                >
                  {IMPORT_TEXT.confirmNewMap}
                </button>
                <button type="button" className="small-button" onClick={() => setForgetting(false)}>
                  {IMPORT_TEXT.cancel}
                </button>
              </>
            ) : (
              <button type="button" className="small-button" disabled={runner.state.status === "running"} onClick={() => setForgetting(true)}>
                {IMPORT_TEXT.startNewMap}
              </button>
            ))}
          {forgetting && <p className="compare__note">{newMapQuestion(work.ratingFiles, plan !== undefined)}</p>}
        </div>
      )}
      {job.laterFailed && (
        <div className="export-row">
          <p className="error" role="alert">
            {job.laterFailed.reason}
          </p>
          {job.laterFailed.readAgain && (
            <button type="button" className="small-button" onClick={job.laterFailed.readAgain}>
              {IMPORT_TEXT.readAgain}
            </button>
          )}
        </div>
      )}
      {plan?.ruleMatch && plan.ruleMatch.rows.length > 0 && (
        <div id={sectionId("ruleMatch")} className="import-section">
          <RuleMatchReview
            match={plan.ruleMatch}
            edits={edits}
            onEdit={setEdits}
            reads={job.ruleReads}
            {...(job.readRulesAgain ? { onReadAgain: job.readRulesAgain } : {})}
          />
        </div>
      )}
      {plan?.questions && targetScheme && (
        <div id={sectionId("questions")} className="import-section">
          <QuestionMapReview
            schemeId={targetScheme.schemeId}
            rows={plan.questions.rows}
            published={targetScheme.published ?? []}
            onMap={(name, to) => setEdits(withQuestionMapped(edits, targetScheme.schemeId, name, to))}
            onLeaveOut={(keys) => setEdits(withUnitsLeftOut(edits, keys))}
          />
        </div>
      )}
      {plan?.addedPages && plan.addedPages.clashes.length > 0 && targetScheme && (
        <div id={sectionId("pages")} className="import-section">
          <AddedPagesReview
            schemeId={targetScheme.schemeId}
            clashes={plan.addedPages.clashes}
            onRename={(name, newName) => setEdits(withQuestionRenamed(edits, targetScheme.schemeId, name, newName))}
            onLeaveOut={(keys) => setEdits(withUnitsLeftOut(edits, keys))}
          />
        </div>
      )}
      {plan && job.targetInsurers && (
        <div id={sectionId("proposal")} ref={proposalBox} className="import-section">
          <ImportProposal
            plan={plan}
            issues={job.issues}
            environment={environment}
            targetInsurers={job.targetInsurers}
            edits={edits}
            onEdit={setEdits}
            {...(review ? { mappings: review.mappings } : {})}
            onChoose={onChoose}
            lists={job.offered}
            onOpenReview={() => {
              openReview();
              setAsksReview(true);
            }}
            mapApart
            records={job.records}
            targetSet={job.targetSet}
            {...(earlier ? { earlier } : {})}
            {...(job.run ? { run: job.run } : {})}
          />
        </div>
      )}
      {checked && !whole && (
        <div id={sectionId("problems")} className="import-section">
          <ProblemList checked={checked} />
        </div>
      )}
      {shows.map && (
        <div id={sectionId("map")} className="import-section">
          <Card title={IMPORT_TEXT.mapPlace}>
            {job.shownMap && runner && (
              <ImportMapPart map={job.shownMap} saved={runner.saved} running={runner.state.status === "running"} waitingFiles={work.ratingFiles} isProposalOpen={plan !== undefined} onDownload={runner.download} {...(schemeGone ? {} : { onForget: job.startNewMap })} />
            )}
            {earlier && <EarlierLeftOut {...earlier} />}
          </Card>
        </div>
      )}
      {checked && checked.files.size > 0 && (
        <ViewFiles
          names={[...checked.files.keys()]}
          open={(name) => {
            const content = checked.files.get(name);
            return content && fileDocument({ name, type: "application/json", content, place: "import-bundle" });
          }}
        />
      )}
      <div
        id={sectionId("drop")}
        ref={dropBox}
        tabIndex={-1}
        role="group"
        aria-label="Bundle drop"
        className={zoneClass}
        {...zone}
      >
        {dropFold && (
          <button type="button" className="export-link" aria-expanded={dropFold.open} aria-controls={dropBodyId} aria-label={`${dropFold.open ? "Hide" : "Show"} ${IMPORT_TEXT.again}`} onClick={dropFold.toggle}>
            <Chevron open={dropFold.open} size={13} />
            {IMPORT_TEXT.again}
          </button>
        )}
        <DropBody id={dropBodyId} isHidden={dropFold?.open === false}>
          <span className="import-drop__icon">
            <JobIcon name="page" size={32} />
          </span>
          <span className="submission-drop__title">{IMPORT_TEXT.dropTitle}</span>
          <p className="submission-drop__text">{IMPORT_TEXT.dropLead}</p>
          <div className="submission-drop__buttons">
            <button type="button" className="small-button import-drop__button" disabled={state.status === "checking"} onClick={() => fileInput.current?.click()}>
              {IMPORT_TEXT.choose}
            </button>
            {onLoadMap && (
              <button type="button" className="small-button import-drop__button" disabled={!canLoadMap} aria-describedby={mapLeadId} onClick={() => mapInput.current?.click()}>
                {IMPORT_TEXT.mapLoad}
              </button>
            )}
          </div>
          <div className="import-drop__notes">
            {onLoadMap && (
              <p id={mapLeadId} className="submission-drop__small">
                {canLoadMap ? IMPORT_TEXT.mapLead : IMPORT_TEXT.mapNeedsBundle}
              </p>
            )}
            <p className="submission-drop__small">{IMPORT_TEXT.kinds}</p>
            <p className="submission-drop__small">{IMPORT_TEXT.later}</p>
            <p className="submission-drop__small">{EXPORT_PANEL_TEXT.names}</p>
          </div>
        </DropBody>
        <label htmlFor={inputId} className="visually-hidden">
          Bundle files
        </label>
        <input
          id={inputId}
          name="bundle-files"
          ref={fileInput}
          type="file"
          multiple
          accept=".zip,.json,.md,application/zip,application/json,text/markdown"
          hidden
          onChange={(event) => {
            take(event.target.files);
            event.target.value = "";
          }}
        />
        {onLoadMap && (
          <>
            <label htmlFor={mapInputId} className="visually-hidden">
              Import map file
            </label>
            <input
              id={mapInputId}
              name="import-map-file"
              ref={mapInput}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onLoadMap(file);
                event.target.value = "";
              }}
            />
          </>
        )}
        {mapNote && canLoadMap && (
          <p className={mapNote.ok ? "submission-drop__small" : "error"} role={mapNote.ok ? "status" : "alert"}>
            {mapNote.text}
          </p>
        )}
        {refused && (
          <p className="error" role="alert">
            {REFUSAL_TEXT[state.refusal]}
          </p>
        )}
      </div>
    </article>
  );
}
