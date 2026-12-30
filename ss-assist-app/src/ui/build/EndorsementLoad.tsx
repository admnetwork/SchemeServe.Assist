import { createElement, useCallback, useId, useMemo, useRef, useState, type DragEvent, type ReactNode } from "react";
import { ANY_INSURER, ENDORSEMENT_TYPES, type ReadEndorsementFile } from "../../domain/build/endorsements/file";
import { reviewLoad, type LoadReview, type LoadRow, type LoadTarget, type RowEdit, type RowMark, type TargetInsurer } from "../../domain/build/endorsements/load";
import { wordingNodes, type WordingNode } from "../../domain/build/endorsements/wording";
import type { Coverage } from "../../domain/build/coverage";
import type { EnvironmentName } from "../../domain/environments";
import type { Source, StepState } from "../../domain/proposal";
import { markdownDocument } from "../../domain/office/file-document";
import { dropFormQuestion, dropQuestion } from "../../jobs/leave";
import { STEP_STATE_TEXT } from "../../jobs/step-state";
import { endorsementConfirmOffReason } from "../../jobs/off";
import { useLeave } from "../../jobs/useLeave";
import { WRITE_PAUSE_MS } from "../../jobs/write-pause";
import { liveNote } from "../parts/ConfirmBox";
import { FILE_VIEWER_TEXT, ViewButton } from "../parts/FileViewer";
import { LeaveBox } from "../parts/LeaveBox";
import { PanelHeader } from "../parts/PanelHeader";
import { WorkingLine } from "../parts/WorkingLine";
import { useUnsent, type ReportUnsent } from "../useUnsent";
import { plural } from "../text";
import { stepTitle, type EndorsementField, type EndorsementLoadReport, type EndorsementReadBack } from "./endorsement-steps";

// The endorsement load review, slice 11 Task 3. Spec: docs/specs/doing/slice-11-build-from-specification.md, "Load".
// The person drops an endorsement file. Each section shows as one row: the identifier and the title side by side, then
// the type and the insurer, and the mark. The person opens the wording, edits a row, or leaves it out with a reason.
// A coverage line counts each state.
// Task 4: with a run, the proposal shows one step, "Create N endorsements", with each identifier and title. Only the
// Confirm button starts the write (useEndorsementWrite.ts). The result lists each created id, the failure, each
// endorsement not yet sent, and the read-back of each field as same or different.
// The wording never renders as HTML: wording.ts gives a tree of the allowed tags and text only, and the exact HTML that
// the write saves shows as text.

// The run of the load, Task 4.
export type EndorsementLoadRunState =
  | { status: "idle" }
  | { status: "running"; done?: number; total?: number }
  | { status: "finished"; state: StepState; message?: string; report: EndorsementLoadReport }
  | { status: "refused"; reason: string }
  // An unexpected error during the run. The step may have run, so the load stays locked, as after "finished".
  | { status: "error"; reason: string };

export type EndorsementLoadRunView = { state: EndorsementLoadRunState; off: boolean; onConfirm: (review: LoadReview) => void };

export type EndorsementLoadState =
  | { status: "idle" }
  | { status: "reading"; fileName: string }
  | { status: "failed"; reason: string }
  | { status: "ready"; loadId: number; fileName: string; text: string; read: ReadEndorsementFile; target: LoadTarget; sources: Source[] };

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
  ready: (count: number) => `${plural(count, "endorsement is", "endorsements are")} ready to create.`,
  nothing: "The file has no endorsement to create.",
  noInsurer: "Choose an insurer",
  confirm: (count: number, environment: string) => `Confirm: create ${plural(count, "endorsement", "endorsements")} on ${environment}`,
  writes: (environment: string) =>
    `Confirm reads the endorsement library again, then creates each endorsement on ${environment} in this order. Each create waits ${plural(WRITE_PAUSE_MS / 1000, "second", "seconds")} after the one before. A failure stops the load. Assist never sends a create again by itself. Then Assist reads the library back.`,
  confirmOff: "Confirm is off until no row fails and at least one endorsement is ready to create.",
  running: (done: number | undefined, total: number | undefined) =>
    done === undefined || total === undefined ? "Assist is starting the load." : `Assist created ${done} of ${total} endorsements.`,
  created: (identifier: string, id: number) => `${identifier}: created, id ${id}.`,
  foundAfter: (identifier: string, id: number) => `${identifier}: found on the scheme after a create with no answer, id ${id}.`,
  failed: (identifier: string | undefined, reason: string) => (identifier ? `${identifier}: ${reason}` : reason),
  notSent: "Not sent",
  again: "To load the rest, load the file again. Each endorsement that this run created then shows as exists.",
  same: "Same",
  different: "Different",
  notFound: (identifier: string, id: number) => `The read-back has no endorsement ${identifier} with id ${id}.`,
} as const;

