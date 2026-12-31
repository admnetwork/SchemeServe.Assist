import { memo, useEffect, useId, useRef, useState } from "react";
import { rowAccount, type ActurisSource, type FailedUnit, type QuestionUnit, type SheetAccount } from "../../domain/build/units";
import { NO_ACTIVITY, type BuildActivity } from "../../jobs/build/build-activity";
import { BUILD_TEXT } from "../../jobs/build/build-words";
import type { SpecContext } from "../../jobs/build/spec-context";
import type { SpecOutcome } from "../../jobs/build/spec-outcome";
import { partTree, repeatText, typeCounts, type PartNode } from "../../jobs/build/read-view";
import { useBuild } from "../../jobs/build/useBuild";
import { useSpecContext } from "../../jobs/build/useSpecContext";
import type { HandOverActions } from "../../jobs/build/useHandOver";
import type { Jobs } from "../../jobs/usage/job";
import { useStepFold } from "../bundle/useStepFold";
import { Chevron, JobIcon } from "../icons";
import { useUnloadAsk } from "../notes/useUnloadAsk";
import { LeaveBox } from "../parts/LeaveBox";
import { focusTitle, PanelHeader } from "../parts/PanelHeader";
import { useDropZone } from "../parts/useDropZone";
import { LoopStrip, type Stage } from "../Proposal";
import { plural } from "../text";
import { BuildOutcome, BuildStatus, FailedRows, importText, OUTCOME_TEXT } from "./BuildOutcome";
import { BuiltSetView, FixedPagesView } from "./BuiltSetView";
import { ChoicesView } from "./ChoicesView";
import { CompareView, type CurrentBuild } from "./CompareView";
import { HandOverStep } from "./HandOverStep";
import { MultiPageStep } from "./MultiPageStep";
import { REFERENCE_TEXT, ReferenceStep } from "./ReferenceStep";
import { progressText, SPEC_BUILD_TEXT, SpecBuild as SpecBuildView, specStages, specTitle } from "./SpecBuild";
import { SpecPages } from "./SpecPages";
import { SpecTextProvider } from "./SpecText";

// The read view of "Build from a source" (slice 11 Task 7). The person drops an Acturis workbook. The browser reads it
// with the Task 6 read and shows the product, the parts as a tree with their repeat limits, the questions and the
// answer types of each part, the row account, and each failed row with its reason.
// - The read makes no request. The Worker never receives the workbook.
// - The read result stays in the React state of this panel only. It goes when the panel closes. Nothing is stored. The
//   panel stays, hidden, while the import panel shows its bundle (LoopWorkspace).
// - A question shows its answer count, never its answers, so a long list stays one line.
// - Below the read, the person changes the choices of the build (Task 25), and sees the result of each change at once.
// - The last steps show the built set, take the scheme name, and give the bundle to the import panel or to a file (Task 15).
// - A written specification takes the other path (Task 22). useBuild.ts, useSpecBuild.ts, and SpecBuild.tsx hold it. The two paths share
//   the drop zone, the reference scheme, the scheme name, and the hand-over.
// - No write. Only the Confirm of the import panel writes.
// LoopWorkspace offers the panel with the rule of the import panel: no scheme open, in a session that can write.

export { BUILD_TEXT, NO_ACTIVITY, type BuildActivity };
export type BuildHandOver = HandOverActions;

// onContext takes the specification for part 1 Context. Without it, the text of a section opens in the panel.
// jobs holds the usage jobs of the builds. It makes the calls to the Worker for a specification.
// shown is false while the import panel takes the place of this panel.
// isKept: the import made the whole scheme of the bundle, so the build is no work in progress.
type Props = { isKept?: (bundleId: string | undefined) => boolean; handOver: BuildHandOver; jobs: Jobs; onSessionEnded: () => void; shown?: boolean; onActivity?: (activity: BuildActivity) => void; onContext?: (context: SpecContext | undefined) => void };

