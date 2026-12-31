import { useCallback, useId, useRef, useState } from "react";
import type { RatingEdit } from "../../domain/build/ratings/edits";
import type { Cell, RatingItem } from "../../domain/build/ratings/items";
import { RECORD_TYPE } from "../../domain/build/ratings/quote-types";
import { coversOf } from "../../domain/build/ratings/review";
import { notSentText } from "../../domain/build/ratings/unused-tables";
import type { RatingEdits, RatingRow } from "../../jobs/build/useRatingEdits";
import { dropQuestion, leaveOutQuestion } from "../../jobs/leave";
import { useLeave, type Leaving } from "../../jobs/useLeave";
import { EDIT_TABLE_TEXT, EditTable, type EditTableCell, type EditTableColumn, type EditTableRow } from "../parts/EditTable";
import { LeaveBox } from "../parts/LeaveBox";
import { useUnsent, type ReportUnsent } from "../useUnsent";
import { More } from "./RatingMore";
import { NoRateRows } from "./NoRateRows";
import { BLOCKS, RatingDecisions } from "./RatingDecisions";
import { bandText, changesText, directionText, matchText, pounds, RATING_TEXT, REFER_EACH, sourceText, startText, unitNote, valueHead, valueText, editValue } from "./rating-editor-words";
import { RatingReferrals } from "./RatingReferrals";
import { PriceTable, RatingPrices } from "./RatingPrices";
import { RatingSwitches } from "./RatingSwitches";

// The editor of the rating items (slice 12 Part B Task 20b). A person edits each value in its cell, beside the row of the specification.
// The state is in src/jobs/build/useRatingEdits.ts. The component makes no call and no write.

// The name of the rule that refers a cell. Undefined: no rule does. With no function, the editor says nothing about the rules.
export type RuleOfCell = (cell: { item: RatingItem; label: string; cell: number }) => string | undefined;
type Props = { job: RatingEdits; onUnsent?: ReportUnsent; ruleOf?: RuleOfCell };

const isOfPolicy = ({ basis }: RatingItem) => basis === "minimum" || basis === "fee" || basis === "commission" || basis === "tax";
// An item of an adjustment or a renewal with one value. One with a question has its own table.
const isOther = ({ appliesTo, factors }: RatingItem) => appliesTo !== undefined && factors.length === 0;
const typeText = ({ appliesTo }: RatingItem) => RECORD_TYPE[appliesTo ?? "new-business"];
const rowId = ({ item, cell }: RatingRow) => `${item}/${cell}`;
const rowFrom = (id: string): RatingRow => ({ item: id.slice(0, id.lastIndexOf("/")), cell: Number(id.slice(id.lastIndexOf("/") + 1)) });

// The changes of the job by their place, for one cell.
function changesOf(job: RatingEdits, item: string, index: number) {
  const own = job.review.places.filter(({ edit, row }) => row === index && edit.item === item);
  const result = own.find((one): one is typeof one & { edit: Extract<RatingEdit, { kind: "result" }> } => one.edit.kind === "result");
  const band = (factor: number, end: "from" | "to") => own.find((one): one is typeof one & { edit: Extract<RatingEdit, { kind: "band" }> } => one.edit.kind === "band" && one.edit.factor === factor && one.edit.end === end);
  return { result, band };
}

function valueCell(job: RatingEdits, item: RatingItem, index: number): EditTableCell {
  const cell = item.cells[index];
  const { result } = changesOf(job, item.id, index);
  const was = result?.edit.was;
  const isChanged = was !== undefined && valueText(was) !== valueText(cell);
  return {
    text: valueText(cell),
    note: (isOfPolicy(item) || isOther(item)) && cell.state === "built" ? (cell.discount ? "% off the premium" : unitNote(item.basis)) : undefined,
    isQuiet: cell.state !== "built",
    edit: { label: `${isOfPolicy(item) ? "Value" : valueHead(item)} of ${cell.label}`, start: startText(cell), onCommit: (text) => job.typeResult(item.id, index, text) },
    ...(isChanged ? { change: { was: valueText(was), backLabel: `Go back to ${valueText(was)} for ${cell.label}`, onBack: () => job.undoPart(item.id, index, "value") } } : {}),
  };
}

