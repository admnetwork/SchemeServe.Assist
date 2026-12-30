import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { ApiClient } from "../../client/api";
import type { DataLookupRecord } from "../../client/data-lookups";
import type { EnvironmentName } from "../../domain/environments";
import { downloadFile } from "../../jobs/download";
import { ConfirmBox } from "../parts/ConfirmBox";
import { useUnloadAsk } from "../notes/useUnloadAsk";
import { LOOKUP_ROW_TEXT, readForRow, saveLookupRow, valueIssueText, type ValuesFile } from "./add-lookup-row";

// "Add a value to this list" on a decision whose options come from a data lookup (docs/specs/idea/add-lookup-row.md).
// Only a click on Confirm writes. The hook gives the client and takes the new list (useIngest.ts).

export type LookupWrite = {
  environment: EnvironmentName;
  api: ApiClient;
  // The data lookup of a question, or null when the question has none that Assist can read.
  idOf: (formName: string | null) => number | null;
  // The values that the person added since the submission opened, by lookup id.
  added: ReadonlyMap<number, readonly string[]>;
  onWriting: (isWriting: boolean) => void;
  // SchemeServe has the value. name is the answer name of the decision.
  onAdded: (name: string, value: string, record: DataLookupRecord) => void;
};

type Props = { write: LookupWrite; lookupId: number; name: string; label: string; seed: string };
type Work = { kind: "reading" | "saving" } | { kind: "ready"; record: DataLookupRecord } | { kind: "stopped" };

export function AddLookupValue({ write, lookupId, name, label, seed }: Props) {
  const [work, setWork] = useState<Work | null>(null);
  const [value, setValue] = useState(seed);
  const [message, setMessage] = useState("");
  const [file, setFile] = useState<ValuesFile | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  // A second click before the next render must not send a second write.
  const isBusy = useRef(false);
  const noteId = useId();
  const isSaving = work?.kind === "saving";
  useUnloadAsk(isSaving);
  const isOpen = work !== null;
  useEffect(() => {
    if (isOpen) input.current?.focus();
  }, [isOpen]);

  async function read() {
    setWork({ kind: "reading" });
    setMessage("");
    setFile(null);
    const result = await readForRow(write.api, lookupId);
    setWork(result.ok ? { kind: "ready", record: result.record } : { kind: "stopped" });
    if (!result.ok) setMessage(result.text);
  }

  async function save(record: DataLookupRecord) {
    if (isBusy.current) return;
    isBusy.current = true;
    setWork({ kind: "saving" });
    setMessage("");
    write.onWriting(true);
    try {
      const result = await saveLookupRow(write.api, record, value);
      if (result.state === "added") {
        setWork(null);
        write.onAdded(name, result.value, result.record);
      } else if (result.state === "changed") {
        setWork({ kind: "ready", record: result.record });
        setMessage(LOOKUP_ROW_TEXT.changed);
      } else {
        setWork(result.state === "not-saved" ? { kind: "ready", record } : { kind: "stopped" });
        setMessage(result.text);
        if (result.state === "unclear") setFile(result.file);
      }
    } catch {
      setWork({ kind: "stopped" });
      setMessage(LOOKUP_ROW_TEXT.readBackFailed);
    } finally {
      isBusy.current = false;
      write.onWriting(false);
    }
  }

  const added = write.added.get(lookupId) ?? [];
  const typed = value.trim();
  const issue = work?.kind === "ready" ? valueIssueText(work.record, value) : undefined;
  return (
    <div className="add-lookup" data-clarity-mask="true">
      {/* The status element stays in the page, so a screen reader announces each result. */}
      <div role="status">
        {added.map((item) => (
          <p key={item} className="decision-row__note">
            {LOOKUP_ROW_TEXT.added(item)}
          </p>
        ))}
        {(work?.kind === "reading" || isSaving) && <p className="decision-row__note">{isSaving ? LOOKUP_ROW_TEXT.saving : LOOKUP_ROW_TEXT.reading}</p>}
        {message !== "" && <p className="decision-row__note">{message}</p>}
      </div>
      {work === null ? (
        <button
          ref={opener}
          type="button"
          className="small-button"
          onClick={() => {
            setValue(seed);
            void read();
          }}
        >
          {LOOKUP_ROW_TEXT.open}
        </button>
      ) : (
        <>
          <input ref={input} className="decision-row__input" aria-label={LOOKUP_ROW_TEXT.value(label)} aria-describedby={noteId} value={value} readOnly={isSaving} onChange={(event) => setValue(event.target.value)} />
          <p id={noteId} className="decision-row__note">
            {LOOKUP_ROW_TEXT.shared}
          </p>
          {work.kind === "ready" && typed.includes("/") && <p className="decision-row__note">{LOOKUP_ROW_TEXT.slash}</p>}
          {work.kind === "ready" && (
            <ConfirmBox
              count={1}
              environment={write.environment}
              text={issue === undefined ? LOOKUP_ROW_TEXT.now(work.record.displayName, lookupId, work.record.rows.length, typed) : undefined}
              state={issue === undefined ? { kind: "enabled", onConfirm: () => void save(work.record) } : { kind: "blocked", reason: issue }}
            />
          )}
          <div className="export-row">
            {work.kind === "stopped" && (
              <button type="button" className="small-button" onClick={() => void read()}>
                {LOOKUP_ROW_TEXT.again}
              </button>
            )}
            {file !== null && (
              <button type="button" className="small-button" onClick={() => void downloadFile(file.name, file.bytes, file.type)}>
                {LOOKUP_ROW_TEXT.download}
              </button>
            )}
            <button
              type="button"
              className="small-button"
              disabled={isSaving}
              onClick={() => {
                setWork(null);
                setMessage("");
                setFile(null);
                setTimeout(() => opener.current?.focus());
              }}
            >
              {LOOKUP_ROW_TEXT.cancel}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// The addValue of a decision row, or undefined when the question has no data lookup or the session cannot write.
export function addValueOf(write: LookupWrite | undefined, row: { name: string; formName: string | null }, seed = ""): ((label: string) => ReactNode) | undefined {
  const lookupId = write?.idOf(row.formName) ?? null;
  if (write === undefined || lookupId === null) return undefined;
  return (label) => <AddLookupValue write={write} lookupId={lookupId} name={row.name} label={label} seed={seed} />;
}
