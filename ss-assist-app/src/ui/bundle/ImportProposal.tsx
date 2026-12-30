import { useId, useState } from "react";
import { fieldName } from "./field-name";
import { SCHEME_NAME_MAX, type ImportEdits, type ImportPlan, type ImportStep, type NeededId, type PlanScheme } from "../../domain/bundle/import-plan";
import type { MappingChoice, ReviewedMapping, TargetItem } from "../../domain/bundle/mapping";
import type { EnvironmentName } from "../../domain/environments";
import type { ImportMap } from "../../domain/bundle/import-map";
import type { Issue } from "../../domain/proposal";
import { CheckList } from "../CheckList";
import { liveNote } from "../parts/ConfirmBox";
import { WorkingLine } from "../parts/WorkingLine";
import { plural } from "../text";
import type { MissingItem } from "../../jobs/import/import-steps";
import { publishWarning } from "../../jobs/import/publish-warning";
import { STATE_TEXT } from "../../jobs/import/import-result";
import { candidateText } from "./MappingReview";
import { EndorsementMatches } from "./EndorsementMatches";
import { ratingRouteCounts, type RatingRouteCounts } from "../../domain/bundle/rating-plan";
import { RatingsReview } from "./RatingsReview";
import type { ImportRunState } from "../../jobs/import/useImportRun";

// The import proposal, slice 7 Task 8. Artboards E12 (blocked) and E13 (ready).
// Code builds the proposal from the bundle and the reviewed mappings (buildImportPlan). The person renames the scheme,
// removes or adds insurers, turns Publish on, leaves out a step, and leaves out the units that an open mapping blocks.
// Each edit builds the plan again. The edits stay in React state.
// Slice 7 Task 10: with a run (useImportRun), Confirm runs the steps for insurers, the scheme, lookups, and endorsements
// when the proposal is ready. Task 14 adds the templates. Task 11 adds the question set, Publish, and the rules. The panel shows the progress of each step, the result, and the import map, which the person can download.
// Without a run, Confirm stays off and the text says that it writes nothing.

// What an import into an existing scheme does to its question set, from the included steps (slice 10 Task 18).
export function existingSetText(steps: readonly ImportStep[]): string {
  const on = (kind: ImportStep["kind"]) => steps.some((step) => step.kind === kind && step.included);
  if (on("question-set")) return on("publish") ? "It adds pages to its question set and publishes the set." : "It adds pages to its question set and does not publish them.";
  return on("publish") ? "It publishes the pages that an earlier run saved in its question set." : "It does not change its question set.";
}

export const IMPORT_PROPOSAL_TEXT = {
  // Slice 12 Task 9: the download of the rating files after a run.
  ratingFiles: "Download the rating files",
  ratingFilesNote: (files: number, environment: string) =>
    `The zip holds ${plural(files, "rating file", "rating files")} and the list of files. Upload each file in the admin site of ${environment}. The ratings screen of an insurer has one upload for each record type and risk group. The browser built the zip, and Assist did not store it.`,
  noWrite: "Confirm writes nothing yet. The import steps come in a later task. Assist sends no write.",
  ready: "Ready. Every id that a kept unit needs has a mapping, and every check passed.",
  // Slice 12 Task 10b: the ready text of a plan with ratings gives the count of each route of the ratings.
  readyWithRatings: "Ready. Every id that a kept unit needs has a mapping.",
  // The counts agree with the count line of the ratings review. A part for pending ratings shows only when one is pending.
  ratingsReady: ({ post, files, notMoved, blocked, pending }: RatingRouteCounts) =>
    `Ratings: ${post} to post, ${files} in the rating files, ${notMoved} not moved, ${blocked} blocked${pending > 0 ? `, ${pending} pending` : ""}.${
      notMoved + blocked > 0 ? ' Confirm does not move the ratings that show "not moved" or "blocked".' : ""
    }${pending > 0 ? " The run gives the route of each pending rating." : ""}`,
  brokenByName: "It moves as the source text, with no id mapped for it. It does not block.",
  brokenLookup:
    "Assist never sends its source id, so each unit that needs it is left out. It does not block. Pick a lookup in the mapping review to keep those units.",
  stepsNote: "Every item to create shows “new” until the target gives it an id.",
  // Slice 12 Task 10b: the kinds of the included steps only, and the time of the rules of the included steps only.
  writes: (environment: string, steps: readonly ImportStep[]) => {
    const included = steps.filter((step) => step.included);
    const kinds = [...new Set(included.map(({ kind }) => WRITE_KIND_TEXT[kind]))];
    const rules = included.filter(({ kind }) => kind === "rules").reduce((sum, step) => sum + step.count, 0);
    const what = kinds.length === 0 ? `Confirm writes nothing to ${environment}, because no step is included.` : `Confirm writes to ${environment}: ${and(kinds)}, in the order of the steps.`;
    const time =
      rules === 0
        ? "Each write waits 1 second after the one before."
        : `Each write waits 1 second after the one before, so ${rules.toLocaleString("en-GB")} ${rules === 1 ? "rule takes" : "rules take"} about ${plural(Math.max(1, Math.round(rules / 60)), "minute", "minutes")}.`;
    return `${what} ${time} A failure stops its step and each step that depends on it. Assist never sends a write again by itself.`;
  },
  later: (name: string, id: number, environment: string) =>
    `This import adds to the scheme ${name} (id ${id}) on ${environment}, which an earlier run of this bundle created. The import map gives every id of the earlier batches.`,
  existing: (name: string, id: number, environment: string, steps: readonly ImportStep[]) =>
    `This import adds to the existing scheme ${name} (id ${id}) on ${environment}. ${existingSetText(steps)} It adds no insurer to the scheme.`,
  continues: (count: number) => `An import map of an earlier run of this bundle is in this browser, with ${count === 1 ? "1 item" : `${count} items`}. Confirm continues from it and creates nothing again.`,
  // The units left out in an earlier session, near the top of the proposal and in the import map section.
  earlierLeftOut: (count: number) =>
    count === 1
      ? "1 unit is left out, from your choice in an earlier session. It stays out until you put it back, also with a new import map."
      : `${count} units are left out, from your choices in an earlier session. They stay out until you put them back, also with a new import map.`,
  putBackEarlier: (count: number) => (count === 1 ? "Put back the unit" : `Put back the ${count} units`),
  notSaved: "Browser storage refused the import map. Download it now, so that a later run can continue.",
  forget:
    "Download the import map first. A new import map knows none of the items that earlier runs created, so the next Confirm creates them again, and each read by name stops on an item that it does not know.",
} as const;

