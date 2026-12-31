import { useId, useState, type FormEvent, type ReactNode } from "react";
import type { AgentRow } from "../../client/agents";
import type { ClientRow } from "../../domain/case/clients";
import { hasValue, PROPOSED_CLIENT_FIELDS, PROPOSED_CLIENT_TEXT, type ProposedClientResult } from "../../domain/quote/proposed-client";
import { CLIENT_SEARCH_TEXT, clientName, type ClientSearchResult } from "../../jobs/case/useClientSearch";
import { proposedMatches, QUOTE_WRITE_TEXT, type AgentSearch, type PickNoteView } from "../../jobs/submission/useQuoteWrite";
import { JobIcon } from "../icons";
import { WorkingLine } from "../parts/WorkingLine";

// "Who the quote is for", artboard S06: the client and the agent of a new business quote. Spec A2 and A3.
// A client pick uses the slice 4 client search. With no client, Core creates the client from the Client.* answers
// (CaseRecordCreationService.cs:643, :1121-1227). With a client, Core updates that client from the answers (:636).
// The agent picker shows on every scheme, and it is optional (GET /agents). With no agent, Core uses the caller's
// account (:381). A master user may name any permitted agent. Others may name only their own account (:143-153).
// Slice 5 Task 20: with no client picked, the row shows the new client card: the fields that the platform sets from the
// answers, with a value. The card has no edit control. It follows a changed answer, and it is locked after Confirm.
// The matches of the automatic search show under it, each with a Pick button.
// Slice 5 Task 23: each row shows the note of the read of the ClientId or the AgentId of a quote request. While the
// read is open, the note has a Leave out button. A picked client or agent shows its bad client or bad broker mark.

export const PICK_TEXT = {
  title: "Who the quote is for",
  client: "Client",
  agent: "Agent",
  noClient: "The platform creates the client from the answers.",
  noMatchCreates: "No client matches. Confirm creates this client:",
  noneCreates: "Confirm creates this client:",
  possibleMatches: "Possible matches",
  pickedClient: "The platform updates this client from the answers.",
  viaAgent: "This scheme sells through agents.",
  noAgent: "The platform uses your account as the agent.",
  pickedAgent: "The platform refuses an agent that your account may not name.",
  findClient: "Find a client",
  findAgent: "Find an agent",
  clientName: "Client name",
  agentName: "Agent name",
  searchClients: "Search clients",
  searchAgents: "Search agents",
  pick: "Pick",
  nonePicked: "None picked",
  removeClient: "Remove the client",
  removeAgent: "Remove the agent",
  reading: "Reading.",
  noMatch: "No match.",
  badClient: "Marked as a bad client",
  badBroker: "Marked as a bad broker",
} as const;

function agentLabel(agent: AgentRow): string {
  return `${agent.name.trim() || "Agent"}, agent ${agent.agentId}`;
}

function clientLabel(client: ClientRow): string {
  return `${clientName(client)}, client ${client.clientId}`;
}

// A search box with its own label and button. Blank text is allowed only where the caller says so.
function SearchForm({ label, button, onSearch }: { label: string; button: string; onSearch: (text: string) => void }) {
  const id = useId();
  const [text, setText] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSearch(text);
  };
  return (
    <form className="quote-pick__search" onSubmit={submit}>
      <label htmlFor={id} className="quote-pick__label">
        {label}
      </label>
      <input id={id} type="search" value={text} onChange={(event) => setText(event.target.value)} />
      <button type="submit" className="small-button">
        {button}
      </button>
    </form>
  );
}

function ClientResults({ search, onPick }: { search: ClientSearchResult; onPick: (client: ClientRow) => void }) {
  if (search.kind === "blank") return <p className="proposal-part__text">{CLIENT_SEARCH_TEXT.blank}</p>;
  if (search.kind === "reading") return <WorkingLine text={PICK_TEXT.reading} size="small" live={false} />;
  if (search.kind === "failed") return <p className="error">{search.text}</p>;
  if (search.kind !== "listed") return null;
  if (search.clients.length === 0) return <p className="proposal-part__text">{PICK_TEXT.noMatch}</p>;
  return (
    <>
      <ul className="quote-pick__list">
        {search.clients.map((client) => (
          <li key={client.clientId}>
            <span className="quote-pick__match">{clientLabel(client)}</span>
            {client.badClient && <span className="quote-pick__flag">{PICK_TEXT.badClient}</span>}
            <button type="button" className="small-button" aria-label={`Pick ${clientLabel(client)}`} onClick={() => onPick(client)}>
              {PICK_TEXT.pick}
            </button>
          </li>
        ))}
      </ul>
      {search.more && <p className="proposal-part__text">{CLIENT_SEARCH_TEXT.more}</p>}
    </>
  );
}

