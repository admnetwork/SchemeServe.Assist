import { useId, useState } from "react";
import { endorsementLabel } from "../../domain/bundle/endorsement-label";
import { fieldName } from "./field-name";
import {
  heldCreateText,
  INSURER_FIELDS,
  insurerFieldsOf,
  type InsurerFields,
  type MappingChoice,
  type MappingReview as Review,
  type MappingState,
  type ReviewedMapping,
  type TargetItem,
} from "../../domain/bundle/mapping";
import { needsTemplatePick, pickValue, TEMPLATE_PICK_TEXT, type TemplatePickItem } from "../../domain/bundle/template-pick";
import type { IdKind } from "../../domain/bundle/types";
import type { EnvironmentName } from "../../domain/environments";
import { plural } from "../text";

// The mapping review, slice 7 Task 7. Artboards E10 (the review) and E11 (the states of an insurer row).
// Each row shows the source item, the target item, and its state. The person picks a target item, creates an insurer
// from its source record, re-targets an insurer on purpose, creates a reference-only lookup empty, or gives the
// category id. The choices stay in React state. Nothing is written. The import proposal of Task 8 is the next step.

export const STATE_TEXT: Readonly<Record<MappingState, string>> = {
  matched: "Matched",
  choice: "Needs a choice",
  create: "Create",
  unresolved: "Not resolved",
  broken: "Broken on the source too",
};

// The label of one row by id kind.
const KIND_LABEL: Readonly<Record<IdKind, string>> = {
  scheme: "Scheme",
  insurer: "Insurer",
  "risk-group": "Risk group",
  lookup: "Lookup",
  endorsement: "Endorsement",
  template: "Template",
  "condition-type": "Condition type",
  "action-type": "Action type",
  "primary-category": "Primary category",
  "secondary-category": "Secondary category",
  "question-set": "Question set",
  page: "Page",
  question: "Question",
  rule: "Rule",
  condition: "Condition",
  action: "Action",
  parameter: "Parameter",
};

// A group lists the rows of its kinds. The group of the broken state lists the rows of that state, of any kind, and the
// other groups leave them out.
type Group = { title: string; kinds: readonly IdKind[]; note?: string; broken?: true };

export const BROKEN_GROUP_NOTE =
  "Each of these was already broken on the source. It moves as it is, with no id mapped for it, and does not block. A unit that needs a broken lookup id is left out, because Assist never sends a source id. Pick a lookup to keep such a unit.";

const GROUPS: readonly Group[] = [
  { title: "Insurers", kinds: ["insurer"], note: "An insurer that is not resolved never becomes any insurer. Insurer 0, any insurer, stays 0." },
  { title: "Lookups", kinds: ["lookup"], note: "Lookups belong to the account. A lookup with the exact name and the same columns is used again, not created again." },
  { title: "Templates", kinds: ["template"], note: "The import creates each template that the bundle holds on the new scheme, with its file. For a template id that the bundle does not hold, pick a template to use in its place, or leave out each unit that needs it." },
  { title: "Endorsements", kinds: ["endorsement"] },
  { title: "Condition and action types", kinds: ["condition-type", "action-type"], note: "The type ids are the same on every environment. Assist checks the name where it knows the type table. It cannot create a type." },
  { title: "Primary category", kinds: ["primary-category"], note: "The category keeps its id. Give another id only to change the scheme type." },
  { title: "Secondary category", kinds: ["secondary-category"], note: "The secondary category keeps its id too. Give another id only to change it." },
  { title: "Risk groups", kinds: ["risk-group"] },
  { title: "Scheme", kinds: ["scheme"] },
  { title: "Set by SchemeServe on create", kinds: ["question-set", "page", "question", "rule", "condition", "action", "parameter"] },
  { title: "Broken on the source too", kinds: ["lookup", "endorsement", "template"], note: BROKEN_GROUP_NOTE, broken: true },
];

// The most labels of uses that a row shows.
const USES_SHOWN = 10;

