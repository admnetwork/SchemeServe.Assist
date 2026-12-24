import { useId, type RefObject } from "react";
import type { SourceName } from "../../domain/chat/sources";
import { ChatButton } from "./ChatButton";
import { keepDraft } from "../SegmentedChoice";

// The row above the message box that shows what the next message can use (slice 13 Task 14). It has a switch for each thing
// that is open. Only the person changes a switch.

// off is true when the chat cannot read the source now, because of the data choice.
export type SourceItem = { name: SourceName; on: boolean; off?: boolean };

export type SourcesControl = { items: readonly SourceItem[]; set: (name: SourceName, on: boolean) => void; shareAll: (names: readonly SourceName[]) => void };

const LABELS: Readonly<Record<SourceName, string>> = { scheme: "Open scheme", case: "Open case", submission: "Submission" };

export const SOURCES_TEXT = {
  legend: "The chat can see",
  realOnly: "(real data only)",
  all: "Share everything open",
  hint: "Off removes the source and its earlier results from the next message. Earlier replies stay.",
} as const;

export function SourcesRow({ items, set, shareAll, input }: SourcesControl & { input: RefObject<HTMLTextAreaElement> }) {
  const hintId = useId();
  const rest = items.filter(({ on, off }) => !on && !off).map(({ name }) => name);
  return (
    <div className="chat-sources" onKeyDown={keepDraft}>
      <fieldset className="chat-sources__items" aria-describedby={hintId}>
        <legend>{SOURCES_TEXT.legend}</legend>
        {items.map(({ name, on, off }) => (
          <label key={name}>
            <input type="checkbox" checked={on && !off} disabled={off} onChange={(event) => set(name, event.target.checked)} /> {LABELS[name]}
            {off && ` ${SOURCES_TEXT.realOnly}`}
          </label>
        ))}
      </fieldset>
      {rest.length > 0 && <ChatButton label={SOURCES_TEXT.all} onClick={() => shareAll(rest)} input={input} />}
      <p id={hintId} className="composer__note">
        {SOURCES_TEXT.hint}
      </p>
    </div>
  );
}
