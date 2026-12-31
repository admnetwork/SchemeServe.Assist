import { useId, useState } from "react";
import type { ImportMap } from "../../domain/bundle/import-map";
import type { ImportPlan } from "../../domain/bundle/import-plan";
import type { ManualLookup } from "../../domain/bundle/large-lookups";
import type { EnvironmentName } from "../../domain/environments";
import { markdownDocument } from "../../domain/office/file-document";
import type { ReadBackRow, StepResult } from "../../domain/proposal";
import type { MissingItem } from "../../jobs/import/import-steps";
import { hasFile, LOOKUP_FILES_TEXT, lookupLine, uploadSteps } from "../../jobs/import/lookup-files";
import { publishWarning } from "../../jobs/import/publish-warning";
import { resultStep, runPercent, type RunStep, type RunStepState } from "../../jobs/import/run-progress";
import type { ImportRunView } from "../../jobs/import/useImportChoices";
import type { LookupFilesState } from "../../jobs/import/useLookupFiles";
import { createdList, importMapOriginText, importMapText, missingText, newMapQuestion, NOT_FINISHED_TEXT, NOT_MOVED_TEXT, progressText, PROPOSAL_RESULT_TEXT, readBackText, runStateText } from "../../jobs/import/words";
import { liveNote } from "../parts/ConfirmBox";
import { CopyButton } from "../parts/CopyButton";
import { ViewButton } from "../parts/FileViewer";
import { WorkingLine } from "../parts/WorkingLine";

// The run and the result of an import, artboards E14 to E16 (slice 19 Task 9, I9, P3, and P17), and the import map.

export const RATING_FILES_LABEL = "Download the rating files";

