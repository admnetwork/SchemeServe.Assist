import { useRef, useState } from "react";
import type { ApiClient } from "../../client/api";
import type { DataLookupRecord } from "../../client/data-lookups";
import type { EnvironmentName } from "../../domain/environments";
import { LOOKUP_ROW_TEXT, readForRow, saveLookupRow, valueIssueText, type ValuesFile } from "./add-lookup-row";

// The job of "Add a value to this list" (docs/specs/idea/add-lookup-row.md): the read, the value, the write after Confirm,
// and the result. The hook of the ingestion gives the client and takes the new list. A view only shows it.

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

type Work = { kind: "reading" | "saving" } | { kind: "ready"; record: DataLookupRecord } | { kind: "stopped" };

// name is the answer name of the decision. seed is the value of the submission, or "".
export function useAddLookupValue(write: LookupWrite, lookupId: number, name: string, seed: string) {
  const [work, setWork] = useState<Work | null>(null);
  const [value, setValue] = useState(seed);
  const [message, setMessage] = useState("");
  const [file, setFile] = useState<ValuesFile | null>(null);
  // A second click before the next render must not send a second write.
  const isBusy = useRef(false);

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

  const issue = work?.kind === "ready" ? valueIssueText(work.record, value) : undefined;
  return {
    work,
    value,
    setValue,
    message,
    file,
    issue,
    added: write.added.get(lookupId) ?? [],
    open: () => {
      setValue(seed);
      void read();
    },
    readAgain: () => void read(),
    confirm: () => {
      if (work?.kind === "ready" && issue === undefined) void save(work.record);
    },
    cancel: () => {
      setWork(null);
      setMessage("");
      setFile(null);
    },
  };
}
