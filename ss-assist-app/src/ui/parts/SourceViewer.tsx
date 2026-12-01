import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ApiResult } from "../../client/api";
import { readLookupListPage, readLookupPage, VIEW_PAGE_SIZE } from "../../client/data-lookups";
import { StaleSessionError } from "../../client/session";
import type { Source } from "../../domain/proposal";
import { failureReason } from "../text";
import { useSourceReader, viewerOf, type SourceReader } from "./source-reader";

// Task 9af (Nic, 2026-12-01): an open source card shows what Assist can read of the source. Some lookups are very
// large, so the viewer reads one page on open and the next page on More. The pages stay in React state of the open
// viewer only. The card unmounts the viewer on Hide, so the data goes. Nothing goes to browser storage.

export const SOURCE_VIEWER_TEXT = {
  failed: "Assist could not read this source.",
  unexpected: "Assist could not read this source. An unexpected error occurred.",
  noReader: "Assist cannot read this source on this page.",
  otherEnvironment: (source: string, session: string) => `Assist reads this source only in a session on ${source}. This session is on ${session}.`,
  stale: "Assist could not read this source. The session ended or changed.",
  cap: "Assist keeps at most 1,000 rows. Hide and show again to start over.",
  reading: "Reading…",
  order: "SchemeServe gives the rows in no fixed order, so More can show a row twice or miss a row.",
  noMatch: "No row read so far matches.",
  more: "More",
  tryAgain: "Try again",
} as const;

// Nic's rule: a viewer never holds a whole lookup. It keeps at most this many rows, 20 pages of VIEW_PAGE_SIZE.
export const MAX_VIEWER_ROWS = 1000;

type PageRead<T> = ApiResult<{ items: T[]; total: number }> | { ok: false; kind: "bad-id" };

// last is the count of items of the last page read. A page shorter than VIEW_PAGE_SIZE ends the reads, even when the
// count of Core says that more items exist: the order of the rows is not stable, so the count can be wrong for the read.
type Pages<T> =
  | { status: "reading"; items: T[]; total: number | null }
  | { status: "failed"; items: T[]; total: number | null; text: string }
  | { status: "read"; items: T[]; total: number; last: number };

// The pages of one open viewer. read gives the page that starts at skip. The first page reads on mount. A reply that
// comes after the viewer closed is dropped.
function usePages<T>(reader: SourceReader, read: (skip: number) => Promise<PageRead<T>>) {
  const [pages, setPages] = useState<Pages<T>>({ status: "reading", items: [], total: null });
  const mounted = useRef(true);
  const latest = useRef(0);
  const readRef = useRef(read);
  readRef.current = read;
  const readerRef = useRef(reader);
  readerRef.current = reader;

  const load = useCallback(async (items: T[], total: number | null) => {
    const request = ++latest.current;
    setPages({ status: "reading", items, total });
    const isCurrent = () => mounted.current && request === latest.current;
    let result: PageRead<T> | { ok: false; kind: "unexpected" };
    try {
      result = await readRef.current(items.length);
    } catch (error) {
      // The session ended or changed. App gives a new session a new LoopWorkspace (key identity.revision), so this
      // viewer unmounts. If it is still current, it shows the reason and does not stay on "Reading".
      if (error instanceof StaleSessionError) {
        if (isCurrent()) setPages({ status: "failed", items, total, text: SOURCE_VIEWER_TEXT.stale });
        return;
      }
      result = { ok: false, kind: "unexpected" };
    }
    // The session ended. The page must know, even when the person closed the viewer before the reply came.
    if (!result.ok && (result.kind === "session-ended" || result.kind === "signed-out")) {
      readerRef.current.onSessionEnded();
      return;
    }
    if (!isCurrent()) return;
    if (!result.ok) {
      const text =
        result.kind === "unexpected" ? SOURCE_VIEWER_TEXT.unexpected : result.kind === "bad-id" ? SOURCE_VIEWER_TEXT.failed : failureReason(SOURCE_VIEWER_TEXT.failed, result.kind, result.status);
      setPages({ status: "failed", items, total, text });
      return;
    }
    const room = MAX_VIEWER_ROWS - items.length;
    const page = result.data.items.slice(0, Math.max(0, room));
    setPages({ status: "read", items: [...items, ...page], total: result.data.total, last: result.data.items.length });
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load([], null);
    return () => {
      mounted.current = false;
      latest.current += 1;
    };
  }, [load]);

  const more = useCallback(() => {
    if (pages.status === "read") void load(pages.items, pages.total);
  }, [pages, load]);
  const retry = useCallback(() => {
    if (pages.status === "failed") void load(pages.items, pages.total);
  }, [pages, load]);
  return { pages, more, retry };
}

// The filter box of an open viewer. It filters the items already read and sends no request.
function FilterBox({ label, hint, value, onChange }: { label: string; hint: string; value: string; onChange: (text: string) => void }) {
  const id = useId();
  return (
    <div className="source-viewer__filter">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="search" value={value} onChange={(event) => onChange(event.target.value)} aria-describedby={`${id}-hint`} />
      <span id={`${id}-hint`} className="source-viewer__hint">
        {hint}
      </span>
    </div>
  );
}

// True when More can read a next page: the last page was full, the count says more, and the cap leaves room.
function hasMore<T>(pages: Extract<Pages<T>, { status: "read" }>): boolean {
  return pages.last >= VIEW_PAGE_SIZE && pages.items.length < pages.total && pages.items.length < MAX_VIEWER_ROWS;
}

