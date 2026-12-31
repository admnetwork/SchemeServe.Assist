import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { MappingReview as Review, MappingState, ReviewedMapping, TargetItem } from "../../domain/bundle/mapping";
import { needsTemplatePick, type TemplatePickItem } from "../../domain/bundle/template-pick";
import type { EnvironmentName } from "../../domain/environments";
import { itemName, nextStop, reviewGroups, rowLabel, type ReviewFold } from "../../jobs/import/review-groups";
import { foldNote, MAPPING_STATE_TEXT, openKindsText, stateCountText } from "../../jobs/import/words";
import { plural } from "../text";
import { Card, OpenText, type CardFold } from "./Card";
import { fieldName } from "./field-name";
import { MappingRow, pickList, type OnChoose } from "./MappingRow";
import { SharedLine, StatePill } from "./ReviewLine";
import { SearchList } from "./SearchList";

// The mapping review, slice 7 Task 7. Artboards E10 (the review) and E11 (the states of an insurer row). Slice 19 Task 8
// matched it to the artboards. Items that need nothing are small: one line, or one line for a whole kind. Each count goes
// to the next item of its state. The person picks a target item, creates an insurer from its source record, re-targets an
// insurer on purpose, creates a lookup empty, or gives the category id. Nothing is written. The import proposal is the
// next step. MappingRow.tsx has the row, and src/jobs/import/review-groups.ts has the groups.


export type MappingReviewProps = {
  schemeName: string;
  // Absent for a built bundle, which has no source environment.
  sourceEnvironment?: EnvironmentName;
  environment: EnvironmentName;
  review: Review;
  insurers: readonly TargetItem[];
  lookups: readonly TargetItem[];
  // Slice 10 Task 11: the templates that the person can pick in place of a template id that the bundle does not hold
  // (template-pick.ts). Undefined while the list is not known, such as while the target read runs in existing mode: the
  // row then shows no picker.
  templates?: readonly TemplatePickItem[];
  // The target id of each such template id that the import map of an earlier run holds, by mapping key. The row then
  // says so in place of the picker.
  mappedTemplates?: ReadonlyMap<string, number>;
  // The mapping keys that the import map of this bundle holds. An earlier run of the import made or used these items.
  importMapKeys?: ReadonlySet<string>;
  onChoose: OnChoose;
  // Builds the import proposal. Without it, "Build the proposal" is off.
  onBuild?: () => void;
  // Why "Build the proposal" is off (buildOffReason). The note under the button shows it first.
  buildOff?: string;
  // The fold of the finished step.
  fold?: CardFold | undefined;
};

const COUNTED: readonly MappingState[] = ["matched", "choice", "create", "unresolved", "broken"];

// The endorsements that the import creates. Each shows its identifier and its title, one on each line, because a title can
// hold a comma.
function CreatedEndorsements({ rows }: { rows: readonly ReviewedMapping[] }) {
  const items = rows.map((mapping) => {
    const text = itemName("endorsement", mapping) || String(mapping.sourceId);
    return { key: mapping.key, text, node: (isHidden: boolean) => <li key={mapping.key} hidden={isHidden}>{text}</li> };
  });
  return <SearchList label="Endorsements the import creates" name="map-created-endorsements" className="map-row__units" items={items} />;
}

// The state of the line, and each other state that a choice gave to one of its items.
function pillsOf({ rows, state }: ReviewFold) {
  const states = [state, ...COUNTED.filter((other) => other !== state && rows.some((row) => row.state === other))];
  return states.map((item) => <StatePill key={item} state={item} />);
}

function foldName({ idKind, state, label }: ReviewFold): string {
  return idKind === "endorsement" && state === "create" ? "Endorsements to create" : `${label}, ${MAPPING_STATE_TEXT[state]}`;
}