function directionCell(job: RatingEdits, item: RatingItem, index: number): EditTableCell {
  const cell = item.cells[index];
  if (cell.state !== "built") return { text: "" };
  const { result } = changesOf(job, item.id, index);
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
    ...(isChanged ? { change: { was: directionText(was), backLabel: `Go back to ${directionText(was)} for ${cell.label}`, onBack: () => job.undoPart(item.id, index, "direction") } } : {}),
  };
}

function bandCell(job: RatingEdits, item: RatingItem, index: number, factor: number, end: "from" | "to"): EditTableCell {
  const cell = item.cells[index];
  const { band } = changesOf(job, item.id, index);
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

// True when Assist adds a rule for the cell, or for its cover.
function hasMadeRule({ noPrice, referCells }: RatingEdits["review"], { id, target }: RatingItem, index: number): boolean {
  // A cell can have one view for each part of its answers.
  const own = referCells.filter(({ item, cell }) => item === id && cell === index);
  return (own.length > 0 ? own : noPrice.filter(({ cover }) => target.kind === "cover" && cover === target.cover)).some(({ state }) => state === "refers" || state === "needs-level");
}

// The other tables that still refer each case of a cell that the person cleared.
function stillByText({ referCells }: RatingEdits["review"], { id }: RatingItem, index: number): string | undefined {
  const own = referCells.filter(({ item, cell }) => item === id && cell === index);
  const tables = own.flatMap((view) => (view.state === "without" ? [view.stillBy ?? []] : []));
  return tables.length > 0 && tables.length === own.length && tables.every((labels) => labels.length > 0) ? RATING_TEXT.stillBy([...new Set(tables.flat())]) : undefined;
}

function referralCell(job: RatingEdits, item: RatingItem, index: number, ruleOf: RuleOfCell | undefined): EditTableCell {
  const cell = item.cells[index];
  // A price of the person in place of Refer. Only a rule of the specification can still refer the case.
  const still = job.review.referCells.flatMap((view) => (view.isPriced && view.state === "refers-already" && view.item === item.id && view.cell === index ? [view] : []));
  if (still.length > 0) {
    const names = still.map(({ label, references }) => RATING_TEXT.stillRefers(references, label === cell.label ? "" : `: ${label}`));
    return { text: RATING_TEXT.refers, note: names.join(" ") };
  }
  if (cell.state !== "refer" && !(cell.state === "built" && cell.alsoRefers)) return { text: "" };
  return { text: RATING_TEXT.refers, note: ruleOf === undefined ? undefined : (ruleOf({ item, label: cell.label, cell: index }) ?? (hasMadeRule(job.review, item, index) ? RATING_TEXT.madeRule : (stillByText(job.review, item, index) ?? RATING_TEXT.noRule))) };
}

// The words around the price can change it too, so they stay beside it.
const sourceCell = (cell: Cell, { around }: RatingItem): EditTableCell => ({ text: sourceText(cell.source), note: around === undefined ? undefined : `Around it: ${around.join(" / ")}`, isQuiet: true });

// The rows of each table with a text that the rating did not take.
type Drafts = Readonly<Record<string, readonly string[]>>;
type TableProps = { job: RatingEdits; ruleOf?: RuleOfCell; drafts: Drafts; onDraft: (table: string, rows: readonly string[], refused: readonly string[]) => void; leaving: Leaving };

function Covers({ job, item }: { job: RatingEdits; item: RatingItem }) {
  const { covers } = job.review.spec;
  // A loading of each property cannot change a premium of the policy.
  const isOfProperty = item.factors.some(({ question }) => job.isOfProperty(question));
  const names = covers.filter(({ sumInsured }) => !isOfProperty || (sumInsured !== undefined && job.isOfProperty(sumInsured))).map(({ name }) => name);
  const now = item.covers ?? coversOf(item.theftExposedOnly ? job.settings.theftExposedCovers : job.settings.loadingCovers, covers);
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

// A fixed price that depends on a fact that no question asks. The person chooses the row that the rating uses.
function RowChoice({ job, item }: { job: RatingEdits; item: RatingItem }) {
  const name = useId();
  if (item.choice === undefined) return null;
  const { fact, used } = item.choice;
  const place = job.review.places.find(({ edit }) => edit.kind === "choice" && edit.item === item.id);
  const source = job.review.read.items.find(({ id }) => id === item.id)?.choice?.source;
  const was = place?.edit.kind === "choice" ? (place.edit.was ?? REFER_EACH) : "";
  const options = [...item.cells.map((cell) => ({ to: cell.label as string | null, text: `${cell.label}: ${cell.state === "built" ? pounds(cell.value) : valueText(cell)}` })), { to: null, text: REFER_EACH }];
  return (
    <fieldset className="rating-switch rating-switch--row">
      <legend className="export-card__label">{fact}</legend>
      {options.map(({ to, text }) => (
        <label key={text} className="rating-switch__option">
          <input type="radio" name={name} checked={used === to} onChange={() => job.setChoice(item.id, to)} /> {text}
        </label>
      ))}
      <span className="compare__note">{source === undefined ? RATING_TEXT.noDefault : `${RATING_TEXT.default} “${source}”`}</span>
      {place !== undefined && (
        <>
          <span className="mapping-pill mapping-pill--quiet">{EDIT_TABLE_TEXT.changed}</span>
          <button type="button" className="small-button" onClick={() => job.undo(place.key)}>
            Go back to {was}
          </button>
        </>
      )}
    </fieldset>
  );
}

// The bands of a rate on its own sum. The specification can leave out what the rate of a band is on, and the two answers give two prices.
function BandUse({ job, item }: { job: RatingEdits; item: RatingItem }) {
  const name = useId();
  if (item.bands === undefined) return null;
  const { used } = item.bands;
  const place = job.review.places.find(({ edit }) => edit.kind === "bands" && edit.item === item.id);
  const sumPlace = job.review.places.find(({ edit }) => edit.kind === "sum-of" && edit.item === item.id);
  const options = [["full", RATING_TEXT.onFull], ["slices", RATING_TEXT.onPart]] as const;
  return (
    <fieldset className="rating-switch rating-switch--row">
      <legend className="export-card__label">What the rates of {item.label} are on</legend>
      {options.map(([to, text]) => (
        <label key={to} className="rating-switch__option">
          <input type="radio" name={name} checked={used === to} onChange={() => job.setBands(item.id, to)} /> {text}
        </label>
      ))}
      {place?.edit.kind === "bands" && (
        <>
          <span className="mapping-pill mapping-pill--quiet">{EDIT_TABLE_TEXT.changed}</span>
          <button type="button" className="small-button" onClick={() => job.undo(place.key)}>
            {place.edit.was === null ? `Ask again what the rates of ${item.label} are on` : `Go back to ${place.edit.was === "slices" ? RATING_TEXT.onPart : RATING_TEXT.onFull}`}
          </button>
        </>
      )}
      {sumPlace?.edit.kind === "sum-of" && (
        <>
          <span className="mapping-pill mapping-pill--quiet">{editValue(sumPlace.edit, sumPlace.edit.to)}</span>
          <button type="button" className="small-button" onClick={() => job.undo(sumPlace.key)}>
            Ask again what the limits of {item.label} are for
          </button>
        </>
      )}
    </fieldset>
  );
}

function Faults({ job, items }: { job: RatingEdits; items: readonly RatingItem[] }) {
  const faults = job.review.faults.filter(({ item }) => items.some(({ id }) => id === item));
  return faults.length === 0 ? null : (
    <p className="error" role="alert" {...BLOCKS}>
      {faults.map(({ message }) => job.say(message)).join(" ")}
    </p>
  );
}

// A click that drops a text of the person asks first.
function LeaveOut({ job, item, drafts, leaving }: Pick<TableProps, "job" | "drafts" | "leaving"> & { item: RatingItem }) {
  const has = Object.values(drafts).some((rows) => rows.some((row) => rowFrom(row).item === item.id));
  return (
    <button type="button" className={isOfPolicy(item) || isOther(item) ? "small-button" : "small-button export-card__toggle"} onClick={() => leaving.ask(has ? leaveOutQuestion(item.label) : undefined, () => job.leaveOut(item.id))}>
      Leave out {item.label}
    </button>
  );
}

function ItemTable({ job, item, ruleOf, drafts, onDraft, leaving }: TableProps & { item: RatingItem }) {
  const columns: EditTableColumn[] = [
    { id: "name", head: "Name", isHead: true },
    ...item.factors.flatMap(({ question, kind }, index): EditTableColumn[] => {
      const head = job.textOf(question);
      return kind === "range" ? [{ id: `from-${index}`, head: `${head}, from`, isNumber: true }, { id: `to-${index}`, head: `${head}, to`, isNumber: true }] : [{ id: `factor-${index}`, head }];
    }),
    { id: "value", head: valueHead(item), isNumber: true },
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
      sourceCell(cell, item),
      ...(item.basis === "loading" ? [directionCell(job, item, index)] : []),
      referralCell(job, item, index, ruleOf),
    ],
  }));
  return (
    <section className="export-card" aria-label={item.label}>
      <div className="export-card__head">
        <h3 className="export-card__title">{item.label}</h3>
        {item.appliesTo !== undefined && <span className="mapping-pill mapping-pill--quiet">{typeText(item)}</span>}
        {item.source.section !== "" && <span className="export-card__subtitle">{item.source.section}</span>}
        <LeaveOut job={job} item={item} drafts={drafts} leaving={leaving} />
      </div>
      {item.basis === "loading" && <Covers job={job} item={item} />}
      <RowChoice job={job} item={item} />
      <BandUse job={job} item={item} />
      <NoRateRows job={job} item={item} />
      <Faults job={job} items={[item]} />
      <EditTable label={item.label} columns={columns} rows={rows} onRow={(id) => job.showRow(rowFrom(id))} onDraft={(...rows) => onDraft(item.id, ...rows)} />
    </section>
  );
}

