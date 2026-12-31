import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { CSV_COLUMN_CAP, gridAddColumn, gridAddRow, gridRemoveColumn, gridRemoveRow, gridRenameHeader, gridSetCell, gridUneven, gridWidth, type Grid } from "../../domain/office/csv-grid";
import { bytesOf, firstPart, isLoaded, type FileDocument } from "../../domain/office/file-document";
import { isPdf, JSON_ENTRY_CAP, jsonText, jsonView, withGrid, withText, type JsonEntry, type ViewState } from "../../domain/office/file-view";
import { sizeText } from "../../jobs/export/words";
import { openPdfPages, type PdfPages } from "../../jobs/pdf-pages";
import { MarkdownFile } from "../chat/Markdown";
import { leavesCellsOut, MAX_COLUMNS, readBlocks } from "../chat/markdown-blocks";
import { pageFrame, pageView } from "./template-page";

// The body of the file viewer, one for each kind (slice 19 Tasks 25 and 26). The CSV grid and the JSON parts are a port of
// CsvBody and JsonBody of ss-intent-assistant. The content of a file is not trusted. Each body shows it as text, as a value of
// a text box, as a drawing, or in a closed frame (template-page.ts).

export const FILE_BODY_TEXT = {
  tabs: "How to show the file",
  formatted: "Formatted",
  asPage: "Page",
  pageOf: (name: string) => `Page of ${name}`,
  leavesOut: "This page shows no image and no style, because the file can hold a link to another site. SchemeServe can show it differently.",
  keepsEdit: "An edit stays in this viewer. Download the file to keep it. Assist does not write it to SchemeServe.",
  source: "Source",
  editSource: "Source text",
  name: "Name",
  size: "Size",
  type: "Type",
  noType: "Not known",
  cells: `The viewer leaves out some cells of a table. It shows no cell after the last column of the head, and at most ${MAX_COLUMNS} columns. Source has all of the cells.`,
  first: (shown: number, all: number, loaded: boolean) =>
    `This text is long. The viewer shows the first ${shown.toLocaleString("en-GB")} of ${all.toLocaleString("en-GB")} characters. ${loaded ? "Your file" : "The download"} has all of it.`,
  uneven: (rows: readonly number[]) =>
    `${rows.length === 1 ? "1 row has" : `${rows.length.toLocaleString("en-GB")} rows have`} more or fewer cells than the header: ${rows.slice(0, 10).map((row) => row + 1).join(", ")}${rows.length > 10 ? ", and more" : ""}. The viewer keeps each row as it is.`,
  table: "Rows of the file",
  header: (col: number) => `Header ${col + 1}`,
  cell: (row: number, col: number) => `Row ${row + 1}, column ${col + 1}`,
  removeRow: (row: number) => `Remove row ${row + 1}`,
  removeColumn: (col: number) => `Remove column ${col + 1}`,
  addRow: "Add row",
  addColumn: "Add column",
  newColumn: (col: number) => `Column ${col + 1}`,
  rows: (from: number, to: number, all: number) => (all === 0 ? "No rows" : `Rows ${from.toLocaleString("en-GB")} to ${to.toLocaleString("en-GB")} of ${all.toLocaleString("en-GB")}`),
  page: (page: number, all: number) => `Page ${page} of ${all}`,
  previous: "Previous",
  next: "Next",
  notJson: "This file is not correct JSON, so it shows as text.",
  entries: (shape: "array" | "object", count: number) => `${shape === "array" ? "A list" : "An object"} with ${count.toLocaleString("en-GB")} ${count === 1 ? "part" : "parts"}.`,
  firstEntries: `The viewer shows the first ${JSON_ENTRY_CAP.toLocaleString("en-GB")} parts. The file has all of them.`,
  reading: "Assist opens the file.",
  notPdf: "This file does not start as a PDF does, so the viewer does not show it.",
  noPages: "The viewer cannot open this PDF. It can have a password, or a fault.",
  noPage: "The viewer cannot show this page.",
} as const;

