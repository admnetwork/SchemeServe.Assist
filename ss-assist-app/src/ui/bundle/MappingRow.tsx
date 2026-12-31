import { memo, useEffect, useId, useRef, useState } from "react";
import { LARGE_LOOKUP_TEXT } from "../../domain/bundle/large-lookups";
import { heldCreateText, INSURER_FIELDS, type InsurerFields, type MappingChoice, type ReviewedMapping, type TargetItem } from "../../domain/bundle/mapping";
import { needsTemplatePick, pickValue, TEMPLATE_PICK_TEXT, type TemplatePickItem } from "../../domain/bundle/template-pick";
import type { EnvironmentName } from "../../domain/environments";
import { isOpen, itemName, rowLabel, sameMapping } from "../../jobs/import/review-groups";
import { isReusedLookup, MAPPING_RESULT_TEXT, mappingNote, reusedLookupText, untilPickText, usesText } from "../../jobs/import/words";
import { EnvChoiceTag } from "../EnvTag";
import { Chevron } from "../icons";
import { TemplateView } from "../parts/TemplateView";
import { plural } from "../text";
import { fieldName } from "./field-name";
import { Arrow, NewChip, NoteText, StateMark, StatePill } from "./ReviewLine";
import { SearchPicker, type PickItem } from "./SearchPicker";

// One item of the mapping review, artboards E10 and E11. An item that needs nothing is one line, with its choices behind
// Change. An open item shows its choices as radio buttons in the row, with the suggested one first.

export type OnChoose = (key: string, choice: MappingChoice | undefined) => void;

// The items of a target list, and the same items for a picker.
export type PickList = { items: readonly TargetItem[]; options: readonly PickItem[] };

type MappingRowProps = {
  mapping: ReviewedMapping;
  environment: EnvironmentName;
  sourceEnvironment: EnvironmentName | undefined;
  insurers: PickList;
  lookups: PickList;
  // The templates to pick from, for a mapping that needs one, and the template that the import map uses.
  templates: readonly TemplatePickItem[] | undefined;
  mappedTemplate: number | undefined;
  importMapKeys: ReadonlySet<string> | undefined;
  // True when the line around the item gives the reason one time for all its items.
  hidesReason: boolean;
  // True when a search in the line around the item does not find it.
  isHidden?: boolean;
  onChoose: OnChoose;
};

// The button that maps an item to a candidate, in the review and beside a block in the proposal.
export function candidateText(idKind: ReviewedMapping["idKind"], item: TargetItem, environment: EnvironmentName): string {
  return idKind === "condition-type" || idKind === "action-type" ? `Confirm the same id (${environment} ${item.id})` : `Use ${itemName(idKind, item)} (${environment} ${item.id})`;
}

export const pickList = (items: readonly TargetItem[]): PickList => ({ items, options: items.map(({ id, name }) => ({ value: String(id), label: `${name} (${id})` })) });

// Every unit that uses the item: the count by kind, and each unit behind it (Nic, 2026-11-29).
function Uses({ mapping }: { mapping: ReviewedMapping }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const text = usesText(mapping);
  if (text === undefined) return null;
  return (
    <div className="map-row__uses">
      <span>{text}</span>
      <button type="button" className="export-link" aria-expanded={open} aria-controls={id} aria-label={`${open ? "Hide" : "Show"} the units of ${rowLabel(mapping)}`} onClick={() => setOpen(!open)}>
        <Chevron open={open} size={13} />
        {open ? "Hide the units" : "Show the units"}
      </button>
      <ul id={id} className="map-row__units" hidden={!open}>
        {open && mapping.uses.map(({ label }, index) => <li key={index}>{label}</li>)}
      </ul>
    </div>
  );
}

