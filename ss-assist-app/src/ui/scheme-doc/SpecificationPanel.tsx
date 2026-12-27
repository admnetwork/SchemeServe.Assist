import { Fragment, useEffect, useId, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import type { OpenScheme } from "../../domain/chat/tool";
import type { DocxText } from "../../domain/office/docx";
import { plainOf, type MarkdownBlock } from "../../domain/office/markdown";
import { INTERNAL_TEXT, LAYER_TEXT, VERSION_TEXT, type Specification, type SpecSection } from "../../domain/scheme-doc/document";
import { EnvTag } from "../EnvTag";
import { WorkingLine } from "../parts/WorkingLine";
import { useUnsent, type ReportUnsent } from "../useUnsent";
import "../bundle/export.css";
import "./specification.css";
import { useSpecification } from "./useSpecification";

// The product specification of the open scheme, for the internal reader (slice 13 Task 32). The person reads the scheme, reads the
// document on the page, and downloads it. The panel only reads, so it shows on each environment.
// A scheme can have 2,000 rules and 1,500 questions. So a section shows its items only when it is open, and a part of them at a time.

export const SPEC_TEXT = {
  title: "Product specification",
  lead: "Assist reads the scheme and makes one document of its facts, with the notes of the authors beside the items that they explain.",
  readOnly: "This panel only reads. It writes nothing to SchemeServe, and Assist keeps no copy of the document.",
  read: "Read the scheme",
  again: "Read again",
  againNote: "The document has the scheme at the time of the read. After a change or a new note, read the scheme again.",
  reading: "Assist reads the scheme.",
  cancel: "Cancel",
  cancelled: "You cancelled the read. Assist made no document.",
  off: "The read waits until the other work of the page ends.",
  making: "Assist makes the file.",
  markdown: "Download Markdown",
  docx: "Download DOCX",
  done: (name: string) => `Assist gave ${name}.`,
  more: (next: number, left: number) => `Show ${next} more of ${left}`,
} as const;

// The entries that a section shows at first, and with each press of its button.
export const ENTRIES_AT_ONCE = 50;

export type SpecificationPanelProps = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  scheme: OpenScheme;
  // True while other work of the page runs. The read is then off.
  off: boolean;
  // Told while a read runs.
  onUnsent?: ReportUnsent;
};

