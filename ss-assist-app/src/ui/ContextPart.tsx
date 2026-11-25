import type { ReactNode } from "react";
import type { Proposal } from "../domain/proposal";
import { NothingRead } from "./EmptyPanels";
import { NotReadRow, SourceRow } from "./parts/SourceRow";

// The open body of a source row, keyed by source id. A source with no body shows its field names.
export type SourceBodies = Record<string, { label: string; body: ReactNode }>;

// Part 1, in the Context panel. Workspace gives the panel its "1 Context" header.
export function ContextPart({ context, bodies = {} }: { context: Proposal["context"]; bodies?: SourceBodies }) {
  if (context.sources.length === 0 && context.notRead.length === 0) return <NothingRead />;
  return (
    <ul className="source-list" aria-label="Sources">
      {context.sources.map((source) => (
        <SourceRow key={source.id} source={source} body={bodies[source.id]?.body} bodyLabel={bodies[source.id]?.label} />
      ))}
      {context.notRead.map((text, index) => (
        <NotReadRow key={`${index}:${text}`} text={text} />
      ))}
    </ul>
  );
}
