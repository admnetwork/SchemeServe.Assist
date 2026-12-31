import { memo, useEffect, useId, useMemo, useRef, useState } from "react";
import type { SpecBuild } from "../../domain/build/spec-build";
import { downloadFile } from "../../jobs/download";
import { handOver, suggestedSchemeName, suggestedSpecName } from "../../domain/build/hand-over";
import { readReferenceBundle } from "../../domain/build/reference-bundle";
import { rowAccount, type ActurisSource, type FailedUnit, type QuestionUnit, type SheetAccount } from "../../domain/build/units";
import type { QuestionSet } from "../../domain/question-set/types";
import { SUBMISSION_MAX_CHARACTERS } from "../../domain/ingest/submission";
import { LoopStrip, type Stage } from "../Proposal";
import { plural } from "../text";
import { BuildOutcome, BuildStatus, FailedRows, importText, OUTCOME_TEXT } from "./BuildOutcome";
import { BuiltSetView, FixedPagesView } from "./BuiltSetView";
import type { BuildChoices } from "../../domain/build/choices";
import { countChoices } from "../../jobs/build/choice-edits";
import { ChoicesView } from "./ChoicesView";
import { CompareView, type CurrentBuild } from "./CompareView";
import { HandOverStep, type HandOverActions } from "./HandOverStep";
import { MultiPageStep } from "./MultiPageStep";
import { partTree, readSourceBytes, repeatText, typeCounts, type PartNode, type SourceRead } from "../../jobs/build/read-view";
import { ReferenceStep, type ReferenceState } from "./ReferenceStep";
import { CONVERT_REFUSAL } from "../../jobs/submission/drop-words";
import { progressText, SPEC_BUILD_TEXT, SpecBuild as SpecBuildView, specStages } from "./SpecBuild";
import type { RulesActivity } from "./RulesReview";
import type { EditsActivity } from "./SpecRules";
import { SpecPages } from "./SpecPages";
import { pagesToRead, useSpecPages, type PagesToRead } from "../../jobs/build/spec-pages";
import { readSpecification, specKind, specReadOf, type SpecReadRefusal } from "../../jobs/build/spec-read";
import type { Jobs } from "../../jobs/usage/job";
import { useActurisBuild } from "../../jobs/build/useActurisBuild";
import { useBuildJob } from "../../jobs/build/useBuildJob";
import { isBuilding, useSpecBuild, type SpecBuildState, type SpecSource } from "../../jobs/build/useSpecBuild";
import { useUnloadAsk } from "../notes/useUnloadAsk";
import { dropQuestion, referenceQuestion } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import { LeaveBox } from "../parts/LeaveBox";
import { focusTitle, PanelHeader } from "../parts/PanelHeader";
import { useDropZone } from "../parts/useDropZone";

// The read view of "Build from a source" (slice 11 Task 7). The person drops an Acturis workbook. The browser reads it
// with the Task 6 read and shows the product, the parts as a tree with their repeat limits, the questions and the
// answer types of each part, the row account, and each failed row with its reason.
// - The read makes no request. The Worker never receives the workbook.
// - The read result stays in the React state of this panel only. It goes when the panel closes. Nothing is stored. The
//   panel stays, hidden, while the import panel shows its bundle (LoopWorkspace).
// - A question shows its answer count, never its answers, so a long list stays one line.
// - Below the read, the person changes the choices of the build (Task 25), and sees the result of each change at once.
// - The last steps show the built set, take the scheme name, and give the bundle to the import panel or to a file (Task 15).
// - A written specification takes the other path (Task 22). useSpecBuild.ts and SpecBuild.tsx hold it. The two paths share
//   the drop zone, the reference scheme, the scheme name, and the hand-over.
// - No write. Only the Confirm of the import panel writes.
// LoopWorkspace offers the panel with the rule of the import panel: no scheme open, in a session that can write.

