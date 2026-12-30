import { Fragment, useCallback, useId, useRef, useState } from "react";
import { readLookupListPage, readLookupPage, VIEW_PAGE_SIZE } from "../../client/data-lookups";
import type { SourceRecord } from "../../domain/proposal";
import {
  CaseDocumentsViewer,
  EndorsementsViewer,
  InsurersByIdViewer,
  InsurersViewer,
  QuestionSetViewer,
  RulesViewer,
  TemplatesByIdViewer,
  TemplatesViewer,
} from "./ConfigViewers";
import { DEBUG_ONLY_KINDS, useSourceReader, viewerOf, type SourceReader, type SourceViewerKind, type ViewableSource } from "./source-reader";
import { FilterBox, matches, MAX_VIEWER_ROWS, PageControls, SOURCE_VIEWER_TEXT, usePages, type PageRead, type Pages } from "./viewer-pages";

// Task 9af (Nic, 2026-12-01): an open source card shows what Assist can read of the source. Some lookups are very
// large, so the viewer reads one page on open and the next page on More. The pages stay in React state of the open
// viewer only. The card unmounts the viewer on Hide, so the data goes. Nothing goes to browser storage.
// Slice 7 Task 19 (Nic, 2026-12-02) adds a viewer for each source of scheme configuration (ConfigViewers.tsx), and a
// row viewer for each lookup of a list of lookups.

export { MAX_VIEWER_ROWS, SOURCE_VIEWER_TEXT } from "./viewer-pages";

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
    <div className="source-viewer" data-clarity-mask="true">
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

// The name that a lookup shows. A lookup with no name shows its id.
function lookupLabel(lookup: SourceRecord): string {
  return lookup.name.trim() || `Data lookup ${lookup.id}`;
}

