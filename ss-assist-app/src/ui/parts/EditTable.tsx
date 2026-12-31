import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

// A table that a person edits in place (slice 12 Part B Task 20b). It knows no rating, so another view can use it, such as the CSV viewer
// of slice 19 Task 26. The caller holds the values. A cell gives a typed text to onCommit, and a message keeps it open.
//
// Keys: the arrow keys, Home, and End move to each cell. Tab moves to the next cell that the person can edit, and out of the table after
// the last one. Enter, F2, a double click, or a typed character opens a cell. Enter keeps the text and goes down. Escape drops it.
//
// Two points for the CSV viewer of slice 19 Task 26, which can have 5,000 rows:
// - A paste into a closed cell does nothing. Only a character of the keyboard, or an open cell, takes a text.
// - Each move of the focus renders each row again, because the stop of the Tab key is in the state of the table, and onRow can change the
//   state of the caller. A large table needs rows that do not render again, or only the rows that are in view.

export const EDIT_TABLE_TEXT = {
  count: "Row",
  changed: "Changed",
  was: (value: string) => `was ${value}`,
  back: "Go back",
  hint: "Double-click a cell, or press Enter, to change it. Enter keeps the value, and Escape drops it.",
} as const;

export type EditTableColumn = { id: string; head: string; isNumber?: boolean; isHead?: boolean };
// isHead: the column that names the row.
// start is the text of the box when the cell opens. choices give a list in place of a box. onCommit gives the message of a wrong text.
type CellEdit = { label: string; start: string; choices?: readonly { value: string; label: string }[]; onCommit: (text: string) => string | undefined };
export type EditTableCell = { text: string; note?: string; isQuiet?: boolean; edit?: CellEdit; change?: { was: string; backLabel: string; onBack: () => void } };
export type EditTableRow = { id: string; cells: readonly EditTableCell[] };

type Props = {
  label: string;
  columns: readonly EditTableColumn[];
  rows: readonly EditTableRow[];
  // The row that the person is in.
  onRow?: (id: string) => void;
  // The rows with a text that the table did not keep. It is empty again when the person corrects the text, or when the row goes.
  // refused: the rows with a text that onCommit did not take.
  onDraft?: (rows: readonly string[], refused: readonly string[]) => void;
};

type Step = "stay" | "down" | "next" | "back";
type Move = { cell: string; step: Step };

const STOPS = "[data-edit]:not([data-open]), button, input, select";
const keyOf = (row: string, column: string) => JSON.stringify([row, column]);
const cellsOf = (row: Element | null | undefined) => [...(row?.querySelectorAll<HTMLElement>("[data-column]") ?? [])];

// The next stop of the Tab key. A stop is a cell that the person can edit, or a control in a cell.
function stopAfter(table: HTMLElement, from: Element, step: 1 | -1): HTMLElement | undefined {
  const stops = [...table.querySelectorAll<HTMLElement>(STOPS)];
  const at = stops.indexOf(from as HTMLElement);
  if (at !== -1) return stops[at + step];
  const before = stops.filter((stop) => stop.compareDocumentPosition(from) & Node.DOCUMENT_POSITION_FOLLOWING);
  return step === 1 ? stops[before.length] : before.at(-1);
}