// The name of an item as the review shows it. An endorsement shows its identifier and its title (slice 10 Task 2).
function itemName(idKind: IdKind, item: { name: string; title?: string }): string {
  return idKind === "endorsement" && item.name !== "" ? endorsementLabel(item.name, item.title) : item.name;
}

// The button that maps an item to a candidate, in the review and beside a block in the proposal.
export function candidateText(idKind: IdKind, item: TargetItem, environment: EnvironmentName): string {
  return idKind === "condition-type" || idKind === "action-type" ? `Confirm the same id (${environment} ${item.id})` : `Use ${itemName(idKind, item)} (${environment} ${item.id})`;
}

function rowLabel(mapping: ReviewedMapping): string {
  if (mapping.count !== undefined) return `${KIND_LABEL[mapping.idKind]} ids`;
  const name = mapping.name !== "" ? itemName(mapping.idKind, mapping) : mapping.sourceId === null ? "with no name" : String(mapping.sourceId);
  return `${KIND_LABEL[mapping.idKind]} ${name}`;
}

// Every use of the mapping: the first USES_SHOWN in the row, and the rest in a closed list, so that the review names each
// rule and question that uses a lookup (Nic, 2026-11-29).
function Uses({ mapping }: { mapping: ReviewedMapping }) {
  if (mapping.uses.length === 0) return null;
  const labels = mapping.uses.map(({ label }) => label);
  const shown = labels.slice(0, USES_SHOWN);
  const rest = labels.slice(USES_SHOWN);
  const lead = mapping.state === "unresolved" || mapping.state === "choice" ? `Blocks ${plural(labels.length, "unit", "units")}:` : "Used by";
  return (
    <>
      <p className="compare__note">{`${lead} ${shown.join(", ")}${rest.length > 0 ? `, and ${rest.length} more` : ""}.`}</p>
      {rest.length > 0 && (
        <details className="mapping-row__more" role="group" aria-label={`${rest.length} more ${rest.length === 1 ? "use" : "uses"}`}>
          <summary>{`Show ${rest.length} more`}</summary>
          <ul>
            {rest.map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

export type MappingReviewProps = {
  schemeName: string;
  // Absent for a built bundle, which has no source environment.
  sourceEnvironment?: string;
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
  onChoose: (key: string, choice: MappingChoice | undefined) => void;
  // Builds the import proposal. Without it, "Build the proposal" is off.
  onBuild?: () => void;
  // Why "Build the proposal" is off (buildOffReason). The note under the button shows it first.
  buildOff?: string;
};

function TargetPicker({
  label,
  items,
  mapping,
  onChoose,
}: {
  label: string;
  items: readonly TargetItem[];
  mapping: ReviewedMapping;
  onChoose: MappingReviewProps["onChoose"];
}) {
  const value = mapping.choice?.kind === "use" ? String(mapping.choice.target.id) : "";
  return (
    <select
      className="mapping-row__picker"
      name={fieldName("target", mapping.key)}
      aria-label={label}
      value={value}
      onChange={(event) => {
        const id = Number(event.target.value);
        const item = items.find((entry) => entry.id === id);
        onChoose(mapping.key, item ? { kind: "use", target: item } : undefined);
      }}
    >
      <option value="">{mapping.idKind === "insurer" ? "Pick an insurer" : "Pick a lookup"}</option>
      {items.map((item) => (
        <option key={item.id} value={String(item.id)}>
          {`${item.name} (${item.id})`}
        </option>
      ))}
    </select>
  );
}

// Slice 10 Task 11: the pick of a template in place of a template id that the bundle does not hold.
function TemplatePicker({ mapping, items, environment, onChoose }: { mapping: ReviewedMapping; items: readonly TemplatePickItem[]; environment: EnvironmentName; onChoose: MappingReviewProps["onChoose"] }) {
  if (items.length === 0) return <p className="compare__note">{TEMPLATE_PICK_TEXT.none}</p>;
  return (
    <>
      {mapping.chosen && mapping.reason && <p className="compare__note">{mapping.reason}</p>}
      <div className="export-row">
        <select
          className="mapping-row__picker"
          name={fieldName("template", mapping.key)}
          aria-label={`Template on ${environment} in place of template ${String(mapping.sourceId)}`}
          value={pickValue(mapping.choice)}
          onChange={(event) => onChoose(mapping.key, items.find(({ value }) => value === event.target.value)?.choice)}
        >
          <option value="">{TEMPLATE_PICK_TEXT.pick}</option>
          {items.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
        {mapping.choice && (
          <button type="button" className="small-button" onClick={() => onChoose(mapping.key, undefined)}>
            Undo
          </button>
        )}
      </div>
    </>
  );
}

function InsurerForm({ mapping, fields, onChoose }: { mapping: ReviewedMapping; fields: InsurerFields; onChoose: MappingReviewProps["onChoose"] }) {
  const baseId = useId();
  return (
    <div className="mapping-row__form">
      <p className="compare__note">Fields from the source record. Each can change before create. The logo does not move.</p>
      {INSURER_FIELDS.map(({ field, label, required, max }) => {
        const id = `${baseId}-${field}`;
        const problem = mapping.problems.find((item) => item.field === field);
        return (
          <div key={field} className="mapping-row__field">
            <label htmlFor={id}>{label}</label>
            <input
              id={id}
              name={fieldName("insurer", mapping.key, field)}
              type="text"
              value={fields[field] ?? ""}
              aria-invalid={problem ? true : undefined}
              onChange={(event) => {
                const text = event.target.value;
                const next: InsurerFields = { ...fields, [field]: !required && text === "" ? null : text };
                onChoose(mapping.key, { kind: "create", insurer: next });
              }}
            />
            <span className="mapping-row__hint">{`${required ? "" : "Optional, "}up to ${max}${field === "name" ? ", letters, digits, and spaces" : ""}`}</span>
            {problem && <span className="error">{problem.text}</span>}
          </div>
        );
      })}
    </div>
  );
}

function CategoryInput({ mapping, environment, onChoose }: { mapping: ReviewedMapping; environment: EnvironmentName; onChoose: MappingReviewProps["onChoose"] }) {
  const [text, setText] = useState(mapping.choice?.kind === "use" ? String(mapping.choice.target.id) : "");
  const trimmed = text.trim();
  const valid = /^[0-9]+$/.test(trimmed) && Number(trimmed) >= 1 && Number.isSafeInteger(Number(trimmed));
  return (
    <>
      <input
        className="mapping-row__category"
        type="text"
        inputMode="numeric"
        name={fieldName("category", mapping.key)}
        aria-label={`${mapping.idKind === "secondary-category" ? "Secondary category" : "Category"} id on ${environment}`}
        value={text}
        onChange={(event) => {
          const value = event.target.value;
          setText(value);
          const id = /^[0-9]+$/.test(value.trim()) ? Number(value.trim()) : 0;
          onChoose(mapping.key, id >= 1 && Number.isSafeInteger(id) ? { kind: "use", target: { id, name: "" } } : undefined);
        }}
      />
      {trimmed !== "" && !valid && <span className="mapping-row__hint">Give a whole number from 1.</span>}
    </>
  );
}

// Slice 11 Task 15: the import does not compare the rows of a target lookup that it uses again.
export function reusedLookupText(environment: EnvironmentName): string {
  return `Assist uses this lookup of ${environment} again. It compared the name and the columns, and it did not compare the rows. The lookup can hold other answers than the bundle. To use the rows of the bundle, press "Create it from the bundle".`;
}

function MappingRow({ mapping, props }: { mapping: ReviewedMapping; props: MappingReviewProps }) {
  const { environment, sourceEnvironment, insurers, lookups, onChoose } = props;
  const label = rowLabel(mapping);
  const name = itemName(mapping.idKind, mapping);
  const targetName = mapping.target ? itemName(mapping.idKind, mapping.target) : "";
  const createInsurer = mapping.create?.kind === "insurer" ? mapping.create.fields : undefined;
  const emptyLookup = mapping.create?.kind === "empty-lookup";
  const anyInsurer = mapping.idKind === "insurer" && mapping.sourceId === 0;
  // The scheme of a built bundle has the bundle id as its source id, which is not the id of a source scheme.
  const builtScheme = mapping.idKind === "scheme" && sourceEnvironment === undefined;
  const showsSourceId = mapping.sourceId !== null && mapping.count === undefined && !builtScheme;
  return (
    <li className={`mapping-row mapping-row--${mapping.state}`} aria-label={label}>
      <div className="mapping-row__head">
        <span className="mapping-row__name">{mapping.count !== undefined ? `${KIND_LABEL[mapping.idKind]} ids` : name || label}</span>
        {showsSourceId && <span className="mono mapping-row__source">{["source", ...(sourceEnvironment ? [sourceEnvironment] : []), String(mapping.sourceId)].join(" ")}</span>}
        {mapping.count !== undefined && <span className="mono mapping-row__source">{plural(mapping.count, "source id", "source ids")}</span>}
        {mapping.target && <span className="mono mapping-row__target">{`${environment} ${mapping.target.id}`}</span>}
        {mapping.target && targetName !== "" && targetName !== name && <span className="mapping-row__target-name">{targetName}</span>}
        <span className={`mapping-pill mapping-pill--${mapping.state}`}>{STATE_TEXT[mapping.state]}</span>
      </div>
      {mapping.chosen && mapping.state === "matched" && (
        <p className="compare__note">
          {mapping.ownId
            ? "Your id, not the source id."
            : mapping.retarget
              ? `Your choice, not a name match. Its ${plural(mapping.uses.length, "unit", "units")} move to ${mapping.target?.name ?? ""} on ${environment}.`
              : "Your choice, not a name match."}
        </p>
      )}
      {mapping.reason && (!mapping.chosen || (mapping.choice?.kind === "use" && mapping.state !== "matched")) && <p className="compare__note">{mapping.reason}</p>}
      {createInsurer && mapping.sameName && mapping.sameName.length > 0 && (
        <p className="export-panel__flag export-panel__flag--warning">
          {`${environment} already has an insurer with this name: ${mapping.sameName.map(({ name, id }) => `${name} (${id})`).join(", ")}. Create makes a second insurer with the same name.`}
        </p>
      )}
      {mapping.held && mapping.chosen && mapping.create?.kind === "lookup" && <p className="compare__note">{heldCreateText(mapping.rowCount)}</p>}
      {mapping.idKind === "lookup" && mapping.held && mapping.state === "matched" && !mapping.chosen && !props.importMapKeys?.has(mapping.key) && <p className="export-panel__flag export-panel__flag--warning">{reusedLookupText(environment)}</p>}
      {emptyLookup && (
        <p className="export-panel__flag export-panel__flag--warning">
          Created empty, with its columns and no rows. An In_File or Not_In_File test against an empty lookup gives a different result, with no error.
        </p>
      )}
      <Uses mapping={mapping} />
      {mapping.state === "choice" && mapping.candidates.length > 0 && mapping.idKind !== "insurer" && mapping.idKind !== "lookup" && (
        <div className="export-row">
          {mapping.candidates.map((item) => (
            <button key={item.id} type="button" className="small-button" onClick={() => onChoose(mapping.key, { kind: "use", target: item })}>
              {candidateText(mapping.idKind, item, environment)}
            </button>
          ))}
        </div>
      )}
      {mapping.idKind === "insurer" && !anyInsurer && (
        <div className="export-row">
          {mapping.byName === "choice" &&
            mapping.choice === undefined &&
            mapping.candidates.map((item) => (
              <button key={item.id} type="button" className="small-button" onClick={() => onChoose(mapping.key, { kind: "use", target: item })}>
                {`Use ${item.name} (${environment} ${item.id})`}
              </button>
            ))}
          <TargetPicker label={`Insurer on ${environment} for ${mapping.name || label}`} items={insurers} mapping={mapping} onChoose={onChoose} />
          {mapping.insurer && !createInsurer && (
            <button type="button" className="small-button" onClick={() => onChoose(mapping.key, { kind: "create" })}>
              Create from the source record
            </button>
          )}
          {mapping.choice && (
            <button type="button" className="small-button" onClick={() => onChoose(mapping.key, undefined)}>
              Undo
            </button>
          )}
        </div>
      )}
      {createInsurer && mapping.insurer && <InsurerForm mapping={mapping} fields={createInsurer ?? insurerFieldsOf(mapping.insurer)} onChoose={onChoose} />}
      {mapping.idKind === "lookup" && (
        <div className="export-row">
          {mapping.byName === "choice" &&
            mapping.choice === undefined &&
            mapping.candidates
              .filter((item) => !mapping.otherColumns?.includes(item.id))
              .map((item) => (
                <button key={item.id} type="button" className="small-button" onClick={() => onChoose(mapping.key, { kind: "use", target: item })}>
                  {`Use ${item.name} (${environment} ${item.id})`}
                </button>
              ))}
          <TargetPicker label={`Lookup on ${environment} for ${mapping.name || label}`} items={lookups} mapping={mapping} onChoose={onChoose} />
          {mapping.referenceOnly && !emptyLookup && (
            <button type="button" className="small-button" onClick={() => onChoose(mapping.key, { kind: "create" })}>
              Create it empty, with its columns
            </button>
          )}
          {!mapping.referenceOnly && mapping.held && mapping.columns && mapping.rowCount !== 0 && !emptyLookup && (
            <button type="button" className="small-button" onClick={() => onChoose(mapping.key, { kind: "create", empty: true })}>
              Create it empty instead (no rows)
            </button>
          )}
          {!mapping.referenceOnly && mapping.held && (mapping.state !== "create" || emptyLookup) && (
            <button type="button" className="small-button" onClick={() => onChoose(mapping.key, { kind: "create" })}>
              Create it from the bundle
            </button>
          )}
          {mapping.choice && (
            <button type="button" className="small-button" onClick={() => onChoose(mapping.key, undefined)}>
              Undo
            </button>
          )}
        </div>
      )}
      {needsTemplatePick(mapping) && !mapping.choice && props.mappedTemplates?.has(mapping.key) && (
        <p className="compare__note">{TEMPLATE_PICK_TEXT.inMap(props.mappedTemplates.get(mapping.key) ?? 0)}</p>
      )}
      {needsTemplatePick(mapping) && props.templates && (mapping.choice || !props.mappedTemplates?.has(mapping.key)) && <TemplatePicker mapping={mapping} items={props.templates} environment={environment} onChoose={onChoose} />}
      {(mapping.idKind === "primary-category" || mapping.idKind === "secondary-category") && (
        <div className="export-row">
          <CategoryInput mapping={mapping} environment={environment} onChoose={onChoose} />
        </div>
      )}
      {(mapping.idKind === "condition-type" || mapping.idKind === "action-type" || mapping.idKind === "risk-group") && mapping.choice && (
        <div className="export-row">
          <button type="button" className="small-button" onClick={() => onChoose(mapping.key, undefined)}>
            Undo
          </button>
        </div>
      )}
    </li>
  );
}

// The endorsements that the import creates, in one row: a real scheme can have more than 1,000. Each shows its identifier
// and its title, one on each line, because a title can hold a comma.
function CreatedEndorsements({ mappings }: { mappings: readonly ReviewedMapping[] }) {
  const names = mappings.map((mapping) => itemName("endorsement", mapping) || String(mapping.sourceId));
  const shown = names.slice(0, 20);
  return (
    <li className="mapping-row mapping-row--create" aria-label="Endorsements to create">
      <div className="mapping-row__head">
        <span className="mapping-row__name">{plural(mappings.length, "endorsement", "endorsements")}</span>
        <span className="mapping-pill mapping-pill--create">{STATE_TEXT.create}</span>
      </div>
      <ul className="compare__note" aria-label="Endorsements the import creates">
        {shown.map((text, index) => (
          <li key={index}>{text}</li>
        ))}
      </ul>
      {names.length > shown.length && <p className="compare__note">{`And ${names.length - shown.length} more.`}</p>}
      <p className="compare__note">{mappings[0]?.reason}</p>
    </li>
  );
}

function summaryText({ mappings, counts }: Review): string {
  return `${plural(mappings.length, "mapping", "mappings")}. ${counts.matched} matched. ${counts.choice} ${counts.choice === 1 ? "needs" : "need"} a choice. ${counts.create} to create. ${counts.unresolved} not resolved. ${counts.broken} broken on the source too.`;
}

// Nic, 2026-12-04: the note under "Build the proposal" named only the mappings, while the button was off because a batch
// file was not loaded. This gives the real reason. Undefined when neither reason applies.
export type BuildOffInput = { notLoaded: readonly string[]; onlyLoaded: boolean; existingMode: boolean; targetReady: boolean; targetReading: boolean };

export function buildOffReason({ notLoaded, onlyLoaded, existingMode, targetReady, targetReading }: BuildOffInput): string | undefined {
  const target = existingMode && !targetReady ? (targetReading ? "while Assist reads the target scheme." : "until you choose the target scheme above.") : undefined;
  if (notLoaded.length === 0 || onlyLoaded) return target && `"Build the proposal" is off ${target}`;
  const files = notLoaded.length === 1 ? notLoaded[0] : `${notLoaded.slice(0, -1).join(", ")} and ${notLoaded[notLoaded.length - 1]}`;
  const head = `"Build the proposal" is off: ${plural(notLoaded.length, "batch file is", "batch files are")} not loaded: ${files}. Load ${notLoaded.length === 1 ? "it" : "them"}, or choose "Import only these batches" above.`;
  return target ? `${head} It is also off ${target}` : head;
}

// The line under "Build the proposal".
export function blockedText({ counts }: Review): string {
  if (counts.unresolved === 0 && counts.choice === 0) return "Every mapping is resolved.";
  return `${plural(counts.unresolved, "mapping", "mappings")} not resolved, and ${plural(counts.choice, "choice", "choices")} open.`;
}

export function MappingReview(props: MappingReviewProps) {
  const titleId = useId();
  const nextId = useId();
  const { review, schemeName, environment } = props;
  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title" tabIndex={-1}>
        Mapping review: {schemeName} to {environment}
      </h2>
      <p className="compare__note">{`Assist mapped each reference by name. Every id from the bundle is a source id and means nothing on ${environment}.`}</p>
      <p className="compare__note">{summaryText(review)}</p>
      {GROUPS.map((group) => {
        const rows = review.mappings.filter((mapping) => group.kinds.includes(mapping.idKind) && (mapping.state === "broken") === (group.broken === true));
        if (rows.length === 0) return null;
        const created = group.title === "Endorsements" ? rows.filter((mapping) => mapping.state === "create") : [];
        const single = rows.filter((mapping) => !created.includes(mapping));
        return (
          <div key={group.title} className="mapping-group">
            <h3 className="export-card__label">{group.title}</h3>
            {group.note && <p className="compare__note">{group.note}</p>}
            <ul className="mapping-list" aria-label={group.title}>
              {created.length > 0 && <CreatedEndorsements mappings={created} />}
              {single.map((mapping) => (
                <MappingRow key={mapping.key} mapping={mapping} props={props} />
              ))}
            </ul>
          </div>
        );
      })}
      <div className="export-row">
        <button type="button" className="primary-button" disabled={!props.onBuild} aria-describedby={nextId} onClick={props.onBuild}>
          Build the proposal
        </button>
      </div>
      <p id={nextId} className="compare__note">
        {`${!props.onBuild && props.buildOff ? `${props.buildOff} ` : ""}${blockedText(review)} The proposal lists each unit that an open mapping blocks. You can leave such units out. Nothing is written.`}
      </p>
    </section>
  );
}
