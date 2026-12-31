import { useEffect, useId, useRef, useState, type ComponentProps, type FormEvent, type ReactNode, type Ref } from "react";

// The small parts that the views of the build share (slice 11 Task 25).

// An input that gives its text when the person leaves it or presses Enter. Each text makes the build again, so a text for
// each key would make the input slow. value is what the build uses or reports. The input shows it again after each commit.
export function CommitInput({ value, onCommit, ...props }: { value: string; onCommit: (text: string) => void } & Omit<ComponentProps<"input">, "value" | "onChange" | "onBlur" | "onKeyDown">) {
  // The text while the person types. Null shows value.
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    if (draft !== value) onCommit(draft);
  };
  return (
    <input
      {...props}
      value={draft ?? value}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
      }}
    />
  );
}

// A button that opens the content below it. The content is not in the page while it is closed, so a long list costs
// nothing until the person opens it. of names the item for a screen reader, because each row has the same button.
export function Disclosure({ label, of, verb: opens = "Open", startsOpen = false, children }: { label: string; of?: string; verb?: string; startsOpen?: boolean; children: () => ReactNode }) {
  const [open, setOpen] = useState(startsOpen);
  const id = useId();
  const verb = open ? "Close" : opens;
  return (
    <>
      <div className="export-row">
        <button type="button" className="small-button" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={of === undefined ? undefined : `${verb} ${label} of ${of}`} onClick={() => setOpen(!open)}>
          {`${verb} ${label}`}
        </button>
      </div>
      {open && (
        <div id={id} className="build-open">
          {children()}
        </div>
      )}
    </>
  );
}

// The reason for an item that the build leaves out. Nothing changes until the person gives one. input gives the caller the
// field, for the focus.
export function ReasonForm({ of, onReason, input, submit: submitText = "Do not build", disabled = false, onWords }: { of: string; onReason: (reason: string) => void; onWords?: (has: boolean) => void; input?: Ref<HTMLInputElement>; submit?: string; disabled?: boolean }) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [empty, setEmpty] = useState(false);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (reason.trim() === "") setEmpty(true);
    else onReason(reason.trim());
  }
  return (
    <form className="export-row" onSubmit={submit}>
      <label className="field__label" htmlFor={id}>
        Reason
      </label>
      <input
        id={id}
        ref={input}
        className="input build-input"
        autoComplete="off"
        aria-label={`Reason not to build ${of}`}
        disabled={disabled}
        aria-invalid={empty || undefined}
        aria-describedby={empty ? `${id}-error` : undefined}
        value={reason}
        onChange={(event) => {
          setReason(event.target.value);
          setEmpty(false);
          onWords?.(event.target.value !== "");
        }}
      />
      <button type="submit" className="small-button" disabled={disabled}>
        {submitText}
      </button>
      {empty && (
        <span id={`${id}-error`} className="error" role="alert">
          Give a reason.
        </span>
      )}
    </form>
  );
}

export type ReasonUse = { isOpen: boolean; hasWords: boolean };

// The two steps of an item that the build leaves out (BU11 of slice 19): a button, and then the reason. actions are the other buttons of the
// item, in the same row. The form stays on the page from its first use, so a run or a second press drops no typed word.
// onUse tells the caller if the form is open or has typed words, so the caller keeps the step and drops no word.
export function ReasonStep({ of, label = "Do not build", disabled, onReason, onUse, actions, button }: { of: string; label?: string; disabled: boolean; onReason: (reason: string) => void; onUse?: (use: ReasonUse) => void; actions?: ReactNode; button?: Ref<HTMLButtonElement> }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(false);
  const [hasWords, setHasWords] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const toggle = () => {
    setUsed(true);
    onUse?.({ isOpen: !open, hasWords });
    setOpen(!open);
  };
  const words = (has: boolean) => {
    setHasWords(has);
    onUse?.({ isOpen: open, hasWords: has });
  };
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  return (
    <>
      <div className="export-row">
        {actions}
        <button ref={button} type="button" className="small-button" disabled={disabled} aria-expanded={open} aria-controls={used ? id : undefined} aria-label={open ? `Cancel: do not build ${of}` : `${label}: ${of}`} onClick={toggle}>
          {open ? "Cancel" : label}
        </button>
      </div>
      {used && (
        <div id={id} className="build-open" hidden={!open}>
          <ReasonForm of={of} onReason={onReason} onWords={words} input={input} submit={label} disabled={disabled} />
        </div>
      )}
    </>
  );
}

export function Problems({ messages }: { messages: readonly string[] }) {
  return messages.map((message) => (
    <p key={message} className="error">
      {message}
    </p>
  ));
}
