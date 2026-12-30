import { useEffect, useRef, useState } from "react";
import type { ImportEdits, ImportPlan, NeededId } from "../../domain/bundle/import-plan";
import type { MappingChoice, ReviewedMapping, TargetItem } from "../../domain/bundle/mapping";
import type { EnvironmentName } from "../../domain/environments";
import { withTemplateType, withUnitsLeftOut } from "../../jobs/import/edits";
import { needText, unitKindsText } from "../../jobs/import/words";
import { BlocksSignOff } from "../parts/BlocksSignOff";
import { plural } from "../text";
import { fieldName } from "./field-name";
import { candidateText, pickList, targetOptions } from "./MappingRow";
import { SearchList } from "./SearchList";
import { SearchPicker } from "./SearchPicker";

// What blocks the import proposal, artboard E12 (slice 19 Task 9, I5 and P2). One box has the reason, a way to the mapping
// review, and each item with no mapping. The person can resolve an item here, or leave out the units that need it.

// The insurers and the lookups of the target that the person can pick.
export type TargetLists = { insurers: readonly TargetItem[]; lookups: readonly TargetItem[] };

type Unit = { key: string; label: string };

export type ImportBlockProps = {
  plan: ImportPlan;
  text: string;
  environment: EnvironmentName;
  edits: ImportEdits;
  onEdit: (edits: ImportEdits) => void;
  mappings?: readonly ReviewedMapping[] | undefined;
  onChoose?: ((key: string, choice: MappingChoice) => void) | undefined;
  lists?: TargetLists | undefined;
  onOpenReview?: (() => void) | undefined;
};

// More candidates than this need the list with a search.
const CANDIDATES_MAX = 3;

type ChoicesProps = { label: string; mapping: ReviewedMapping; environment: EnvironmentName; lists: TargetLists | undefined; onChoose: (key: string, choice: MappingChoice) => void };

function BlockChoices({ label, mapping, environment, lists, onChoose }: ChoicesProps) {
  const [picking, setPicking] = useState(false);
  const { idKind, key } = mapping;
  const candidates = mapping.state === "choice" && mapping.candidates.length <= CANDIDATES_MAX ? mapping.candidates : [];
  const items = idKind === "insurer" ? lists?.insurers : idKind === "lookup" ? lists?.lookups : undefined;
  const list = items && pickList(items);
  const options = targetOptions(mapping, environment, (items?.length ?? 0) > 0);
  return (
    <>
      {candidates.map((item) => (
        <button key={item.id} type="button" className="small-button" onClick={() => onChoose(key, { kind: "use", target: item })}>
          {candidateText(idKind, item, environment)}
        </button>
      ))}
      {options.map(({ value, label, choice }) =>
        choice ? (
          <button key={value} type="button" className="small-button" onClick={() => onChoose(key, choice)}>
            {label}
          </button>
        ) : (
          <button key={value} type="button" className="small-button" aria-expanded={picking} onClick={() => setPicking(!picking)}>
            {label}
          </button>
        ),
      )}
      {picking && list && (
        <SearchPicker
          label={`${idKind === "insurer" ? "Insurer" : "Lookup"} of ${environment} for ${label}`}
          name={fieldName("block-target", key)}
          items={list.options}
          value=""
          placeholder={`Pick ${idKind === "insurer" ? "an insurer" : "a lookup"}`}
          onPick={(picked) => {
            const item = list.items.find(({ id }) => String(id) === picked);
            if (item) onChoose(key, { kind: "use", target: item });
          }}
        />
      )}
    </>
  );
}

function BlockedItem({ need, units, ...props }: { need: NeededId; units: readonly Unit[] } & ImportBlockProps) {
  const { plan, environment, edits, onEdit, mappings, onChoose, lists } = props;
  const label = needText(need);
  const mapping = onChoose && mappings?.find(({ key }) => key === need.key);
  // Slice 10 Task 13: a template whose file is a PDF, DOC, or DOCX file under another type.
  const offer = plan.templateTypes?.find(({ key, set }) => !set && need.key === `template-file:${key}`);
  const items = units.map(({ key, label: text }) => ({ key, text, node: (isHidden: boolean) => <li key={key} hidden={isHidden}>{text}</li> }));
  return (
    <div role="group" aria-label={label} className="import-block__item">
      <span className="map-row__name">{label}</span>
      {need.reason && <p className="map-row__text">{need.reason}</p>}
      <details className="map-row__text">
        <summary>{`Blocks ${unitKindsText(units.map(({ key }) => key))}.`}</summary>
        <SearchList label={`Units that ${label} blocks`} name={fieldName("block-units", need.key)} className="map-row__units" items={items} />
      </details>
      <div className="map-row__choices">
        {mapping && onChoose && <BlockChoices label={label} mapping={mapping} environment={environment} lists={lists} onChoose={onChoose} />}
        {offer && (
          <button type="button" className="small-button" onClick={() => onEdit(withTemplateType(edits, offer.key, true))}>
            {`Set the type of ${offer.name} to ${offer.to}`}
          </button>
        )}
        <button type="button" className="small-button" onClick={() => onEdit(withUnitsLeftOut(edits, units.map(({ key }) => key)))}>
          {`Leave out the ${plural(units.length, "unit", "units")} that ${units.length === 1 ? "needs" : "need"} it`}
        </button>
      </div>
    </div>
  );
}

export function ImportBlock(props: ImportBlockProps) {
  const { plan, text, onOpenReview } = props;
  const box = useRef<HTMLDivElement>(null);
  const groups = new Map<string, { need: NeededId; units: Unit[] }>();
  for (const { key, label, open } of plan.blocked) {
    for (const need of open) {
      const group = groups.get(need.key) ?? { need, units: [] };
      group.units.push({ key, label });
      groups.set(need.key, group);
    }
  }
  // An item goes when the person resolves it. The focus then stays in the box.
  const count = groups.size;
  const last = useRef(count);
  useEffect(() => {
    if (count < last.current && document.activeElement === document.body) box.current?.focus();
    last.current = count;
  }, [count]);
  return (
    <div ref={box} tabIndex={-1} className="import-block">
      <div className="import-block__head">
        {count > 0 && <BlocksSignOff />}
        <p className="import-block__text">{text}</p>
        {count > 0 && onOpenReview && (
          <button type="button" className="small-button" onClick={onOpenReview}>
            Open the mapping review
          </button>
        )}
      </div>
      {[...groups.values()].map(({ need, units }) => (
        <BlockedItem key={need.key} {...props} need={need} units={units} />
      ))}
    </div>
  );
}
