import { useId } from "react";
import type { FilterChoices, GroupBy, RulesViewState, Show } from "../../domain/rules/filter";
import { insurerLabel, type InsurerNames } from "./insurer-label";

// The controls of the rules view, artboards R01 and R02: the search box, Group by, Show, Raw form, and the filters.
// Each control sets one field of RulesViewState and gives the whole new state.

const GROUP_BY: readonly { value: GroupBy; label: string }[] = [
  { value: "status", label: "Status" },
  { value: "insurer", label: "Insurer" },
  { value: "recordType", label: "Record type" },
];

const SHOW: readonly { value: Show; label: string }[] = [
  { value: "on", label: "On only" },
  { value: "off", label: "Off only" },
  { value: "both", label: "Both" },
];

// A set of buttons with one pressed. The visible label names the group.
function Choice<T extends string>({
  label,
  options,
  value,
  onChoose,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChoose: (value: T) => void;
}) {
  const labelId = useId();
  return (
    <span className="rules-choice">
      <span id={labelId} className="rules-controls__label">
        {label}
      </span>
      <span role="group" aria-labelledby={labelId} className="rules-choice__buttons">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className="rules-choice__button"
            aria-pressed={option.value === value}
            onClick={() => onChoose(option.value)}
          >
            {option.label}
          </button>
        ))}
      </span>
    </span>
  );
}

// The option value "*" is all. Each other value starts with "=", so no value of a record type or a status can be "*".
const ALL = "*";

function Filter({
  label,
  all,
  options,
  value,
  onChoose,
  labelFor = (text) => text,
}: {
  label: string;
  all: string;
  // The label of a value that is not in the options.
  labelFor?: (value: string) => string;
  options: readonly { value: string; label: string }[];
  value: string | null;
  onChoose: (value: string | null) => void;
}) {
  // A value that is not in use, for example one that a request set, still shows as the choice.
  const shown = value !== null && !options.some((option) => option.value === value) ? [...options, { value, label: labelFor(value) }] : options;
  return (
    <label className="rules-filter">
      <span className="rules-filter__name">{label}</span>
      <select
        className="rules-filter__select"
        value={value === null ? ALL : `=${value}`}
        onChange={(event) => onChoose(event.target.value === ALL ? null : event.target.value.slice(1))}
      >
        <option value={ALL}>{all}</option>
        {shown.map((option) => (
          <option key={option.value} value={`=${option.value}`}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// The search box of the rules. The rules view and the rules card of Context use it (slice 7 Task 19).
export function RuleSearchInput({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  return (
    <label className="rules-search">
      <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
        <circle cx="11" cy="11" r="6" />
        <path d="M20 20l-4.5-4.5" />
      </svg>
      <span className="visually-hidden">Search the rules</span>
      <input
        type="search"
        className="rules-search__input"
        value={value}
        placeholder="Search ids, conditions, actions, questions, endorsements, documents"
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export function RulesToolbar({
  state,
  onStateChange,
  choices,
  insurerNames,
}: {
  state: RulesViewState;
  onStateChange: (state: RulesViewState) => void;
  choices: FilterChoices;
  insurerNames: InsurerNames;
}) {
  const set = (fields: Partial<RulesViewState>) => onStateChange({ ...state, ...fields });
  const insurers = choices.insurers.map((id) => ({ value: String(id), label: insurerLabel(id, insurerNames) }));
  const recordTypes = choices.recordTypes.map((value) => ({ value, label: value }));
  const statuses = choices.statuses.map((value) => ({ value, label: value }));
  const insurerCount = choices.insurers.length;
  return (
    <div role="search" aria-label="Rule controls" className="rules-controls">
      <RuleSearchInput value={state.text} onChange={(text) => set({ text })} />
      <div className="rules-toolbar">
        <Choice label="Group by" options={GROUP_BY} value={state.groupBy} onChoose={(groupBy) => set({ groupBy })} />
        <Choice label="Show" options={SHOW} value={state.show} onChoose={(show) => set({ show })} />
        <label className="rules-toolbar__check">
          <input type="checkbox" checked={state.showRaw} onChange={(event) => set({ showRaw: event.target.checked })} />
          Raw form
        </label>
      </div>
      <div className="rules-toolbar">
        <span className="rules-controls__label">Filters</span>
        <Filter
          label="Insurer"
          all={`All ${insurerCount} ${insurerCount === 1 ? "scope" : "scopes"}`}
          options={insurers}
          value={state.insurer === null ? null : String(state.insurer)}
          onChoose={(value) => set({ insurer: value === null ? null : Number(value) })}
          labelFor={(value) => insurerLabel(Number(value), insurerNames)}
        />
        <Filter
          label="Record type"
          all={`All ${choices.recordTypes.length}`}
          options={recordTypes}
          value={state.recordType}
          onChoose={(recordType) => set({ recordType })}
        />
        <Filter label="Status" all={`All ${choices.statuses.length}`} options={statuses} value={state.status} onChoose={(status) => set({ status })} />
      </div>
    </div>
  );
}