const POLICY_COLUMNS: EditTableColumn[] = [
  { id: "name", head: "Name", isHead: true },
  { id: "value", head: "Value", isNumber: true },
  { id: "source", head: RATING_TEXT.source },
];

function PolicyTable({ job, items, drafts, onDraft, leaving }: Omit<TableProps, "ruleOf"> & { items: readonly RatingItem[] }) {
  const rows = items.flatMap((item) => item.cells.map((cell, index): EditTableRow => ({ id: rowId({ item: item.id, cell: index }), cells: [{ text: cell.label }, valueCell(job, item, index), sourceCell(cell, item)] })));
  return (
    <section className="export-card" aria-label={RATING_TEXT.policy}>
      <h3 className="export-card__title">{RATING_TEXT.policy}</h3>
      <Faults job={job} items={items} />
      <EditTable label={RATING_TEXT.policy} columns={POLICY_COLUMNS} rows={rows} onRow={(id) => job.showRow(rowFrom(id))} onDraft={(...rows) => onDraft(RATING_TEXT.policy, ...rows)} />
      <div className="rating-switch__buttons">
        {items.filter(({ basis }) => basis !== "tax").map((item) => (
          <LeaveOut key={item.id} job={job} item={item} drafts={drafts} leaving={leaving} />
        ))}
      </div>
    </section>
  );
}

