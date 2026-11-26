import { useId, useState } from "react";
import { useDebug } from "./debug";
import { changeCount } from "./plain-change";
import { ChangeTiles, PlainChangeList } from "./SchemeEditParts";
import { Value } from "./StepDiff";
import { PUBLISHED, SAVED, versionKey, versionLabel, type CompareState, type Compared, type VersionChoice, type VersionListState } from "./useCompareVersions";

// The compare view of two versions of the question set, in the proposal column. It is not a proposal: it has no
// steps, no Confirm, and no revert. The changes show in plain words, grouped by page, as part 3 of a scheme edit shows
// them. Debug adds the paths of the diff.

export const COMPARE_TEXT = {
  lead: "Assist reads the two versions and shows what changed from the first to the second. Nothing is written.",
  reading: "Assist is reading the two versions.",
  same: "The two versions are the same.",
  listReading: "Assist is reading the list of older versions.",
  listFailed: "Assist could not read the list of older versions. Saved and Published are still available.",
} as const;

function unpublishedText(count: number): string {
  return `Assist does not offer ${count} ${count === 1 ? "save that was" : "saves that were"} never published.`;
}

type CompareVersionsProps = {
  name: string;
  list: VersionListState;
  state: CompareState;
  onCompare(from: VersionChoice, to: VersionChoice): void;
};

// The raw diff with its paths, for Debug. Both values come from the two sets.
function CompareDebug({ compared }: { compared: Compared }) {
  return (
    <div className="step-diff__scroll" role="region" aria-label="Changes with paths" tabIndex={0}>
      <table className="step-diff">
        <thead>
          <tr>
            <th scope="col">Path</th>
            <th scope="col">Before</th>
            <th scope="col">After</th>
          </tr>
        </thead>
        <tbody>
          {compared.entries.map((entry, index) => (
            <tr key={index}>
              <td>
                <code className="step-diff__path">{entry.path.display}</code>
              </td>
              <td>
                <Value value={entry.before} present={entry.before !== undefined} />
              </td>
              <td>
                <Value value={entry.after} present={entry.after !== undefined} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function CompareVersions({ name, list, state, onCompare }: CompareVersionsProps) {
  const { debug } = useDebug();
  const fromId = useId();
  const toId = useId();
  const choices: VersionChoice[] = [SAVED, PUBLISHED];
  if (list.status === "read") for (const version of list.published) choices.push({ kind: "history", version });
  const [fromKey, setFromKey] = useState(versionKey(PUBLISHED));
  const [toKey, setToKey] = useState(versionKey(SAVED));
  const find = (key: string) => choices.find((choice) => versionKey(choice) === key);
  const from = find(fromKey);
  const to = find(toKey);
  const busy = state.status === "reading";

  const select = (id: string, label: string, value: string, onChange: (key: string) => void) => (
    <div className="compare__choice">
      <label htmlFor={id} className="compare__label">
        {label}
      </label>
      <select id={id} className="rules-filter__select" value={value} onChange={(event) => onChange(event.target.value)}>
        {choices.map((choice) => (
          <option key={versionKey(choice)} value={versionKey(choice)}>
            {versionLabel(choice)}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <article className="proposal compare">
      <header className="proposal__header">
        <h1 className="proposal__title" tabIndex={-1}>
          Compare versions of {name}
        </h1>
      </header>
      <p className="compare__lead">{COMPARE_TEXT.lead}</p>
      <div className="compare__choices">
        {select(fromId, "From", fromKey, setFromKey)}
        {select(toId, "To", toKey, setToKey)}
        <button
          type="button"
          className="small-button"
          disabled={busy || !from || !to}
          aria-disabled={busy || !from || !to}
          onClick={() => {
            if (from && to) onCompare(from, to);
          }}
        >
          Compare
        </button>
      </div>
      {list.status === "reading" && <p className="compare__note">{COMPARE_TEXT.listReading}</p>}
      {list.status === "failed" && <p className="compare__note">{COMPARE_TEXT.listFailed}</p>}
      {list.status === "read" && list.unpublished > 0 && <p className="compare__note">{unpublishedText(list.unpublished)}</p>}
      <div className="compare__result" aria-live="polite">
        {state.status === "reading" && <p className="compare__note">{COMPARE_TEXT.reading}</p>}
        {state.status === "failed" && (
          <p className="compare__failed" role="alert">
            {state.reason}
          </p>
        )}
        {state.status === "compared" && state.entries.length === 0 && <p className="compare__same">{COMPARE_TEXT.same}</p>}
        {state.status === "compared" && state.entries.length > 0 && (
          <>
            <p className="compare__summary">
              {`Changes from ${state.from} to ${state.to}.`}
            </p>
            <ChangeTiles pages={state.plain.pages} questions={state.plain.questions} changes={changeCount(state.plain)} />
            <PlainChangeList change={state.plain} />
            {debug && <CompareDebug compared={state} />}
          </>
        )}
      </div>
    </article>
  );
}