export const BUILD_TEXT = {
  title: "Build from a source: no proposal open",
  dropTitle: "Drop an Acturis workbook or a written specification here",
  dropLead:
    "Assist reads a workbook in this browser and sends nothing. For a specification, the model gets the section titles, then the text of each section, and then the whole text with the questions of the build. When the specification has no heading, the model first gets the whole text, to find the sections. It gets each of these only after you start the step. A DOCX goes to the Assist Worker, which gives its text. When Assist cannot read a page of a PDF, the model can read a picture of the page. Nothing is stored, and nothing is written to SchemeServe.",
  choose: "Choose a workbook",
  chooseSpec: "Choose a specification",
  kinds: "An Acturis data-capture workbook (.xlsx), or a written specification (.txt, .md, .docx, or .pdf).",
  reading: "Reading the workbook",
  readingSpec: "Reading the specification",
  readTitle: "What the workbook holds",
  product: "Product",
  rows: "Rows",
  complete: "Every row of both sheets is in a unit, a failed row, or the blank rows.",
  notComplete: "The row counts do not agree with the rows of the sheets. Assist found these problems:",
  parts: "Parts",
  failed: "Rows that Assist cannot read",
  noFailed: "None. Assist read every row.",
  notOnCover: "Not on the cover",
  noType: "No type",
  back: "Back to the build",
  backNote: "The build and your choices stay in this page while the import shows.",
  stopped: "Assist has a fault: the last change stopped the build. The view shows the build before that change.",
  stoppedDefaults: "Assist has a fault: the build of this workbook stopped.",
  undo: "Set the last change back",
  firstOnly: "Assist read only the first file.",
  unreadable: "The browser could not read the file.",
  kept: "The build in this view did not change.",
  staleBundle: "The build changed after you opened this import, so Assist closed the old bundle. Go back to the build, and import it again.",
  notRead: "Assist reads the source file only. It reads no environment.",
} as const;

const SPEC_REFUSAL: Readonly<Record<SpecReadRefusal, string>> = {
  ...CONVERT_REFUSAL,
  "not-convertible": "Assist could not get text from the file. A file of scanned pages has no text.",
  "too-long": `The specification has more than ${SUBMISSION_MAX_CHARACTERS.toLocaleString("en-GB")} characters. Split it into smaller files.`,
  failed: "The file conversion failed. Try again, or save the specification as a .txt file.",
  empty: "The file has no text.",
};

// The last file that Assist read. A file in progress, and a file that Assist refuses, do not change it, so a wrong file
// cannot remove a build. n is new for each file, so each one starts with closed lists.
type Loaded = { status: "empty" } | { status: "spec"; n: number; source: SpecSource } | { status: "read"; n: number; source: ActurisSource; file: string };

// What a control outside the panel must know before it closes the panel.
// - running: a model call is in progress.
// - results: a specification build that the person did not download. bundleId is the last bundle of it that went to the
//   import panel. sections counts the sections that Assist built.
// - changes: the changes of the person to a workbook build that they did not download, with its last bundle too.
// - plan: the page plan is complete, and no section is built from it.
// - rules: the review of the rules has results, or Assist reads the rules now. running does not count this reading: it changes nothing in
//   the build, so it holds no control outside the panel, and the question before a click protects it. A download with the rules ends this work.
//   drafts counts the wordings that the person typed and did not use, and questions the questions that the person typed and did not add.
//   bundleId is the last bundle with them that went to the import panel.
// - ratings: the changes of the person to the ratings, in the same way.
// - documents: the changes of the person to the documents, with the last bundle that has them.
// reading: Assist reads the pages of a document now. running is then true too.
export type BuildActivity = { running: boolean; reading?: boolean; plan?: boolean; results?: { bundleId?: string; sections: number }; changes?: { bundleId?: string; count: number }; rules?: { bundleId?: string; decisions: number; drafts?: number; questions?: number; running?: boolean }; ratings?: { bundleId?: string; count: number }; documents?: { bundleId?: string; count: number } };
export const NO_ACTIVITY: BuildActivity = { running: false };