export function MappingReview(props: MappingReviewProps) {
  const nextId = useId();
  const openId = useId();
  const { review, schemeName, environment, sourceEnvironment, importMapKeys } = props;
  const root = useRef<HTMLDivElement>(null);
  // The items that already had a choice when the review opened keep a line of their own.
  const [apart] = useState(() => new Set(review.mappings.filter(({ choice }) => choice !== undefined).map(({ key }) => key)));
  const groups = useMemo(() => reviewGroups(review, apart), [review, apart]);
  const insurers = useMemo(() => pickList(props.insurers), [props.insurers]);
  const lookups = useMemo(() => pickList(props.lookups), [props.lookups]);
  // One function for the life of the review, so that a choice draws only its own row again.
  const latest = useRef(props.onChoose);
  latest.current = props.onChoose;
  const choose = useCallback<OnChoose>((key, choice) => latest.current(key, choice), []);

  // The shared lines that are open, and those that were open at least one time.
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [wasOpen, setWasOpen] = useState<ReadonlySet<string>>(new Set());
  const setFold = (key: string, isOpen: boolean) => {
    setOpen((current) => {
      const next = new Set(current);
      if (isOpen) next.add(key);
      else next.delete(key);
      return next;
    });
    if (isOpen) setWasOpen((current) => new Set(current).add(key));
  };

  // The last item that a count went to, and the item that gets the focus after its line opened.
  const last = useRef(new Map<MappingState, string>());
  const [goal, setGoal] = useState<{ key: string } | undefined>(undefined);
  useLayoutEffect(() => {
    if (!goal) return;
    const row = [...(root.current?.querySelectorAll<HTMLElement>("[data-map-key]") ?? [])].find((item) => item.dataset.mapKey === goal.key);
    row?.focus();
  }, [goal]);
  function goToNext(state: MappingState) {
    const stop = nextStop(groups, state, last.current.get(state));
    if (!stop) return;
    last.current.set(state, stop.key);
    if (stop.fold) setFold(stop.fold, true);
    setGoal({ key: stop.key });
  }

  const row = (mapping: ReviewedMapping, hidesReason = false, isHidden = false) => (
    <MappingRow
      key={mapping.key}
      mapping={mapping}
      environment={environment}
      sourceEnvironment={sourceEnvironment}
      insurers={insurers}
      lookups={lookups}
      templates={needsTemplatePick(mapping) ? props.templates : undefined}
      mappedTemplate={props.mappedTemplates?.get(mapping.key)}
      importMapKeys={importMapKeys}
      hidesReason={hidesReason}
      isHidden={isHidden}
      onChoose={choose}
    />
  );

  const openText = openKindsText(review);
  return (
    <Card title={`Mapping review: ${schemeName} to ${environment}`} fold={props.fold}>
      <div ref={root} className="map-review">
        <p className="compare__note">{`Assist mapped each reference by name. Every id from the bundle is a source id and means nothing on ${environment}.`}</p>
        <div className="map-counts" role="group" aria-label="Counts of the mappings. Each count goes to its next item.">
          <span>{`${plural(review.mappings.length, "mapping", "mappings")}.`}</span>
          {COUNTED.filter((state) => state !== "broken" || review.counts.broken > 0).map((state) => (
            <span key={state}>
              {review.counts[state] === 0 ? (
                stateCountText(state, 0)
              ) : (
                <button type="button" className="map-counts__link" onClick={() => goToNext(state)}>
                  {stateCountText(state, review.counts[state])}
                </button>
              )}
              .
            </span>
          ))}
        </div>
        {groups.map(({ title, count, note, lines }) => (
          <div key={title} className="mapping-group">
            <div className="map-review__head">
              <h3 className="export-card__label">
                {title} <span className="map-review__count">{count}</span>
              </h3>
              {note && <span className="compare__note">{note}</span>}
            </div>
            <ul className="map-list" aria-label={title}>
              {lines.map((line) => {
                if (line.kind === "row") return row(line.mapping);
                // One reason for all the items shows one time.
                const { reason } = line.rows[0];
                const isShared = reason !== undefined && line.rows.every((item) => item.reason === reason);
                return (
                  <SharedLine
                    key={line.key}
                    mapKey={line.key}
                    name={foldName(line)}
                    label={`${line.label}, ${MAPPING_STATE_TEXT[line.state]}`}
                    title={line.title}
                    state={line.state}
                    note={foldNote(line.rows, line.state, environment, importMapKeys)}
                    end={pillsOf(line)}
                    openCount={line.open}
                    isOpen={open.has(line.key)}
                    wasOpen={wasOpen.has(line.key)}
                    onToggle={() => setFold(line.key, !open.has(line.key))}
                  >
                    {() => (
                      <>
                        {isShared && <p className="map-row__text">{reason}</p>}
                        {line.idKind === "endorsement" && line.state === "create" ? (
                          <CreatedEndorsements rows={line.rows} />
                        ) : (
                          <SearchList
                            label={line.label}
                            name={fieldName("map-search", line.key)}
                            className="map-list"
                            items={line.rows.map((item) => ({ key: item.key, text: rowLabel(item), node: (isHidden: boolean) => row(item, isShared, isHidden) }))}
                            reveal={goal}
                          />
                        )}
                      </>
                    )}
                  </SharedLine>
                );
              })}
            </ul>
          </div>
        ))}
        <div className="export-row">
          <button type="button" className="primary-button map-review__build" disabled={!props.onBuild} aria-describedby={openText ? `${nextId} ${openId}` : nextId} onClick={props.onBuild}>
            Build the proposal
          </button>
          {openText && <OpenText id={openId} text={openText} />}
        </div>
        <p id={nextId} className="compare__note">
          {`${!props.onBuild && props.buildOff ? `${props.buildOff} ` : ""}${openText ? "The proposal lists each unit that an open mapping blocks. You can leave such units out." : "Every mapping is resolved."} Nothing is written.`}
        </p>
      </div>
    </Card>
  );
}
