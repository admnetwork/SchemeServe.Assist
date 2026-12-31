import { useCallback, useRef, useState } from "react";
import type { RatingEdit } from "../../domain/build/ratings/edits";
import type { Cell, RatingItem } from "../../domain/build/ratings/items";
import { coversOf } from "../../domain/build/ratings/review";
import type { RatingEdits, RatingRow } from "../../jobs/build/useRatingEdits";
import { dropQuestion } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import { EDIT_TABLE_TEXT, EditTable, type EditTableCell, type EditTableColumn, type EditTableRow } from "../parts/EditTable";
import { LeaveBox } from "../parts/LeaveBox";
import { useUnsent, type ReportUnsent } from "../useUnsent";
import { RatingDecisions } from "./RatingDecisions";
import { bandText, changesText, directionText, matchText, questionText, RATING_TEXT, sourceText, startText, unitNote, VALUE_HEAD, valueText } from "./rating-editor-words";
import { RatingPrices } from "./RatingPrices";
import { RatingSwitches } from "./RatingSwitches";

// The editor of the rating items (slice 12 Part B Task 20b). A person edits each value in its cell, beside the row of the specification.
// The state is in src/jobs/build/useRatingEdits.ts. The component makes no call and no write.

// The name of the rule that refers a cell. Undefined: no rule does. With no function, the editor says nothing about the rules.
export type RuleOfCell = (cell: { item: RatingItem; label: string; cell: number }) => string | undefined;
type Props = { job: RatingEdits; onUnsent?: ReportUnsent; ruleOf?: RuleOfCell };

const isOfPolicy = ({ basis }: RatingItem) => basis === "minimum" || basis === "fee" || basis === "commission" || basis === "tax";
const rowId = ({ item, cell }: RatingRow) => `${item}/${cell}`;
const rowFrom = (id: string): RatingRow => ({ item: id.slice(0, id.lastIndexOf("/")), cell: Number(id.slice(id.lastIndexOf("/") + 1)) });

// The changes of the job by their place, for one cell. read is the cell as the specification gives it.
function changesOf(job: RatingEdits, item: string, read: Cell | undefined) {
  const own = job.review.places.filter(({ state, edit }) => state !== "gone" && "cell" in edit && edit.item === item && edit.cell.label === read?.label && JSON.stringify(edit.cell.when) === JSON.stringify(read?.when));
  const result = own.find((one): one is typeof one & { edit: Extract<RatingEdit, { kind: "result" }> } => one.edit.kind === "result");
  const band = (factor: number, end: "from" | "to") => own.find((one): one is typeof one & { edit: Extract<RatingEdit, { kind: "band" }> } => one.edit.kind === "band" && one.edit.factor === factor && one.edit.end === end);
  return { result, band };
}

function valueCell(job: RatingEdits, item: RatingItem, index: number): EditTableCell {
  const cell = item.cells[index];
  const read = job.review.read.items.find(({ id }) => id === item.id)?.cells[index];
  const { result } = changesOf(job, item.id, read);
  const was = result?.edit.was;
  const isChanged = was !== undefined && valueText(was) !== valueText(cell);
  // The value and the direction are one change. When both changed, a way back of one keeps the other one.
  const back = () => (was?.state === "built" && directionText(was) !== directionText(cell) ? void job.typeResult(item.id, index, was.value) : result && job.undo(result.key));
  return {
    text: valueText(cell),
    note: isOfPolicy(item) && cell.state === "built" ? unitNote(item.basis) : undefined,
    isQuiet: cell.state !== "built",
    edit: { label: `${isOfPolicy(item) ? "Value" : VALUE_HEAD[item.basis]} of ${cell.label}`, start: startText(cell), onCommit: (text) => job.typeResult(item.id, index, text) },
    ...(isChanged ? { change: { was: valueText(was), backLabel: `Go back to ${valueText(was)} for ${cell.label}`, onBack: back } } : {}),
  };
}

function directionCell(job: RatingEdits, item: RatingItem, index: number): EditTableCell {
  const cell = item.cells[index];
  if (cell.state !== "built") return { text: "" };
  const { result } = changesOf(job, item.id, job.review.read.items.find(({ id }) => id === item.id)?.cells[index]);
  const was = result?.edit.was;
  const isChanged = was?.state === "built" && directionText(was) !== directionText(cell);
  return {
    text: directionText(cell),
    edit: {
      label: `Loading or discount of ${cell.label}`,
      start: cell.discount ? "discount" : "loading",
      choices: [
        { value: "loading", label: RATING_TEXT.loading },
        { value: "discount", label: RATING_TEXT.discount },
      ],
      onCommit: (text) => void job.setDiscount(item.id, index, text === "discount"),
    },
    ...(isChanged ? { change: { was: directionText(was), backLabel: `Go back to ${directionText(was)} for ${cell.label}`, onBack: () => job.setDiscount(item.id, index, was.discount === true) } } : {}),
  };
}

