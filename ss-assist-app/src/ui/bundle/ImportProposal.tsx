import { useId, useMemo, useState } from "react";
import { fieldName } from "./field-name";
import { and, SCHEME_NAME_MAX, type ImportEdits, type ImportPlan, type ImportStep, type NeededId, type PlanScheme } from "../../domain/bundle/import-plan";
import type { MappingChoice, ReviewedMapping, TargetItem } from "../../domain/bundle/mapping";
import type { EnvironmentName } from "../../domain/environments";
import type { ImportMap } from "../../domain/bundle/import-map";
import type { Issue } from "../../domain/proposal";
import { CheckList } from "../CheckList";
import { liveNote } from "../parts/ConfirmBox";
import { WorkingLine } from "../parts/WorkingLine";
import { plural } from "../text";
import { plainText } from "../plain-text";
import { Disclosure } from "../build/choice-parts";
import { ruleLines, type RuleLinesInput } from "../../domain/bundle/rule-lines";
import type { BundleRecord } from "../../domain/bundle/types";
import type { MissingItem } from "../../jobs/import/import-steps";
import { publishWarning } from "../../jobs/import/publish-warning";
import { stepChosen, withInsurerAdded, withInsurerBack, withoutInsurer, withStep, withTemplateType, withUnitsBack, withUnitsLeftOut } from "../../jobs/import/edits";
import type { EarlierUnits, ImportRunView } from "../../jobs/import/useImportChoices";
import { importMapOriginText, importMapText, missingText, needText, progressText, proposalLine, PROPOSAL_RESULT_TEXT, readBackText, readyText } from "../../jobs/import/words";
import { STEP_STATE_TEXT } from "../../jobs/step-state";
import { candidateText } from "./MappingReview";
import { Card } from "./Card";
import { EndorsementMatches } from "./EndorsementMatches";
import { RatingsReview } from "./RatingsReview";
import { useStepFold } from "./useStepFold";

// The import proposal, slice 7 Task 8. Artboards E12 (blocked) and E13 (ready).
// Code builds the proposal from the bundle and the reviewed mappings (buildImportPlan). The person renames the scheme,
// removes or adds insurers, turns Publish on, leaves out a step, and leaves out the units that an open mapping blocks.
// Each edit builds the plan again. The edits stay in React state.
// Slice 7 Task 10: with a run (useImportRun), Confirm runs the steps for insurers, the scheme, lookups, and endorsements
// when the proposal is ready. Task 14 adds the templates. Task 11 adds the question set, Publish, and the rules. The panel shows the progress of each step, the result, and the import map, which the person can download.
// Without a run, Confirm stays off and the text says that it writes nothing.

export const IMPORT_PROPOSAL_TEXT = {
  ...PROPOSAL_RESULT_TEXT,
  // Slice 12 Task 9: the download of the rating files after a run.
  ratingFiles: "Download the rating files",
  stepsNote: "Every item to create shows “new” until the target gives it an id.",
  putBackEarlier: (count: number) => (count === 1 ? "Put back the unit" : `Put back the ${count} units`),
} as const;

export type ImportProposalProps = {
  plan: ImportPlan;
  // The issues of validateProposal for the proposal of the plan. An empty list means ready.
  issues: readonly Issue[];
  environment: EnvironmentName;
  targetInsurers: readonly TargetItem[];
  edits: ImportEdits;
  onEdit: (edits: ImportEdits) => void;
  // The mappings of the review and the choice of a mapping, so that a block can be resolved where it shows.
  mappings?: readonly ReviewedMapping[];
  onChoose?: (key: string, choice: MappingChoice) => void;
  run?: ImportRunView;
  // The units that the person left out in an earlier session.
  earlier?: EarlierUnits;
  // The records of the bundle, for the words of the rules.
  records?: readonly BundleRecord[];
  // The published question set of an existing target scheme, for the same words.
  targetSet?: unknown;
  // Slice 2a Task 18: the import panel shows the import map in a section of its own. The run result then omits it.
  mapApart?: boolean;
};