export type BuildHandOver = HandOverActions;

// jobs holds the usage jobs of the builds. It makes the calls to the Worker for a specification.
// shown is false while the import panel takes the place of this panel.
// isKept: the import made the whole scheme of the bundle, so the build is no work in progress.
type Props = { isKept?: (bundleId: string | undefined) => boolean; handOver: BuildHandOver; jobs: Jobs; onSessionEnded: () => void; shown?: boolean; onActivity?: (activity: BuildActivity) => void };

export function BuildPanel({ isKept = () => false, handOver: actions, jobs, onSessionEnded, shown = true, onActivity }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const specInput = useRef<HTMLInputElement>(null);
  const { over, zone } = useDropZone(choose);
  const [state, setState] = useState<Loaded>({ status: "empty" });
  const [reading, setReading] = useState<{ spec: boolean }>();
  const [refused, setRefused] = useState<string>();
  const [firstOnly, setFirstOnly] = useState(false);
  // A newer drop replaces the read of an older one that is still in progress.
  const token = useRef(0);
  const usage = useBuildJob(jobs);
  const pages = useSpecPages(onSessionEnded);

  const [reference, setReference] = useState<ReferenceState>({ reading: false });
  const referenceToken = useRef(0);
  // The name that the person gave. Undefined shows the suggestion.
  const [name, setName] = useState<string>();
  const importButton = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);

  // The focus goes to the heading when the panel opens, so a keyboard user starts at the top of the panel. When the person
  // comes back from the import panel, it goes to the button that opened it.
  useEffect(() => {
    if (!shown) return;
    if (opened.current) importButton.current?.focus();
    else focusTitle(heading.current);
    opened.current = true;
  }, [shown]);

  // A new file replaces the build. The list of the input is empty after the choice, so the question keeps the files.
  const leaving = useLeave();
  const held = <T extends { bundleId?: string }>(part: T | undefined) => (part !== undefined && !isKept(part.bundleId) ? part : undefined);
  const dropped = () =>
    dropQuestion("replace", {
      build: { sections: held(now.results)?.sections ?? 0, changes: held(now.changes)?.count ?? 0, plan: now.plan, running: now.running, reading: now.reading },
      rules: held(now.rules),
      ratingEdits: held(now.ratings)?.count,
      documents: held(now.documents)?.count,
    });
  function choose(list: FileList | null) {
    const files = [...(list ?? [])];
    if (files.length > 0) leaving.ask(dropped(), () => void take(files));
  }

  async function take(files: readonly File[]) {
    const [file] = files;
    if (!file) return;
    // A drop of more than one file reads the first file only, and says so.
    const mine = ++token.current;
    const isSpec = specKind(file.name) !== null;
    pages.close();
    setReading({ spec: isSpec });
    setRefused(undefined);
    const end = (result: { next: Loaded } | { reason: string }) => {
      setReading(undefined);
      setFirstOnly(files.length > 1);
      if ("reason" in result) return setRefused(result.reason);
      setState(result.next);
      setName(undefined);
    };
    if (isSpec) {
      const drop = usage.drop(file);
      const result = await readSpecification(drop.send, file).catch(() => ({ ok: false as const, reason: "failed" as const }));
      if (mine !== token.current) return drop.refused("not-confirmed");
      const accept = (read: SpecSource["read"]) => {
        drop.accepted(read.text.length);
        end({ next: { status: "spec", n: mine, source: { file: file.name, read } } });
      };
      const missing = pagesToRead(file, result);
      if (missing !== undefined) {
        setReading(undefined);
        const onDone = ({ text, unread, pictures }: PagesToRead) => {
          accept(specReadOf("pdf", text, unread, pictures));
          focusTitle(heading.current);
        };
        return pages.open({ pages: missing, send: drop.send, onDone, onClosed: () => drop.refused("not-confirmed") });
      }
      if (result.ok) return accept(result);
      drop.refused("failed");
      end({ reason: SPEC_REFUSAL[result.reason] });
      if (result.reason === "session-ended") onSessionEnded();
      return;
    }
    let read: SourceRead;
    try {
      read = readSourceBytes(await bytesOf(file));
    } catch {
      read = { ok: false, reason: BUILD_TEXT.unreadable };
    }
    if (mine !== token.current) return;
    if (read.ok) usage.close();
    end(read.ok ? { next: { status: "read", n: mine, source: read.source, file: file.name } } : { reason: read.reason });
  }

  // Another reference scheme, or none, starts a specification build again. A workbook build keeps the changes of the person.
  function askReference(verb: "change" | "remove", go: () => void) {
    const { results, plan, running } = activity.now;
    leaving.ask(state.status === "spec" ? referenceQuestion(verb, { build: { sections: held(results)?.sections ?? 0, changes: 0, plan, running }, rules: held(now.rules), ratingEdits: held(now.ratings)?.count, documents: held(now.documents)?.count }) : undefined, go);
  }

  async function takeReference(files: File[]) {
    const mine = ++referenceToken.current;
    setReference(({ loaded }) => ({ loaded, reading: true }));
    const result = await readReferenceBundle(files);
    if (mine === referenceToken.current) setReference(({ loaded }) => (result.ok ? { loaded: result.reference, reading: false } : { loaded, reading: false, failed: result }));
  }

  const source = state.status === "read" ? state.source : undefined;
  const specSource = state.status === "spec" ? state.source : undefined;
  // While Assist reads a reference scheme, handOver blocks both actions, because the build can change at the end of the read.
  const { loaded, reading: readingReference } = reference;
  const { choices, change, undo, defaults, result, stopped } = useActurisBuild(source, loaded);
  const spec = useSpecBuild({ send: usage.send, onCall: usage.onCall, onSessionEnded, source: specSource, reference: loaded });
  const activity = useSpecActivity(spec, actions, usage.handedOver);
  const [rules, setRules] = useState<RulesActivity>();
  const [documents, setDocuments] = useState<EditsActivity>();
  const [ratings, setRatings] = useState<EditsActivity>();
  const rulesCalls = useMemo(() => ({ send: usage.send, onCall: usage.onCall, onSessionEnded, onActivity: setRules }), [usage.send, usage.onCall, onSessionEnded]);
  const readsPages = pages.state?.busy === true;
  const schemeName = name ?? (source !== undefined ? suggestedSchemeName(source) : specSource !== undefined ? suggestedSpecName({ file: specSource.file, kind: specSource.read.kind, text: specSource.read.text }) : "");
  const handOverState = useMemo(() => (result === undefined ? undefined : handOver({ result, stopped, reading: readingReference, schemeName, reference: loaded })), [result, stopped, readingReference, schemeName, loaded]);
  const compared = comparedBuild();
  const status = useRef<HTMLParagraphElement>(null);
  const changed = countChoices(choices);
  const workbook = useWorkbookActivity(choices, source === undefined ? 0 : changed, actions);
  const now = useMemo<BuildActivity>(() => ({ ...activity.now, ...workbook.now, running: activity.now.running || readsPages, ...(readsPages ? { reading: true } : {}), ...(rules === undefined || (!rules.running && rules.decisions === undefined && rules.drafts === undefined && rules.questions === undefined) ? {} : { rules: { decisions: rules.decisions ?? 0, ...(rules.drafts === undefined ? {} : { drafts: rules.drafts }), ...(rules.questions === undefined ? {} : { questions: rules.questions }), ...(rules.running ? { running: true } : {}), ...(rules.bundleId === undefined ? {} : { bundleId: rules.bundleId }) } }), ...(ratings === undefined ? {} : { ratings }), ...(documents === undefined ? {} : { documents }) }), [activity.now, workbook.now, readsPages, rules, ratings, documents]);
  useEffect(() => onActivity?.(now), [onActivity, now]);
  // A reload drops the same work as a new file. The browser has its own words for this question.
  useUnloadAsk(dropped() !== undefined);
  // A build that starts or ends closes the question, because the question was about the work of that moment.
  const { stay } = leaving;
  useEffect(() => stay(), [now.running, stay]);
  // The build that the compare view reads (Task 17), also while it is not finished.
  function comparedBuild(): CurrentBuild | undefined {
    if (state.status === "read" && result && handOverState) {
      return { set: result.build.set, file: state.file, fileKind: "acturis", state: `${stopped ? `${BUILD_TEXT.stopped} ` : ""}${OUTCOME_TEXT.rows(result.coverage.questions)} ${importText(handOverState)}` };
    }
    return spec.result && specSource && { set: spec.result.build.set, file: specSource.file, fileKind: "specification", state: progressText(spec) };
  }
  const stages: Stage[] = specSource !== undefined ? specStages(spec) : [
    {
      name: "Load",
      status: reading ? "reading" : pages.state?.busy ? "in progress, reading pages" : source ? `${plural(source.units.length, "unit", "units")} read` : "not started",
      done: source !== undefined,
      current: source === undefined,
    },
    {
      name: "Act",
      status: stopped ? "stopped" : result === undefined ? "not built" : changed === 0 ? "built with the defaults" : `built with ${plural(changed, "change", "changes")}`,
      done: result !== undefined && !stopped,
      current: source !== undefined,
    },
    { name: "Apply", status: "nothing to apply", done: false, current: false },
  ];
  const zoneClass = ["submission-drop__zone", over && "submission-drop__zone--over", refused && "submission-drop__zone--refused"].filter(Boolean).join(" ");

  return (
    <article className="proposal compare export-panel">
      <PanelHeader hidden={!shown}>
        <h1 ref={heading} className="proposal__title" tabIndex={-1}>
          {BUILD_TEXT.title}
        </h1>
        <LoopStrip stages={stages} />
      </PanelHeader>
      {reading && <p className="compare__note">{reading.spec ? BUILD_TEXT.readingSpec : BUILD_TEXT.reading}</p>}
      {firstOnly && <p className="compare__note">{BUILD_TEXT.firstOnly}</p>}
      {pages.state && (
        <SpecPages
          state={pages.state}
          progress={jobs.progress}
          onRead={() => void pages.read()}
          onSkip={pages.skip}
          onGoOn={pages.goOn}
          onCancel={() => {
            pages.close();
            focusTitle(heading.current);
          }}
        />
      )}
      {state.status === "read" && <ActurisReadView key={`read-${state.n}`} source={state.source} />}
      {(source ?? specSource) && (
        <ReferenceStep
          state={reference}
          lead={specSource && SPEC_BUILD_TEXT.referenceLead}
          onFiles={(files) => askReference("change", () => void takeReference(files))}
          onRemove={(done) =>
            askReference("remove", () => {
              setReference(({ reading }) => ({ reading }));
              done();
            })
          }
        />
      )}
      {state.status === "spec" && (
        <SpecBuildView
          key={`spec-${state.n}`}
          source={state.source}
          spec={spec}
          reference={loaded}
          reading={readingReference}
          name={schemeName}
          suggested={name === undefined && schemeName !== ""}
          onName={setName}
          actions={activity.actions}
          importButton={importButton}
          progress={jobs.progress}
          rules={rulesCalls}
          onDocuments={setDocuments}
          onRatings={setRatings}
        />
      )}
      {stopped && result === undefined && (
        <p className="error" role="alert">
          {BUILD_TEXT.stoppedDefaults}
        </p>
      )}
      {state.status === "read" && source && defaults && result && handOverState && (
        // Each workbook has its own key. So a new workbook starts with closed lists and with no accepted suggestion.
        <div key={`build-${state.n}`} className={`build-steps${stopped ? " build-steps--stopped" : ""}`}>
          <div className="build-status">
            <BuildStatus result={result} handOver={handOverState} focus={status} />
            {stopped && (
              <div className="banner banner--stop build-status__stopped" role="alert">
                <span>{BUILD_TEXT.stopped}</span>
                <button
                  type="button"
                  className="small-button"
                  onClick={() => {
                    undo();
                    // The button goes, so the focus goes to the status line above it.
                    status.current?.focus();
                  }}
                >
                  {BUILD_TEXT.undo}
                </button>
              </div>
            )}
          </div>
          <FailedRows source={source} defaults={defaults} choices={choices} onChange={change} />
          <ChoicesView units={source.units} build={result.build} problems={result.problems} choices={choices} onChange={change} />
          <MultiPageStep parts={result.build.parts} units={source.units} problems={result.problems} choices={choices} onChange={change} />
          <BuildOutcome result={result} handOver={handOverState} />
          <BuiltSetView build={result.build} />
          {result.build.fixedPages && <FixedPagesView build={result.build} fixedPages={result.build.fixedPages} />}
          <HandOverStep
            build={result.build}
            reference={loaded}
            file={state.file}
            name={schemeName}
            suggested={name === undefined && schemeName !== ""}
            onName={setName}
            state={handOverState}
            actions={workbook.actions}
            importButton={importButton}
          />
        </div>
      )}
      <div
        role="group"
        aria-label="Source file drop"
        className={zoneClass}
        {...zone}
      >
        <span className="submission-drop__title">{BUILD_TEXT.dropTitle}</span>
        <p className="submission-drop__text">{BUILD_TEXT.dropLead}</p>
        <div className="submission-drop__buttons">
          <button type="button" className="small-button" disabled={reading !== undefined} onClick={() => input.current?.click()}>
            {BUILD_TEXT.choose}
          </button>
          <button type="button" className="small-button" disabled={reading !== undefined} onClick={() => specInput.current?.click()}>
            {BUILD_TEXT.chooseSpec}
          </button>
        </div>
        <label htmlFor={inputId} className="visually-hidden">
          Source workbook
        </label>
        <input
          id={inputId}
          name="source-workbook"
          ref={input}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          hidden
          onChange={(event) => {
            choose(event.target.files);
            event.target.value = "";
          }}
        />
        <label htmlFor={`${inputId}-spec`} className="visually-hidden">
          Source specification
        </label>
        <input
          id={`${inputId}-spec`}
          name="source-specification"
          ref={specInput}
          type="file"
          accept=".txt,.md,.docx,.pdf,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          hidden
          onChange={(event) => {
            choose(event.target.files);
            event.target.value = "";
          }}
        />
        <p className="submission-drop__small">{BUILD_TEXT.kinds}</p>
        {refused && (
          <p className="error" role="alert">
            {state.status === "empty" ? refused : `${refused} ${BUILD_TEXT.kept}`}
          </p>
        )}
      </div>
      <LeaveBox leaving={leaving} onNoOpener={() => focusTitle(heading.current)} />
      {/* It stays for each source, and it also compares two files with no source. */}
      <CompareView build={compared} reference={loaded} />
    </article>
  );
}