function bandCell(job: RatingEdits, item: RatingItem, index: number, factor: number, end: "from" | "to"): EditTableCell {
  const cell = item.cells[index];
  const { band } = changesOf(job, item.id, job.review.read.items.find(({ id }) => id === item.id)?.cells[index]);
  const change = band(factor, end);
  const text = bandText(cell.when[factor], end);
  const was = change?.edit.was ?? "no end";
  return {
    text: text === "" ? "Any" : text,
    isQuiet: text === "",
    edit: { label: `${end === "from" ? "From" : "To"} of ${cell.label}`, start: text, onCommit: (typed) => job.typeBand(item.id, index, factor, end, typed) },
    ...(change === undefined ? {} : { change: { was, backLabel: `Go back to ${was} for the ${end === "from" ? "start" : "end"} of ${cell.label}`, onBack: () => job.undo(change.key) } }),
  };
}

function referralCell(item: RatingItem, index: number, ruleOf: RuleOfCell | undefined): EditTableCell {
  const cell = item.cells[index];
  if (cell.state !== "refer" && !(cell.state === "built" && cell.alsoRefers)) return { text: "" };
  return { text: RATING_TEXT.refers, note: ruleOf === undefined ? undefined : (ruleOf({ item, label: cell.label, cell: index }) ?? RATING_TEXT.noRule) };
}

const sourceCell = (cell: Cell): EditTableCell => ({ text: sourceText(cell.source), isQuiet: true });

type TableProps = { job: RatingEdits; ruleOf?: RuleOfCell; onDraft: (table: string, has: boolean) => void };

function Covers({ job, item }: { job: RatingEdits; item: RatingItem }) {
  const names = job.review.spec.covers.map(({ name }) => name);
  const now = item.covers ?? coversOf(item.theftExposedOnly ? job.settings.theftExposedCovers : job.settings.loadingCovers, names);
  const place = job.review.places.find(({ edit }) => edit.kind === "covers" && edit.item === item.id);
  return (
    <fieldset className="rating-switch rating-switch--row">
      <legend className="export-card__label">Covers that {item.label} changes</legend>
      {names.map((name) => (
        <label key={name} className="rating-switch__option">
          <input type="checkbox" checked={now.includes(name)} onChange={() => job.setCovers(item.id, names.filter((one) => (one === name ? !now.includes(one) : now.includes(one))))} /> {name}
        </label>
      ))}
      {place === undefined ? (
        item.covers === undefined && <span className="compare__note">The default. The switches change it.</span>
      ) : (
        <>
          <span className="mapping-pill mapping-pill--quiet">{EDIT_TABLE_TEXT.changed}</span>
          <button type="button" className="small-button" onClick={() => job.undo(place.key)}>
            Go back to {place.edit.kind === "covers" && place.edit.was !== null ? place.edit.was.join(" and ") : "the default covers"}
          </button>
        </>
      )}
    </fieldset>
  );
}

function Faults({ job, items }: { job: RatingEdits; items: readonly RatingItem[] }) {
  const faults = job.review.faults.filter(({ item }) => items.some(({ id }) => id === item));
  return faults.length === 0 ? null : (
    <p className="error" role="alert">
      {faults.map(({ message }) => message).join(" ")}
    </p>
  );
}

function ItemTable({ job, item, ruleOf, onDraft }: TableProps & { item: RatingItem }) {
  const columns: EditTableColumn[] = [
    { id: "name", head: "Name" },
    ...item.factors.flatMap(({ question, kind }, index): EditTableColumn[] => {
      const head = questionText(question);
      return kind === "range" ? [{ id: `from-${index}`, head: `${head}, from`, isNumber: true }, { id: `to-${index}`, head: `${head}, to`, isNumber: true }] : [{ id: `factor-${index}`, head }];
    }),
    { id: "value", head: VALUE_HEAD[item.basis], isNumber: true },
    { id: "source", head: RATING_TEXT.source },
    ...(item.basis === "loading" ? [{ id: "effect", head: "Loading or discount" }] : []),
    { id: "referral", head: "Referral" },
  ];
  const rows = item.cells.map((cell, index): EditTableRow => ({
    id: rowId({ item: item.id, cell: index }),
    cells: [
      { text: cell.label },
      ...item.factors.flatMap(({ kind }, factor): EditTableCell[] => (kind === "range" ? [bandCell(job, item, index, factor, "from"), bandCell(job, item, index, factor, "to")] : [{ text: matchText(cell.when[factor]) }])),
      valueCell(job, item, index),
      sourceCell(cell),
      ...(item.basis === "loading" ? [directionCell(job, item, index)] : []),
      referralCell(item, index, ruleOf),
    ],
  }));
  return (
    <section className="export-card" aria-label={item.label}>
      <div className="export-card__head">
        <h3 className="export-card__title">{item.label}</h3>
        {item.source.section !== "" && <span className="export-card__subtitle">{item.source.section}</span>}
        <button type="button" className="small-button export-card__toggle" onClick={() => job.leaveOut(item.id)}>
          Leave out {item.label}
        </button>
      </div>
      {item.basis === "loading" && <Covers job={job} item={item} />}
      <Faults job={job} items={[item]} />
      <EditTable label={item.label} columns={columns} rows={rows} onRow={(id) => job.showRow(rowFrom(id))} onDraft={(has) => onDraft(item.id, has)} />
    </section>
  );
}