// A table of lookups, the id and the name of each. Show on a lookup opens the row viewer of that lookup below it, and
// Hide unmounts that viewer, so its rows go.
function LookupTable({ reader, name, lookups }: { reader: SourceReader; name: string; lookups: readonly SourceRecord[] }) {
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const prefix = useId();
  const toggle = (id: number) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <div className="source-viewer__scroll">
      <table className="source-viewer__table" aria-label={name}>
        <thead>
          <tr>
            <th scope="col">Id</th>
            <th scope="col">Name</th>
            <th scope="col">
              <span className="visually-hidden">Rows</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {lookups.map((lookup) => {
            const label = lookupLabel(lookup);
            const showing = open.has(lookup.id);
            const rowsId = `${prefix}-${lookup.id}`;
            return (
              <Fragment key={lookup.id}>
                <tr>
                  <td>{lookup.id}</td>
                  <td>{label}</td>
                  <td>
                    <button
                      type="button"
                      className="small-button"
                      aria-expanded={showing}
                      aria-controls={rowsId}
                      aria-label={`${showing ? "Hide" : "Show"} rows of ${label}`}
                      onClick={() => toggle(lookup.id)}
                    >
                      {showing ? "Hide" : "Show"}
                    </button>
                  </td>
                </tr>
                {showing && (
                  <tr id={rowsId}>
                    <td colSpan={3}>
                      <LookupViewer reader={reader} id={lookup.id} name={`Rows of ${label}`} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// The lookup list of the account: the id and the name of each lookup, 50 a page. Each lookup opens its rows.
function LookupListViewer({ reader, name }: { reader: SourceReader; name: string }) {
  const read = useCallback(
    async (skip: number): Promise<PageRead<SourceRecord>> => {
      const result = await readLookupListPage(reader.api, skip, VIEW_PAGE_SIZE);
      if (!result.ok) return result;
      const items = result.data.items.map(({ dataLookupId, displayName }) => ({ id: dataLookupId, name: displayName }));
      return { ok: true, status: result.status, data: { items, total: result.data.total } };
    },
    [reader],
  );
  const { pages, more, retry } = usePages(reader, read);
  const [filter, setFilter] = useState("");
  const shown = pages.items.filter((lookup) => matches([lookup.id, lookup.name], filter));
  return (
    <div className="source-viewer" data-clarity-mask="true">
      {pages.items.length > 0 && (
        <FilterBox
          label="Filter lookups"
          hint={`Filters the ${pages.items.length} ${pages.items.length === 1 ? "lookup" : "lookups"} read so far.`}
          value={filter}
          onChange={setFilter}
        />
      )}
      {pages.items.length > 0 && <LookupTable reader={reader} name={name} lookups={shown} />}
      {pages.items.length > 0 && shown.length === 0 && <p className="source-viewer__empty">{SOURCE_VIEWER_TEXT.noMatch}</p>}
      <PageControls pages={pages} noun="Lookups" onMore={more} onRetry={retry} />
    </div>
  );
}

// The lookups that a job read by id, from the records of the source: 50 a page with More, and at most 1,000. The list
// needs no request. Each lookup opens its rows, which the row viewer reads again.
function LookupRecordsViewer({ name, reader, lookups }: { reader: SourceReader; name: string; lookups: readonly SourceRecord[] }) {
  const [count, setCount] = useState(VIEW_PAGE_SIZE);
  const items = lookups.slice(0, Math.min(count, MAX_VIEWER_ROWS));
  // The list is whole, so More shows while records remain under the cap. last only tells PageControls that a page was full.
  const pages: Pages<SourceRecord> = { status: "read", items, total: lookups.length, last: VIEW_PAGE_SIZE, size: VIEW_PAGE_SIZE };
  return (
    <div className="source-viewer" data-clarity-mask="true">
      {items.length > 0 && <LookupTable reader={reader} name={name} lookups={items} />}
      <PageControls pages={pages} noun="Lookups" onMore={() => setCount((value) => value + VIEW_PAGE_SIZE)} onRetry={() => {}} />
    </div>
  );
}

function KindViewer({ reader, kind, name }: { reader: SourceReader; kind: SourceViewerKind; name: string }) {
  switch (kind.kind) {
    case "lookup":
      return <LookupViewer reader={reader} id={kind.id} name={name} />;
    case "lookup-list":
      return <LookupListViewer reader={reader} name={name} />;
    case "lookups":
      return <LookupRecordsViewer reader={reader} name={name} lookups={kind.lookups} />;
    case "question-set":
      return <QuestionSetViewer reader={reader} kind={kind} />;
    case "insurers":
      return <InsurersViewer reader={reader} schemeId={kind.schemeId} name={name} />;
    case "insurers-by-id":
      return <InsurersByIdViewer reader={reader} records={kind.insurers} name={name} />;
    case "rules":
      return <RulesViewer reader={reader} schemeId={kind.schemeId} name={name} />;
    case "endorsements":
      return <EndorsementsViewer reader={reader} schemeId={kind.schemeId} name={name} />;
    case "templates":
      return <TemplatesViewer reader={reader} schemeId={kind.schemeId} name={name} />;
    case "templates-by-id":
      return <TemplatesByIdViewer reader={reader} records={kind.templates} name={name} />;
    case "case-documents":
      return <CaseDocumentsViewer reader={reader} caseId={kind.caseId} name={name} />;
  }
}

// The content of an open source. A source of another environment is not read.
export function SourceViewer({ source }: { source: ViewableSource }) {
  const reader = useSourceReader();
  const kind = viewerOf(source);
  if (reader === null || kind === undefined) return <p className="source-viewer__failed">{SOURCE_VIEWER_TEXT.noReader}</p>;
  if (source.environment !== reader.environment) {
    return <p className="source-viewer__failed">{SOURCE_VIEWER_TEXT.otherEnvironment(source.environment, reader.environment)}</p>;
  }
  return <KindViewer reader={reader} kind={kind} name={source.name} />;
}

// True when the card of the source can show a Show control. A kind of DEBUG_ONLY_KINDS needs Debug on.
export function canView(source: ViewableSource, reader: SourceReader | null, debug: boolean): boolean {
  const kind = viewerOf(source);
  return reader !== null && kind !== undefined && (debug || !DEBUG_ONLY_KINDS.has(kind.kind));
}