// The activity of a specification build, and the hand-over actions that record what the person did with it. The last build
// that the person downloaded or imported is known by its identity: each new result of a section makes a new build. A
// reason not to build a section is not a new build, and the person can give it again.
// The built set of the result tells an accepted suggestion apart, because the build does not have it.
type Shown = { build: SpecBuild | undefined; set: QuestionSet | undefined };
const isSame = (a: Shown | undefined, b: Shown) => a !== undefined && a.build === b.build && a.set === b.set;

function useSpecActivity({ build, plan, result, work }: SpecBuildState, actions: BuildHandOver, onHandOver: () => void): { now: BuildActivity; actions: BuildHandOver } {
  const [downloaded, setDownloaded] = useState<Shown>();
  const [sent, setSent] = useState<{ shown: Shown; bundleId: string }>();
  const shown: Shown = { build, set: result?.build.set };
  // The call that suggests questions does not change the build, so it holds back no other work.
  const running = isBuilding(work);
  const sections = build?.pages.reduce((sum, page) => sum + page.sections.filter(({ state }) => state === "built" || state === "not-built").length, 0) ?? 0;
  const hasResults = build !== undefined && !isSame(downloaded, shown) && sections > 0;
  const hasPlan = plan !== undefined && sections === 0;
  const bundleId = isSame(sent?.shown, shown) ? sent?.bundleId : undefined;
  const now = useMemo<BuildActivity>(() => ({ running, ...(hasPlan ? { plan: true } : {}), ...(hasResults ? { results: { bundleId, sections } } : {}) }), [running, hasPlan, hasResults, bundleId, sections]);
  return {
    now,
    actions: {
      ...actions,
      download: (...given) => {
        (actions.download ?? downloadFile)(...given);
        setDownloaded(shown);
        onHandOver();
      },
      onImport: (bundle) => {
        if (build !== undefined) setSent({ shown, bundleId: bundle.manifest.bundleId });
        onHandOver();
        actions.onImport(bundle);
      },
    },
  };
}