// The values that only the other two ratings use, and an example price of each one.
function Others({ job, items, drafts, onDraft, leaving }: Omit<TableProps, "ruleOf"> & { items: readonly RatingItem[] }) {
  const { others } = job.review;
  if (items.length === 0 && others.length === 0) return null;
  const columns: EditTableColumn[] = [{ id: "name", head: "Name", isHead: true }, { id: "type", head: "Used for" }, ...POLICY_COLUMNS.slice(1)];
  const rows = items.flatMap((item) => item.cells.map((cell, index): EditTableRow => ({ id: rowId({ item: item.id, cell: index }), cells: [{ text: cell.label }, { text: typeText(item) }, valueCell(job, item, index), sourceCell(cell, item)] })));
  return (
    <section className="export-card" aria-label={RATING_TEXT.others}>
      <h3 className="export-card__title">{RATING_TEXT.others}</h3>
      <p className="compare__note">{RATING_TEXT.othersNote}</p>
      <More label={RATING_TEXT.aboutOthers}>{RATING_TEXT.othersMore}</More>
      <Faults job={job} items={items} />
      {rows.length > 0 && <EditTable label={RATING_TEXT.others} columns={columns} rows={rows} onRow={(id) => job.showRow(rowFrom(id))} onDraft={(...rows) => onDraft(RATING_TEXT.others, ...rows)} />}
      <div className="rating-switch__buttons">
        {items.map((item) => (
          <LeaveOut key={item.id} job={job} item={item} drafts={drafts} leaving={leaving} />
        ))}
      </div>
      <h4 className="export-card__label">{RATING_TEXT.othersPrices}</h4>
      <PriceTable rows={others.map((one) => ({ ...one, id: one.type, name: one.label }))} say={job.say} />
      <p className="compare__note">{RATING_TEXT.proRata}</p>
    </section>
  );
}

