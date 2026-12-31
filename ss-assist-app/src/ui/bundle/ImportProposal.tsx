import { useEffect, useId, useRef, type ReactNode } from "react";
import { SCHEME_NAME_MAX, type ImportEdits, type ImportPlan } from "../../domain/bundle/import-plan";
import { LARGE_LOOKUP_TEXT } from "../../domain/bundle/large-lookups";
import type { MappingChoice, ReviewedMapping, TargetItem } from "../../domain/bundle/mapping";
import type { BundleRecord } from "../../domain/bundle/types";
import type { EnvironmentName } from "../../domain/environments";
import type { Issue } from "../../domain/proposal";
import { withInsurerAdded, withInsurerBack, withoutInsurer, withTemplateType, withUnitsBack } from "../../jobs/import/edits";
import type { EarlierUnits, ImportRunView } from "../../jobs/import/useImportChoices";
import { brokenLine, isPlanOfRun, leftOutLine, openNeedsText, proposalLine, PROPOSAL_RESULT_TEXT, readyText } from "../../jobs/import/words";
import { CheckList } from "../CheckList";
import { liveNote, TYPED_REPLY_NOTE } from "../parts/ConfirmBox";
import { WorkingLine } from "../parts/WorkingLine";
import { plural } from "../text";
import { Card } from "./Card";
import { EndorsementMatches } from "./EndorsementMatches";
import { ImportBlock, type TargetLists } from "./ImportBlock";
import { ImportRunResult, RATING_FILES_LABEL } from "./ImportRunResult";
import { ImportSteps } from "./ImportSteps";
import { RatingsReview } from "./RatingsReview";
import { FoldList, SearchList } from "./SearchList";
import { SearchPicker } from "./SearchPicker";
import { useStepFold } from "./useStepFold";

// The import proposal, slice 7 Task 8. Artboards E12 (blocked) and E13 (ready).
// Code builds the proposal from the bundle and the reviewed mappings (buildImportPlan). The person renames the scheme,
// removes or adds insurers, turns Publish on, leaves out a step, and leaves out the units that an open mapping blocks.
// Each edit builds the plan again. The edits stay in React state.
// Slice 7 Task 10: with a run (useImportRun), Confirm runs the steps for insurers, the scheme, lookups, and endorsements
// when the proposal is ready. Task 14 adds the templates. Task 11 adds the question set, Publish, and the rules. The panel shows the progress of each step, the result, and the import map, which the person can download.
// Without a run, Confirm stays off and the text says that it writes nothing.
// Slice 19 Task 9: the proposal has the parts Action, Change, and Result. Action has what blocks the import and the checks.
// Change has what the person signs off, with Confirm. Result has the run and what the target gave back.