// The changes of the person to a workbook build. A download has them, so they are then no work in progress (slice 19 Task 24).
function useWorkbookActivity(choices: BuildChoices, count: number, actions: BuildHandOver): { now: Pick<BuildActivity, "changes">; actions: BuildHandOver } {
  const [downloaded, setDownloaded] = useState<BuildChoices>();
  const [sent, setSent] = useState<{ choices: BuildChoices; bundleId: string }>();
  const bundleId = sent?.choices === choices ? sent.bundleId : undefined;
  const isOpen = count > 0 && downloaded !== choices;
  return {
    now: useMemo(() => (isOpen ? { changes: { bundleId, count } } : {}), [isOpen, bundleId, count]),
    actions: {
      ...actions,
      download: (...given) => {
        (actions.download ?? downloadFile)(...given);
        setDownloaded(choices);
      },
      onImport: (bundle) => {
        setSent({ choices, bundleId: bundle.manifest.bundleId });
        actions.onImport(bundle);
      },
    },
  };
}

// The source units of a workbook: the product, the row account, the failed rows, and the parts.
// The panel renders at each choice and each drag event, and a workbook can have 29,199 rows. So this view renders only for a
// new source.
export const ActurisReadView = memo(function ActurisReadView({ source }: { source: ActurisSource }) {
  const titleId = useId();
  const account = rowAccount(source);
  const tree = partTree(source.units);
  const questions = source.units.filter((unit) => unit.question !== "").length;
  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title">
        {BUILD_TEXT.readTitle}
      </h2>
      <h3 className="export-card__label">{BUILD_TEXT.product}</h3>
      <dl className="import-facts" role="group" aria-label={BUILD_TEXT.product}>
        {(
          [
            ["Category", source.cover.category],
            ["Policy type", source.cover.policyType],
            ["Product target", source.cover.productTarget],
          ] as const
        ).map(([term, value]) => (
          <div key={term} className="import-facts__row">
            <dt>{term}</dt>
            <dd>{value ?? BUILD_TEXT.notOnCover}</dd>
          </div>
        ))}
      </dl>
      <h3 className="export-card__label">{BUILD_TEXT.rows}</h3>
      <div className="export-table">
        <table aria-label="Rows of the workbook">
          <thead>
            <tr>
              <th scope="col">Sheet</th>
              <th scope="col" className="export-table__number">
                Rows
              </th>
              <th scope="col" className="export-table__number">
                In units
              </th>
              <th scope="col" className="export-table__number">
                Failed
              </th>
              <th scope="col" className="export-table__number">
                Blank
              </th>
            </tr>
          </thead>
          <tbody>
            <AccountRow sheet="Risk capture" account={account.questionRows} />
            <AccountRow sheet="Risk capture with answers" account={account.answerRows} />
          </tbody>
        </table>
      </div>
      <p className="compare__note">
        {`${plural(source.units.length, "unit", "units")}: ${plural(questions, "question", "questions")} in ${plural(countParts(tree), "part", "parts")}.`}
      </p>
      {account.complete ? (
        <p className="compare__note">{BUILD_TEXT.complete}</p>
      ) : (
        <div className="error" role="alert">
          <p>{BUILD_TEXT.notComplete}</p>
          <ul>
            {account.problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      )}
      <h3 className="export-card__label">{BUILD_TEXT.failed}</h3>
      {source.failed.length === 0 ? (
        <p className="compare__note">{BUILD_TEXT.noFailed}</p>
      ) : (
        <ul aria-label="Failed rows">
          {source.failed.map((unit) => (
            <FailedRow key={unit.id} unit={unit} />
          ))}
        </ul>
      )}
      <h3 className="export-card__label">{BUILD_TEXT.parts}</h3>
      <ul aria-label="Parts">
        {tree.map((node, index) => (
          <PartItem key={`${index}:${node.name}`} node={node} />
        ))}
      </ul>
    </section>
  );
});