// The note about the units that the person left out in an earlier session, with one button that puts them all back. The
// person keeps the choice by doing nothing.
export function EarlierLeftOut({ count, disabled, onPutBack }: EarlierUnits) {
  return (
    <>
      <p className="export-panel__flag export-panel__flag--warning">{IMPORT_PROPOSAL_TEXT.earlierLeftOut(count)}</p>
      <div className="export-row">
        <button type="button" className="small-button" disabled={disabled} onClick={onPutBack}>
          {IMPORT_PROPOSAL_TEXT.putBackEarlier(count)}
        </button>
      </div>
    </>
  );
}

function dependsText(step: ImportStep): string | undefined {
  if (step.dependsOn.length === 0) return undefined;
  return `depends on ${step.dependsOn.length === 1 ? "step" : "steps"} ${and(step.dependsOn.map(String))}`;
}

function stepDetail(step: ImportStep): string | undefined {
  const parts: string[] = [];
  if (step.kind === "scheme" && step.after) parts.push(String(step.after.name));
  if (step.reused) parts.push(`${plural(step.reused, "more lookup is", "more lookups are")} used again`);
  if (step.kind === "publish" && step.included) parts.push("a step you can leave out");
  const depends = dependsText(step);
  if (depends) parts.push(depends);
  return parts.length > 0 ? parts.join(", ") : undefined;
}

// The endorsements of an endorsement step, each as "<identifier>: <title>" from the record (slice 10 Task 2). A step can
// hold more than 1,000, so the list is closed at first.
function EndorsementNames({ step }: { step: ImportStep }) {
  const names = step.after && Array.isArray(step.after.endorsements) ? step.after.endorsements.map(String) : [];
  if (names.length === 0) return null;
  return (
    <details className="export-list__details">
      <summary>{`Show the ${plural(names.length, "endorsement", "endorsements")}`}</summary>
      <ul className="mapping-list" aria-label={`Endorsements of step ${step.n}`}>
        {names.map((name, index) => (
          <li key={index} className="compare__note">
            {name}
          </li>
        ))}
      </ul>
    </details>
  );
}

// Each rule that a rules step creates, in words, so that the person sees it before Confirm (slice 18 Task 9). A step can hold 500 rules, so
// Assist makes the words only when the person opens the list.
type RuleSource = Pick<RuleLinesInput, "records" | "mappings" | "targetSet">;

function RuleWords({ plan, step, source }: { plan: ImportPlan; step: ImportStep; source: RuleSource }) {
  return (
    <Disclosure label={`the ${plural(step.count, "rule", "rules")} in words`} of={`step ${step.n}`}>
      {() => <RuleList plan={plan} n={step.n} source={source} />}
    </Disclosure>
  );
}

function RuleList({ plan, n, source: { records, mappings, targetSet } }: { plan: ImportPlan; n: number; source: RuleSource }) {
  const lines = useMemo(() => ruleLines({ plan, step: n, records, toPlain: plainText, mappings, targetSet }), [plan, n, records, mappings, targetSet]);
  return (
    <ul className="mapping-list" aria-label={`Rules of step ${n}`}>
      {lines.map(({ key, text }) => (
        <li key={key} className="compare__note">
          {text}
        </li>
      ))}
    </ul>
  );
}

// Each field and setting that the scheme create sends, with its value, so that the person sees it before Confirm
// (Task 10a, review R3). The values are scheme configuration from the bundle. They show in the browser only.
function SchemeValues({ scheme }: { scheme: PlanScheme }) {
  if (scheme.fields.length === 0 && scheme.settings.length === 0) return null;
  return (
    <details className="export-list__details">
      <summary>Show the fields and settings that the create sends</summary>
      <ul className="mapping-list" aria-label="Fields and settings of the new scheme">
        {scheme.fields.map(({ name, value }) => (
          <li key={`field:${name}`} className="compare__note mono">{`${name}: ${JSON.stringify(value)}`}</li>
        ))}
        {scheme.settings.map(({ key, value }) => (
          <li key={`setting:${key}`} className="compare__note mono">{`Setting ${key}: ${JSON.stringify(value)}`}</li>
        ))}
      </ul>
    </details>
  );
}

