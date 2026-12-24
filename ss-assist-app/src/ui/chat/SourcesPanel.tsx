import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { SourceName } from "../../domain/chat/sources";
import { keepDraft } from "../SegmentedChoice";
import { ChatButton } from "./ChatButton";

// What the next message can use (slice 13 Task 14). A button in the line below the message box names each source that is on,
// and opens a panel with a switch for each thing that is open. Only the person changes a switch.

// off is true when the chat cannot read the source now, because of the data choice.
export type SourceItem = { name: SourceName; on: boolean; off?: boolean };

export type SourcesControl = { items: readonly SourceItem[]; set: (name: SourceName, on: boolean) => void; shareAll: (names: readonly SourceName[]) => void };

type Input = RefObject<HTMLTextAreaElement>;

const LABELS: Readonly<Record<SourceName, string>> = { scheme: "Open scheme", case: "Open case", submission: "Submission" };
const SHORT: Readonly<Record<SourceName, string>> = { scheme: "scheme", case: "case", submission: "submission" };

const TEXT = {
  title: "The chat can see",
  realOnly: "(real data only)",
  all: "Share everything open",
  hint: "Off removes the source and its earlier results from the next message. Earlier replies stay.",
  empty: "Nothing is open. Open a scheme or a case, or add a submission, and it shows here.",
} as const;

function seen(items: readonly SourceItem[]): string {
  if (items.length === 0) return "nothing open";
  const names = items.filter(({ on, off }) => on && !off).map(({ name }) => SHORT[name]);
  return names.length === 0 ? "nothing" : names.join(", ");
}

// The panel takes the focus when it opens. When it goes away with the focus in it, the focus goes to the message box.
function Panel({ id, control: { items, set, shareAll }, input }: { id: string; control: SourcesControl; input: Input }) {
  const panel = useRef<HTMLDivElement>(null);
  const rest = items.filter(({ on, off }) => !on && !off).map(({ name }) => name);
  useLayoutEffect(() => {
    const element = panel.current;
    element?.focus();
    return () => {
      if (element?.contains(document.activeElement)) input.current?.focus();
    };
  }, [input]);
  return (
    <div ref={panel} id={id} className="sources" role="group" tabIndex={-1} aria-labelledby={`${id}-title`} aria-describedby={`${id}-hint`} onKeyDown={keepDraft}>
      <p id={`${id}-title`} className="data-choice__title">
        {TEXT.title}
      </p>
      {items.length > 0 && (
        <div className="sources__items">
          {items.map(({ name, on, off }) => (
            <label key={name}>
              <input type="checkbox" checked={on && !off} disabled={off} onChange={(event) => set(name, event.target.checked)} /> {LABELS[name]}
              {off && ` ${TEXT.realOnly}`}
            </label>
          ))}
          {rest.length > 0 && <ChatButton label={TEXT.all} onClick={() => shareAll(rest)} input={input} />}
        </div>
      )}
      <p id={`${id}-hint`} className="composer__note">
        {items.length > 0 ? TEXT.hint : TEXT.empty}
      </p>
    </div>
  );
}

// The panel, and the button for the line below the message box. Both are empty when the message does not go to the chat.
export function useSourcesPanel(control: SourcesControl | undefined, input: Input): { panel: ReactNode; button: ReactNode } {
  const id = useId();
  const [open, setOpen] = useState(false);
  const isAbsent = control === undefined;
  useEffect(() => {
    if (isAbsent) setOpen(false);
  }, [isAbsent]);

  if (control === undefined) return { panel: null, button: null };
  return {
    panel: open && <Panel id={id} control={control} input={input} />,
    button: (
      <button
        type="button"
        className="composer__foot-button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(event) => {
          // Not each browser gives the focus to a button that the person clicks.
          if (open) event.currentTarget.focus();
          setOpen(!open);
        }}
      >
        Can see: {seen(control.items)}
      </button>
    ),
  };
}
