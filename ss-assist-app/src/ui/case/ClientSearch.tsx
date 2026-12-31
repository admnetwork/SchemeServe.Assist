import { useEffect, useId, useState, type FormEvent } from "react";
import type { ClientRow } from "../../domain/case/clients";
import { Chevron, FindTabIcon, TickIcon, WarningIcon } from "../icons";
import { countText, numberText } from "../../jobs/case/find-format";
import { RecordRow, recordsPerCase } from "./RecordRow";
import { CLIENT_SEARCH_TEXT, clientName, unreadClientRecords, type ClientRecords, type ClientSearchState } from "../../jobs/case/useClientSearch";
import { WorkingLine } from "../parts/WorkingLine";

// The Client name tab of the find panel, artboard C02. The search text and the client names come from React state only.
// The client list has no count of records. The count shows only for the picked client, after its records are read.
// A record on a scheme that is not open shows the scheme id. With no scheme open, each record shows it.
// A client row is one line, as in C02: the person icon, the name, and the client reference, then the marks at the right
// end: a chevron, or a tick and "picked". It shows no client id.
// A record row is the RecordRow of artboard C01.

const TEXT = {
  field: "Client name",
  // Core also matches the search text of a client, FullTextSearch (CL/DAL/ClientsDb.cs:62).
  hint: "Type part of the name. SchemeServe finds each client whose name or search text holds this text. The name goes into the address of a SchemeServe request, and SchemeServe keeps the address in its log.",
  reading: "Searching the clients",
  readingRecords: "Reading the case records of the client",
  noRecords: "This client has no case records that you can see.",
  noReference: "no client reference",
  badClient: "Marked as a bad client",
} as const;

export type ClientSearchProps = {
  state: ClientSearchState;
  // The open scheme, if any.
  openSchemeId: number | undefined;
  onSearch: (text: string) => void;
  onPick: (client: ClientRow) => void;
  onOpenCase: (caseId: number) => void;
};