// One missing item, with its own Confirm. The first press asks, the second press creates.
function MissingRow({ item, environment, disabled, onRecreate }: { item: MissingItem; environment: EnvironmentName; disabled: boolean; onRecreate: (key: string) => void }) {
  const [asking, setAsking] = useState(false);
  const liveId = useId();
  const live = liveNote(environment);
  return (
    <li className="mapping-row mapping-row--unresolved" aria-label={item.label}>
      <div className="mapping-row__head">
        <span className="mapping-row__name">{item.label}</span>
        <span className="compare__note">{missingText(item)}</span>
      </div>
      {asking && live !== null && (
        <p id={liveId} className="export-panel__flag export-panel__flag--warning">
          {live}
        </p>
      )}
      <div className="export-row">
        {asking ? (
          <>
            <button type="button" className="small-button" disabled={disabled} aria-describedby={live === null ? undefined : liveId} onClick={() => onRecreate(item.key)}>
              {`Confirm: create ${item.label} on ${environment}`}
            </button>
            <button type="button" className="small-button" onClick={() => setAsking(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className="small-button" disabled={disabled} onClick={() => setAsking(true)}>
            {`Create ${item.label} again`}
          </button>
        )}
      </div>
      {asking && <p className="compare__note">Assist reads the target by name first, checks the body, and creates only this item. The import map then gets the new id.</p>}
    </li>
  );
}

// The import map with its download and "Start a new import map". The caller gives the heading. Slice 2a Task 18: the
// import panel shows it in a section of its own, and the proposal then does not show it again (mapApart).
// waitingFiles: the rating files that a new import map drops and that the person did not download.
export function ImportMapPart({ map, saved, running, waitingFiles, isProposalOpen, onDownload, onForget }: { map: ImportMap; saved: boolean; running: boolean; waitingFiles?: number; isProposalOpen: boolean; onDownload: () => void; onForget?: () => void }) {
  const [forgetting, setForgetting] = useState(false);
  return (
    <>
      <p className="compare__note">{importMapOriginText(map)}</p>
      <p className="compare__note">{importMapText(map, saved)}</p>
      {saved && <p className="compare__note">{PROPOSAL_RESULT_TEXT.mapStays}</p>}
      {!saved && <p className="error">{PROPOSAL_RESULT_TEXT.notSaved}</p>}
      <div className="export-row">
        <button type="button" className="small-button" onClick={onDownload}>
          Download the import map
        </button>
        {onForget &&
          (forgetting ? (
            <>
              <button
                type="button"
                className="small-button"
                disabled={running}
                onClick={() => {
                  setForgetting(false);
                  onForget();
                }}
              >
                Confirm: forget this import map in this browser
              </button>
              <button type="button" className="small-button" onClick={() => setForgetting(false)}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" className="small-button" disabled={running} onClick={() => setForgetting(true)}>
              Start a new import map
            </button>
          ))}
      </div>
      {forgetting && <p className="compare__note">{newMapQuestion(waitingFiles, isProposalOpen)}</p>}
    </>
  );
}

const STATE_PILL: Readonly<Record<RunStepState, string>> = {
  done: "matched",
  failed: "unresolved",
  "outcome unknown": "unresolved",
  held: "choice",
  "not run": "choice",
  running: "create",
  waits: "quiet",
  "left out": "quiet",
  "files to upload": "choice",
  "not all moved": "choice",
};

const RunPill = ({ state }: { state: RunStepState }) => <span className={`mapping-pill mapping-pill--${STATE_PILL[state]}`}>{runStateText(state)}</span>;

function Running({ steps, text }: { steps: readonly RunStep[]; text: string }) {
  const percent = runPercent(steps);
  return (
    <div className="export-progress">
      <div className="export-progress__line">
        <WorkingLine text={text} className="compare__note" />
        <span>{`${percent}%`}</span>
      </div>
      <div className="export-progress__bar" role="progressbar" aria-label="Progress of the import" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className="export-progress__fill" style={{ width: `${percent}%` }} />
      </div>
      <ol className="map-list" aria-label="Progress of the steps">
        {steps.map(({ n, title, state, done, total }) => (
          <li key={n} className="map-row step-line">
            <div className="map-row__head">
              <span className="step-line__number mono">{n}</span>
              <span className="map-row__name">{title}</span>
              <span className="map-row__end">
                {state !== "left out" && <span className="map-row__note mono">{`${done.toLocaleString("en-GB")} of ${total.toLocaleString("en-GB")}`}</span>}
                <RunPill state={state} />
              </span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

// One line of the message. A long list of created items folds, and only for a done step.
function MessageLine({ line, isDone }: { line: string; isDone: boolean }) {
  const created = isDone ? createdList(line) : undefined;
  if (!created) return <p className="map-row__text">{line}</p>;
  return (
    <>
      <details className="map-row__text">
        <summary>{created.title}</summary>
        <p className="map-row__text">{created.list}</p>
      </details>
      {created.rest !== "" && <p className="map-row__text">{created.rest}</p>}
    </>
  );
}

function ResultRow({ step, title, steps }: { step: StepResult; title: string; steps: readonly RunStep[] | undefined }) {
  const { state, count } = resultStep(step, steps);
  // Slice 12 Task 10d: each line of a message, such as one rating of the ratings step, shows apart.
  const lines = (step.message ? step.message.split("\n") : []).map((line, index) => <MessageLine key={index} line={line} isDone={step.state === "done"} />);
  const isProblem = step.state === "failed" || step.state === "outcome unknown";
  return (
    <li className={`map-row step-line${isProblem ? " map-row--unresolved" : ""}`} aria-label={`Result of step ${step.n}`}>
      <div className="map-row__head">
        <span className="step-line__number mono">{step.n}</span>
        <span className="map-row__name">{title}</span>
        <span className="map-row__end">
          {count !== undefined && <span className="map-row__note mono">{count}</span>}
          <RunPill state={state} />
        </span>
      </div>
      {lines.length > 0 && <div className="map-row__body">{lines}</div>}
    </li>
  );
}

const MATCHES_STEP = 100;

const valueText = (value: unknown): string => (value === undefined ? "no value" : JSON.stringify(value));

// What Assist sent and what it read back. Each difference shows. The matches come after them, behind a control.
function ReadBack({ rows, environment }: { rows: readonly ReadBackRow[]; environment: EnvironmentName }) {
  const [shown, setShown] = useState(0);
  const differ = rows.filter(({ matches }) => !matches);
  const same = rows.filter(({ matches }) => matches);
  const left = same.length - shown;
  const next = Math.min(MATCHES_STEP, left);
  const visible = [...differ, ...same.slice(0, shown)];
  return (
    <>
      {visible.length > 0 && (
        <div className="export-table read-back">
          <table aria-label="Read-back">
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col">Intended, from the bundle</th>
                <th scope="col">{`Read back from ${environment}`}</th>
                <th scope="col">Comparison</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row, index) => (
                <tr key={index}>
                  <td>{row.field}</td>
                  <td>
                    <div className="read-back__value">{valueText(row.intended)}</div>
                  </td>
                  <td>
                    <div className="read-back__value">{valueText(row.readBack)}</div>
                  </td>
                  <td className={row.matches ? "read-back__same" : "read-back__differs"}>{row.matches ? "Matches" : "Differs"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {left > 0 && (
        <button type="button" className="export-link" onClick={() => setShown(shown + next)}>
          {next === same.length ? `Show the ${same.length === 1 ? "value that matches" : `${same.length} values that match`}` : next === left ? `Show the other ${left === 1 ? "value that matches" : `${left} values that match`}` : `Show ${next} of the ${left.toLocaleString("en-GB")} values that match`}
        </button>
      )}
    </>
  );
}

// The ratings that neither a post nor a file moved.
function NotMoved({ labels, environment }: { labels: readonly string[]; environment: EnvironmentName }) {
  const id = useId();
  return (
    <section className="not-finished" aria-labelledby={id}>
      <h4 id={id} className="not-finished__title">
        {NOT_MOVED_TEXT.title(labels.length)}
      </h4>
      <p className="map-row__text">{NOT_MOVED_TEXT.why(labels, environment)}</p>
    </section>
  );
}

// What the person must still upload: the lookups that were too large to send, then the rating files. One place shows both.
// bundle: the bundle of the files, when the proposal has another one.
type RatingUpload = { files: number; bundle: { id: string; schemeName: string } | undefined; onDownload: () => void };
// notLoaded: the bundle of the lookups, when it is no longer loaded. Assist then cannot make the files.
type LookupUpload = { lookups: readonly ManualLookup[]; state?: LookupFilesState; notLoaded?: { id: string; schemeName: string }; onDownload?: () => void };

const SHOWN_USES = 10;

function LookupUploads({ id, upload, environment }: { id: string; upload: LookupUpload; environment: EnvironmentName }) {
  const { lookups, state = "idle", notLoaded, onDownload } = upload;
  return (
    <>
      <h4 id={id} className="not-finished__title">
        {LOOKUP_FILES_TEXT.title(lookups)}
      </h4>
      <p className="map-row__text">{LOOKUP_FILES_TEXT.why(lookups.length)}</p>
      <ul className="map-row__units" aria-label="Lookups to upload">
        {lookups.map((lookup) => (
          <li key={lookup.key}>
            <strong>{`${lookup.name} (id ${lookup.targetId} on ${environment})`}</strong>
            {" "}
            <CopyButton text={lookup.name} what="the lookup name" />
            {` ${lookupLine(lookup, environment, SHOWN_USES)}`}
          </li>
        ))}
      </ul>
      <ol className="not-finished__steps">
        {uploadSteps(lookups, environment).map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      {notLoaded && <p className="map-row__text">{LOOKUP_FILES_TEXT.notLoaded(notLoaded.schemeName, notLoaded.id)}</p>}
      {onDownload && lookups.some(hasFile) && (
        <button type="button" className="primary-button primary-button--small" disabled={state === "making"} onClick={onDownload}>
          {LOOKUP_FILES_TEXT.download}
        </button>
      )}
      {state === "making" && (
        <p className="compare__note" role="status">
          {LOOKUP_FILES_TEXT.making}
        </p>
      )}
      {state === "failed" && (
        <p className="error" role="alert">
          {LOOKUP_FILES_TEXT.failed}
        </p>
      )}
      <p className="compare__note">{LOOKUP_FILES_TEXT.valuesNote}</p>
    </>
  );
}

function RatingUploads({ id, upload: { files, bundle, onDownload }, environment }: { id: string; upload: RatingUpload; environment: EnvironmentName }) {
  return (
    <>
      <h4 id={id} className="not-finished__title">
        {NOT_FINISHED_TEXT.title(files)}
      </h4>
      {bundle && <p className="map-row__text">{NOT_FINISHED_TEXT.bundle(bundle.schemeName, bundle.id)}</p>}
      <ol className="not-finished__steps">
        {NOT_FINISHED_TEXT.steps(environment).map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <button type="button" className="primary-button primary-button--small" onClick={onDownload}>
        {RATING_FILES_LABEL}
      </button>
      <p className="compare__note">{PROPOSAL_RESULT_TEXT.ratingFilesNote(files, environment)}</p>
    </>
  );
}

function NotFinished({ ratings, lookups, environment }: { ratings: RatingUpload | undefined; lookups: LookupUpload | undefined; environment: EnvironmentName }) {
  const lookupsId = useId();
  const ratingsId = useId();
  if (!ratings && !lookups) return null;
  return (
    <section className="not-finished" aria-labelledby={[...(lookups ? [lookupsId] : []), ...(ratings ? [ratingsId] : [])].join(" ")}>
      {lookups && <LookupUploads id={lookupsId} upload={lookups} environment={environment} />}
      {ratings && <RatingUploads id={ratingsId} upload={ratings} environment={environment} />}
    </section>
  );
}

// The lookups to upload: those of the loaded bundle, else those of the last run when it was of another bundle.
function lookupUploadOf({ state, lookupFiles }: ImportRunView, ran: ImportPlan, plan: ImportPlan): LookupUpload | undefined {
  if (lookupFiles) return lookupFiles;
  if (state.status !== "finished" || !state.manualLookups || ran.bundleId === plan.bundleId) return undefined;
  return { lookups: state.manualLookups, notLoaded: { id: ran.bundleId, schemeName: ran.schemeName } };
}

export function ImportRunResult({ plan, isSamePlan, run, environment, mapApart }: { plan: ImportPlan; isSamePlan: boolean; run: ImportRunView; environment: EnvironmentName; mapApart: boolean }) {
  const { state, map, resultFile } = run;
  // The proposal can have other steps now, so the result uses the plan of the run.
  const ran = (state.status === "finished" ? state.plan : undefined) ?? plan;
  const steps = state.status === "finished" ? state.steps : undefined;
  const notMoved = (steps ?? []).flatMap((step) => step.notMoved ?? []);
  const { ratingFiles } = run;
  const titleOf = (n: number) => ran.steps.find((step) => step.n === n)?.title ?? `Step ${n}`;
  const warning = state.status === "finished" ? publishWarning({ plan: ran, run: state.run, map, missing: run.missing.map(({ key }) => key), hasRatingFiles: run.ratingFiles !== undefined && run.ratingFiles.isOfLastRun !== false }) : undefined;
  return (
    <>
      {state.status === "idle" && <p className="compare__note">{PROPOSAL_RESULT_TEXT.nothingWritten}</p>}
      {state.status === "running" && <Running steps={state.steps ?? []} text={progressText(state.progress)} />}
      {state.status === "refused" && (
        <p className="error" role="alert">
          {state.reason}
        </p>
      )}
      {state.status === "finished" && (
        <>
          {!isSamePlan && <p className="compare__note">{ran.bundleId === plan.bundleId ? PROPOSAL_RESULT_TEXT.otherPlan : PROPOSAL_RESULT_TEXT.otherBundle(ran.schemeName, ran.bundleId)}</p>}
          {warning !== undefined && (
            <p className="export-panel__flag export-panel__flag--warning" role="alert">
              {warning}
            </p>
          )}
          <ol className="map-list" aria-label="Result">
            {state.run.result.steps.map((step) => (
              <ResultRow key={step.n} step={step} title={titleOf(step.n)} steps={steps} />
            ))}
          </ol>
          <p className="compare__note">{readBackText(state.run)}</p>
          <ReadBack rows={state.run.result.readBack} environment={environment} />
        </>
      )}
      {run.missing.length > 0 && (
        <>
          <h4 className="export-card__label">Missing on the target</h4>
          <ul className="mapping-list" aria-label="Missing on the target">
            {run.missing.map((item) => (
              <MissingRow key={item.key} item={item} environment={environment} disabled={state.status === "running"} onRecreate={run.onRecreate} />
            ))}
          </ul>
        </>
      )}
      {state.status === "finished" && run.onDownloadResult && (
        <div className="export-row">
          <button type="button" className="small-button" onClick={run.onDownloadResult}>
            Download the result
          </button>
          {resultFile && (
            <ViewButton
              label="View result"
              file={() => {
                const file = resultFile();
                return file && markdownDocument(file.name, file.text, "import-result");
              }}
            />
          )}
        </div>
      )}
      {!mapApart && map && map.entries.length > 0 && (
        <>
          <h4 className="export-card__label">Import map</h4>
          <ImportMapPart map={map} saved={run.saved} running={state.status === "running"} waitingFiles={run.ratingFiles?.isDownloaded ? 0 : run.ratingFiles?.files} isProposalOpen onDownload={run.onDownload} {...(run.onForget ? { onForget: run.onForget } : {})} />
        </>
      )}
      {notMoved.length > 0 && <NotMoved labels={notMoved} environment={environment} />}
      {state.status !== "running" && (
        <NotFinished
          ratings={ratingFiles && run.onDownloadRatingFiles && { files: ratingFiles.files, bundle: ratingFiles.bundle?.id === plan.bundleId ? undefined : ratingFiles.bundle, onDownload: run.onDownloadRatingFiles }}
          lookups={lookupUploadOf(run, ran, plan)}
          environment={environment}
        />
      )}
    </>
  );
}