export function Absent({ job }: { job: RatingEdits }) {
  const { places, notBuilt, noRow } = job.review;
  // Two items can have one label, so the id gives the change to undo.
  const lines = [
    ...notBuilt.map((one) => ({ ...one, undo: places.find(({ edit }) => (edit.kind === "leave-out" || (edit.kind === "sum-of" && edit.to === "total")) && edit.item === one.item)?.key })),
    ...noRow.map(({ label, reason }) => ({ label, reason, source: undefined, undo: undefined })),
  ];
  const { notSent = [] } = job.review.spec;
  if (lines.length + notSent.length === 0) return null;
  return (
    <section className="export-card rating-absent" aria-label={RATING_TEXT.absent}>
      <h3 className="export-card__title">{RATING_TEXT.absent}</h3>
      <p className="compare__note">{RATING_TEXT.absentNote}</p>
      <ul className="rating-decisions__list">
        {lines.map(({ label, reason, source, undo }, index) => (
          <li key={undo ?? `${index} ${label}`}>
            <span>{`${label}: ${job.say(reason)}`}</span>
            {undo !== undefined && (
              <button type="button" className="small-button" onClick={() => job.undo(undo)}>
                Put {label} back
              </button>
            )}
            {source !== undefined && source !== "" && (
              <span className="rating-decisions__source">
                {RATING_TEXT.source}: {source.split("\n").map(sourceText).join("; ")}
              </span>
            )}
          </li>
        ))}
      </ul>
      {notSent.length > 0 && <p className="compare__note">{notSentText(notSent)}</p>}
    </section>
  );
}

export function RatingEditor({ job, onUnsent, ruleOf }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const leaving = useLeave();
  const [drafts, setDrafts] = useState<Drafts>({});
  const { review, changes, setRefused } = job;
  const onDraft = useCallback(
    (table: string, rows: readonly string[], refused: readonly string[]) => {
      setDrafts((old) => ({ ...old, [table]: rows }));
      setRefused(table, refused.map(rowFrom));
    },
    [setRefused],
  );
  const shown = review.shown.items.filter(({ id }) => review.spec.items.some((item) => item.id === id));
  const policy = shown.filter((item) => isOfPolicy(item) && !isOther(item));
  const open = Object.values(drafts).flat().length;
  useUnsent(changes + open > 0, onUnsent, changes + open);

  const goTo = (row: RatingRow) => {
    const found = [...(box.current?.querySelectorAll<HTMLElement>("tr[data-row]") ?? [])].find((one) => one.dataset.row === rowId(row));
    // A text that the rating did not take stays open in its box.
    const cell = found?.querySelector<HTMLElement>("[aria-invalid]") ?? found?.querySelector<HTMLElement>('[data-column="value"]');
    cell?.scrollIntoView?.({ block: "center" });
    cell?.focus();
  };
  return (
    <div ref={box} className="rating-editor">
      <div className="export-card__head">
        <p className="export-card__line">{RATING_TEXT.lead}</p>
        {changes > 0 && (
          <>
            <span className="mapping-pill mapping-pill--quiet">{changesText(changes)}</span>
            <button type="button" className="small-button export-card__toggle" onClick={() => leaving.ask(dropQuestion("remove", { ratingEdits: changes }), job.undoAll)}>
              {RATING_TEXT.goBack}
            </button>
          </>
        )}
      </div>
      <RatingDecisions job={job} goTo={goTo} />
      <RatingReferrals job={job} />
      <RatingPrices examples={review.examples} usesDefaultIpt={review.iptRate === undefined} hasChanges={changes > 0} absent={review.notBuilt.filter(({ isOtherType }) => !isOtherType).length + review.noRow.length} say={job.say} />
      <RatingSwitches job={job} />
      <p className="compare__note">{EDIT_TABLE_TEXT.hint}</p>
      {shown.filter((item) => !isOfPolicy(item) && !isOther(item)).map((item) => (
        <ItemTable key={item.id} job={job} item={item} ruleOf={ruleOf} drafts={drafts} onDraft={onDraft} leaving={leaving} />
      ))}
      {policy.length > 0 && <PolicyTable job={job} items={policy} drafts={drafts} onDraft={onDraft} leaving={leaving} />}
      <Others job={job} items={shown.filter(isOther)} drafts={drafts} onDraft={onDraft} leaving={leaving} />
      <Absent job={job} />
      <LeaveBox leaving={leaving} onNoOpener={() => box.current?.querySelector<HTMLElement>('[data-column][tabindex="0"]')?.focus()} />
    </div>
  );
}
