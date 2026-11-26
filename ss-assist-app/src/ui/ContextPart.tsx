import type { Proposal } from "../domain/proposal";
import { NothingRead } from "./EmptyPanels";
import { SchemeSourceRow, type SchemeSource } from "./parts/SchemeSourceRow";
import { NotReadRow, SourceRow } from "./parts/SourceRow";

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
        context.sources.map((source) => <SourceRow key={source.id} source={source} />)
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