// The run of the proposal: its state, the import map, and the two actions of the person.
export type ImportRunView = {
  state: ImportRunState;
  map: ImportMap | undefined;
  saved: boolean;
  onConfirm: () => void;
  onDownload: () => void;
  // The items that the import map names and the target does not have. Each one can be created again behind its own
  // Confirm (Nic, 2026-11-30).
  missing: readonly MissingItem[];
  onRecreate: (key: string) => void;
  // The result as a markdown file.
  onDownloadResult?: () => void;
  // Start a new import map: the stored map becomes empty (re-review 2).
  onForget?: () => void;
  // Slice 12 Task 9: the rating files of the last run, and their download.
  ratingFiles?: { files: number };
  onDownloadRatingFiles?: () => void;
};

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
  earlier?: EarlierLeftOutProps;
  // Slice 2a Task 18: the import panel shows the import map in a section of its own. The run result then omits it.
  mapApart?: boolean;
};

export type EarlierLeftOutProps = { count: number; disabled: boolean; onPutBack: () => void };

// The note about the units that the person left out in an earlier session, with one button that puts them all back. The
// person keeps the choice by doing nothing.
export function EarlierLeftOut({ count, disabled, onPutBack }: EarlierLeftOutProps) {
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

// The words of each step kind in the Confirm text.
const WRITE_KIND_TEXT: Readonly<Record<ImportStep["kind"], string>> = {
  insurers: "insurers",
  scheme: "the scheme",
  "empty-lookups": "lookups",
  lookups: "lookups",
  endorsements: "endorsements",
  "endorsement-updates": "endorsements",
  templates: "templates",
  "question-set": "the question set",
  publish: "Publish",
  rules: "the rules",
  ratings: "the ratings",
};

// The text of the Confirm list of a plan, for the line in the conversation: the kinds of the included steps.
export function writeKindsText(steps: readonly ImportStep[]): string {
  return and([...new Set(steps.filter((step) => step.included).map(({ kind }) => WRITE_KIND_TEXT[kind]))]);
}

function needText(need: NeededId): string {
  const kind = need.idKind.replace("-", " ");
  return `${kind.charAt(0).toUpperCase()}${kind.slice(1)} ${need.name !== "" ? need.name : String(need.sourceId)}`;
}

function and(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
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

function toggle(list: readonly string[], key: string, on: boolean): string[] {
  return on ? [...list.filter((item) => item !== key), key] : list.filter((item) => item !== key);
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

function StepRow({ step, edits, onEdit, scheme }: { step: ImportStep; edits: ImportEdits; onEdit: ImportProposalProps["onEdit"]; scheme?: PlanScheme }) {
  const id = useId();
  const detail = stepDetail(step);
  // Publish is required when the bundle names a risk group by id (Task 11, Nic, 2026-11-30). The box then stays on.
  const ownChoice = step.kind === "publish" ? edits.publish || step.required !== undefined : !edits.leftOutSteps.includes(step.key);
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
      {step.open.length > 0 && <p className="error">{`Needs a mapping: ${step.open.map(needText).join(", ")}.`}</p>}
      <div className="export-row">
        <input
          id={id}
          name={fieldName("import-step", step.key)}
          type="checkbox"
          checked={ownChoice}
          disabled={step.required !== undefined}
          onChange={(event) =>
            onEdit(step.kind === "publish" ? { ...edits, publish: event.target.checked } : { ...edits, leftOutSteps: toggle(edits.leftOutSteps, step.key, !event.target.checked) })
          }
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
                onClick={() => onEdit({ ...edits, leftOutUnits: [...edits.leftOutUnits, ...units.map(({ key }) => key).filter((key) => !edits.leftOutUnits.includes(key))] })}
              >
                {`Leave out the ${plural(units.length, "unit", "units")} that ${units.length === 1 ? "needs" : "need"} it`}
              </button>
              {offer && (
                <button type="button" className="small-button" onClick={() => onEdit({ ...edits, templateTypes: toggle(edits.templateTypes ?? [], offer.key, true) })}>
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
            <button type="button" className="small-button" onClick={() => onEdit({ ...edits, templateTypes: toggle(edits.templateTypes ?? [], offer.key, false) })}>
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
        <span className="compare__note">{`The import map names id ${item.targetId}, and SchemeServe did not find it (step ${item.n}).`}</span>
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
export function ImportMapPart({ map, saved, running, onDownload, onForget }: { map: ImportMap; saved: boolean; running: boolean; onDownload: () => void; onForget?: () => void }) {
  const [forgetting, setForgetting] = useState(false);
  const created = map.entries.filter(({ how }) => how === "created").length;
  const matched = map.entries.filter(({ how }) => how === "matched").length;
  return (
    <>
      <p className="compare__note">{`${plural(map.entries.length, "item", "items")}: ${created} created, ${matched} matched. Ids and names only.${saved ? " Saved in this browser." : ""}`}</p>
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
      {forgetting && <p className="compare__note">{IMPORT_PROPOSAL_TEXT.forget}</p>}
    </>
  );
}

function RunResult({ plan, run, environment, mapApart }: { plan: ImportPlan; run: ImportRunView; environment: EnvironmentName; mapApart: boolean }) {
  const { state, map } = run;
  const titleOf = (n: number) => plan.steps.find((step) => step.n === n)?.title ?? `Step ${n}`;
  const warning = state.status === "finished" ? publishWarning({ plan, run: state.run, map, missing: run.missing.map(({ key }) => key), hasRatingFiles: run.ratingFiles !== undefined }) : undefined;
  return (
    <>
      {state.status === "running" && (
        <WorkingLine
          text={state.progress ? `Step ${state.progress.n}, ${state.progress.title}: ${state.progress.done} of ${state.progress.total}.${state.progress.detail ? ` ${state.progress.detail}.` : ""}` : "Assist is starting the import."}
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
                  <span className="compare__note">{STATE_TEXT[step.state]}</span>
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
            {`Read-back: ${plural(state.run.result.readBack.length, "value", "values")} read back, ${state.run.result.readBack.filter(({ matches }) => !matches).length} differ from the bundle.`}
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
      {state.status === "finished" && run.ratingFiles && run.onDownloadRatingFiles && (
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
          <ImportMapPart map={map} saved={run.saved} running={state.status === "running"} onDownload={run.onDownload} {...(run.onForget ? { onForget: run.onForget } : {})} />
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
                onClick={() =>
                  onEdit(
                    insurer.added
                      ? { ...edits, addedInsurers: edits.addedInsurers.filter(({ id }) => id !== insurer.target?.id) }
                      : { ...edits, removedInsurers: [...edits.removedInsurers, insurer.key] },
                  )
                }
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
              <button type="button" className="small-button" onClick={() => onEdit({ ...edits, removedInsurers: edits.removedInsurers.filter((key) => key !== insurer.key) })}>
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
              if (item) onEdit({ ...edits, addedInsurers: [...edits.addedInsurers, item] });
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

// The ready text. A plan with ratings gives the count of each route of the ratings (Task 10b).
function readyText(plan: ImportPlan): string {
  if (!plan.ratings || plan.ratings.length === 0) return IMPORT_PROPOSAL_TEXT.ready;
  return `${IMPORT_PROPOSAL_TEXT.readyWithRatings} ${IMPORT_PROPOSAL_TEXT.ratingsReady(ratingRouteCounts(plan.ratings))}`;
}

export function ImportProposal({ plan, issues, environment, targetInsurers, edits, onEdit, mappings, onChoose, run, earlier, mapApart = false }: ImportProposalProps) {
  const titleId = useId();
  const confirmNote = useId();
  const liveId = useId();
  // The Confirm buttons of the import do not use ConfirmBox, so each one shows the live text itself.
  const live = liveNote(environment);
  const ready = issues.length === 0 && plan.ready;
  const included = plan.steps.filter(({ included: on }) => on).length;
  const blockedText = issues.map(({ title }) => title).join(". ");
  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title" tabIndex={-1}>
        {`Import proposal: ${plan.schemeName || "a new scheme"} to ${environment}`}
      </h2>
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
          <StepRow key={step.key} step={step} edits={edits} onEdit={onEdit} {...(step.kind === "scheme" ? { scheme: plan.scheme } : {})} />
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
                  <button type="button" className="small-button" onClick={() => onEdit({ ...edits, leftOutUnits: edits.leftOutUnits.filter((key) => key !== unit.key) })}>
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
    </section>
  );
}