function StepRow({ plan, step, edits, onEdit, scheme, rules }: { plan: ImportPlan; step: ImportStep; edits: ImportEdits; onEdit: ImportProposalProps["onEdit"]; scheme?: PlanScheme; rules?: RuleSource }) {
  const id = useId();
  const detail = stepDetail(step);
  const ownChoice = stepChosen(edits, step);
  return (
    <li className={`mapping-row ${step.included ? (step.open.length > 0 ? "mapping-row--unresolved" : "mapping-row--matched") : "mapping-row--left-out"}`} aria-label={`Step ${step.n}`}>
      <div className="mapping-row__head">
        <span className="mono mapping-row__source">{step.n}</span>
        <span className="mapping-row__name">{step.title}</span>
        <span className={`mapping-pill mapping-pill--${step.included ? "matched" : "choice"}`}>{step.included ? "Included" : "Left out"}</span>
      </div>
      {detail && <p className="compare__note">{detail}</p>}
      {step.leftOut && <p className="compare__note">{`Left out. ${step.leftOut.reason}`}</p>}
      {step.required && <p className="compare__note">{step.required}</p>}
      {scheme?.shared && (
        <p className="compare__note">
          <strong>{scheme.shared}</strong>
        </p>
      )}
      {step.notes && step.notes.length > 0 && (
        <ul className="mapping-list" aria-label={`Notes of step ${step.n}`}>
          {step.notes.map((note, index) => (
            <li key={index} className="compare__note">
              {note}
            </li>
          ))}
        </ul>
      )}
      {scheme && <SchemeValues scheme={scheme} />}
      {step.kind === "endorsements" && <EndorsementNames step={step} />}
      {step.kind === "rules" && step.included && rules && <RuleWords plan={plan} step={step} source={rules} />}
      {step.open.length > 0 && <p className="error">{`Needs a mapping: ${step.open.map(needText).join(", ")}.`}</p>}
      <div className="export-row">
        <input
          id={id}
          name={fieldName("import-step", step.key)}
          type="checkbox"
          checked={ownChoice}
          disabled={step.required !== undefined}
          onChange={(event) => onEdit(withStep(edits, step, event.target.checked))}
        />
        <label htmlFor={id}>{step.kind === "publish" ? (step.required ? `Publish the saved question set (step ${step.n}). Required.` : `Publish the saved question set (step ${step.n}). Off by default.`) : `Include step ${step.n}`}</label>
      </div>
    </li>
  );
}

// More candidates than this need the mapping review, which has a list with a filter.
const CANDIDATES_MAX = 3;