export function SpecificationPanel({ session, fetch, onSessionEnded, scheme, off, onUnsent }: SpecificationPanelProps) {
  const { state, file, read, cancel, save } = useSpecification({ session, fetch, onSessionEnded, scheme, off });
  const heading = useRef<HTMLHeadingElement>(null);
  const isReading = state.status === "reading";
  useUnsent(isReading, onUnsent);
  useEffect(() => heading.current?.focus(), []);
  // Cancel goes away at the end of the read. When it had the focus, the focus goes to the title.
  const wasReading = useRef(false);
  useEffect(() => {
    if (wasReading.current && !isReading && document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
    wasReading.current = isReading;
  }, [isReading]);
  const readOff = off || isReading;
  return (
    <article className="proposal export-panel" data-clarity-mask="true">
      <header className="proposal__header">
        <h1 ref={heading} className="proposal__title" tabIndex={-1}>
          {SPEC_TEXT.title} of {scheme.name || `scheme ${scheme.schemeId}`}: no proposal open
        </h1>
        <EnvTag environment={session.identity.environment} />
      </header>
      <p className="compare__lead">{SPEC_TEXT.lead}</p>
      <p className="export-panel__flag">{SPEC_TEXT.readOnly}</p>
      <p className="compare__note">
        Version: {VERSION_TEXT[scheme.version]}. Reader: {INTERNAL_TEXT}
      </p>
      <div className="export-row">
        <button type="button" className="small-button" disabled={readOff} aria-disabled={readOff} onClick={() => void read()}>
          {state.status === "ready" ? SPEC_TEXT.again : SPEC_TEXT.read}
        </button>
        {isReading && (
          <button type="button" className="small-button" onClick={cancel}>
            {SPEC_TEXT.cancel}
          </button>
        )}
      </div>
      {off && <p className="compare__note">{SPEC_TEXT.off}</p>}
      {isReading && <WorkingLine text={state.progress ? `${SPEC_TEXT.reading} ${state.progress.done} of ${state.progress.total} reads are done.` : SPEC_TEXT.reading} startedAt={state.startedAt} />}
      {isReading && state.wait !== undefined && <p className="compare__note">{state.wait}</p>}
      {state.status === "cancelled" && (
        <p role="status" className="compare__status">
          {SPEC_TEXT.cancelled}
        </p>
      )}
      {state.status === "failed" && (
        <p role="alert" className="compare__status compare__status--failed">
          {state.text}
        </p>
      )}
      {state.status === "ready" && (
        <>
          <p className="compare__note">{SPEC_TEXT.againNote}</p>
          <div className="export-row">
            {(["md", "docx"] as const).map((extension) => (
              <button key={extension} type="button" className="small-button" disabled={file.kind === "making"} onClick={() => void save(extension)}>
                {extension === "md" ? SPEC_TEXT.markdown : SPEC_TEXT.docx}
              </button>
            ))}
          </div>
          {file.kind === "failed" ? (
            <p role="alert" className="compare__status compare__status--failed">
              {file.text}
            </p>
          ) : (
            <p role="status" className="compare__note">
              {file.kind === "making" ? SPEC_TEXT.making : file.kind === "done" ? SPEC_TEXT.done(file.name) : ""}
            </p>
          )}
          <Document document={state.document} />
        </>
      )}
    </article>
  );
}

const OPEN_AT_START: ReadonlySet<SpecSection["id"]> = new Set(["scheme", "gaps"]);

function Document({ document: { sections } }: { document: Specification }) {
  return (
    <>
      {sections.map((section) => (
        <Section key={section.id} section={section} />
      ))}
    </>
  );
}

function Section({ section: { id, title, layer, count, lead, entries } }: { section: SpecSection }) {
  const bodyId = useId();
  const [isOpen, setIsOpen] = useState(OPEN_AT_START.has(id));
  const [shown, setShown] = useState(ENTRIES_AT_ONCE);
  const left = entries.length - shown;
  return (
    <section className="export-card" aria-label={title}>
      <h2 className="export-card__title">
        <button type="button" className="spec__toggle" aria-expanded={isOpen} aria-controls={isOpen ? bodyId : undefined} onClick={() => setIsOpen(!isOpen)}>
          {title}
          {count !== undefined && ` (${count ?? "not read in full"})`}
        </button>
      </h2>
      <p className="spec__layer">
        <span className={`spec__mark spec__mark--${layer}`}>{LAYER_TEXT[layer].name}</span> {LAYER_TEXT[layer].what}
      </p>
      {lead !== undefined && <p>{lead}</p>}
      {isOpen && (
        <div id={bodyId} className="spec__body">
          {entries.slice(0, shown).map(({ blocks }, index) => (
            <Fragment key={index}>
              {blocks.map((block, at) => (
                <Block key={at} block={block} />
              ))}
            </Fragment>
          ))}
          {left > 0 && (
            <button type="button" className="small-button" onClick={() => setShown(shown + ENTRIES_AT_ONCE)}>
              {SPEC_TEXT.more(Math.min(left, ENTRIES_AT_ONCE), left)}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

const Runs = ({ text }: { text: DocxText }) => (
  <>{typeof text === "string" ? text : text.map((run, index) => (typeof run !== "string" && run.bold ? <strong key={index}>{run.text}</strong> : <Fragment key={index}>{plainOf([run])}</Fragment>))}</>
);

function Block({ block }: { block: MarkdownBlock }) {
  switch (block.kind) {
    case "heading":
      return block.level < 4 ? <h3>{plainOf(block.text)}</h3> : <h4>{plainOf(block.text)}</h4>;
    case "paragraph":
      return (
        <p>
          <Runs text={block.text} />
        </p>
      );
    case "list":
      return (
        <ul>
          {block.items.map((item, index) => (
            <li key={index}>
              <Runs text={item} />
            </li>
          ))}
        </ul>
      );
    case "table":
      return (
        <div className="export-table">
          <table>
            <thead>
              <tr>
                {block.head.map((cell, index) => (
                  <th key={index} scope="col">
                    {plainOf(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, index) => (
                <tr key={index}>
                  {row.map((cell, at) => (
                    <td key={at}>{plainOf(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "quote":
      return (
        <figure className="spec__note" aria-label={block.head}>
          <figcaption className="spec__mark spec__mark--note">{block.head}</figcaption>
          <blockquote>{block.text}</blockquote>
        </figure>
      );
    case "pageBreak":
      return null;
  }
}