export function ClientSearch({ state, openSchemeId, onSearch, onPick, onOpenCase }: ClientSearchProps) {
  const { search, picked } = state;
  // The box starts with the text of the last search, so it stays when the tab shows again.
  const [text, setText] = useState(search.kind === "none" || search.kind === "blank" ? "" : search.query);
  const id = useId();
  // A request in words runs the search with its own text (Task 16). The box then shows that text, as if typed, and
  // stays editable. The text of the request replaces any text in the box that the person did not send.
  // A search from the box sets the same text, trimmed.
  const readingQuery = search.kind === "reading" ? search.query : null;
  useEffect(() => {
    if (readingQuery !== null) setText(readingQuery);
  }, [readingQuery]);

  function submit(event: FormEvent) {
    event.preventDefault();
    onSearch(text);
  }

  return (
    <div className="find-case__records">
      <form className="find-scheme__form" onSubmit={submit}>
        <div className="field find-scheme__field">
          <label className="field__label" htmlFor={`${id}-client`}>
            {TEXT.field}
          </label>
          <input
            id={`${id}-client`}
            className="input"
            autoComplete="off"
            aria-describedby={`${id}-hint`}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <span className="field__hint" id={`${id}-hint`}>
            {TEXT.hint}
          </span>
        </div>
        <button type="submit" className="primary-button">
          Search
        </button>
      </form>
      {search.kind === "blank" && (
        <p className="error" role="alert">
          {CLIENT_SEARCH_TEXT.blank}
        </p>
      )}
      {search.kind === "reading" && (
        <WorkingLine text={TEXT.reading} />
      )}
      {search.kind === "failed" && (
        <p className="error" role="alert">
          {search.text}
        </p>
      )}
      {search.kind === "listed" && (
        <>
          <p className="find-case__count" aria-live="polite">
            {search.more
              ? `Showing ${numberText(search.clients.length)} of ${countText(search.total, "client", "clients")}.`
              : matchText(search.total, search.query)}
          </p>
          {search.more && <p className="find-case__more">{CLIENT_SEARCH_TEXT.more}</p>}
          {search.clients.length > 0 && (
            <ul className="find-case__rows" aria-label="Clients">
              {search.clients.map((client) => (
                <li key={client.clientId} className="find-case__row">
                  <ClientPick client={client} picked={picked?.client.clientId === client.clientId} onPick={onPick} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {picked && (
        <section className="find-case__records" aria-label="Picked client">
          <h2 className="find-case__legend">Case records of {clientName(picked.client)}</h2>
          <ClientRecordList records={picked.records} openSchemeId={openSchemeId} onOpenCase={onOpenCase} />
        </section>
      )}
    </div>
  );
}

// The count of the matching clients and the search text, as in C02: 6 clients match “pemb”.
// The search text comes from React state only. No source and no storage holds it.
function matchText(total: number, query: string): string {
  const quoted = `“${query}”`;
  if (total === 0) return `No clients match ${quoted}.`;
  return total === 1 ? `1 client matches ${quoted}.` : `${countText(total, "client", "clients")} match ${quoted}.`;
}

// The name of a client row: the client, the client reference, and the bad client mark when it is set.
function clientRowName(client: ClientRow): string {
  const reference = client.clientRef ? `client reference ${client.clientRef}` : TEXT.noReference;
  const bad = client.badClient ? ` ${TEXT.badClient}.` : "";
  return `Show the case records of ${clientName(client)}, ${reference}.${bad}`;
}

function ClientPick({ client, picked, onPick }: { client: ClientRow; picked: boolean; onPick: (client: ClientRow) => void }) {
  const name = clientName(client);
  return (
    <button
      type="button"
      className="find-case__pick"
      aria-label={clientRowName(client)}
      aria-pressed={picked}
      onClick={() => onPick(client)}
    >
      <span className="find-case__line">
        <span className="find-case__client-icon">
          <FindTabIcon name="person" />
        </span>
        <span className="find-case__name">{name}</span>{" "}
        {client.clientRef ? (
          <span className="find-case__field">
            <span className="find-case__label">client reference</span> <code className="find-case__value">{client.clientRef}</code>
          </span>
        ) : (
          <span className="find-case__label">{TEXT.noReference}</span>
        )}{" "}
        <span className="find-case__spacer" />
        {client.badClient && (
          <>
            <span className="find-case__referred">
              <WarningIcon />
              {TEXT.badClient}
            </span>{" "}
          </>
        )}
        {picked ? (
          <span className="find-case__picked">
            <TickIcon />
            picked
          </span>
        ) : (
          <span className="find-case__client-open">
            <Chevron open={false} />
          </span>
        )}
      </span>
    </button>
  );
}

function ClientRecordList({
  records,
  openSchemeId,
  onOpenCase,
}: {
  records: ClientRecords;
  openSchemeId: number | undefined;
  onOpenCase: (caseId: number) => void;
}) {
  if (records.kind === "reading") {
    return (
      <WorkingLine text={TEXT.readingRecords} />
    );
  }
  if (records.kind === "failed") {
    return (
      <p className="error" role="alert">
        {records.text}
      </p>
    );
  }
  const { rows } = records;
  const perCase = recordsPerCase(rows);
  const left = unreadClientRecords(records);
  return (
    <>
      <p className="find-case__count" aria-live="polite">
        {countText(rows.length, "case record", "case records")} in {countText(perCase.size, "case", "cases")}, newest first.
      </p>
      {left > 0 && (
        <p className="find-case__more">
          {countText(left, "case record", "case records")} of the client not read. Assist reads the first 100 only.
        </p>
      )}
      {rows.length === 0 ? (
        <p className="panel__empty">{TEXT.noRecords}</p>
      ) : (
        <ul className="find-case__rows" aria-label="Case records of the client">
          {rows.map((row) => (
            <li key={row.caseRecordId} className="find-case__row">
              <RecordRow
                row={row}
                records={perCase.get(row.caseId) ?? 1}
                onOpenCase={onOpenCase}
                otherScheme={row.schemeId !== openSchemeId}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
