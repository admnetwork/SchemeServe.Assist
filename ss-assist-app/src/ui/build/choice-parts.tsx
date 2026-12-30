import { useId, useState, type ComponentProps, type FormEvent, type ReactNode, type Ref } from "react";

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
export function Disclosure({ label, of, verb: opens = "Open", children }: { label: string; of?: string; verb?: string; children: () => ReactNode }) {
  const [open, setOpen] = useState(false);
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
export function ReasonForm({ of, onReason, input }: { of: string; onReason: (reason: string) => void; input?: Ref<HTMLInputElement> }) {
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