const FIELD_LABEL: Record<EndorsementField, string> = { identifier: "Identifier", title: "Title", type: "Type", body: "Wording", insurer: "Insurer" };

// Where "Load endorsements" shows: an open scheme, in a session that can write.
// While another run is in progress it shows, but it is off.
export function endorsementLoadEntry({ readOnly, schemeOpen, busy }: { readOnly: boolean; schemeOpen: boolean; busy: boolean }): "hidden" | "off" | "on" {
  if (readOnly || !schemeOpen) return "hidden";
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

// The work of the person that a run of the load holds: the run, or its result.
export const runWork = ({ status }: EndorsementLoadRunState): "running" | "ended" | undefined => (status === "running" ? "running" : status === "finished" || status === "error" ? "ended" : undefined);

// onTyped is told while an open form of the row has text or a choice that the person did not apply.
type RowProps = { number: number; row: LoadRow; insurers: readonly TargetInsurer[]; edit: RowEdit; onEdit: (edit: RowEdit) => void; onTyped: (unitId: string, has: boolean) => void; locked?: boolean };
type FormProps = { edit: RowEdit; onEdit: (edit: RowEdit) => void; onTyped: ReportUnsent; onClose: () => void };

function EditForm({ row, insurers, edit, onEdit, onTyped, onClose }: Pick<RowProps, "row" | "insurers"> & FormProps) {
  const id = useId();
  const start = { identifier: row.identifier ?? "", title: row.title ?? "", type: row.type ?? "", insurer: row.insurer?.id === undefined ? "" : String(row.insurer.id) };
  const [identifier, setIdentifier] = useState(start.identifier);
  const [title, setTitle] = useState(start.title);
  const [type, setType] = useState<string>(start.type);
  const [insurer, setInsurer] = useState(start.insurer);
  useUnsent(identifier !== start.identifier || title !== start.title || type !== start.type || insurer !== start.insurer, onTyped);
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

function LeaveForm({ edit, onEdit, onTyped, onClose }: FormProps) {
  const id = useId();
  const [reason, setReason] = useState("");
  useUnsent(reason.trim() !== "", onTyped);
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

function Row({ number, row, insurers, edit, onEdit, onTyped, locked = false }: RowProps) {
  const { unitId } = row;
  const isTyped = useRef(false);
  const report = useCallback(
    (has: boolean) => {
      isTyped.current = has;
      onTyped(unitId, has);
    },
    [onTyped, unitId],
  );
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"none" | "edit" | "leave">("none");
  // The other form of the row takes the place of the open one, so typed text needs a question.
  const leaving = useLeave();
  const show = (next: "edit" | "leave") => leaving.ask(isTyped.current && mode !== "none" && mode !== next ? dropFormQuestion(mode) : undefined, () => setMode(next));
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
        {!locked && row.mark !== "unreadable" && row.mark !== "left-out" && (
          <button type="button" className="small-button" onClick={() => show("edit")}>
            Edit
          </button>
        )}
        {locked ? null : row.mark === "left-out" ? (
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
          <button type="button" className="small-button" onClick={() => show("leave")}>
            Leave out
          </button>
        )}
      </div>
      {!locked && mode === "edit" && <EditForm row={row} insurers={insurers} edit={edit} onEdit={onEdit} onTyped={report} onClose={() => setMode("none")} />}
      {!locked && mode === "leave" && <LeaveForm edit={edit} onEdit={onEdit} onTyped={report} onClose={() => setMode("none")} />}
      <LeaveBox leaving={leaving} />
      {open && row.body !== undefined && <Wording identifier={row.identifier ?? `line ${row.line}`} body={row.body} />}
    </li>
  );
}

function insurerLabel(insurerId: unknown, insurers: readonly TargetInsurer[]): string {
  if (insurerId === 0) return ANY_INSURER;
  const found = insurers.find((item) => item.id === insurerId);
  return found ? found.name : String(insurerId ?? "");
}

function valueText(field: EndorsementField, value: unknown, insurers: readonly TargetInsurer[]): string {
  if (value === undefined || value === null) return "";
  if (field === "insurer") return insurerLabel(value, insurers);
  return typeof value === "string" ? value : JSON.stringify(value);
}

function ReadBackTable({ item, insurers }: { item: EndorsementReadBack; insurers: readonly TargetInsurer[] }) {
  return (
    <div className="step-diff__scroll">
      <table className="step-diff" aria-label={`Read-back of ${item.identifier}`}>
        <thead>
          <tr>
            <th scope="col">Field</th>
            <th scope="col">In the file</th>
            <th scope="col">Read back</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {item.fields.map(({ field, intended, readBack, same }) => (
            <tr key={field}>
              <th scope="row">{FIELD_LABEL[field]}</th>
              <td className={field === "body" ? "mono" : undefined}>{valueText(field, intended, insurers)}</td>
              <td className={field === "body" ? "mono" : undefined}>{valueText(field, readBack, insurers)}</td>
              <td>{same ? ENDORSEMENT_LOAD_TEXT.same : ENDORSEMENT_LOAD_TEXT.different}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RunResult({ state, insurers }: { state: Extract<EndorsementLoadRunState, { status: "finished" }>; insurers: readonly TargetInsurer[] }) {
  const { report } = state;
  return (
    <section className="export-card" aria-label="Result of the load">
      <h3 className="export-card__label">Result</h3>
      <p className="compare__note">{`Step 1: ${STEP_STATE_TEXT[state.state]}.`}</p>
      {state.message && <p className="compare__note">{state.message}</p>}
      {report.created.length > 0 && (
        <ul className="mapping-list" aria-label="Created">
          {report.created.map((item) => (
            <li key={item.id} className="mapping-row mapping-row--matched">
              {item.unknownOutcome ? ENDORSEMENT_LOAD_TEXT.foundAfter(item.identifier, item.id) : ENDORSEMENT_LOAD_TEXT.created(item.identifier, item.id)}
            </li>
          ))}
        </ul>
      )}
      {report.failure && (
        <p className="error" role="alert">
          {ENDORSEMENT_LOAD_TEXT.failed(report.failure.identifier, report.failure.reason)}
        </p>
      )}
      {report.notSent.length > 0 && (
        <>
          <h4 className="export-card__label">{ENDORSEMENT_LOAD_TEXT.notSent}</h4>
          <ul className="mapping-list" aria-label={ENDORSEMENT_LOAD_TEXT.notSent}>
            {report.notSent.map((item) => (
              <li key={`${item.identifier}:${item.insurerId}`} className="mapping-row mapping-row--left-out">
                <span className="mapping-row__name">{item.identifier}</span>
                <span className="mapping-row__target-name">{item.title}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {report.others.map((text, index) => (
        <p key={index} className="export-panel__flag export-panel__flag--warning">
          {text}
        </p>
      ))}
      {report.readBack.map((item) =>
        item.found ? (
          <ReadBackTable key={item.id} item={item} insurers={insurers} />
        ) : (
          <p key={item.id} className="export-panel__flag export-panel__flag--warning">
            {ENDORSEMENT_LOAD_TEXT.notFound(item.identifier, item.id)}
          </p>
        ),
      )}
      {(report.failure !== undefined || report.notSent.length > 0) && <p className="compare__note">{ENDORSEMENT_LOAD_TEXT.again}</p>}
    </section>
  );
}

function LoadProposal({ review, environment, insurers, run, typedOff }: { typedOff: string | undefined; review: LoadReview; environment: EnvironmentName; insurers: readonly TargetInsurer[]; run: EndorsementLoadRunView }) {
  const noteId = useId();
  const liveId = useId();
  // This Confirm does not use ConfirmBox, so it shows the live text itself.
  const live = liveNote(environment);
  const { state } = run;
  const count = review.toCreate.length;
  const isOff = !review.ready || typedOff !== undefined || run.off || state.status === "running";
  const title = `Step 1: ${stepTitle(count)}`;
  return (
    <>
      {count > 0 && (
        <section className="export-card" aria-label={title}>
          <h3 className="export-card__label">{title}</h3>
          <ul className="mapping-list" aria-label="Endorsements to create">
            {review.toCreate.map((item) => (
              <li key={item.unitId} className="mapping-row">
                <div className="mapping-row__head">
                  <span className="mapping-row__name">{item.identifier}</span>
                  <span className="mapping-row__target-name">{item.title}</span>
                </div>
                <div className="mapping-row__head">
                  <span className="mapping-row__source">{item.type}</span>
                  <span className="mapping-row__source">{insurerLabel(item.insurerId, insurers)}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {state.status !== "finished" && state.status !== "error" && (
        <>
          {live !== null && (
            <p id={liveId} className="export-panel__flag export-panel__flag--warning">
              {live}
            </p>
          )}
          <div className="export-row">
            <button
              type="button"
              className="primary-button"
              disabled={isOff}
              aria-describedby={live === null ? noteId : `${liveId} ${noteId}`}
              onClick={() => {
                if (!isOff) run.onConfirm(review);
              }}
            >
              {ENDORSEMENT_LOAD_TEXT.confirm(count, environment)}
            </button>
          </div>
          <p id={noteId} className="compare__note">
            {typedOff !== undefined && `${typedOff} `}
            {review.ready ? ENDORSEMENT_LOAD_TEXT.writes(environment) : `${ENDORSEMENT_LOAD_TEXT.confirmOff} ${ENDORSEMENT_LOAD_TEXT.writes(environment)}`}
          </p>
        </>
      )}
      {state.status === "running" && <WorkingLine text={ENDORSEMENT_LOAD_TEXT.running(state.done, state.total)} className="compare__note" />}
      {(state.status === "refused" || state.status === "error") && (
        <p className="error" role="alert">
          {state.reason}
        </p>
      )}
      {state.status === "finished" && <RunResult state={state} insurers={insurers} />}
    </>
  );
}

function Review({ read, target, environment, run, onUnsent }: { read: ReadEndorsementFile; target: LoadTarget; environment: EnvironmentName; run?: EndorsementLoadRunView; onUnsent?: ReportUnsent }) {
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
  // A run fixes the review: the edits no longer change what Confirm sent.
  const locked = run !== undefined && run.state.status !== "idle" && run.state.status !== "refused";
  const [typed, setTyped] = useState<ReadonlySet<string>>(new Set());
  const onTyped = useCallback(
    (unitId: string, has: boolean) =>
      setTyped((current) => {
        if (current.has(unitId) === has) return current;
        const next = new Set(current);
        if (has) next.add(unitId);
        else next.delete(unitId);
        return next;
      }),
    [],
  );
  // A row that the person put back has no edit.
  const changed = new Set([...edits.keys(), ...typed]).size;
  useUnsent(changed > 0 && !locked, onUnsent, changed);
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
          <Row key={row.unitId} number={index + 1} row={row} insurers={target.insurers} edit={edits.get(row.unitId) ?? {}} onEdit={onEdit(row.unitId)} onTyped={onTyped} locked={locked} />
        ))}
      </ul>
      {run && <LoadProposal review={review} environment={environment} insurers={target.insurers} run={run} typedOff={endorsementConfirmOffReason({ typed: typed.size > 0 })} />}
    </section>
  );
}

type Props = { schemeName: string; environment: EnvironmentName; state: EndorsementLoadState; onLoad: (file: File) => void; run?: EndorsementLoadRunView; onUnsent?: ReportUnsent };

export function EndorsementLoad({ schemeName, environment, state, onLoad, run, onUnsent }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const [over, setOver] = useState(false);
  const reading = state.status === "reading" || run?.state.status === "running";
  // A new file replaces the edits of the last file and the result of its load.
  const leaving = useLeave();
  const changed = useRef(0);
  const report = useCallback<ReportUnsent>(
    (has, count) => {
      changed.current = has ? (count ?? 1) : 0;
      if (count === undefined) onUnsent?.(has);
      else onUnsent?.(has, count);
    },
    [onUnsent],
  );
  function take(files: FileList | null) {
    const file = files?.[0];
    if (!file || reading) return;
    leaving.ask(dropQuestion("replace", { endorsementLoad: changed.current, endorsementRun: run && runWork(run.state) }), () => onLoad(file));
  }
  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setOver(false);
    take(event.dataTransfer?.files ?? null);
  }
  const zoneClass = ["submission-drop__zone", over && "submission-drop__zone--over"].filter(Boolean).join(" ");
  return (
    <article className="proposal compare export-panel">
      <PanelHeader>
        <h1 className="proposal__title" tabIndex={-1}>
          Load endorsements into {schemeName}
        </h1>
      </PanelHeader>
      <p className="compare__lead">{ENDORSEMENT_LOAD_TEXT.lead}</p>
      {!run && <p className="export-panel__flag">{ENDORSEMENT_LOAD_TEXT.noWrite}</p>}
      {state.status === "ready" && <Review key={state.loadId} read={state.read} target={state.target} environment={environment} run={run} onUnsent={report} />}
      {state.status === "ready" && (
        <div className="export-row">
          <ViewButton label={`${FILE_VIEWER_TEXT.view} ${state.fileName}`} file={() => markdownDocument(state.fileName, state.text, "endorsement-load")} />
        </div>
      )}
      {state.status === "reading" && <p className="export-panel__pending">{ENDORSEMENT_LOAD_TEXT.reading(state.fileName)}</p>}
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
      <LeaveBox leaving={leaving} />
    </article>
  );
}
