import { useId, useState, type ReactNode } from "react";
import type { Proposal, Source } from "../domain/proposal";
import { NothingRead } from "./EmptyPanels";
import { SchemeSourceRow, type SchemeSource } from "./parts/SchemeSourceRow";
import { formatTime, NotReadCard, SourceRow } from "./parts/SourceRow";

// Task 9ae (Nic, 2026-11-30): the main sources show as cards, as in S03, A06, A04, and C03. A secondary source of a kind
// that a job reads many times folds into one row per kind. The only such kind is one data lookup read by its id, such as
// each lookup of the questions of a submission. A source with a note stays a card, because a note can tell a problem. A
// part not read is never in a group. A kind with one source stays a card.
type SourceKind = { key: string; matches: (source: Source) => boolean; label: (count: number) => string };

const SOURCE_KINDS: readonly SourceKind[] = [
  {
    key: "data-lookups",
    matches: (source) => /^\/datalookups\/\d+$/.test(source.path) && source.note === undefined,
    label: (count) => `${count} data lookups read`,
  },
];

export type SourceItem = { kind: "card"; source: Source } | { kind: "group"; key: string; label: string; sources: Source[] };

// The rows of the source list, in order. A group takes the place of its first source.
export function groupSources(sources: readonly Source[]): SourceItem[] {
  const members = new Map<string, Source[]>();
  const kindOf = (source: Source) => SOURCE_KINDS.find((kind) => kind.matches(source));
  for (const source of sources) {
    const kind = kindOf(source);
    if (kind !== undefined) members.set(kind.key, [...(members.get(kind.key) ?? []), source]);
  }
  const items: SourceItem[] = [];
  const placed = new Set<string>();
  for (const source of sources) {
    const kind = kindOf(source);
    const group = kind === undefined ? undefined : members.get(kind.key);
    if (kind === undefined || group === undefined || group.length < 2) {
      items.push({ kind: "card", source });
      continue;
    }
    if (placed.has(kind.key)) continue;
    placed.add(kind.key);
    items.push({ kind: "group", key: kind.key, label: kind.label(group.length), sources: group });
  }
  return items;
}

// The newest read time of a group.
function newestRead(sources: readonly Source[]): string {
  return sources.reduce((newest, source) => (Date.parse(source.readAt) > Date.parse(newest) ? source.readAt : newest), sources[0]!.readAt);
}

// Task 9af: the search of the Context list. It matches the name, the id, and the path of a source, with no regard to
// case. It reads no data.
export function sourceMatches(source: Source, text: string): boolean {
  const query = text.trim().toLowerCase();
  return query === "" || [source.name, source.id, source.path].some((value) => value.toLowerCase().includes(query));
}

// The rows of the list that match the search. A group keeps only its sources that match. A group with no match goes.
export function filterItems(items: readonly SourceItem[], text: string, always?: string): SourceItem[] {
  if (text.trim() === "") return [...items];
  const kept: SourceItem[] = [];
  for (const item of items) {
    if (item.kind === "card") {
      if (item.source.id === always || sourceMatches(item.source, text)) kept.push(item);
      continue;
    }
    const sources = item.sources.filter((source) => sourceMatches(source, text));
    if (sources.length > 0) kept.push({ ...item, sources });
  }
  return kept;
}

// One collapsed row for the sources of one kind: "12 data lookups read, last read 10:03:00". Open, it lists the cards.
// During a search, the group shows its sources that match and starts open.
function SourceGroup({ label, sources, searching = false }: { label: string; sources: readonly Source[]; searching?: boolean }) {
  const newest = newestRead(sources);
  return (
    <li className="source-row source-group">
      <details key={searching ? "search" : "all"} className="source-group__details" open={searching || undefined}>
        <summary className="source-group__summary">
          <span className="source-row__name">{label}</span>
          {", "}
          <time dateTime={newest}>last read {formatTime(newest)}</time>
        </summary>
        <ul className="source-list source-group__list">
          {sources.map((source) => (
            <SourceRow key={source.id} source={source} />
          ))}
        </ul>
      </details>
    </li>
  );
}

// Part 1, in the Context panel. Workspace gives the panel its "1 Context" header.
// For an open scheme, the sources show as one scheme row. The proposal data keeps each source.
// A note is a plain line about the context, such as the lookup shortlist count of a scheme edit. With a scheme row,
// each note is a line inside that row, as A02 shows the counts. Without one, each note is its own row.
// Without a scheme row, a search box above the list filters the cards and the groups (Task 9af). A part not read and a
// note stay visible, because each can tell a problem.
// inside is content that is always open in the card of one source. That card stays in the list during a search.
export function ContextPart({ context, scheme, notes = [], inside }: { context: Proposal["context"]; scheme?: SchemeSource; notes?: readonly string[]; inside?: { sourceId: string; content: ReactNode } }) {
  const [search, setSearch] = useState("");
  const searchId = useId();
  if (context.sources.length === 0 && context.notRead.length === 0) return <NothingRead />;
  const searching = search.trim() !== "";
  const items = scheme ? [] : filterItems(groupSources(context.sources), search, inside?.sourceId);
  const list = (
    <ul className="source-list" aria-label="Sources">
      {scheme ? (
        <SchemeSourceRow {...scheme} reads={context.sources} notes={notes} />
      ) : (
        items.map((item) =>
          item.kind === "card" ? (
            <SourceRow key={item.source.id} source={item.source}>
              {inside?.sourceId === item.source.id ? inside.content : undefined}
            </SourceRow>
          ) : (
            <SourceGroup key={`group:${item.key}`} label={item.label} sources={item.sources} searching={searching} />
          ),
        )
      )}
      {!scheme && searching && items.length === 0 && <li className="source-row source-row--note">No source matches.</li>}
      {!scheme && notes.map((text, index) => (
        <li key={`note:${index}`} className="source-row source-row--note">
          {text}
        </li>
      ))}
      <NotReadCard lines={context.notRead} />
    </ul>
  );
  if (scheme || context.sources.length === 0) return list;
  return (
    <>
      <div className="source-search">
        <label htmlFor={searchId}>Search sources</label>
        <input id={searchId} type="search" value={search} placeholder="Name, id, or path" onChange={(event) => setSearch(event.target.value)} />
      </div>
      {list}
    </>
  );
}