function AccountRow({ sheet, account }: { sheet: string; account: SheetAccount }) {
  return (
    <tr>
      <th scope="row">{sheet}</th>
      <td className="export-table__number mono">{count(account.total)}</td>
      <td className="export-table__number mono">{count(account.units)}</td>
      <td className="export-table__number mono">{count(account.failed)}</td>
      <td className="export-table__number mono">{count(account.blank)}</td>
    </tr>
  );
}

function FailedRow({ unit }: { unit: FailedUnit }) {
  const where = [unit.part, unit.question].filter((text) => text !== "").join(" / ");
  const rows = unit.answerRows.length > 0 ? `, ${plural(unit.answerRows.length, "answer row", "answer rows")}` : "";
  return (
    <li>
      <span className="mono">{`${unit.id}${rows}`}</span>
      {where !== "" && <span>{` ${where}`}</span>}
      <p className="compare__note">{unit.reason}</p>
    </li>
  );
}

function PartItem({ node }: { node: PartNode }) {
  const types = typeCounts(node.questions)
    .map(({ type, count: n }) => `${type ?? BUILD_TEXT.noType} ${n}`)
    .join(", ");
  const facts = [
    node.repeats.length > 0 ? `Repeats ${node.repeats.map(repeatText).join(", ")}` : undefined,
    plural(node.questions.length, "question", "questions"),
    types === "" ? undefined : types,
  ].filter((fact): fact is string => fact !== undefined);
  return (
    <li>
      <strong>{node.name}</strong>
      {facts.map((fact) => (
        <span key={fact} className="compare__note">{` · ${fact}`}</span>
      ))}
      {node.questions.length > 0 && (
        <details>
          <summary>{plural(node.questions.length, "question", "questions")}</summary>
          <table aria-label={`Questions of ${node.name}`}>
            <tbody>
              {node.questions.map((question) => (
                <QuestionRow key={question.id} question={question} />
              ))}
            </tbody>
          </table>
        </details>
      )}
      {node.children.length > 0 && (
        <ul>
          {node.children.map((child, index) => (
            <PartItem key={`${index}:${child.name}`} node={child} />
          ))}
        </ul>
      )}
    </li>
  );
}

function QuestionRow({ question }: { question: QuestionUnit }) {
  return (
    <tr>
      <td>{question.question}</td>
      <td>{question.answerType ?? BUILD_TEXT.noType}</td>
      <td className="export-table__number mono">{question.answers.length === 0 ? "-" : `${count(question.answers.length)} ${question.answers.length === 1 ? "answer" : "answers"}`}</td>
    </tr>
  );
}

function countParts(nodes: readonly PartNode[]): number {
  return nodes.reduce((total, node) => total + 1 + countParts(node.children), 0);
}

function count(value: number): string {
  return value.toLocaleString("en-GB");
}

// Blob.arrayBuffer() where the browser has it, else FileReader.
async function bytesOf(file: Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === "function") return new Uint8Array(await file.arrayBuffer());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsArrayBuffer(file);
  });
}