export type BodyProps = { state: ViewState; change: (next: (state: ViewState) => ViewState) => void };

const Note = ({ children }: { children: string }) => <p className="file-viewer__note">{children}</p>;

const TABS = ["view", "source"] as const;
type Tab = (typeof TABS)[number];

// The tab that a key goes to.
function nextTab(key: string, tab: Tab): Tab | undefined {
  const at = TABS.indexOf(tab);
  if (key === "ArrowRight") return TABS[(at + 1) % TABS.length];
  if (key === "ArrowLeft") return TABS[(at + TABS.length - 1) % TABS.length];
  if (key === "Home") return TABS[0];
  if (key === "End") return TABS[TABS.length - 1];
  return undefined;
}

type SourceTabsProps = BodyProps & {
  tab: Tab;
  onTab: (tab: Tab) => void;
  // The name of the first tab, and its content.
  label: string;
  children: ReactNode;
  notes: readonly (string | false)[];
  // True when the first tab fills the viewer and has its own scroll.
  isFrame?: boolean;
};

// The two tabs of a text: how it looks, and its source.
function SourceTabs({ state, change, tab, onTab: setTab, label, children, notes, isFrame = false }: SourceTabsProps) {
  const { shown } = state;
  const id = useId();
  const tabs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const isView = tab === "view";
  const onKeyDown = (event: KeyboardEvent) => {
    const next = nextTab(event.key, tab);
    if (next === undefined) return;
    event.preventDefault();
    setTab(next);
    tabs.current[next]?.focus();
  };
  return (
    <>
      <div role="tablist" aria-label={FILE_BODY_TEXT.tabs} className="rules-tabs file-viewer__tabs" onKeyDown={onKeyDown}>
        {TABS.map((one) => (
          <button
            key={one}
            ref={(element) => {
              tabs.current[one] = element;
            }}
            type="button"
            role="tab"
            id={`${id}-${one}`}
            className="rules-tabs__tab"
            aria-selected={tab === one}
            aria-controls={tab === one ? `${id}-panel` : undefined}
            tabIndex={tab === one ? 0 : -1}
            data-first={one === TABS[0] || undefined}
            onClick={() => setTab(one)}
          >
            {one === "view" ? label : FILE_BODY_TEXT.source}
          </button>
        ))}
      </div>
      {notes.map((note) => note !== false && <Note key={note}>{note}</Note>)}
      {/* The key gives each tab its own scroll position at the top. */}
      <div key={tab} role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`} tabIndex={0} className={isView && isFrame ? "file-viewer__body file-viewer__body--frame" : "file-viewer__body"}>
        {isView ? (
          children
        ) : state.canEdit ? (
          <textarea
            className="file-viewer__source file-viewer__edit"
            aria-label={FILE_BODY_TEXT.editSource}
            value={shown}
            spellCheck={false}
            autoComplete="off"
            onChange={({ target }) => {
              const typed = target.value;
              change((now) => withText(now, typed));
            }}
          />
        ) : (
          <pre className="file-viewer__source">{shown}</pre>
        )}
      </div>
    </>
  );
}

const firstNote = ({ shown, text, file }: ViewState): string | false => shown.length < text.length && FILE_BODY_TEXT.first(shown.length, text.length, isLoaded(file.place));

export function MarkdownBody({ state, change }: BodyProps) {
  const { shown } = state;
  const [tab, setTab] = useState<Tab>("view");
  const isView = tab === "view";
  // Each key in Source changes the text, so the blocks wait for the tab that shows them.
  const blocks = useMemo(() => (isView ? readBlocks(shown, false, true) : []), [shown, isView]);
  const isCut = useMemo(() => leavesCellsOut(blocks), [blocks]);
  return (
    <SourceTabs state={state} change={change} tab={tab} onTab={setTab} label={FILE_BODY_TEXT.formatted} notes={[firstNote(state), isView && isCut && FILE_BODY_TEXT.cells]}>
      <MarkdownFile blocks={blocks} />
    </SourceTabs>
  );
}

function PageFrame({ html, title }: { html: string; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const frame = pageFrame(html, title);
    box.current?.append(frame);
    return () => frame.remove();
  }, [html, title]);
  return <div ref={box} className="file-viewer__sheet" />;
}

// A document template of SchemeServe, or an HTML file. The page is of the whole text, also when Source shows the first part.
export function PageBody({ state, change }: BodyProps) {
  const { text, file, canEdit } = state;
  const [tab, setTab] = useState<Tab>("view");
  const isView = tab === "view";
  const page = useMemo(() => (isView ? pageView(text) : undefined), [text, isView]);
  const notes = page ? [page.leavesOut && FILE_BODY_TEXT.leavesOut] : [firstNote(state), canEdit && file.place === "document-template" && FILE_BODY_TEXT.keepsEdit];
  return (
    <SourceTabs state={state} change={change} tab={tab} onTab={setTab} label={FILE_BODY_TEXT.asPage} notes={notes} isFrame>
      {page && <PageFrame html={page.html} title={FILE_BODY_TEXT.pageOf(file.name)} />}
    </SourceTabs>
  );
}

function Pager({ text, hasPrevious, hasNext, onMove }: { text: string; hasPrevious: boolean; hasNext: boolean; onMove: (by: 1 | -1) => void }) {
  return (
    <div className="file-viewer__pager">
      <button type="button" className="small-button" disabled={!hasPrevious} onClick={() => onMove(-1)}>
        {FILE_BODY_TEXT.previous}
      </button>
      <span role="status">{text}</span>
      <button type="button" className="small-button" disabled={!hasNext} onClick={() => onMove(1)}>
        {FILE_BODY_TEXT.next}
      </button>
    </div>
  );
}

// The rows on one page. A text box for each cell of 5,000 rows makes the browser very slow.
export const GRID_PAGE_ROWS = 200;

type Edit = (next: (grid: Grid) => Grid) => void;

type CellProps = { value: string; label: string; canEdit: boolean; onChange: (value: string) => void };
function Cell({ value, label, canEdit, onChange }: CellProps) {
  if (!canEdit) return <>{value}</>;
  // A text box of one line drops the line ends of its value.
  if (/[\r\n]/.test(value)) return <textarea aria-label={label} value={value} rows={2} spellCheck={false} autoComplete="off" onChange={({ target }) => onChange(target.value)} />;
  return <input type="text" aria-label={label} value={value} spellCheck={false} autoComplete="off" onChange={({ target }) => onChange(target.value)} />;
}

// An edit renders only the rows that it changed, because the other rows keep their array.
const GridRow = memo(function GridRow({ row, at, width, heads, canEdit, edit }: { row: readonly string[]; at: number; width: number; heads: number; canEdit: boolean; edit: Edit }) {
  return (
    <tr data-uneven={row.length !== heads || undefined}>
      <th scope="row">
        {at + 1}
        {canEdit && (
          <button type="button" className="file-grid__remove" aria-label={FILE_BODY_TEXT.removeRow(at)} title={FILE_BODY_TEXT.removeRow(at)} onClick={() => edit((grid) => gridRemoveRow(grid, at))}>
            ×
          </button>
        )}
      </th>
      {Array.from({ length: width }, (_, col) => (
        <td key={col}>{(col < row.length || col < heads) && <Cell value={row[col] ?? ""} label={FILE_BODY_TEXT.cell(at, col)} canEdit={canEdit} onChange={(value) => edit((grid) => gridSetCell(grid, at, col, value))} />}</td>
      ))}
    </tr>
  );
});

export function CsvBody({ state, change }: BodyProps) {
  const { grid, canEdit } = state;
  const [from, setFrom] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const edit = useCallback<Edit>((next) => change((now) => withGrid(now, next)), [change]);
  const uneven = useMemo(() => (grid ? gridUneven(grid) : []), [grid]);
  const width = useMemo(() => (grid ? Math.min(gridWidth(grid), CSV_COLUMN_CAP) : 0), [grid]);
  if (!grid) {
    return (
      <div className="file-viewer__body" tabIndex={0}>
        <pre className="file-viewer__source">{state.shown}</pre>
      </div>
    );
  }
  const { header, rows } = grid;
  // The last page can go with its last row.
  const start = Math.min(from, Math.max(0, Math.ceil(rows.length / GRID_PAGE_ROWS) - 1) * GRID_PAGE_ROWS);
  const end = Math.min(start + GRID_PAGE_ROWS, rows.length);
  const goTo = (row: number) => {
    setFrom(row);
    if (box.current) box.current.scrollTop = 0;
  };
  return (
    <>
      {uneven.length > 0 && <Note>{FILE_BODY_TEXT.uneven(uneven)}</Note>}
      <div ref={box} className="file-viewer__body file-viewer__body--grid" role="region" aria-label={FILE_BODY_TEXT.table} tabIndex={0}>
        <table className="file-grid">
          <thead>
            <tr>
              <th scope="col">#</th>
              {Array.from({ length: width }, (_, col) => (
                <th key={col} scope="col">
                  {col < header.length && (
                    <span className="file-grid__head">
                      <Cell value={header[col]!} label={FILE_BODY_TEXT.header(col)} canEdit={canEdit} onChange={(value) => edit((now) => gridRenameHeader(now, col, value))} />
                      {canEdit && (
                        <button type="button" className="file-grid__remove" aria-label={FILE_BODY_TEXT.removeColumn(col)} title={FILE_BODY_TEXT.removeColumn(col)} onClick={() => edit((now) => gridRemoveColumn(now, col))}>
                          ×
                        </button>
                      )}
                    </span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(start, end).map((row, index) => (
              <GridRow key={start + index} row={row} at={start + index} width={width} heads={header.length} canEdit={canEdit} edit={edit} />
            ))}
          </tbody>
        </table>
      </div>
      <div className="file-viewer__foot">
        <Pager text={FILE_BODY_TEXT.rows(start + 1, end, rows.length)} hasPrevious={start > 0} hasNext={end < rows.length} onMove={(by) => goTo(start + by * GRID_PAGE_ROWS)} />
        {canEdit && (
          <>
            <button
              type="button"
              className="small-button"
              onClick={() => {
                edit(gridAddRow);
                // The page of the new row.
                setFrom(Math.floor(rows.length / GRID_PAGE_ROWS) * GRID_PAGE_ROWS);
              }}
            >
              {FILE_BODY_TEXT.addRow}
            </button>
            <button type="button" className="small-button" disabled={width >= CSV_COLUMN_CAP} onClick={() => edit((now) => gridAddColumn(now, FILE_BODY_TEXT.newColumn(now.header.length)))}>
              {FILE_BODY_TEXT.addColumn}
            </button>
          </>
        )}
      </div>
    </>
  );
}

// At most this many parts are open at the start.
const OPEN_PARTS = 20;

function JsonText({ text, loaded }: { text: string; loaded: boolean }) {
  const shown = firstPart(text);
  return (
    <>
      {shown.length < text.length && <Note>{FILE_BODY_TEXT.first(shown.length, text.length, loaded)}</Note>}
      <pre className="file-viewer__source">{shown}</pre>
    </>
  );
}

function JsonPart({ entry: { key, value }, isList, startsOpen, loaded }: { entry: JsonEntry; isList: boolean; startsOpen: boolean; loaded: boolean }) {
  const [isOpen, setIsOpen] = useState(startsOpen);
  return (
    <details open={isOpen} className="file-json__part" onToggle={({ currentTarget }) => setIsOpen(currentTarget.open)}>
      <summary>{isList ? `[${key}]` : key}</summary>
      {isOpen && <JsonText text={jsonText(value)} loaded={loaded} />}
    </details>
  );
}

export function JsonBody({ state: { text, file } }: Pick<BodyProps, "state">) {
  const view = useMemo(() => jsonView(text), [text]);
  const loaded = isLoaded(file.place);
  const isWhole = !view.ok || view.shape === "value";
  return (
    <div className="file-viewer__body" tabIndex={0}>
      {!view.ok && !view.isLarge && <Note>{FILE_BODY_TEXT.notJson}</Note>}
      {isWhole ? (
        <JsonText text={view.ok ? jsonText(view.value) : text} loaded={loaded} />
      ) : (
        <>
          <p className="file-json__count">{FILE_BODY_TEXT.entries(view.shape as "array" | "object", view.entries.length)}</p>
          {view.entries.length > JSON_ENTRY_CAP && <Note>{FILE_BODY_TEXT.firstEntries}</Note>}
          {view.entries.slice(0, JSON_ENTRY_CAP).map((entry) => (
            <JsonPart key={entry.key} entry={entry} isList={view.shape === "array"} startsOpen={view.entries.length <= OPEN_PARTS} loaded={loaded} />
          ))}
        </>
      )}
    </div>
  );
}

function PdfPage({ pages, page }: { pages: PdfPages; page: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [isDrawn, setIsDrawn] = useState<boolean>();
  useEffect(() => {
    let isLive = true;
    // A canvas of its own for each draw. pdf.js refuses two draws on one canvas, and StrictMode runs an effect twice.
    const own = document.createElement("canvas");
    void pages.draw(page, own).then((ok) => {
      if (!isLive) return;
      const shown = canvas.current;
      if (ok && shown) {
        shown.width = own.width;
        shown.height = own.height;
        if (own.width > 0 && own.height > 0) shown.getContext("2d")?.drawImage(own, 0, 0);
      }
      own.width = 0;
      own.height = 0;
      setIsDrawn(ok);
    });
    return () => {
      isLive = false;
    };
  }, [pages, page]);
  return (
    <>
      {isDrawn === false && <Note>{FILE_BODY_TEXT.noPage}</Note>}
      <canvas ref={canvas} role="img" aria-label={FILE_BODY_TEXT.page(page, pages.count)} aria-busy={isDrawn === undefined} hidden={isDrawn === false} className="file-viewer__page" />
    </>
  );
}

export function PdfBody({ state: { file } }: Pick<BodyProps, "state">) {
  // Null: pdf.js cannot open the file. "not-pdf": the bytes are of another kind.
  const [pages, setPages] = useState<PdfPages | null | "not-pdf">();
  const [page, setPage] = useState(1);
  useEffect(() => {
    const bytes = bytesOf(file);
    if (!isPdf(bytes)) return setPages("not-pdf");
    let opened: PdfPages | null = null;
    let isLive = true;
    void openPdfPages(bytes).then((next) => {
      if (!isLive) return next?.close();
      opened = next;
      setPages(next);
    });
    return () => {
      isLive = false;
      opened?.close();
    };
  }, [file]);
  if (pages === undefined) {
    return (
      <div className="file-viewer__body">
        <p role="status">{FILE_BODY_TEXT.reading}</p>
      </div>
    );
  }
  if (pages === null || pages === "not-pdf") {
    return (
      <>
        <Note>{pages === null ? FILE_BODY_TEXT.noPages : FILE_BODY_TEXT.notPdf}</Note>
        <OtherBody file={file} />
      </>
    );
  }
  return (
    <>
      <div className="file-viewer__body file-viewer__body--pages" tabIndex={0}>
        <PdfPage key={page} pages={pages} page={page} />
      </div>
      <div className="file-viewer__foot">
        <Pager text={FILE_BODY_TEXT.page(page, pages.count)} hasPrevious={page > 1} hasNext={page < pages.count} onMove={(by) => setPage(page + by)} />
      </div>
    </>
  );
}

export function OtherBody({ file }: { file: FileDocument }) {
  const facts = [
    [FILE_BODY_TEXT.name, file.name],
    [FILE_BODY_TEXT.size, sizeText(bytesOf(file).length)],
    [FILE_BODY_TEXT.type, file.type || FILE_BODY_TEXT.noType],
  ] as const;
  return (
    <div className="file-viewer__body">
      <dl className="import-facts">
        {facts.map(([term, value]) => (
          <div key={term} className="import-facts__row">
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