const POLICY_COLUMNS: EditTableColumn[] = [
  { id: "name", head: "Name" },
  { id: "value", head: "Value", isNumber: true },
  { id: "source", head: RATING_TEXT.source },
];

function PolicyTable({ job, items, onDraft }: Omit<TableProps, "ruleOf"> & { items: readonly RatingItem[] }) {
  const rows = items.flatMap((item) => item.cells.map((cell, index): EditTableRow => ({ id: rowId({ item: item.id, cell: index }), cells: [{ text: cell.label }, valueCell(job, item, index), sourceCell(cell)] })));
  return (
    <section className="export-card" aria-label={RATING_TEXT.policy}>
      <h3 className="export-card__title">{RATING_TEXT.policy}</h3>
      <Faults job={job} items={items} />
      <EditTable label={RATING_TEXT.policy} columns={POLICY_COLUMNS} rows={rows} onRow={(id) => job.showRow(rowFrom(id))} onDraft={(has) => onDraft(RATING_TEXT.policy, has)} />
      <div className="rating-switch__buttons">
        {items.filter(({ basis }) => basis !== "tax").map(({ id, label }) => (
          <button key={id} type="button" className="small-button" onClick={() => job.leaveOut(id)}>
            Leave out {label}
          </button>
        ))}
      </div>
    </section>
  );
}

function Absent({ job }: { job: RatingEdits }) {
  const { places, notBuilt, noRow, read } = job.review;
  const left = places.flatMap(({ key, edit }) => (edit.kind === "leave-out" ? [{ key, label: read.items.find(({ id }) => id === edit.item)?.label ?? edit.item }] : []));
  const lines = [...notBuilt, ...noRow];
  if (lines.length === 0) return null;
  return (
    <section className="export-card" aria-label={RATING_TEXT.absent}>
      <h3 className="export-card__title">{RATING_TEXT.absent}</h3>
      <p className="compare__note">{RATING_TEXT.absentNote}</p>
      <ul className="rating-decisions__list">
        {lines.map(({ label, reason }) => {
          const own = left.find((one) => one.label === label);
          return (
            <li key={`${label} ${reason}`}>
              <span>{`${label}: ${reason}`}</span>
              {own !== undefined && (
                <button type="button" className="small-button" onClick={() => job.undo(own.key)}>
                  Put {label} back
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function RatingEditor({ job, onUnsent, ruleOf }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const leaving = useLeave();
  const [drafts, setDrafts] = useState<readonly string[]>([]);
  const onDraft = useCallback((table: string, has: boolean) => setDrafts((old) => (has ? [...old.filter((one) => one !== table), table] : old.filter((one) => one !== table))), []);
  const { review, changes } = job;
  // A table that went, such as one that the person left out, holds no text.
  const shown = review.shown.items.filter(({ id }) => review.spec.items.some((item) => item.id === id));
  const policy = shown.filter(isOfPolicy);
  const open = drafts.filter((table) => table === RATING_TEXT.policy || shown.some(({ id }) => id === table)).length;
  useUnsent(changes + open > 0, onUnsent, changes + open);

  const goTo = (row: RatingRow) => {
    const found = [...(box.current?.querySelectorAll<HTMLElement>("tr[data-row]") ?? [])].find((one) => one.dataset.row === rowId(row));
    const cell = found?.querySelector<HTMLElement>('[data-column="value"]');
    cell?.scrollIntoView?.({ block: "center" });
    cell?.focus();
  };
  return (
    <div ref={box} className="rating-editor">
      <div className="export-card__head">
        <h2 className="export-card__title">{RATING_TEXT.title}</h2>
        {changes > 0 && (
          <>
            <span className="mapping-pill mapping-pill--quiet">{changesText(changes)}</span>
            <button type="button" className="small-button export-card__toggle" onClick={() => leaving.ask(dropQuestion("remove", { ratingEdits: changes }), job.undoAll)}>
              {RATING_TEXT.goBack}
            </button>
          </>
        )}
        <p className="export-card__line">{RATING_TEXT.lead}</p>
      </div>
      <RatingDecisions job={job} goTo={goTo} />
      <RatingPrices examples={review.examples} usesDefaultIpt={review.iptRate === undefined} />
      <RatingSwitches job={job} />
      <p className="compare__note">{EDIT_TABLE_TEXT.hint}</p>
      {shown.filter((item) => !isOfPolicy(item)).map((item) => (
        <ItemTable key={item.id} job={job} item={item} ruleOf={ruleOf} onDraft={onDraft} />
      ))}
      {policy.length > 0 && <PolicyTable job={job} items={policy} onDraft={onDraft} />}
      <Absent job={job} />
      <LeaveBox leaving={leaving} onNoOpener={() => box.current?.querySelector<HTMLElement>('[data-column][tabindex="0"]')?.focus()} />
    </div>
  );
}
