import type { Proposal } from "../domain/proposal";
import { NothingRead } from "./EmptyPanels";
import { SchemeSourceRow, type SchemeSource } from "./parts/SchemeSourceRow";
import { NotReadRow, SourceRow } from "./parts/SourceRow";

// Part 1, in the Context panel. Workspace gives the panel its "1 Context" header.
// For an open scheme, the sources show as one scheme row. The proposal data keeps each source.
export function ContextPart({ context, scheme }: { context: Proposal["context"]; scheme?: SchemeSource }) {
  if (context.sources.length === 0 && context.notRead.length === 0) return <NothingRead />;
  return (
    <ul className="source-list" aria-label="Sources">
      {scheme ? (
        <SchemeSourceRow {...scheme} reads={context.sources} />
      ) : (
        context.sources.map((source) => <SourceRow key={source.id} source={source} />)
      )}
      {context.notRead.map((text, index) => (
        <NotReadRow key={`${index}:${text}`} text={text} />
      ))}
    </ul>
  );
}
