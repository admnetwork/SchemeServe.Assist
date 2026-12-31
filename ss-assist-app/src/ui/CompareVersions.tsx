import { useEffect, useId, useRef, useState } from "react";
import { useDebug } from "./debug";
import { changeCount } from "../jobs/scheme/plain-change";
import { ChangeTiles, PlainChangeList } from "./SchemeEditParts";
import { Value } from "./StepDiff";
import { PUBLISHED, SAVED, versionKey, versionLabel, type CompareState, type Compared, type PickedVersions, type VersionChoice, type VersionListState } from "../jobs/scheme/useCompareVersions";
import { focusTitle, PanelHeader } from "./parts/PanelHeader";
import { WorkingLine } from "./parts/WorkingLine";

// The compare view of two versions of the question set, in the proposal column. It is not a proposal: it has no
// steps, no Confirm, and no revert. The changes show in plain words, grouped by page, as part 3 of a scheme edit shows
// them. Debug adds the paths of the diff.

export const COMPARE_TEXT = {
  lead: "Assist reads the two versions and shows what changed from the first to the second. Assist writes nothing.",
  // Core replaces both values with the scheme's current rates on each read. See compareSets in useCompareVersions.ts.
  rates: "IPT and the policy fee show the scheme's current rates in every version, so the compare cannot show a change to them.",
  sameChoice: "From and To are the same version. Choose two versions.",
  gone: "The chosen version is no longer in the list of versions. Choose another version.",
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
  // The versions that a tool of the chat compares. The person can then change each control.
  picked?: PickedVersions;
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

export function CompareVersions({ name, list, state, picked, onCompare }: CompareVersionsProps) {
  const { debug } = useDebug();
  const fromId = useId();
  const toId = useId();
  const reasonId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const choices: VersionChoice[] = [SAVED, PUBLISHED];
  if (list.status === "read") for (const version of list.published) choices.push({ kind: "history", version });
  const [fromKey, setFromKey] = useState(picked?.from ?? versionKey(PUBLISHED));
  const [toKey, setToKey] = useState(picked?.to ?? versionKey(SAVED));
  const find = (key: string) => choices.find((choice) => versionKey(choice) === key);
  const from = find(fromKey);
  const to = find(toKey);
  const busy = state.status === "reading";

  // The focus goes to the heading when the view opens, so a keyboard user starts at the top of the view.
  // The chat opens it while the person can type, so the focus then stays.
  const byChat = useRef(picked !== undefined);
  const lastPicked = useRef(picked?.n);
  useEffect(() => {
    if (!byChat.current) focusTitle(heading.current);
  }, []);
  // A compare of the chat sets the controls.
  useEffect(() => {
    if (!picked || lastPicked.current === picked.n) return;
    lastPicked.current = picked.n;
    setFromKey(picked.from);
    setToKey(picked.to);
  }, [picked]);

  // Why Compare is off, if it is. While the list is read again, an older version is not in it yet, so no reason shows.
  let reason: string | undefined;
  if (list.status !== "reading" && (!from || !to)) reason = COMPARE_TEXT.gone;
  else if (fromKey === toKey) reason = COMPARE_TEXT.sameChoice;
  const off = busy || !from || !to || fromKey === toKey;

  // One status line in the live region: reading, the same, the summary, or the failure. The diff is not in it.
  let status = "";
  if (state.status === "reading") status = COMPARE_TEXT.reading;
  else if (state.status === "failed") status = state.reason;
  else if (state.status === "compared") status = state.entries.length === 0 ? COMPARE_TEXT.same : `Changes from ${state.from} to ${state.to}.`;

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
      <PanelHeader>
        <h1 ref={heading} className="proposal__title" tabIndex={-1}>
          Compare versions of {name}
        </h1>
      </PanelHeader>
      <p className="compare__lead">{COMPARE_TEXT.lead}</p>
      <p className="compare__note">{COMPARE_TEXT.rates}</p>
      <div className="compare__choices">
        {select(fromId, "From", fromKey, setFromKey)}
        {select(toId, "To", toKey, setToKey)}
        <button
          type="button"
          className="small-button"
          disabled={off}
          aria-disabled={off}
          aria-describedby={reason !== undefined ? reasonId : undefined}
          onClick={() => {
            if (!off && from && to) onCompare(from, to);
          }}
        >
          Compare
        </button>
      </div>
      {reason !== undefined && (
        <p id={reasonId} className="compare__note">
          {reason}
        </p>
      )}
      {list.status === "reading" && <WorkingLine text={COMPARE_TEXT.listReading} size="small" live={false} />}
      {list.status === "failed" && <p className="compare__note">{COMPARE_TEXT.listFailed}</p>}
      {list.status === "read" && list.unpublished > 0 && <p className="compare__note">{unpublishedText(list.unpublished)}</p>}
      <p role="status" className={state.status === "failed" ? "compare__status compare__status--failed" : "compare__status"}>
        {state.status === "reading" ? <WorkingLine text={status} as="span" live={false} /> : status}
      </p>
      {state.status === "compared" && state.entries.length > 0 && (
        <>
          <ChangeTiles pages={state.plain.pages} questions={state.plain.questions} changes={changeCount(state.plain)} />
          <PlainChangeList change={state.plain} />
          {debug && <CompareDebug compared={state} />}
        </>
      )}
    </article>
  );
}