export const IMPORT_PROPOSAL_TEXT = {
  ...PROPOSAL_RESULT_TEXT,
  // Slice 12 Task 9: the download of the rating files after a run.
  ratingFiles: RATING_FILES_LABEL,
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
  // The insurers and the lookups of the target that the person can pick beside a block.
  lists?: TargetLists;
  // Opens the mapping review and gives it the focus.
  onOpenReview?: () => void;
  run?: ImportRunView;
  // The units that the person left out in an earlier session.
  earlier?: EarlierUnits;
  // Slice 2a Task 18: the import panel shows the import map in a section of its own. The run result then omits it.
  mapApart?: boolean;
  // Slice 18 Task 9: the records of the bundle, for the words of its rules. Without them, a rules step shows no list.
  records?: readonly BundleRecord[];
  // The published question set of an existing target scheme, for the same words.
  targetSet?: unknown;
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

// Slice 10 Task 13: each kept template whose type the person set to that of its file, with a button that keeps the type
// of the bundle. The template is then blocked again until the person leaves it out or sets the type.
function TemplateTypes({ plan, edits, onEdit }: Pick<ImportProposalProps, "plan" | "edits" | "onEdit">) {
  // A template that is left out gets no write, so its change does not show (review of Task 13).
  const leftOut = new Set(plan.leftOut.map(({ key }) => key));
  const set = (plan.templateTypes ?? []).filter((offer) => offer.set && !leftOut.has(offer.key));
  if (set.length === 0) return null;
  return (
    <>
      <h4 className="export-card__label">Template types changed</h4>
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

// One numbered part inside the card.
function ProposalPart({ n, title, subtitle, children }: { n: number; title: string; subtitle: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="import-part" aria-labelledby={id}>
      <div className="import-part__head">
        <span className="part-number" aria-hidden="true">
          {n}
        </span>
        <h3 id={id} className="import-part__title">
          {title}
        </h3>
        <span className="import-part__subtitle">{subtitle}</span>
      </div>
      {children}
    </section>
  );
}

// The name and the insurers of the new scheme, which the person can edit.
function SchemeEdits({ plan, environment, targetInsurers, edits, onEdit }: Pick<ImportProposalProps, "plan" | "environment" | "targetInsurers" | "edits" | "onEdit">) {
  const nameId = useId();
  const countId = useId();
  // A removed insurer comes back with "Put back", not as an added insurer.
  const onScheme = new Set([...plan.insurers, ...plan.removedInsurers].flatMap(({ target }) => (target ? [target.id] : [])));
  const addable = targetInsurers.filter(({ id }) => !onScheme.has(id));
  const name = edits.schemeName ?? plan.schemeName;
  return (
    <>
      <h4 className="export-card__label">
        <label htmlFor={nameId}>Name of the new scheme</label>
      </h4>
      <div className="scheme-name">
        <input
          id={nameId}
          name="import-scheme-name"
          type="text"
          className="input scheme-name__input"
          value={name}
          aria-describedby={countId}
          onChange={(event) => onEdit({ ...edits, schemeName: event.target.value })}
        />
        <span id={countId} className="map-row__hint">{`${name.trim().length} of ${SCHEME_NAME_MAX}`}</span>
      </div>

      <h4 className="export-card__label">Insurers of the new scheme</h4>
      <ul className="insurer-chips" aria-label="Insurers of the new scheme">
        {plan.insurers.map((insurer) => (
          <li key={insurer.key} className={`insurer-chip${insurer.open ? " insurer-chip--open" : ""}`} aria-label={`Insurer ${insurer.name}`}>
            <span>{insurer.name}</span>
            {insurer.target && <span className="mono insurer-chip__note">{`${environment} ${insurer.target.id}`}</span>}
            <span className="insurer-chip__note">{insurer.open ? "not resolved" : insurer.create ? "new" : insurer.added ? "added by you" : "matched"}</span>
            <button type="button" className="insurer-chip__button" aria-label={`Remove ${insurer.name}`} onClick={() => onEdit(withoutInsurer(edits, insurer))}>
              Remove
            </button>
          </li>
        ))}
        {plan.removedInsurers.map((insurer) => (
          <li key={insurer.key} className="insurer-chip insurer-chip--removed" aria-label={`Insurer ${insurer.name}, removed`}>
            <span>{insurer.name}</span>
            <span className="insurer-chip__note">removed by you. Its units are left out.</span>
            <button type="button" className="insurer-chip__button" aria-label={`Put back ${insurer.name}`} onClick={() => onEdit(withInsurerBack(edits, insurer.key))}>
              Put back
            </button>
          </li>
        ))}
      </ul>
      {addable.length > 0 && (
        <div className="export-row">
          <span aria-hidden="true">{`Add an insurer of ${environment}`}</span>
          <SearchPicker
            label={`Add an insurer of ${environment}`}
            name="import-add-insurer"
            items={addable.map((item) => ({ value: String(item.id), label: `${item.name} (${item.id})` }))}
            value=""
            placeholder="Pick an insurer"
            onPick={(value) => {
              const item = addable.find(({ id }) => String(id) === value);
              if (item) onEdit(withInsurerAdded(edits, item));
            }}
          />
        </div>
      )}
    </>
  );
}

function LeftOutUnits({ plan, edits, onEdit }: Pick<ImportProposalProps, "plan" | "edits" | "onEdit">) {
  if (plan.leftOut.length === 0) return null;
  const byPerson = new Set(edits.leftOutUnits);
  const items = plan.leftOut.map((unit) => ({
    key: unit.key,
    text: `${unit.label} ${unit.reason}`,
    node: (isHidden: boolean) => (
      <li key={unit.key} className="mapping-row mapping-row--left-out" hidden={isHidden}>
        <span className="mapping-row__name">{unit.label}</span>
        <span className="compare__note">{` ${unit.reason}`}</span>
        {byPerson.has(unit.key) && (
          <button type="button" className="small-button" onClick={() => onEdit(withUnitsBack(edits, [unit.key]))}>
            {`Put back ${unit.label}`}
          </button>
        )}
      </li>
    ),
  }));
  return (
    <FoldList title="Units left out" line={leftOutLine(plan.leftOut)} count={items.length}>
      <SearchList label="Units left out" name="import-left-out" className="mapping-list" items={items} />
    </FoldList>
  );
}

const BROKEN_KIND_TEXT: Readonly<Record<string, string>> = { lookup: "Lookup", endorsement: "Endorsement" };

function BrokenReferences({ plan }: Pick<ImportProposalProps, "plan">) {
  if (plan.broken.length === 0) return null;
  const title = "References broken on the source too";
  const items = plan.broken.map((item) => {
    const label = `${BROKEN_KIND_TEXT[item.idKind] ?? "Template"} ${item.name || String(item.sourceId)}`;
    return {
      key: item.key,
      text: `${label} ${item.uses.join(" ")}`,
      node: (isHidden: boolean) => (
        <li key={item.key} className="mapping-row mapping-row--broken" aria-label={label} hidden={isHidden}>
          <span className="mapping-row__name">{label}</span>
          <span className="compare__note">{` ${item.idKind === "lookup" ? IMPORT_PROPOSAL_TEXT.brokenLookup : IMPORT_PROPOSAL_TEXT.brokenByName}`}</span>
          {item.uses.length > 0 && <span className="compare__note">{` Used by ${item.uses.slice(0, 10).join(", ")}${item.uses.length > 10 ? `, and ${item.uses.length - 10} more` : ""}.`}</span>}
        </li>
      ),
    };
  });
  return (
    <FoldList title={title} line={brokenLine(plan.broken)} count={items.length}>
      <SearchList label={title} name="import-broken" className="mapping-list" items={items} />
    </FoldList>
  );
}

// The box of Confirm. Its button is the only control of the proposal that writes.
function ImportConfirm({ plan, environment, ready, run }: { plan: ImportPlan; environment: EnvironmentName; ready: boolean; run: ImportRunView | undefined }) {
  const noteId = useId();
  const liveId = useId();
  const blockId = useId();
  const live = liveNote(environment);
  const included = plan.steps.filter(({ included: on }) => on).length;
  const describedBy = [...(live === null ? [] : [liveId]), noteId, ...(ready && run?.readingScheme === undefined ? [] : [blockId])].join(" ");
  return (
    <div className="confirm-box import-confirm">
      <div className="confirm-box__row">
        {live !== null && (
          <p id={liveId} className="export-panel__flag export-panel__flag--warning">
            {live}
          </p>
        )}
        <div className="confirm-box__step">
          <p id={noteId} className="confirm-box__step-text">
            {run?.isComplete ? IMPORT_PROPOSAL_TEXT.nothingLeft : run ? IMPORT_PROPOSAL_TEXT.writes(environment, plan.steps) : IMPORT_PROPOSAL_TEXT.noWrite}
          </p>
          {!ready && (
            <p id={blockId} className="confirm-box__reason">
              {["Confirm is off until the proposal is ready.", openNeedsText(plan.blocked)].filter(Boolean).join(" ")}
            </p>
          )}
          {ready && run?.readingScheme !== undefined && (
            <p id={blockId} className="confirm-box__reason">
              {IMPORT_PROPOSAL_TEXT.confirmWaits(run.readingScheme)}
            </p>
          )}
        </div>
        {run?.isComplete ? (
          <p className="confirm-box__confirmed" role="status">
            {IMPORT_PROPOSAL_TEXT.confirmed(environment, included, plan.steps.length)}
          </p>
        ) : (
          <button type="button" className="primary-button" disabled={!ready || !run || run.state.status === "running" || run.readingScheme !== undefined} aria-describedby={describedBy} onClick={run?.onConfirm}>
            {`Confirm ${plural(included, "step", "steps")} on ${environment}`}
          </button>
        )}
      </div>
      {!run?.isComplete && <p className="confirm-box__note">{TYPED_REPLY_NOTE}</p>}
    </div>
  );
}

// The check that repeats the open mappings of the box above it.
const MAPPING_CHECK = "import:mappings";

export function ImportProposal({ plan, issues, environment, targetInsurers, edits, onEdit, mappings, onChoose, lists, onOpenReview, run, earlier, mapApart = false, records, targetSet }: ImportProposalProps) {
  const ready = issues.length === 0 && plan.ready;
  const included = plan.steps.filter(({ included: on }) => on).length;
  const blockedText = `Blocked: ${issues.map(({ title }) => title).join(". ")}.`;
  // The result of a run is in this card, so the card cannot fold while it shows.
  const isRunShown = run !== undefined && run.state.status !== "idle";
  const isSamePlan = run?.isPlanOfRun ?? (run?.state.status === "finished" && isPlanOfRun(plan, run.state.plan));
  const isSignedOff = run?.state.status === "running" || isSamePlan;
  const { fold } = useStepFold({ line: proposalLine(plan, ready), problem: ready ? undefined : blockedText });
  // An open item goes when the person resolves it, with the button that had the focus. The focus then goes to the box, or to the
  // ready line when nothing is open.
  const box = useRef<HTMLDivElement>(null);
  const readyLine = useRef<HTMLParagraphElement>(null);
  const openCount = new Set(plan.blocked.flatMap(({ open }) => open.map(({ key }) => key))).size;
  const lastCount = useRef(openCount);
  useEffect(() => {
    if (openCount < lastCount.current && document.activeElement === document.body) (box.current ?? readyLine.current)?.focus();
    lastCount.current = openCount;
  }, [openCount]);
  const checks = plan.blocked.length > 0 ? plan.checks.filter(({ id }) => id !== MAPPING_CHECK) : plan.checks;
  return (
    <Card title={`Import proposal: ${plan.schemeName || "a new scheme"} to ${environment}`} fold={isRunShown ? undefined : fold}>
      <ProposalPart n={2} title="Action" subtitle="bundle checks and the mapping">
        {ready && run?.readingScheme !== undefined ? (
          <WorkingLine text={IMPORT_PROPOSAL_TEXT.readingScheme(run.readingScheme)} className="compare__note" />
        ) : ready ? (
          <p ref={readyLine} tabIndex={-1} className="banner banner--all-done">{readyText(plan)}</p>
        ) : (
          <ImportBlock boxRef={box} plan={plan} text={blockedText} environment={environment} edits={edits} onEdit={onEdit} mappings={mappings} onChoose={onChoose} lists={lists} onOpenReview={onOpenReview} />
        )}
        {earlier && <EarlierLeftOut {...earlier} />}
        <h4 className="export-card__label">Checks</h4>
        <CheckList results={checks} />
      </ProposalPart>

      <ProposalPart n={3} title="Change" subtitle={isSignedOff ? "what was signed off" : "the exact thing to sign off"}>
        {plan.later ? (
          // Task 12: a later batch creates no scheme. It adds to the scheme of the import map.
          <p className="compare__note">{(plan.later.existing ? IMPORT_PROPOSAL_TEXT.existing : IMPORT_PROPOSAL_TEXT.later)(plan.later.schemeName, plan.later.schemeId, environment, plan.steps)}</p>
        ) : (
          <SchemeEdits plan={plan} environment={environment} targetInsurers={targetInsurers} edits={edits} onEdit={onEdit} />
        )}

        <h4 className="export-card__label">Steps</h4>
        <p className="compare__note">{`${plural(plan.steps.length, "step", "steps")} in the order they run: ${included} included. ${IMPORT_PROPOSAL_TEXT.stepsNote}`}</p>
        <ImportSteps steps={plan.steps} edits={edits} onEdit={onEdit} scheme={plan.scheme} {...(records ? { rules: { plan, records, mappings, targetSet } } : {})} />

        {/* Slice 12 Task 7: the ratings of the ratings step. */}
        {plan.ratings && <RatingsReview ratings={plan.ratings} environment={environment} targetInsurers={targetInsurers} edits={edits} onEdit={onEdit} />}

        <TemplateTypes plan={plan} edits={edits} onEdit={onEdit} />
        <EndorsementMatches plan={plan} edits={edits} onEdit={onEdit} environment={environment} />
        <LeftOutUnits plan={plan} edits={edits} onEdit={onEdit} />
        <BrokenReferences plan={plan} />

        {run && run.state.status === "idle" && run.map && run.map.entries.some(({ how }) => how === "created") && <p className="compare__note">{IMPORT_PROPOSAL_TEXT.continues(run.map.entries.length)}</p>}
        {plan.largeLookups && !run?.isComplete && <p className="export-panel__flag export-panel__flag--warning">{LARGE_LOOKUP_TEXT.beforeConfirm(plan.largeLookups)}</p>}
        <ImportConfirm plan={plan} environment={environment} ready={ready} run={run} />
      </ProposalPart>

      <ProposalPart n={4} title="Result" subtitle="what happened">
        {run ? <ImportRunResult plan={plan} isSamePlan={isSamePlan} run={run} environment={environment} mapApart={mapApart} /> : <p className="compare__note">{IMPORT_PROPOSAL_TEXT.nothingWritten}</p>}
      </ProposalPart>
    </Card>
  );
}