function InsurerForm({ mapping, fields, startsClosed, onChoose }: { mapping: ReviewedMapping; fields: InsurerFields; startsClosed: boolean; onChoose: OnChoose }) {
  const baseId = useId();
  const [closed, setClosed] = useState(startsClosed);
  // A field with a problem never hides, and the fields stay open after the person corrects it.
  const hasProblem = mapping.problems.length > 0;
  if (hasProblem && closed) setClosed(false);
  const open = hasProblem || !closed;
  return (
    <div className="map-form">
      <div className="map-form__line">
        {open ? <span>Fields from the source record. Each can change before create. The logo does not move.</span> : <span>{`New insurer ${fields.name}, prefix ${fields.prefix}, policy prefix ${fields.policyRefPrefix}.`}</span>}
        {!hasProblem && (
          <button type="button" className="small-button" aria-expanded={open} aria-controls={baseId} onClick={() => setClosed(open)}>
            {open ? "Hide the fields" : "Edit fields"}
          </button>
        )}
      </div>
      <div id={baseId} className="map-form__fields" hidden={!open}>
        {INSURER_FIELDS.map(({ field, label, required, max }) => {
          const id = `${baseId}-${field}`;
          const problem = mapping.problems.find((item) => item.field === field);
          return (
            <div key={field} className="map-form__field">
              <label htmlFor={id}>{label}</label>
              <span id={`${id}-hint`} className="map-row__hint">{`${required ? "" : "Optional, "}up to ${max}${field === "name" ? ", letters, digits, and spaces" : ""}`}</span>
              <input
                id={id}
                className="input"
                name={fieldName("insurer", mapping.key, field)}
                type="text"
                value={fields[field] ?? ""}
                aria-invalid={problem ? true : undefined}
                aria-describedby={`${id}-hint${problem ? ` ${id}-problem` : ""}`}
                onChange={(event) => {
                  const text = event.target.value;
                  onChoose(mapping.key, { kind: "create", insurer: { ...fields, [field]: !required && text === "" ? null : text } });
                }}
              />
              {problem && (
                <span id={`${id}-problem`} className="map-form__problem">
                  {problem.text}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CategoryInput({ mapping, environment, onChoose }: { mapping: ReviewedMapping; environment: EnvironmentName; onChoose: OnChoose }) {
  const [text, setText] = useState(mapping.choice?.kind === "use" ? String(mapping.choice.target.id) : "");
  const trimmed = text.trim();
  const valid = /^[0-9]+$/.test(trimmed) && Number(trimmed) >= 1 && Number.isSafeInteger(Number(trimmed));
  const what = mapping.idKind === "secondary-category" ? "Secondary category" : "Category";
  const id = useId();
  return (
    <div className="map-row__choices">
      <label htmlFor={id}>{`${what} id on ${environment}`}</label>
      <input
        id={id}
        className="input map-row__category"
        type="text"
        inputMode="numeric"
        name={fieldName("category", mapping.key)}
        value={text}
        onChange={(event) => {
          const value = event.target.value;
          setText(value);
          const next = /^[0-9]+$/.test(value.trim()) ? Number(value.trim()) : 0;
          onChoose(mapping.key, next >= 1 && Number.isSafeInteger(next) ? { kind: "use", target: { id: next, name: "" } } : undefined);
        }}
      />
      {trimmed !== "" && !valid && <span className="map-row__hint">Give a whole number from 1.</span>}
    </div>
  );
}

type Option = { value: string; label: string; item?: TargetItem; choice?: MappingChoice };

const KEEP: Option = { value: "keep", label: "Keep the match by name" };

// The choices of the item, with the suggested one first. The kinds with no choice give none.
function optionsOf(mapping: ReviewedMapping, candidates: readonly TargetItem[], environment: EnvironmentName, canPick: boolean): Option[] {
  const { idKind, byName, held, referenceOnly, columns, rowCount } = mapping;
  if (idKind === "insurer" && mapping.sourceId === 0) return [];
  const isList = idKind === "insurer" || idKind === "lookup";
  if (!isList && idKind !== "condition-type" && idKind !== "action-type" && idKind !== "risk-group") return [];
  const options: Option[] = isList && byName === "matched" ? [KEEP] : [];
  if (byName === "choice") {
    for (const item of candidates) options.push({ value: `use:${item.id}`, label: candidateText(idKind, item, environment), item, choice: { kind: "use", target: item } });
  }
  if (idKind === "insurer" && mapping.insurer) options.push({ value: "create", label: "Create from the source record", choice: { kind: "create" } });
  if (idKind === "lookup") {
    if (referenceOnly) options.push({ value: "empty", label: "Create it empty, with its columns", choice: { kind: "create" } });
    else if (held) {
      options.push({ value: "create", label: !mapping.tooLarge ? "Create it from the bundle" : byName === "create" ? "Create it empty, and upload its rows later" : "Create a second lookup, empty", choice: { kind: "create" } });
      if (columns && rowCount !== 0) options.push({ value: "empty", label: "Create it empty instead (no rows)", choice: { kind: "create", empty: true } });
    }
  }
  if (isList && canPick) options.push({ value: "pick", label: `Pick another ${idKind}` });
  return options;
}

// The choices beside a block in the proposal, without the candidates. A create that the person chose already does not show
// again, because a second press would drop the fields that the person changed.
export function targetOptions(mapping: ReviewedMapping, environment: EnvironmentName, canPick: boolean): { value: string; label: string; choice?: MappingChoice }[] {
  return optionsOf(mapping, [], environment, canPick).filter(({ value }) => value !== "keep" && !(value !== "pick" && mapping.choice?.kind === "create"));
}

function valueOf({ choice, byName, referenceOnly }: ReviewedMapping, options: readonly Option[]): string | undefined {
  if (choice?.kind === "use") {
    const value = `use:${choice.target.id}`;
    return options.some((option) => option.value === value) ? value : "pick";
  }
  if (choice?.kind === "create") return referenceOnly || choice.empty ? "empty" : "create";
  return byName === "matched" ? "keep" : byName === "create" ? "create" : undefined;
}

// The choices of an insurer, a lookup, a type, or a risk group.
function Choices({ mapping, environment, list, onChoose, onUndo }: { mapping: ReviewedMapping; environment: EnvironmentName; list: PickList | undefined; onChoose: OnChoose; onUndo: () => void }) {
  // The person asked for the list, and has not picked an item yet.
  const [picking, setPicking] = useState(false);
  // The items that the match by name offers, without a lookup that has other columns. A picked lookup that waits for its
  // columns, or that does not fit, has only itself as its candidate, so the list of before the pick stays.
  const fits = useRef<readonly TargetItem[]>([]);
  if (mapping.choice?.kind !== "use" || mapping.state === "matched") fits.current = mapping.candidates.filter(({ id }) => !mapping.otherColumns?.includes(id));
  // The fields of a new insurer, so that they come back after a look at the list.
  const fields = useRef<InsurerFields | undefined>(undefined);
  if (mapping.create?.kind === "insurer") fields.current = mapping.create.fields;
  const options = optionsOf(mapping, fits.current, environment, (list?.items.length ?? 0) > 0);
  if (options.length === 0) return null;
  const onlyList = options.length === 1 && options[0].value === "pick";
  const value = picking || onlyList ? "pick" : valueOf(mapping, options);
  const label = rowLabel(mapping);
  const untilPick = picking && !mapping.choice ? untilPickText(mapping) : undefined;

  function choose(option: Option) {
    setPicking(option.value === "pick");
    if (option.value === "pick") {
      if (mapping.choice) onChoose(mapping.key, undefined);
    } else if (option.value === "create" && fields.current) onChoose(mapping.key, { kind: "create", insurer: fields.current });
    else onChoose(mapping.key, option.choice);
  }

  return (
    <>
      <div className="map-row__choices">
        {!onlyList && (
          <div className="map-row__options" role="radiogroup" aria-label={`Choices for ${label}`}>
            {options.map((option) => (
              <label key={option.value} className="map-row__option">
                <input type="radio" name={fieldName("choice", mapping.key)} aria-label={option.label} checked={option.value === value} onChange={() => choose(option)} />
                {option.item && mapping.idKind !== "condition-type" && mapping.idKind !== "action-type" ? (
                  <span className="map-row__option-text">
                    {`Use ${itemName(mapping.idKind, option.item)}`}
                    <EnvChoiceTag environment={environment} />
                    <span className="mono">{option.item.id}</span>
                  </span>
                ) : (
                  option.label
                )}
              </label>
            ))}
          </div>
        )}
        {mapping.choice && (
          <button
            type="button"
            className="small-button"
            onClick={() => {
              onUndo();
              fields.current = undefined;
              setPicking(false);
              onChoose(mapping.key, undefined);
            }}
          >
            Undo
          </button>
        )}
      </div>
      {untilPick && <p className="map-row__text">{untilPick}</p>}
      {value === "pick" && list && (
        <SearchPicker
          label={`${mapping.idKind === "insurer" ? "Insurer" : "Lookup"} on ${environment} for ${mapping.name || label}`}
          name={fieldName("target", mapping.key)}
          items={list.options}
          value={mapping.choice?.kind === "use" ? String(mapping.choice.target.id) : ""}
          placeholder={mapping.idKind === "insurer" ? "Pick an insurer" : "Pick a lookup"}
          onPick={(picked) => {
            setPicking(true);
            const item = list.items.find(({ id }) => String(id) === picked);
            onChoose(mapping.key, item ? { kind: "use", target: item } : undefined);
          }}
        />
      )}
    </>
  );
}

// Slice 10 Task 11: the pick of a template in place of a template id that the bundle does not hold.
function TemplatePicker({ mapping, items, environment, onChoose, onUndo }: { mapping: ReviewedMapping; items: readonly TemplatePickItem[]; environment: EnvironmentName; onChoose: OnChoose; onUndo: () => void }) {
  if (items.length === 0) return <p className="map-row__text">{TEMPLATE_PICK_TEXT.none}</p>;
  return (
    <>
      {mapping.chosen && mapping.reason && <p className="map-row__text">{mapping.reason}</p>}
      <div className="map-row__choices">
        <SearchPicker
          label={`Template on ${environment} in place of template ${String(mapping.sourceId)}`}
          name={fieldName("template", mapping.key)}
          items={items}
          value={pickValue(mapping.choice)}
          placeholder={TEMPLATE_PICK_TEXT.pick}
          onPick={(picked) => onChoose(mapping.key, items.find(({ value }) => value === picked)?.choice)}
        />
        {mapping.choice && (
          <button
            type="button"
            className="small-button"
            onClick={() => {
              onUndo();
              onChoose(mapping.key, undefined);
            }}
          >
            Undo
          </button>
        )}
        {mapping.choice?.kind === "use" && <TemplateView key={mapping.choice.target.id} id={mapping.choice.target.id} name={mapping.choice.target.name} />}
      </div>
    </>
  );
}

// The full text behind the short note of the line.
function textsOf(mapping: ReviewedMapping, environment: EnvironmentName, inMap: ReadonlySet<string> | undefined, hidesReason: boolean): { text: string; isWarning?: true }[] {
  const texts: { text: string; isWarning?: true }[] = [];
  const { chosen, state, choice, create, reason } = mapping;
  if (chosen && state === "matched") {
    texts.push({ text: mapping.ownId ? MAPPING_RESULT_TEXT.ownId : mapping.retarget ? MAPPING_RESULT_TEXT.retarget(mapping.uses.length, mapping.target?.name ?? "", environment) : MAPPING_RESULT_TEXT.chosen });
  }
  if (reason && !hidesReason && (!chosen || (choice?.kind === "use" && state !== "matched"))) texts.push({ text: reason });
  if (create?.kind === "insurer" && mapping.sameName && mapping.sameName.length > 0) texts.push({ text: MAPPING_RESULT_TEXT.sameName(environment, mapping.sameName), isWarning: true });
  if (mapping.held && chosen && create?.kind === "lookup") texts.push({ text: heldCreateText(mapping.rowCount) });
  if (isReusedLookup(mapping, inMap)) texts.push({ text: reusedLookupText(environment, mapping.tooLarge !== undefined), isWarning: true });
  if (create?.kind === "empty-lookup") texts.push({ text: create.manual ? LARGE_LOOKUP_TEXT.plan({ rows: mapping.rowCount ?? 0, bytes: mapping.tooLarge?.bytes ?? 0 }) : MAPPING_RESULT_TEXT.emptyLookup, isWarning: true });
  return texts;
}

function Row({ mapping, environment, sourceEnvironment, insurers, lookups, templates, mappedTemplate, importMapKeys, hidesReason, isHidden = false, onChoose }: MappingRowProps) {
  const bodyId = useId();
  const needsPerson = isOpen(mapping);
  const [shown, setShown] = useState(needsPerson);
  // The fields of a new insurer start closed only for a choice of an earlier session. When the person comes back to a
  // create, the fields show, because they can hold earlier edits.
  const [startsClosed, setStartsClosed] = useState(mapping.choice?.kind === "create");
  if (startsClosed && mapping.choice?.kind !== "create") setStartsClosed(false);
  // An open item always shows its choices. After the choice they stay, so that the focus stays in the row.
  if (needsPerson && !shown) setShown(true);
  // The body stays on the page after its first show, so it keeps its state.
  const [wasShown, setWasShown] = useState(shown);
  if (shown && !wasShown) setWasShown(true);

  // Undo goes away with the choice. The focus goes to the first control of the row, or to the row when it has none.
  const item = useRef<HTMLLIElement>(null);
  const undone = useRef(false);
  const onUndo = () => {
    undone.current = true;
  };
  useEffect(() => {
    if (!undone.current) return;
    undone.current = false;
    (item.current?.querySelector<HTMLElement>(".map-row__body input, .map-row__body select") ?? item.current)?.focus();
  });

  const { idKind, target, state, count } = mapping;
  const label = rowLabel(mapping);
  const name = itemName(idKind, mapping);
  const targetName = target ? itemName(idKind, target) : "";
  // The scheme of a built bundle has the bundle id as its source id, which is not the id of a source scheme.
  const isBuiltScheme = idKind === "scheme" && sourceEnvironment === undefined;
  const list = idKind === "insurer" ? insurers : idKind === "lookup" ? lookups : undefined;
  const texts = textsOf(mapping, environment, importMapKeys, hidesReason);
  const isCategory = idKind === "primary-category" || idKind === "secondary-category";
  const isTemplatePick = needsTemplatePick(mapping);
  const hasChoices = isCategory || isTemplatePick || ((idKind === "insurer" || idKind === "lookup") && optionsOf(mapping, mapping.candidates, environment, (list?.items.length ?? 0) > 0).length > 0) || mapping.byName === "choice";
  const hasBody = hasChoices || texts.length > 0 || mapping.uses.length > 0;
  const word = hasChoices ? "Change" : "More";
  return (
    <li ref={item} hidden={isHidden} className={`map-row map-row--${state}`} aria-label={label} data-map-key={mapping.key} tabIndex={-1}>
      <div className="map-row__head">
        <StateMark state={state} />
        <span className="map-row__name">{count !== undefined ? label : name || label}</span>
        {mapping.sourceId !== null && count === undefined && !isBuiltScheme && (
          <span className="map-row__id">
            <span className="map-row__source">source</span>
            {sourceEnvironment && <EnvChoiceTag environment={sourceEnvironment} />}
            <span className="mono">{String(mapping.sourceId)}</span>
          </span>
        )}
        {count !== undefined && <span className="map-row__source">{plural(count, "source id", "source ids")}</span>}
        {(target || state === "create" || state === "unresolved") && <Arrow />}
        {target && (
          <span className="map-row__id map-row__target-id">
            <EnvChoiceTag environment={environment} />
            <span className="mono">{target.id}</span>
          </span>
        )}
        {targetName !== "" && targetName !== name && <span className="map-row__target">{targetName}</span>}
        {state === "create" && <NewChip />}
        <NoteText note={mappingNote(mapping, environment, importMapKeys)} />
        <span className="map-row__end">
          <StatePill state={state} />
          {hasBody && !needsPerson && (
            <button type="button" className="export-link" aria-expanded={shown} aria-controls={bodyId} aria-label={`${word} ${label}`} onClick={() => setShown(!shown)}>
              <Chevron open={shown} size={13} />
              {word}
            </button>
          )}
        </span>
      </div>
      {hasBody && (
        <div id={bodyId} className="map-row__body" hidden={!shown}>
          {wasShown && (
            <>
              {texts.map(({ text, isWarning }) => (
                <p key={text} className={isWarning ? "map-row__text map-row__text--warning" : "map-row__text"}>
                  {text}
                </p>
              ))}
              <Choices mapping={mapping} environment={environment} list={list} onChoose={onChoose} onUndo={onUndo} />
              {mapping.create?.kind === "insurer" && <InsurerForm mapping={mapping} fields={mapping.create.fields} startsClosed={startsClosed} onChoose={onChoose} />}
              {isTemplatePick && !mapping.choice && mappedTemplate !== undefined && <p className="map-row__text">{TEMPLATE_PICK_TEXT.inMap(mappedTemplate)}</p>}
              {isTemplatePick && templates && (mapping.choice || mappedTemplate === undefined) && <TemplatePicker mapping={mapping} items={templates} environment={environment} onChoose={onChoose} onUndo={onUndo} />}
              {isCategory && <CategoryInput mapping={mapping} environment={environment} onChoose={onChoose} />}
              <Uses mapping={mapping} />
            </>
          )}
        </div>
      )}
    </li>
  );
}

// A choice reviews every mapping again. Only the rows whose content changed draw again.
export const MappingRow = memo(Row, (a, b) => {
  const { mapping: left, templates: leftTemplates, ...restA } = a;
  const { mapping: right, templates: rightTemplates, ...restB } = b;
  const isSame = (Object.keys(restA) as (keyof typeof restA)[]).every((key) => Object.is(restA[key], restB[key]));
  return isSame && (leftTemplates === rightTemplates || !needsTemplatePick(right)) && sameMapping(left, right);
});