// The units that an open mapping blocks, in one group for each mapping, with one button that leaves them out.
function BlockedGroups({ plan, environment, edits, onEdit, mappings, onChoose }: Pick<ImportProposalProps, "plan" | "environment" | "edits" | "onEdit" | "mappings" | "onChoose">) {
  const groups = new Map<string, { need: NeededId; units: { key: string; label: string }[] }>();
  for (const unit of plan.blocked) {
    for (const need of unit.open) {
      const group = groups.get(need.key) ?? { need, units: [] };
      group.units.push({ key: unit.key, label: unit.label });
      groups.set(need.key, group);
    }
  }
  if (groups.size === 0) return null;
  return (
    <>
      <h3 className="export-card__label">Units that an open mapping blocks</h3>
      <p className="compare__note">Resolve each mapping in the mapping review, or leave out the units that need it. The proposal lists each unit left out.</p>
      {[...groups.values()].map(({ need, units }) => {
        const label = needText(need);
        const shown = units.slice(0, 10).map(({ label: text }) => text);
        // Slice 10 Task 13: a template whose file is a PDF, DOC, or DOCX file under another type.
        const mapping = onChoose && mappings?.find(({ key }) => key === need.key);
        const candidates = mapping && mapping.state === "choice" && mapping.candidates.length <= CANDIDATES_MAX ? mapping.candidates : [];
        const offer = plan.templateTypes?.find(({ key, set }) => !set && need.key === `template-file:${key}`);
        return (
          <div key={need.key} role="group" aria-label={label} className="mapping-row mapping-row--unresolved">
            <div className="mapping-row__head">
              <span className="mapping-row__name">{label}</span>
            </div>
            {need.reason && <p className="compare__note">{need.reason}</p>}
            <p className="compare__note">{`Blocks ${plural(units.length, "unit", "units")}: ${shown.join(", ")}${units.length > shown.length ? `, and ${units.length - shown.length} more` : ""}.`}</p>
            <div className="export-row">
              {mapping &&
                candidates.map((item) => (
                  <button key={item.id} type="button" className="small-button" onClick={() => onChoose?.(mapping.key, { kind: "use", target: item })}>
                    {candidateText(mapping.idKind, item, environment)}
                  </button>
                ))}
              <button
                type="button"
                className="small-button"
                onClick={() => onEdit(withUnitsLeftOut(edits, units.map(({ key }) => key)))}
              >
                {`Leave out the ${plural(units.length, "unit", "units")} that ${units.length === 1 ? "needs" : "need"} it`}
              </button>
              {offer && (
                <button type="button" className="small-button" onClick={() => onEdit(withTemplateType(edits, offer.key, true))}>
                  {`Set the type of ${offer.name} to ${offer.to}`}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}

// Slice 10 Task 13: each kept template whose type the person set to that of its file, with a button that keeps the type
// of the bundle. The template is then blocked again until the person leaves it out or sets the type.
function TemplateTypes({ plan, edits, onEdit }: Pick<ImportProposalProps, "plan" | "edits" | "onEdit">) {
  // A template that is left out gets no write, so its change does not show (review of Task 13).
  const leftOut = new Set(plan.leftOut.map(({ key }) => key));
  const set = (plan.templateTypes ?? []).filter((offer) => offer.set && !leftOut.has(offer.key));
  if (set.length === 0) return null;
  return (
    <>
      <h3 className="export-card__label">Template types changed</h3>
      <ul className="mapping-list" aria-label="Template types changed">
        {set.map((offer) => (
          <li key={offer.key} className="mapping-row mapping-row--matched">
            <span className="mapping-row__name">{`${offer.name}: ${offer.from} to ${offer.to}`}</span>
            <span className="compare__note"> The create sends the type of the file, so that SchemeServe takes the file.</span>
            <button type="button" className="small-button" onClick={() => onEdit(withTemplateType(edits, offer.key, false))}>
              {`Keep the type ${offer.from} for ${offer.name}`}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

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
export function ImportMapPart({ map, saved, running, waitingFiles, onDownload, onForget }: { map: ImportMap; saved: boolean; running: boolean; waitingFiles?: number; onDownload: () => void; onForget?: () => void }) {
  const [forgetting, setForgetting] = useState(false);
  return (
    <>
      <p className="compare__note">{importMapOriginText(map)}</p>
      <p className="compare__note">{importMapText(map, saved)}</p>
      {saved && <p className="compare__note">{PROPOSAL_RESULT_TEXT.mapStays}</p>}
      {!saved && <p className="error">{IMPORT_PROPOSAL_TEXT.notSaved}</p>}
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
      {forgetting && <p className="compare__note">{IMPORT_PROPOSAL_TEXT.forget}{waitingFiles ? IMPORT_PROPOSAL_TEXT.forgetFiles(waitingFiles) : ""}</p>}
    </>
  );
}

function RunResult({ plan, run, environment, mapApart }: { plan: ImportPlan; run: ImportRunView; environment: EnvironmentName; mapApart: boolean }) {
  const { state, map } = run;
  const titleOf = (n: number) => plan.steps.find((step) => step.n === n)?.title ?? `Step ${n}`;
  const warning = state.status === "finished" ? publishWarning({ plan, run: state.run, map, missing: run.missing.map(({ key }) => key), hasRatingFiles: run.ratingFiles !== undefined && run.ratingFiles.isOfLastRun !== false }) : undefined;
  return (
    <>
      {state.status === "running" && (
        <WorkingLine
          text={progressText(state.progress)}
          className="compare__note"
        />
      )}
      {state.status === "refused" && (
        <p className="error" role="alert">
          {state.reason}
        </p>
      )}
      {state.status === "finished" && (
        <>
          <h3 className="export-card__label">Result</h3>
          {warning !== undefined && (
            <p className="export-panel__flag export-panel__flag--warning" role="alert">
              {warning}
            </p>
          )}
          <ol className="mapping-list" aria-label="Result">
            {state.run.result.steps.map((step) => (
              <li key={step.n} className={`mapping-row mapping-row--${step.state === "done" ? "matched" : step.state === "not run" ? "left-out" : "unresolved"}`} aria-label={`Result of step ${step.n}`}>
                <div className="mapping-row__head">
                  <span className="mono mapping-row__source">{step.n}</span>
                  <span className="mapping-row__name">{titleOf(step.n)}</span>
                  <span className="compare__note">{STEP_STATE_TEXT[step.state]}</span>
                </div>
                {/* Slice 12 Task 10d: each line of a message, such as one rating of the ratings step, shows apart. */}
                {(step.message ? step.message.split("\n") : []).map((line, index) => (
                  <p key={index} className="compare__note">
                    {line}
                  </p>
                ))}
              </li>
            ))}
          </ol>
          <p className="compare__note">
            {readBackText(state.run)}
          </p>
          {state.run.result.readBack.some(({ matches }) => !matches) && (
            <ul className="mapping-list" aria-label="Read-back differences">
              {state.run.result.readBack
                .filter(({ matches }) => !matches)
                .slice(0, 20)
                .map((row, index) => (
                  <li key={index} className="mapping-row mapping-row--unresolved">
                    <span className="mapping-row__name">{row.field}</span>
                    <span className="compare__note">{` Intended ${JSON.stringify(row.intended)}, read back ${JSON.stringify(row.readBack)}.`}</span>
                  </li>
                ))}
            </ul>
          )}
        </>
      )}
      {run.missing.length > 0 && (
        <>
          <h3 className="export-card__label">Missing on the target</h3>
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
        </div>
      )}
      {state.status !== "running" && run.ratingFiles && run.onDownloadRatingFiles && (
        <>
          <p className="compare__note">{IMPORT_PROPOSAL_TEXT.ratingFilesNote(run.ratingFiles.files, environment)}</p>
          <div className="export-row">
            <button type="button" className="small-button" onClick={run.onDownloadRatingFiles}>
              {IMPORT_PROPOSAL_TEXT.ratingFiles}
            </button>
          </div>
        </>
      )}
      {!mapApart && map && map.entries.length > 0 && (
        <>
          <h3 className="export-card__label">Import map</h3>
          <ImportMapPart map={map} saved={run.saved} running={state.status === "running"} waitingFiles={run.ratingFiles?.isDownloaded ? 0 : run.ratingFiles?.files} onDownload={run.onDownload} {...(run.onForget ? { onForget: run.onForget } : {})} />
        </>
      )}
    </>
  );
}

// The name and the insurers of the new scheme, which the person can edit.
function SchemeEdits({ plan, environment, targetInsurers, edits, onEdit }: Pick<ImportProposalProps, "plan" | "environment" | "targetInsurers" | "edits" | "onEdit">) {
  const nameId = useId();
  const addId = useId();
  // A removed insurer comes back with "Put back", not as an added insurer.
  const onScheme = new Set([...plan.insurers, ...plan.removedInsurers].flatMap(({ target }) => (target ? [target.id] : [])));
  const addable = targetInsurers.filter(({ id }) => !onScheme.has(id));
  return (
    <>
      <h3 className="export-card__label">
        <label htmlFor={nameId}>Name of the new scheme</label>
      </h3>
      <input
        id={nameId}
        name="import-scheme-name"
        type="text"
        className="mapping-row__category"
        value={edits.schemeName ?? plan.schemeName}
        onChange={(event) => onEdit({ ...edits, schemeName: event.target.value })}
      />
      <p className="compare__note">{`${(edits.schemeName ?? plan.schemeName).trim().length} of ${SCHEME_NAME_MAX} characters`}</p>

      <h3 className="export-card__label">Insurers of the new scheme</h3>
      <ul className="mapping-list" aria-label="Insurers of the new scheme">
        {plan.insurers.map((insurer) => (
          <li key={insurer.key} className={`mapping-row mapping-row--${insurer.open ? "unresolved" : insurer.create ? "create" : "matched"}`} aria-label={`Insurer ${insurer.name}`}>
            <div className="mapping-row__head">
              <span className="mapping-row__name">{insurer.name}</span>
              {insurer.target && <span className="mono mapping-row__target">{`${environment} ${insurer.target.id}`}</span>}
              <span className="compare__note">{insurer.open ? "not resolved" : insurer.create ? "new" : insurer.added ? "added by you" : "matched"}</span>
              <button
                type="button"
                className="small-button"
                onClick={() => onEdit(withoutInsurer(edits, insurer))}
              >
                {`Remove ${insurer.name}`}
              </button>
            </div>
          </li>
        ))}
        {plan.removedInsurers.map((insurer) => (
          <li key={insurer.key} className="mapping-row mapping-row--left-out" aria-label={`Insurer ${insurer.name}, removed`}>
            <div className="mapping-row__head">
              <span className="mapping-row__name">{insurer.name}</span>
              <span className="compare__note">removed by you. Its units are left out.</span>
              <button type="button" className="small-button" onClick={() => onEdit(withInsurerBack(edits, insurer.key))}>
                {`Put back ${insurer.name}`}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {addable.length > 0 && (
        <div className="export-row">
          <label htmlFor={addId}>{`Add an insurer of ${environment}`}</label>
          <select
            id={addId}
            name="import-add-insurer"
            className="mapping-row__picker"
            value=""
            onChange={(event) => {
              const item = addable.find(({ id }) => id === Number(event.target.value));
              if (item) onEdit(withInsurerAdded(edits, item));
            }}
          >
            <option value="">Pick an insurer</option>
            {addable.map((item) => (
              <option key={item.id} value={String(item.id)}>
                {`${item.name} (${item.id})`}
              </option>
            ))}
          </select>
        </div>
      )}
    </>
  );
}

export function ImportProposal({ plan, issues, environment, targetInsurers, edits, onEdit, mappings, onChoose, run, earlier, mapApart = false, records, targetSet }: ImportProposalProps) {
  const confirmNote = useId();
  const liveId = useId();
  // The Confirm buttons of the import do not use ConfirmBox, so each one shows the live text itself.
  const live = liveNote(environment);
  const ready = issues.length === 0 && plan.ready;
  const included = plan.steps.filter(({ included: on }) => on).length;
  const blockedText = issues.map(({ title }) => title).join(". ");
  // The result of a run is in this card, so the card cannot fold while it shows.
  const isRunShown = run !== undefined && run.state.status !== "idle";
  const { fold } = useStepFold({
    line: proposalLine(plan, ready),
    problem: ready ? undefined : `Blocked: ${blockedText}.`,
  });
  return (
    <Card title={`Import proposal: ${plan.schemeName || "a new scheme"} to ${environment}`} fold={isRunShown ? undefined : fold}>
      {ready ? <p className="banner banner--all-done">{readyText(plan)}</p> : <p className="error">{`Blocked: ${blockedText}.`}</p>}
      {earlier && <EarlierLeftOut {...earlier} />}

      {plan.later ? (
        // Task 12: a later batch creates no scheme. It adds to the scheme of the import map.
        <p className="compare__note">{(plan.later.existing ? IMPORT_PROPOSAL_TEXT.existing : IMPORT_PROPOSAL_TEXT.later)(plan.later.schemeName, plan.later.schemeId, environment, plan.steps)}</p>
      ) : (
        <SchemeEdits plan={plan} environment={environment} targetInsurers={targetInsurers} edits={edits} onEdit={onEdit} />
      )}

      <h3 className="export-card__label">Steps</h3>
      <p className="compare__note">{`${plural(plan.steps.length, "step", "steps")} in the order they run: ${included} included. ${IMPORT_PROPOSAL_TEXT.stepsNote}`}</p>
      <ol className="mapping-list" aria-label="Steps">
        {plan.steps.map((step) => (
          <StepRow key={step.key} plan={plan} step={step} edits={edits} onEdit={onEdit} {...(records ? { rules: { records, mappings, targetSet } } : {})} {...(step.kind === "scheme" ? { scheme: plan.scheme } : {})} />
        ))}
      </ol>

      {/* Slice 12 Task 7: the ratings of the ratings step. */}
      {plan.ratings && <RatingsReview ratings={plan.ratings} environment={environment} targetInsurers={targetInsurers} edits={edits} onEdit={onEdit} />}

      <BlockedGroups plan={plan} environment={environment} edits={edits} onEdit={onEdit} {...(mappings ? { mappings } : {})} {...(onChoose ? { onChoose } : {})} />
      <TemplateTypes plan={plan} edits={edits} onEdit={onEdit} />
      <EndorsementMatches plan={plan} edits={edits} onEdit={onEdit} environment={environment} />

      {plan.leftOut.length > 0 && (
        <>
          <h3 className="export-card__label">Units left out</h3>
          <ul className="mapping-list" aria-label="Units left out">
            {plan.leftOut.map((unit) => (
              <li key={unit.key} className="mapping-row mapping-row--left-out">
                <span className="mapping-row__name">{unit.label}</span>
                <span className="compare__note">{` ${unit.reason}`}</span>
                {edits.leftOutUnits.includes(unit.key) && (
                  <button type="button" className="small-button" onClick={() => onEdit(withUnitsBack(edits, [unit.key]))}>
                    {`Put back ${unit.label}`}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {plan.broken.length > 0 && (
        <>
          <h3 className="export-card__label">References broken on the source too</h3>
          <ul className="mapping-list" aria-label="References broken on the source too">
            {plan.broken.map((item) => {
              const label = `${item.idKind === "lookup" ? "Lookup" : item.idKind === "endorsement" ? "Endorsement" : "Template"} ${item.name || String(item.sourceId)}`;
              return (
                <li key={item.key} className="mapping-row mapping-row--broken" aria-label={label}>
                  <span className="mapping-row__name">{label}</span>
                  <span className="compare__note">{` ${item.idKind === "lookup" ? IMPORT_PROPOSAL_TEXT.brokenLookup : IMPORT_PROPOSAL_TEXT.brokenByName}`}</span>
                  {item.uses.length > 0 && <span className="compare__note">{` Used by ${item.uses.slice(0, 10).join(", ")}${item.uses.length > 10 ? `, and ${item.uses.length - 10} more` : ""}.`}</span>}
                </li>
              );
            })}
          </ul>
        </>
      )}

      <h3 className="export-card__label">Checks</h3>
      <CheckList results={plan.checks} />

      {run && run.state.status === "idle" && run.map && run.map.entries.some(({ how }) => how === "created") && <p className="compare__note">{IMPORT_PROPOSAL_TEXT.continues(run.map.entries.length)}</p>}
      {live !== null && (
        <p id={liveId} className="export-panel__flag export-panel__flag--warning">
          {live}
        </p>
      )}
      <div className="export-row">
        <button type="button" className="primary-button" disabled={!ready || !run || run.state.status === "running"} aria-describedby={live === null ? confirmNote : `${liveId} ${confirmNote}`} onClick={run?.onConfirm}>
          {`Confirm ${plural(included, "step", "steps")} on ${environment}`}
        </button>
      </div>
      <p id={confirmNote} className="compare__note">
        {run ? (ready ? IMPORT_PROPOSAL_TEXT.writes(environment, plan.steps) : `Confirm is off until the proposal is ready. ${IMPORT_PROPOSAL_TEXT.writes(environment, plan.steps)}`) : ready ? IMPORT_PROPOSAL_TEXT.noWrite : `Confirm is off until the proposal is ready. ${IMPORT_PROPOSAL_TEXT.noWrite}`}
      </p>
      {run && <RunResult plan={plan} run={run} environment={environment} mapApart={mapApart} />}
    </Card>
  );
}