function AgentResults({ search, onPick }: { search: AgentSearch; onPick: (agent: AgentRow) => void }) {
  if (search.kind === "reading") return <WorkingLine text={PICK_TEXT.reading} size="small" live={false} />;
  if (search.kind === "failed") return <p className="error">{search.text}</p>;
  if (search.kind !== "listed") return null;
  if (search.agents.length === 0) return <p className="proposal-part__text">{PICK_TEXT.noMatch}</p>;
  return (
    <>
      <ul className="quote-pick__list">
        {search.agents.map((agent) => (
          <li key={agent.agentId}>
            <span className="quote-pick__match">{agentLabel(agent)}</span>
            {agent.badBroker && <span className="quote-pick__flag">{PICK_TEXT.badBroker}</span>}
            <button type="button" className="small-button" aria-label={`Pick ${agentLabel(agent)}`} onClick={() => onPick(agent)}>
              {PICK_TEXT.pick}
            </button>
          </li>
        ))}
      </ul>
      {search.more && <p className="proposal-part__text">{QUOTE_WRITE_TEXT.more}</p>}
    </>
  );
}

// The new client card. Only the fields with a value show. The values are plain text.
function NewClientCard({ proposed }: { proposed: ProposedClientResult }) {
  const fields = PROPOSED_CLIENT_FIELDS.filter((field) => hasValue(proposed.client[field]));
  return (
    <div role="group" aria-label={PROPOSED_CLIENT_TEXT.cardLabel} className="quote-pick__card">
      {fields.length > 0 && (
        <dl className="quote-pick__chips">
          {fields.map((field) => (
            <div key={field} className="fact-chip">
              <dt>{PROPOSED_CLIENT_TEXT.fields[field]}</dt>
              <dd>{proposed.client[field]}</dd>
            </div>
          ))}
        </dl>
      )}
      {proposed.notes.map((note) => (
        <p key={note} className="proposal-part__text">
          {note}
        </p>
      ))}
    </div>
  );
}

export type ClientAgentPickProps = {
  // True after Confirm. The picks then show as they were sent, with no control.
  locked: boolean;
  viaAgent: boolean | null;
  client: ClientRow | null;
  // The client that Confirm creates, with no pick. Null when a client is picked, or before the answers are read.
  newClient?: ProposedClientResult | null;
  // The automatic search with the proposed name. It is apart from clientSearch, the search of Find.
  autoClientSearch?: ClientSearchResult;
  clientSearch: ClientSearchResult;
  onClientSearch: (text: string) => void;
  onClientPick: (client: ClientRow) => void;
  onClientClear: () => void;
  // The note of the read of the ClientId of a quote request (slice 5 Task 23).
  clientNote?: PickNoteView | null;
  agent: AgentRow | null;
  agentSearch: AgentSearch;
  onAgentSearch: (text: string) => void;
  onAgentPick: (agent: AgentRow) => void;
  onAgentClear: () => void;
  // The note of the read of the AgentId of a quote request (slice 5 Task 23).
  agentNote?: PickNoteView | null;
};

function PickNote({ note, locked }: { note: PickNoteView | null | undefined; locked: boolean }) {
  if (!note) return null;
  return (
    <p className="proposal-part__text">
      {note.text}{" "}
      {note.leaveOut && !locked && (
        <button type="button" className="small-button" aria-label={note.leaveOut.label} onClick={note.leaveOut.run}>
          {QUOTE_WRITE_TEXT.leaveOut}
        </button>
      )}
    </p>
  );
}

type PickRowProps = {
  name: string;
  locked: boolean;
  find: string;
  isFinding: boolean;
  onFind: () => void;
  remove: { label: string; run: () => void } | undefined;
  // The search box and its results. They show below the row after a press of the find button.
  search: ReactNode;
  children: ReactNode;
};