export function EditTable({ label, columns, rows, onRow, onDraft }: Props) {
  const table = useRef<HTMLTableElement>(null);
  const [stop, setStop] = useState<string>();
  // The open cells, with the text that each one starts with. A wrong text stays open, so there can be more than one.
  const [open, setOpen] = useState<ReadonlyMap<string, string>>(new Map());
  // The key of each cell with such a text, and its row.
  const drafts = useRef(new Map<string, { row: string; isRefused: boolean }>());
  const move = useRef<Move>();

  const firstEdit = rows.flatMap((row) => columns.flatMap(({ id }, index) => (row.cells[index]?.edit ? [keyOf(row.id, id)] : [])))[0];
  const has = (key: string | undefined) => key !== undefined && rows.some((row) => columns.some(({ id }) => keyOf(row.id, id) === key));
  const tabStop = has(stop) ? stop : (firstEdit ?? (rows[0] && columns[0] ? keyOf(rows[0].id, columns[0].id) : undefined));

  const tell = useRef(onDraft);
  tell.current = onDraft;
  const report = () => {
    const all = [...drafts.current.values()];
    const rowsOf = (list: typeof all) => [...new Set(list.map(({ row }) => row))];
    tell.current?.(rowsOf(all), rowsOf(all.filter(({ isRefused }) => isRefused)));
  };
  const setDraft = (key: string, row: string, isDraft: boolean, isRefused = false) => {
    const now = drafts.current.get(key);
    if (isDraft ? now?.isRefused === isRefused : now === undefined) return;
    if (isDraft) drafts.current.set(key, { row, isRefused });
    else drafts.current.delete(key);
    report();
  };

  // A row can go while one of its cells is open. Its text goes too, so it no longer counts, and the row does not come back open.
  useLayoutEffect(() => {
    const ids = new Set(rows.map(({ id }) => id));
    const isGone = (key: string) => !ids.has((JSON.parse(key) as [string, string])[0]);
    setOpen((old) => ([...old.keys()].some(isGone) ? new Map([...old].filter(([key]) => !isGone(key))) : old));
    const gone = [...drafts.current.keys()].filter(isGone);
    if (gone.length === 0) return;
    for (const key of gone) drafts.current.delete(key);
    report();
  }, [rows]);
  useLayoutEffect(
    () => () => {
      if (drafts.current.size > 0) tell.current?.([], []);
    },
    [],
  );

  // The cell closes in this render, so the focus can go to its next place now.
  useLayoutEffect(() => {
    const asked = move.current;
    if (asked === undefined || table.current === null) return;
    move.current = undefined;
    const cell = [...table.current.querySelectorAll<HTMLElement>("[data-column]")].find((one) => one.dataset.key === asked.cell);
    if (cell === undefined) return;
    const below = asked.step === "down" ? cellsOf(cell.closest("tr")?.nextElementSibling)[cellsOf(cell.closest("tr")).indexOf(cell)] : undefined;
    const next = asked.step === "next" || asked.step === "back" ? stopAfter(table.current, cell, asked.step === "next" ? 1 : -1) : below;
    (next ?? cell).focus();
  });

  const openCell = (key: string, start: string) => setOpen((old) => new Map(old).set(key, start));
  const closeCell = (key: string, row: string, step?: Step) => {
    if (step !== undefined) move.current = { cell: key, step };
    setDraft(key, row, false);
    setOpen((old) => new Map([...old].filter(([one]) => one !== key)));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    const target = event.target as HTMLElement;
    if (event.key === "Tab" && !event.defaultPrevented) {
      const next = stopAfter(event.currentTarget, target, event.shiftKey ? -1 : 1);
      if (next === undefined) return;
      event.preventDefault();
      next.focus();
      return;
    }
    if (target.dataset.column === undefined) return;
    const row = cellsOf(target.closest("tr"));
    const at = row.indexOf(target);
    const to = {
      ArrowLeft: () => row[at - 1],
      ArrowRight: () => row[at + 1],
      ArrowUp: () => cellsOf(target.closest("tr")?.previousElementSibling)[at],
      ArrowDown: () => cellsOf(target.closest("tr")?.nextElementSibling)[at],
      Home: () => row[0],
      End: () => row.at(-1),
    }[event.key];
    if (to === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    to()?.focus();
  };

  return (
    <div className="export-table edit-table">
      <table ref={table} role="grid" aria-label={label} onKeyDown={onKeyDown}>
        <thead>
          <tr>
            <th scope="col" className="edit-table__count">
              {EDIT_TABLE_TEXT.count}
            </th>
            {columns.map(({ id, head, isNumber }) => (
              <th key={id} scope="col" className={isNumber ? "export-table__number" : undefined}>
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.id} data-row={row.id}>
              <td className="edit-table__count">{index + 1}</td>
              {columns.map((column, at) => {
                const key = keyOf(row.id, column.id);
                return (
                  <Cell
                    key={column.id}
                    id={key}
                    column={column}
                    cell={row.cells[at] ?? { text: "" }}
                    openWith={open.get(key)}
                    isStop={key === tabStop}
                    onFocus={() => {
                      setStop(key);
                      onRow?.(row.id);
                    }}
                    onOpen={(start) => openCell(key, start)}
                    onClose={(step) => closeCell(key, row.id, step)}
                    onDraft={(isDraft, isRefused) => setDraft(key, row.id, isDraft, isRefused)}
                  />
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type CellProps = {
  id: string;
  column: EditTableColumn;
  cell: EditTableCell;
  // The text of the box when the cell opens. Undefined: the cell is not open.
  openWith: string | undefined;
  isStop: boolean;
  onFocus: () => void;
  onOpen: (start: string) => void;
  // step: where the focus goes. Undefined: the person clicked away, so the focus stays there.
  onClose: (step?: Step) => void;
  onDraft: (isDraft: boolean, isRefused?: boolean) => void;
};

function Cell({ id, column, cell, openWith, isStop, onFocus, onOpen, onClose, onDraft }: CellProps) {
  const { edit, change } = cell;
  const isOpen = edit !== undefined && openWith !== undefined;
  const Tag = column.isHead ? "th" : "td";
  const classes = [column.isNumber ? "export-table__number" : "", cell.isQuiet ? "edit-table__quiet" : ""].filter(Boolean).join(" ");
  const onKeyDown = (event: KeyboardEvent<HTMLTableCellElement>) => {
    if (edit === undefined || isOpen || event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return;
    const isText = event.key.length === 1 && event.key !== " ";
    if (!isText && !["Enter", "F2", " "].includes(event.key)) return;
    event.preventDefault();
    onOpen(isText && edit.choices === undefined ? event.key : edit.start);
  };
  return (
    <Tag
      scope={column.isHead ? "row" : undefined}
      data-column={column.id}
      data-key={id}
      data-edit={edit === undefined ? undefined : "true"}
      data-open={isOpen ? "true" : undefined}
      data-changed={change === undefined ? undefined : "true"}
      aria-readonly={edit === undefined ? true : undefined}
      tabIndex={isStop && !isOpen ? 0 : -1}
      className={classes === "" ? undefined : classes}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
      onDoubleClick={edit === undefined || isOpen ? undefined : () => onOpen(edit.start)}
    >
      {isOpen ? <CellBox edit={edit} openWith={openWith} onClose={onClose} onDraft={onDraft} /> : <span>{cell.text}</span>}
      {!isOpen && cell.note !== undefined && <span className="edit-table__note">{cell.note}</span>}
      {!isOpen && change !== undefined && (
        <span className="edit-table__change">
          <span className="mapping-pill mapping-pill--quiet">{EDIT_TABLE_TEXT.changed}</span> <span>{EDIT_TABLE_TEXT.was(change.was)}</span>{" "}
          <button
            type="button"
            className="small-button"
            tabIndex={-1}
            aria-label={change.backLabel}
            onClick={(event) => {
              // The button goes with the change, so the cell takes the focus first.
              event.currentTarget.closest<HTMLElement>("[data-column]")?.focus();
              change.onBack();
            }}
          >
            {EDIT_TABLE_TEXT.back}
          </button>
        </span>
      )}
    </Tag>
  );
}

function CellBox({ edit, openWith, onClose, onDraft }: { edit: CellEdit; openWith: string } & Pick<CellProps, "onClose" | "onDraft">) {
  const box = useRef<HTMLInputElement & HTMLSelectElement>(null);
  const [text, setText] = useState(openWith);
  const [message, setMessage] = useState<string>();
  const errorId = useId();
  // The browser can send a blur when the box goes. It must not keep a text that Escape dropped.
  const isDone = useRef(false);

  useLayoutEffect(() => {
    box.current?.focus();
    // A typed character starts a new text. A cell that opens with its value selects it.
    if (edit.choices === undefined && openWith === edit.start) box.current?.select();
    if (openWith !== edit.start) onDraft(true);
    // It runs one time, when the box opens.
  }, []);

  const close = (step?: Step) => {
    isDone.current = true;
    onClose(step);
  };
  const keep = (value: string, step?: Step) => {
    if (isDone.current) return;
    const wrong = value === edit.start ? undefined : edit.onCommit(value);
    if (wrong === undefined) close(step);
    else {
      setMessage(wrong);
      onDraft(true, true);
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "Enter" ? "down" : event.key === "Tab" ? (event.shiftKey ? "back" : "next") : undefined;
    if (event.key !== "Escape" && step === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    if (step === undefined) close("stay");
    else keep(text, step);
  };

  if (edit.choices !== undefined) {
    return (
      <select ref={box} aria-label={edit.label} className="edit-table__box" value={text} onChange={(event) => keep(event.target.value, "stay")} onKeyDown={onKeyDown} onBlur={() => keep(text)}>
        {edit.choices.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    );
  }
  return (
    <>
      <input
        ref={box}
        type="text"
        autoComplete="off"
        aria-label={edit.label}
        aria-invalid={message === undefined ? undefined : true}
        aria-describedby={message === undefined ? undefined : errorId}
        className="edit-table__box"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setMessage(undefined);
          onDraft(event.target.value !== edit.start);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => keep(text)}
      />
      {message !== undefined && (
        <span id={errorId} role="alert" className="error edit-table__error">
          {message}
        </span>
      )}
    </>
  );
}
