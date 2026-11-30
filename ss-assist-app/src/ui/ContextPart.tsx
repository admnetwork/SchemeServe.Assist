import type { Proposal, Source } from "../domain/proposal";
import { NothingRead } from "./EmptyPanels";
import { SchemeSourceRow, type SchemeSource } from "./parts/SchemeSourceRow";
import { formatTime, NotReadRow, SourceRow } from "./parts/SourceRow";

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

// One collapsed row for the sources of one kind: "12 data lookups read, last read 10:03:00". Open, it lists the cards.
function SourceGroup({ label, sources }: { label: string; sources: readonly Source[] }) {
  const newest = newestRead(sources);
  return (
    <li className="source-row source-group">
      <details className="source-group__details">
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
export function ContextPart({ context, scheme, notes = [] }: { context: Proposal["context"]; scheme?: SchemeSource; notes?: readonly string[] }) {
  if (context.sources.length === 0 && context.notRead.length === 0) return <NothingRead />;
  return (
    <ul className="source-list" aria-label="Sources">
      {scheme ? (
        <SchemeSourceRow {...scheme} reads={context.sources} notes={notes} />
      ) : (
        groupSources(context.sources).map((item) =>
          item.kind === "card" ? <SourceRow key={item.source.id} source={item.source} /> : <SourceGroup key={`group:${item.key}`} label={item.label} sources={item.sources} />,
        )
      )}
      {!scheme && notes.map((text, index) => (
        <li key={`note:${index}`} className="source-row source-row--note">
          {text}
        </li>
      ))}
      {context.notRead.map((text, index) => (
        <NotReadRow key={`${index}:${text}`} text={text} />
      ))}
    </ul>
  );
}