// The state line, the failure with Try again, and More.
function PageControls<T>({ pages, noun, onMore, onRetry }: { pages: Pages<T>; noun: string; onMore: () => void; onRetry: () => void }) {
  const total = pages.total;
  const count = pages.items.length;
  const atCap = count >= MAX_VIEWER_ROWS && total !== null && total > count;
  return (
    <>
      <div role="status" className="source-viewer__status">
        {total !== null && (
          <p className="source-viewer__count">{count === 0 ? `No ${noun.toLowerCase()} of ${total}.` : `${noun} 1 to ${count} of ${total}.`}</p>
        )}
        {pages.status === "reading" && <p className="source-viewer__reading">{SOURCE_VIEWER_TEXT.reading}</p>}
        {pages.status === "read" && atCap && <p className="source-viewer__hint">{SOURCE_VIEWER_TEXT.cap}</p>}
      </div>
      {pages.status === "failed" && (
        <p className="source-viewer__failed" role="alert">
          {pages.text}{" "}
          <button type="button" className="small-button" onClick={onRetry}>
            {SOURCE_VIEWER_TEXT.tryAgain}
          </button>
        </p>
      )}
      {pages.status === "read" && hasMore(pages) && (
        <button type="button" className="small-button source-viewer__more" onClick={onMore}>
          {SOURCE_VIEWER_TEXT.more}
        </button>
      )}
    </>
  );
}

function matches(values: readonly (string | number | null)[], text: string): boolean {
  const query = text.trim().toLowerCase();
  return query === "" || values.some((value) => value !== null && String(value).toLowerCase().includes(query));
}

type LookupRows = { columns: string[]; rows: (string | null)[][] };

// One data lookup: a table of the rows read so far, 50 rows a page.
function LookupViewer({ reader, id, name }: { reader: SourceReader; id: number; name: string }) {
  const columns = useRef<string[]>([]);
  const read = useCallback(
    async (skip: number): Promise<PageRead<(string | null)[]>> => {
      const result = await readLookupPage(reader.api, id, skip, VIEW_PAGE_SIZE);
      if (!result.ok) return result;
      columns.current = result.data.columns;
      return { ok: true, status: result.status, data: { items: result.data.rows, total: result.data.rowCount } };
    },
    [reader, id],
  );
  const { pages, more, retry } = usePages(reader, read);
  const [filter, setFilter] = useState("");
  const shown: LookupRows = { columns: columns.current, rows: pages.items.filter((row) => matches(row, filter)) };
  return (
    <div className="source-viewer">
      {pages.items.length > 0 && (
        <FilterBox label="Filter rows" hint={`Filters the ${pages.items.length} ${pages.items.length === 1 ? "row" : "rows"} read so far.`} value={filter} onChange={setFilter} />
      )}
      {pages.items.length > 0 && (
        <div className="source-viewer__scroll">
          <table className="source-viewer__table" aria-label={name}>
            <thead>
              <tr>
                {shown.columns.map((name, index) => (
                  <th key={`${index}:${name}`} scope="col">
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((item, index) => (
                    <td key={index}>{item ?? ""}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages.items.length > 0 && shown.rows.length === 0 && <p className="source-viewer__empty">{SOURCE_VIEWER_TEXT.noMatch}</p>}
      <PageControls pages={pages} noun="Rows" onMore={more} onRetry={retry} />
      {pages.total !== null && pages.total > VIEW_PAGE_SIZE && <p className="source-viewer__hint">{SOURCE_VIEWER_TEXT.order}</p>}
    </div>
  );
}

// The lookup list of the account: the id and the name of each lookup, 50 a page.
function LookupListViewer({ reader, name }: { reader: SourceReader; name: string }) {
  const read = useCallback(
    async (skip: number): Promise<PageRead<{ dataLookupId: number; displayName: string }>> => {
      const result = await readLookupListPage(reader.api, skip, VIEW_PAGE_SIZE);
      if (!result.ok) return result;
      return { ok: true, status: result.status, data: result.data };
    },
    [reader],
  );
  const { pages, more, retry } = usePages(reader, read);
  const [filter, setFilter] = useState("");
  const shown = pages.items.filter((lookup) => matches([lookup.dataLookupId, lookup.displayName], filter));
  return (
    <div className="source-viewer">
      {pages.items.length > 0 && (
        <FilterBox
          label="Filter lookups"
          hint={`Filters the ${pages.items.length} ${pages.items.length === 1 ? "lookup" : "lookups"} read so far.`}
          value={filter}
          onChange={setFilter}
        />
      )}
      {pages.items.length > 0 && (
        <div className="source-viewer__scroll">
          <table className="source-viewer__table" aria-label={name}>
            <thead>
              <tr>
                <th scope="col">Id</th>
                <th scope="col">Name</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((lookup) => (
                <tr key={lookup.dataLookupId}>
                  <td>{lookup.dataLookupId}</td>
                  <td>{lookup.displayName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages.items.length > 0 && shown.length === 0 && <p className="source-viewer__empty">{SOURCE_VIEWER_TEXT.noMatch}</p>}
      <PageControls pages={pages} noun="Lookups" onMore={more} onRetry={retry} />
    </div>
  );
}

// The content of an open source. A source of another environment is not read.
export function SourceViewer({ source }: { source: Source }) {
  const reader = useSourceReader();
  const kind = viewerOf(source);
  if (reader === null || kind === undefined) return <p className="source-viewer__failed">{SOURCE_VIEWER_TEXT.noReader}</p>;
  if (source.environment !== reader.environment) {
    return <p className="source-viewer__failed">{SOURCE_VIEWER_TEXT.otherEnvironment(source.environment, reader.environment)}</p>;
  }
  return kind.kind === "lookup" ? <LookupViewer reader={reader} id={kind.id} name={source.name} /> : <LookupListViewer reader={reader} name={source.name} />;
}

// True when the card of the source can show a Show control.
export function canView(source: Source, reader: SourceReader | null): boolean {
  return reader !== null && viewerOf(source) !== undefined;
}