export function BuildPanel({ isKept = () => false, handOver: actions, jobs, onSessionEnded, shown = true, onActivity, onContext }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const specInput = useRef<HTMLInputElement>(null);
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

  const { state, reading, refused, firstOnly, choose, leaving, hasWork, pages, reference, loaded, readingReference, askReference, takeReference, removeReference, schemeName, isSuggested, setName, source, specSource, choices, change, undo, defaults, result, stopped, changed, handOverState, spec, specActions, workbookActions, rulesCalls, setDocuments, setRatings } = useBuild({ isKept, handOver: actions, jobs, onSessionEnded, onActivity, onPagesRead: () => focusTitle(heading.current) });
  const { over, zone } = useDropZone(choose);
  const compared = comparedBuild();
  // Each source has its own number. A new source starts with open steps.
  const sourceKey = state.status === "read" || state.status === "spec" ? state.n : undefined;
  const hasSource = sourceKey !== undefined;
  const dropFold = useStepFold({ canFold: hasSource, isHeld: refused !== undefined || reading !== undefined, startsFolded: hasSource, line: "" });
  const referenceFold = useStepFold({ canFold: specSource !== undefined, isHeld: reference.reading || reference.failed !== undefined, line: loaded === undefined ? REFERENCE_TEXT.none : REFERENCE_TEXT.loaded(loaded.source.schemeName, loaded.exported.environment) });
  const { close: closeDrop } = dropFold;
  const { open: openReference } = referenceFold;
  useEffect(() => {
    if (sourceKey === undefined) return;
    closeDrop();
    openReference();
  }, [sourceKey, closeDrop, openReference]);
  const [outcome, setOutcome] = useState<SpecOutcome>();
  const { onOpenText } = useSpecContext({ spec, source: specSource, sourceKey, reference: loaded, onContext });
  const status = useRef<HTMLParagraphElement>(null);
  // A reload drops the same work as a new file. The browser has its own words for this question.
  useUnloadAsk(hasWork);
  // The build that the compare view reads (Task 17), also while it is not finished.
  function comparedBuild(): CurrentBuild | undefined {
    if (state.status === "read" && result && handOverState) {
      return { set: result.build.set, file: state.file, fileKind: "acturis", state: `${stopped ? `${BUILD_TEXT.stopped} ` : ""}${OUTCOME_TEXT.rows(result.coverage.questions)} ${importText(handOverState)}` };
    }
    return spec.result && specSource && { set: spec.result.build.set, file: specSource.file, fileKind: "specification", state: progressText(spec) };
  }
  const stages: Stage[] = specSource !== undefined ? specStages(spec, outcome) : [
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
  const zoneClass = ["submission-drop__zone import-drop", dropFold.fold?.open === false && "import-drop--folded", over && "submission-drop__zone--over", refused && "submission-drop__zone--refused"].filter(Boolean).join(" ");

  return (
    <article className="proposal compare export-panel">
      <PanelHeader hidden={!shown}>
        <h1 ref={heading} className="proposal__title" tabIndex={-1}>
          {specSource === undefined ? BUILD_TEXT.title : specTitle(specSource.file, spec, outcome)}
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
          fold={referenceFold.fold}
          lead={specSource && SPEC_BUILD_TEXT.referenceLead}
          note={specSource && SPEC_BUILD_TEXT.referenceNote}
          onFiles={(files) => askReference("change", () => void takeReference(files))}
          onRemove={(done) =>
            askReference("remove", () => {
              removeReference();
              done();
            })
          }
        />
      )}
      {state.status === "spec" && (
        <SpecTextProvider key={`spec-${state.n}`} onOpen={onOpenText}>
          <SpecBuildView
            source={state.source}
            spec={spec}
            reference={loaded}
            reading={readingReference}
            name={schemeName}
            suggested={isSuggested}
            onName={setName}
            actions={specActions}
            importButton={importButton}
            progress={jobs.progress}
            rules={rulesCalls}
            onDocuments={setDocuments}
            onRatings={setRatings}
            onOutcome={setOutcome}
            onNext={referenceFold.close}
          />
        </SpecTextProvider>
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
            suggested={isSuggested}
            onName={setName}
            state={handOverState}
            actions={workbookActions}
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
        {dropFold.fold && (
          <button type="button" className="export-link" aria-expanded={dropFold.fold.open} aria-controls={`${inputId}-drop`} aria-label={`${dropFold.fold.open ? "Hide" : "Show"} ${BUILD_TEXT.other}`} onClick={dropFold.fold.toggle}>
            <Chevron open={dropFold.fold.open} size={13} />
            {BUILD_TEXT.other}
          </button>
        )}
        <div id={`${inputId}-drop`} className="import-drop__body" hidden={dropFold.fold?.open === false}>
          <span className="import-drop__icon">
            <JobIcon name="page" size={32} />
          </span>
          <span className="submission-drop__title">{BUILD_TEXT.dropTitle}</span>
          <div className="submission-drop__buttons">
            <button type="button" className="small-button" disabled={reading !== undefined} onClick={() => input.current?.click()}>
              {BUILD_TEXT.choose}
            </button>
            <button type="button" className="small-button" disabled={reading !== undefined} onClick={() => specInput.current?.click()}>
              {BUILD_TEXT.chooseSpec}
            </button>
          </div>
          <p className="submission-drop__small">{BUILD_TEXT.kinds}</p>
          <details className="submission-drop__more">
            <summary>{BUILD_TEXT.dropMore}</summary>
            <p className="submission-drop__small">{BUILD_TEXT.dropLead}</p>
          </details>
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
