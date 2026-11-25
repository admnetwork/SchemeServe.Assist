import type { Proposal } from "../domain/proposal";
import { NothingRead } from "./EmptyPanels";
import { NotReadRow, SourceRow } from "./parts/SourceRow";

// Part 1, in the Context panel. Workspace gives the panel its "1 Context" header.
export function ContextPart({ context }: { context: Proposal["context"] }) {
  if (context.sources.length === 0 && context.notRead.length === 0) return <NothingRead />;
  return (
    <ul className="source-list" aria-label="Sources">
      {context.sources.map((source) => (
        <SourceRow key={source.id} source={source} />
      ))}
      {context.notRead.map((text, index) => (
        <NotReadRow key={`${index}:${text}`} text={text} />
      ))}
    </ul>
  );
}