// One row for the client or the agent (Q5 of slice 19): an icon and the name, the facts, and the buttons at the right.
function PickRow({ name, locked, find, isFinding, onFind, remove, search, children }: PickRowProps) {
  return (
    <div role="group" aria-label={name} className="quote-pick__row">
      <p className="quote-pick__name">
        <JobIcon name="person" />
        <span>{name}</span>
      </p>
      <div className="quote-pick__facts">{children}</div>
      {!locked && (remove !== undefined || !isFinding) && (
        <div className="quote-pick__actions">
          {remove !== undefined && (
            <button type="button" className="small-button" onClick={remove.run}>
              {remove.label}
            </button>
          )}
          {!isFinding && (
            <button type="button" className="small-button" onClick={onFind}>
              <JobIcon name="search" /> {find}
            </button>
          )}
        </div>
      )}
      {!locked && isFinding && <div className="quote-pick__find">{search}</div>}
    </div>
  );
}

export function ClientAgentPick(props: ClientAgentPickProps) {
  const { locked, viaAgent, client, agent } = props;
  const newClient = client === null ? (props.newClient ?? null) : null;
  const { autoSearch, noMatch } = proposedMatches(newClient, props.autoClientSearch);
  const [findClient, setFindClient] = useState(false);
  const [findAgent, setFindAgent] = useState(false);
  const pickClient = (picked: ClientRow) => {
    props.onClientPick(picked);
    setFindClient(false);
  };
  const pickAgent = (picked: AgentRow) => {
    props.onAgentPick(picked);
    setFindAgent(false);
  };
  return (
    <div role="group" aria-label={PICK_TEXT.title} className="quote-pick" data-clarity-mask="true">
      <h3 className="manual-form__heading">{PICK_TEXT.title}</h3>
      <PickRow
        name={PICK_TEXT.client}
        locked={locked}
        find={PICK_TEXT.findClient}
        isFinding={findClient}
        onFind={() => setFindClient(true)}
        remove={client === null ? undefined : { label: PICK_TEXT.removeClient, run: props.onClientClear }}
        search={
          <>
            <SearchForm label={PICK_TEXT.clientName} button={PICK_TEXT.searchClients} onSearch={props.onClientSearch} />
            <ClientResults search={props.clientSearch} onPick={pickClient} />
          </>
        }
      >
        {client === null && <span className="fact-chip fact-chip--none">{PICK_TEXT.nonePicked}</span>}
        <PickNote note={props.clientNote} locked={locked} />
        {newClient !== null ? (
          <>
            <p className="proposal-part__text">{noMatch ? PICK_TEXT.noMatchCreates : PICK_TEXT.noneCreates}</p>
            <NewClientCard proposed={newClient} />
            {!locked && !findClient && autoSearch !== null && !noMatch && (
              <div role="group" aria-label={PICK_TEXT.possibleMatches} className="quote-pick__matches">
                <h4 className="quote-pick__matches-title">{PICK_TEXT.possibleMatches}</h4>
                <ClientResults search={autoSearch} onPick={pickClient} />
              </div>
            )}
          </>
        ) : client === null ? (
          <p className="proposal-part__text">{PICK_TEXT.noClient}</p>
        ) : (
          <>
            <p className="proposal-part__strong">{clientLabel(client)}</p>
            {client.badClient && <span className="quote-pick__flag">{PICK_TEXT.badClient}</span>}
            <p className="proposal-part__text">{PICK_TEXT.pickedClient}</p>
          </>
        )}
      </PickRow>
      <PickRow
        name={PICK_TEXT.agent}
        locked={locked}
        find={PICK_TEXT.findAgent}
        isFinding={findAgent}
        onFind={() => setFindAgent(true)}
        remove={agent === null ? undefined : { label: PICK_TEXT.removeAgent, run: props.onAgentClear }}
        search={
          <>
            <SearchForm label={PICK_TEXT.agentName} button={PICK_TEXT.searchAgents} onSearch={props.onAgentSearch} />
            <AgentResults search={props.agentSearch} onPick={pickAgent} />
          </>
        }
      >
        <div className="quote-pick__chips">
          {agent === null && <span className="fact-chip fact-chip--none">{PICK_TEXT.nonePicked}</span>}
          {viaAgent === true && <span className="fact-chip">{PICK_TEXT.viaAgent}</span>}
        </div>
        <PickNote note={props.agentNote} locked={locked} />
        {agent === null ? (
          <p className="proposal-part__text">{PICK_TEXT.noAgent}</p>
        ) : (
          <>
            <p className="proposal-part__strong">{agentLabel(agent)}</p>
            {agent.badBroker && <span className="quote-pick__flag">{PICK_TEXT.badBroker}</span>}
            <p className="proposal-part__text">{PICK_TEXT.pickedAgent}</p>
          </>
        )}
      </PickRow>
    </div>
  );
}
