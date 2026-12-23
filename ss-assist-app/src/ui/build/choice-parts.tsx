import { useId, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";

// The small parts that the views of the build share (slice 11 Task 25).

// An input that gives its value when the person leaves it or presses Enter. Each value makes the build again, so a value
// for each key would make the input slow.
export function CommitInput({ value, onCommit, ...props }: { value: string; onCommit: (value: string) => void } & Omit<ComponentProps<"input">, "value" | "onChange" | "onBlur" | "onKeyDown">) {
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  // A new value from outside, such as the suggestion, replaces the draft.
  if (shown !== value) {
    setShown(value);
    setDraft(value);
  }
  const commit = () => {
    if (draft === value) return;
    onCommit(draft);
    if (draft.trim() === value) setDraft(value);
  };
  return (
    <input
      {...props}
      value={draft}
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
export function Disclosure({ label, of, children }: { label: string; of?: string; children: () => ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const verb = open ? "Close" : "Open";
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

// The reason for an item that the build leaves out. Nothing changes until the person gives one.
export function ReasonForm({ of, onReason }: { of: string; onReason: (reason: string) => void }) {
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
        className="input build-input"
        autoComplete="off"
        aria-label={`Reason not to build ${of}`}
        aria-invalid={empty || undefined}
        aria-describedby={empty ? `${id}-error` : undefined}
        value={reason}
        onChange={(event) => {
          setReason(event.target.value);
          setEmpty(false);
        }}
      />
      <button type="submit" className="small-button">
        Do not build
      </button>
      {empty && (
        <span id={`${id}-error`} className="error" role="alert">
          Give a reason.
        </span>
      )}
    </form>
  );
}

export function Problems({ messages }: { messages: readonly string[] }) {
  return messages.map((message) => (
    <p key={message} className="error">
      {message}
    </p>
  ));
}
