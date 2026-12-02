import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ApiResult } from "../../client/api";
import { VIEW_PAGE_SIZE } from "../../client/data-lookups";
import { StaleSessionError } from "../../client/session";
import { failureReason } from "../text";
import type { SourceReader } from "./source-reader";

// The page reads and the controls that each source viewer shares (slice 5 Task 9af, slice 7 Task 19). A viewer reads
// one page on open and the next page on More. The pages stay in React state of the open viewer only. The card unmounts
// the viewer on Hide, so the data goes. Nothing goes to browser storage.

export const SOURCE_VIEWER_TEXT = {
  failed: "Assist could not read this source.",
  unexpected: "Assist could not read this source. An unexpected error occurred.",
  shape: "Assist could not read this source. SchemeServe sent a shape that Assist does not read.",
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

// "bad-shape": SchemeServe sent JSON that does not have the shape that Assist reads, such as a set that does not parse.
// "refused": a viewer gives its own text for a failure, such as a 403 on a whole page (slice 7 Task 21).
export type PageRead<T> =
  | ApiResult<{ items: T[]; total: number }>
  | { ok: false; kind: "bad-id" }
  | { ok: false; kind: "bad-shape" }
  | { ok: false; kind: "refused"; text: string };

// last is the count of items of the last page read, and size is the page size of the viewer. A page shorter than size
// ends the reads, even when the count of Core says that more items exist: the order of the rows is not stable, so the
// count can be wrong for the read.
export type Pages<T> =
  | { status: "reading"; items: T[]; total: number | null }
  | { status: "failed"; items: T[]; total: number | null; text: string }
  | { status: "read"; items: T[]; total: number; last: number; size: number };

// The pages of one open viewer. read gives the page that starts at skip, of pageSize items at most. isCurrent is false
// when the load is no longer needed: after a later load, or after the viewer closed. StrictMode mounts the viewer twice,
// so a read through the paced queue must check it, or it reads each record twice. The first page reads on mount. A reply
// that comes after the viewer closed is dropped.
export function usePages<T>(reader: SourceReader, read: (skip: number, isCurrent: () => boolean) => Promise<PageRead<T>>, pageSize: number = VIEW_PAGE_SIZE) {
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
      result = await readRef.current(items.length, isCurrent);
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
        result.kind === "unexpected"
          ? SOURCE_VIEWER_TEXT.unexpected
          : result.kind === "bad-id"
            ? SOURCE_VIEWER_TEXT.failed
            : result.kind === "bad-shape"
              ? SOURCE_VIEWER_TEXT.shape
              : result.kind === "refused"
                ? result.text
                : failureReason(SOURCE_VIEWER_TEXT.failed, result.kind, result.status);
      setPages({ status: "failed", items, total, text });
      return;
    }
    const room = MAX_VIEWER_ROWS - items.length;
    const page = result.data.items.slice(0, Math.max(0, room));
    setPages({ status: "read", items: [...items, ...page], total: result.data.total, last: result.data.items.length, size: pageSize });
  }, [pageSize]);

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
export function FilterBox({ label, hint, value, onChange }: { label: string; hint: string; value: string; onChange: (text: string) => void }) {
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
  return pages.last >= pages.size && pages.items.length < pages.total && pages.items.length < MAX_VIEWER_ROWS;
}

// The state line, the failure with Try again, and More. A noun of null shows no count, for a source that is one record.
export function PageControls<T>({ pages, noun, onMore, onRetry }: { pages: Pages<T>; noun: string | null; onMore: () => void; onRetry: () => void }) {
  const total = pages.total;
  const count = pages.items.length;
  const atCap = count >= MAX_VIEWER_ROWS && total !== null && total > count;
  return (
    <>
      <div role="status" className="source-viewer__status">
        {total !== null && noun !== null && (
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

export function matches(values: readonly (string | number | null)[], text: string): boolean {
  const query = text.trim().toLowerCase();
  return query === "" || values.some((value) => value !== null && String(value).toLowerCase().includes(query));
}

