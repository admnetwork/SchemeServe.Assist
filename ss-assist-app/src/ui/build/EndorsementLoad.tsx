import { createElement, useId, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { ANY_INSURER, ENDORSEMENT_TYPES, type ReadEndorsementFile } from "../../domain/build/endorsements/file";
import { reviewLoad, type LoadRow, type LoadTarget, type RowEdit, type RowMark, type TargetInsurer } from "../../domain/build/endorsements/load";
import { wordingNodes, type WordingNode } from "../../domain/build/endorsements/wording";
import type { Coverage } from "../../domain/build/coverage";
import type { EnvironmentName } from "../../domain/environments";
import type { Source } from "../../domain/proposal";
import { plural } from "../text";

// The endorsement load review, slice 11 Task 3. Spec: docs/specs/doing/slice-11-build-from-specification.md, "Load".
// The person drops an endorsement file. Each section shows as one row: the identifier and the title side by side, then
// the type and the insurer, and the mark. The person opens the wording, edits a row, or leaves it out with a reason.
// A coverage line counts each state. The view writes nothing. The write and the Confirm come in Task 4.
// The wording never renders as HTML: wording.ts gives a tree of the allowed tags and text only, and the exact HTML that
// the write saves shows as text.

export type EndorsementLoadState =
  | { status: "idle" }
  | { status: "reading"; fileName: string }
  | { status: "failed"; reason: string }
  | { status: "ready"; loadId: number; fileName: string; read: ReadEndorsementFile; target: LoadTarget; sources: Source[] };

export const ENDORSEMENT_LOAD_TEXT = {
  lead: "Drop an endorsement file. Assist reads the file, the endorsement library, and the insurers of this scheme, then shows each section of the file.",
  noWrite: "This view writes nothing.",
  dropTitle: "Drop an endorsement file here",
  dropSmall: "A Markdown file in the format of Export endorsements. The file stays in this page only.",
  choose: "Choose a file",
  reading: (name: string) => `Assist is reading ${name}, the endorsement library, and the insurers of the scheme.`,
  tooLarge: "The file is larger than 5 MB. Assist did not read it.",
  fileUnreadable: "Assist could not read the file.",
  libraryUnreadable: "Assist could not read the endorsement library of the scheme.",
  libraryIncomplete: "Assist could not read the whole endorsement library of the scheme. SchemeServe gave fewer endorsements than it counted.",
  insurersUnreadable: "Assist could not read the insurers of the scheme.",
  insurersIncomplete: "Assist could not read the insurers of the scheme. SchemeServe sent the list in parts that do not agree.",
  unexpected: "Assist stopped because of an unexpected error. Assist read nothing.",
  noStorage: "Kept in this page only.",
  marks: {
    new: "New",
    exists: "Exists on the scheme",
    "left-out": "Left out",
    duplicate: "Duplicate in the file",
    "unknown-insurer": "Unknown insurer",
    unreadable: "Unreadable section",
    invalid: "Edit not valid",
  } satisfies Record<RowMark, string>,
  edited: "Edited",
  coverage: (coverage: Coverage) =>
    `${plural(coverage.total, "section", "sections")}: ${coverage.counts.built} to create, ${coverage.counts["not-built"]} not built, ${coverage.counts.failed} failed.`,
  blocked: (failed: number) => `${plural(failed, "row failed", "rows failed")}. Fix each failed row or leave it out. Until then, the load cannot go on.`,
  ready: (count: number) => `${plural(count, "endorsement is", "endorsements are")} ready to create. This view writes nothing.`,
  nothing: "The file has no endorsement to create.",
  noInsurer: "Choose an insurer",
} as const;

// Where "Load endorsements" shows: an open scheme on dev, labs, or beta, never on live or on a read-only session.
// While another run is in progress it shows, but it is off.
export function endorsementLoadEntry({ environment, readOnly, schemeOpen, busy }: { environment: EnvironmentName; readOnly: boolean; schemeOpen: boolean; busy: boolean }): "hidden" | "off" | "on" {
  if (readOnly || environment === "live" || !schemeOpen) return "hidden";
  return busy ? "off" : "on";
}

function renderNodes(nodes: readonly WordingNode[], prefix: string): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${prefix}.${index}`;
    if (node.kind === "text") return node.text;
    const { type, start, value } = node.attributes;
    const props: Record<string, unknown> = { key };
    if (type !== undefined) props.type = type;
    if (start !== undefined) props.start = start;
    if (value !== undefined) props.value = value;
    return node.tag === "br" ? createElement("br", props) : createElement(node.tag, props, ...renderNodes(node.children, key));
  });
}

function Wording({ identifier, body }: { identifier: string; body: string }) {
  const nodes = useMemo(() => wordingNodes(body), [body]);
  return (
    <section className="endorsement-wording" aria-label={`Wording of ${identifier}`}>
      <div className="endorsement-wording__view">{renderNodes(nodes, "w")}</div>
      <details className="endorsement-wording__html">
        <summary>HTML as saved</summary>
        <pre>{body}</pre>
      </details>
    </section>
  );
}

function insurerText(row: LoadRow): string | undefined {
  if (!row.insurer) return undefined;
  return row.insurer.name ?? ANY_INSURER;
}

function rowClass(row: LoadRow): string {
  if (row.state === "built") return "mapping-row mapping-row--matched";
  if (row.state === "failed") return "mapping-row mapping-row--unresolved";
  return "mapping-row";
}

function pillClass(row: LoadRow): string {
  if (row.state === "built") return "mapping-pill mapping-pill--matched";
  if (row.state === "failed") return "mapping-pill mapping-pill--unresolved";
  return "mapping-pill";
}

type RowProps = { number: number; row: LoadRow; insurers: readonly TargetInsurer[]; edit: RowEdit; onEdit: (edit: RowEdit) => void };

function EditForm({ row, insurers, edit, onEdit, onClose }: Omit<RowProps, "number"> & { onClose: () => void }) {
  const id = useId();
  const [identifier, setIdentifier] = useState(row.identifier ?? "");
  const [title, setTitle] = useState(row.title ?? "");
  const [type, setType] = useState<string>(row.type ?? "");
  const [insurer, setInsurer] = useState(row.insurer?.id === undefined ? "" : String(row.insurer.id));
  function apply() {
    const next: RowEdit = { ...edit };
    if (identifier !== row.identifier) next.identifier = identifier;
    if (title !== row.title) next.title = title;
    if (type !== row.type) next.type = type;
    if (insurer !== "" && Number(insurer) !== row.insurer?.id) next.insurerId = Number(insurer);
    onEdit(next);
    onClose();
  }
  return (
    <div className="mapping-row__form">
      <label className="mapping-row__field" htmlFor={`${id}-identifier`}>
        Identifier
      </label>
      <input id={`${id}-identifier`} value={identifier} onChange={(event) => setIdentifier(event.target.value)} />
      <label className="mapping-row__field" htmlFor={`${id}-title`}>
        Title
      </label>
      <input id={`${id}-title`} value={title} onChange={(event) => setTitle(event.target.value)} />
      <label className="mapping-row__field" htmlFor={`${id}-type`}>
        Type
      </label>
      <select id={`${id}-type`} value={type} onChange={(event) => setType(event.target.value)}>
        {ENDORSEMENT_TYPES.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
      <label className="mapping-row__field" htmlFor={`${id}-insurer`}>
        Insurer
      </label>
      <select id={`${id}-insurer`} className="mapping-row__picker" value={insurer} onChange={(event) => setInsurer(event.target.value)}>
        <option value="">{ENDORSEMENT_LOAD_TEXT.noInsurer}</option>
        <option value="0">{ANY_INSURER}</option>
        {insurers.map((item) => (
          <option key={item.id} value={String(item.id)}>
            {item.name}
          </option>
        ))}
      </select>
      <div className="export-row">
        <button type="button" className="small-button" onClick={apply}>
          Apply
        </button>
        <button type="button" className="small-button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function LeaveForm({ edit, onEdit, onClose }: { edit: RowEdit; onEdit: (edit: RowEdit) => void; onClose: () => void }) {
  const id = useId();
  const [reason, setReason] = useState("");
  return (
    <div className="mapping-row__form">
      <label className="mapping-row__field" htmlFor={id}>
        Reason to leave out
      </label>
      <input id={id} value={reason} onChange={(event) => setReason(event.target.value)} />
      <div className="export-row">
        <button
          type="button"
          className="small-button"
          disabled={reason.trim() === ""}
          onClick={() => {
            onEdit({ ...edit, leftOut: reason.trim() });
            onClose();
          }}
        >
          Leave out this row
        </button>
        <button type="button" className="small-button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function Row({ number, row, insurers, edit, onEdit }: RowProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"none" | "edit" | "leave">("none");
  const label = `Section ${number}, ${row.identifier ?? "no identifier"}`;
  const insurer = insurerText(row);
  return (
    <li className={rowClass(row)} aria-label={label}>
      <div className="mapping-row__head">
        <span className="mapping-row__name">{row.identifier ?? `Line ${row.line}`}</span>
        {row.title !== undefined && <span className="mapping-row__target-name">{row.title}</span>}
        <span className={pillClass(row)}>{ENDORSEMENT_LOAD_TEXT.marks[row.mark]}</span>
      </div>
      <div className="mapping-row__head">
        {row.type !== undefined && <span className="mapping-row__source">{row.type}</span>}
        {insurer !== undefined && <span className="mapping-row__source">{insurer}</span>}
        {row.edited && <span className="mapping-row__source">{ENDORSEMENT_LOAD_TEXT.edited}</span>}
      </div>
      {row.reasons.map((reason, index) => (
        <p key={index} className="import-problem__detail">
          {reason}
        </p>
      ))}
      {row.warnings.map((warning, index) => (
        <p key={index} className="export-panel__flag export-panel__flag--warning">
          {warning}
        </p>
      ))}
      <div className="export-row">
        {row.body !== undefined && (
          <button type="button" className="small-button" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Close wording" : "Open wording"}
          </button>
        )}
        {row.mark !== "unreadable" && row.mark !== "left-out" && (
          <button type="button" className="small-button" onClick={() => setMode("edit")}>
            Edit
          </button>
        )}
        {row.mark === "left-out" ? (
          <button
            type="button"
            className="small-button"
            onClick={() => {
              const { leftOut: _reason, ...rest } = edit;
              onEdit(rest);
            }}
          >
            Put back
          </button>
        ) : (
          <button type="button" className="small-button" onClick={() => setMode("leave")}>
            Leave out
          </button>
        )}
      </div>
      {mode === "edit" && <EditForm row={row} insurers={insurers} edit={edit} onEdit={onEdit} onClose={() => setMode("none")} />}
      {mode === "leave" && <LeaveForm edit={edit} onEdit={onEdit} onClose={() => setMode("none")} />}
      {open && row.body !== undefined && <Wording identifier={row.identifier ?? `line ${row.line}`} body={row.body} />}
    </li>
  );
}

function Review({ read, target }: { read: ReadEndorsementFile; target: LoadTarget }) {
  // The edits stay in React state only. A new file drops them, because the parent gives each load its own key.
  const [edits, setEdits] = useState<ReadonlyMap<string, RowEdit>>(new Map());
  const review = useMemo(() => reviewLoad(read, target, edits), [read, target, edits]);
  const onEdit = (unitId: string) => (edit: RowEdit) =>
    setEdits((current) => {
      const next = new Map(current);
      if (Object.keys(edit).length === 0) next.delete(unitId);
      else next.set(unitId, edit);
      return next;
    });
  const { coverage } = review;
  return (
    <section className="export-card" aria-label="Endorsements of the file">
      {review.problems.map((problem, index) => (
        <p key={index} className="export-panel__flag export-panel__flag--warning">
          {problem}
        </p>
      ))}
      <p className="export-panel__flag" role="status" aria-label="Coverage">
        {ENDORSEMENT_LOAD_TEXT.coverage(coverage)}
      </p>
      {coverage.blocked ? (
        <p className="export-panel__flag export-panel__flag--warning">{ENDORSEMENT_LOAD_TEXT.blocked(coverage.counts.failed)}</p>
      ) : (
        <p className="export-panel__flag">{review.ready ? ENDORSEMENT_LOAD_TEXT.ready(review.toCreate.length) : ENDORSEMENT_LOAD_TEXT.nothing}</p>
      )}
      <ul className="mapping-list" aria-label="Sections of the file">
        {review.rows.map((row, index) => (
          <Row key={row.unitId} number={index + 1} row={row} insurers={target.insurers} edit={edits.get(row.unitId) ?? {}} onEdit={onEdit(row.unitId)} />
        ))}
      </ul>
    </section>
  );
}

type Props = { schemeName: string; environment: EnvironmentName; state: EndorsementLoadState; onLoad: (file: File) => void };

export function EndorsementLoad({ schemeName, state, onLoad }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const [over, setOver] = useState(false);
  const reading = state.status === "reading";
  function take(files: FileList | null) {
    const file = files?.[0];
    if (!file || reading) return;
    onLoad(file);
  }
  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setOver(false);
    take(event.dataTransfer?.files ?? null);
  }
  const zoneClass = ["submission-drop__zone", over && "submission-drop__zone--over"].filter(Boolean).join(" ");
  return (
    <article className="proposal compare export-panel">
      <header className="proposal__header">
        <h1 className="proposal__title" tabIndex={-1}>
          Load endorsements into {schemeName}
        </h1>
      </header>
      <p className="compare__lead">{ENDORSEMENT_LOAD_TEXT.lead}</p>
      <p className="export-panel__flag">{ENDORSEMENT_LOAD_TEXT.noWrite}</p>
      {state.status === "ready" && <Review key={state.loadId} read={state.read} target={state.target} />}
      {reading && <p className="export-panel__pending">{ENDORSEMENT_LOAD_TEXT.reading(state.fileName)}</p>}
      {state.status === "failed" && (
        <p className="error" role="alert">
          {state.reason}
        </p>
      )}
      <div
        role="group"
        aria-label="Endorsement file drop"
        className={zoneClass}
        onDragEnter={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <span className="submission-drop__title">{ENDORSEMENT_LOAD_TEXT.dropTitle}</span>
        <div className="submission-drop__buttons">
          <button type="button" className="small-button" disabled={reading} onClick={() => input.current?.click()}>
            {ENDORSEMENT_LOAD_TEXT.choose}
          </button>
        </div>
        <label htmlFor={inputId} className="visually-hidden">
          Endorsement file
        </label>
        <input
          id={inputId}
          name="endorsement-file"
          ref={input}
          type="file"
          accept=".md,.markdown,.txt,text/markdown,text/plain"
          hidden
          onChange={(event) => {
            take(event.target.files);
            event.target.value = "";
          }}
        />
        <p className="submission-drop__small">{ENDORSEMENT_LOAD_TEXT.dropSmall}</p>
      </div>
    </article>
  );
}
