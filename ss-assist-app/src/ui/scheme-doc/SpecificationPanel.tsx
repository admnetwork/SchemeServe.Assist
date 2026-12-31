import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import type { OpenScheme } from "../../domain/chat/tool";
import type { DocxRun, DocxText } from "../../domain/office/docx";
import { plainOf, type MarkdownBlock } from "../../domain/office/markdown";
import { BUILD_TEXT, buildVersion } from "../../domain/scheme-doc/build-layout";
import { countText, INTERNAL_TEXT, itemPlace, LAYER_TEXT, sectionTitle, VERSION_TEXT, type NotePlace, type Specification, type SpecEntry, type SpecSection } from "../../domain/scheme-doc/document";
import type { SummaryItem } from "../../domain/scheme-doc/summary";
import { readSchemeAgainQuestion } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import { EnvTag } from "../EnvTag";
import { Chevron } from "../icons";
import { focusTitle, PanelHeader } from "../parts/PanelHeader";
import { ViewButton } from "../parts/FileViewer";
import { LeaveBox } from "../parts/LeaveBox";
import { WorkingLine } from "../parts/WorkingLine";
import { plural } from "../text";
import { useUnsent, type ReportUnsent } from "../useUnsent";
import "../bundle/export.css";
import { decisionOf } from "../../domain/scheme-doc/other-insurer-check";
import { titlesOfItems } from "../../domain/scheme-doc/summary-section";
import type { SpecificationOff } from "../../jobs/off";
import { AskContext, useFocusBack, type Asker, type Guard } from "./ask-first";
import { BuildList } from "./BuildList";
import { goToOpen, hasInsurerDecisions, INSURER_TEXT, InsurerChoices, InsurerReview, InsurerWaits, InsurerWords, OpenCount, WarningChoice } from "./InsurerPart";
import "./specification.css";
import { SUMMARY_TEXT, SummaryPart } from "./SummaryPart";
import { useSpecification } from "./useSpecification";
import { useSummary } from "./useSummary";
import { useInsurerFile, useInsurerVersion } from "./useInsurerVersion";

// The product specification of the open scheme, for the internal reader (slice 13 Task 32), for one insurer (Task 34), or for the build of slice 11 (Task 35). The person reads the scheme, reads the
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
  off: {
    work: "Other work of the page runs now. You can read the scheme when it ends.",
    note: "Assist saves a note now. You can read the scheme when the save ends.",
    export: "The export reads the scheme now. You can read the scheme when the export ends its read.",
  } satisfies Record<SpecificationOff, string>,
  print: "To print, or to make a PDF, download the DOCX. This page shows only a part.",
  making: "Assist makes the file.",
  markdown: "Download Markdown",
  docx: "Download DOCX",
  view: { md: "View Markdown", docx: "View DOCX" },
  done: (name: string) => `Assist made the file ${name}. Look in your downloads.`,
  toGaps: "See the gaps",
  askKeep: "Keep the summary",
  noteLine: ({ author, date, sectionTitle: section }: NotePlace) => `${author === "" ? "" : `, by ${author}`}, ${date}, in “${section}”`,
  // left is the number of the items of the section that do not show. The rows of the last item can also be left.
  more: (left: number, total: number, unit?: string) => (left === 0 ? "Show more rows" : `Show more: ${left} of ${countText(total, unit)} left`),
} as const;

// What a section shows at first, and with each press of its button: at most this number of entries, and about this number of lines.
export const ENTRIES_AT_ONCE = 50;
export const LINES_AT_ONCE = 1_000;

const linesOf = ({ blocks }: SpecEntry): number => blocks.reduce((sum, block) => sum + (block.kind === "table" ? block.rows.length : block.kind === "list" ? block.items.length : 1), 0);

// The place after the last entry of the next part.
export function nextPart(entries: readonly SpecEntry[], from: number): number {
  let lines = 0;
  let to = from;
  while (to < entries.length && to - from < ENTRIES_AT_ONCE) {
    lines += linesOf(entries[to]);
    if (to > from && lines > LINES_AT_ONCE) break;
    to += 1;
  }
  return to;
}

// Where the person wants to go: a section, the note in one entry of it, or the head of the entry (isItem). Each press makes a new one.
type Goal = { section: SpecSection["id"]; entry?: number; isItem?: boolean };

const READERS = ["internal", "insurer", "build"] as const;

export type SpecificationPanelProps = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  scheme: OpenScheme;
  // Why the read is off now.
  off?: SpecificationOff;
  // Told while a read runs, and while the document waits for its first download.
  onUnsent?: ReportUnsent;
};

export function SpecificationPanel({ session, fetch, onSessionEnded, scheme, off, onUnsent }: SpecificationPanelProps) {
  const { state, file, read, cancel, save, view, clearFile, isUnsent } = useSpecification({ session, fetch, onSessionEnded, scheme, off });
  const root = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusBack = useFocusBack(root);
  const [goal, setGoal] = useState<Goal>();
  const internal = state.status === "ready" ? state.document : undefined;
  const version = useInsurerVersion(internal);
  const isBuild = version.choices.reader === "build";
  const build = useMemo(() => (isBuild && internal !== undefined ? buildVersion(internal) : undefined), [isBuild, internal]);
  // Undefined for an insurer reader until the person picks the insurer. The summary takes the facts of the document that shows, and no others.
  // The build version has no summary, so it gives no facts.
  const facts = isBuild ? undefined : version.isInsurer ? version.own?.version.facts : internal?.facts;
  const summary = useSummary({ session, fetch, onSessionEnded, facts: facts?.facts, isBlocked: version.open > 0 });
  const insurerFile = useInsurerFile(version, summary.summary);
  const fileNow = useRef(insurerFile?.document);
  fileNow.current = insurerFile?.document;
  const insurerInput = insurerFile && { ...insurerFile, isNow: () => fileNow.current === insurerFile.document };
  const shown = build?.document ?? (version.isInsurer ? insurerFile?.shown : internal);
  const waits = (insurerFile?.waits.length ?? 0) > 0;
  const isEmpty = build?.questions === 0;
  const edits = summary.summary?.sentences.filter(({ isEdited }) => isEdited).length ?? 0;
  const isWriting = summary.run?.status === "working";
  // A change of the reader, the insurer, a note, the rating values, or an item that the person leaves out gives other facts, so it drops the summary.
  const [pending, setPending] = useState<{ make: () => void; asker: Asker; losesDecisions: boolean; losesSummary: boolean }>();
  const answer = (change?: () => void) => {
    if (pending) focusBack(pending.asker.control);
    setPending(undefined);
    change?.();
  };
  // A summary costs time and money, so a change asks also when it has no edits. The question stays until the person answers. A question that
  // goes away by itself moves the focus, and the next key then makes the change.
  const hasSummary = isWriting || summary.run?.units.some(({ answer }) => answer !== null) === true;
  const hasNow = useRef(hasSummary);
  hasNow.current = hasSummary;
  // The last change dropped a summary. The line stays until a new run or a download.
  const [dropped, setDropped] = useState(false);
  if (dropped && (hasSummary || file.kind === "done")) setDropped(false);
  const askText = isWriting || edits > 0 ? [isWriting && INSURER_TEXT.askRun, edits > 0 && INSURER_TEXT.ask(edits)].filter(Boolean).join(" ") : hasSummary ? INSURER_TEXT.askDone : INSURER_TEXT.askNone;
  const pendingText = pending && [pending.losesDecisions && INSURER_TEXT.askDecisions, pending.losesSummary && askText].filter(Boolean).join(" ");
  const guard: Guard = (alters, change, asker, losesDecisions = false) => {
    const make = () => {
      setPending(undefined);
      if (alters) {
        setGoal(undefined);
        clearFile();
      }
      change();
    };
    const drop = () => {
      make();
      // The run can end with no answer while the question is open.
      setDropped(hasNow.current);
    };
    if (losesDecisions || (alters && hasSummary)) setPending({ make: drop, asker, losesDecisions, losesSummary: alters && hasSummary });
    else make();
  };
  const goTo = ({ kind, source }: SummaryItem) => {
    const place = shown === undefined ? undefined : itemPlace(shown, source);
    if (place) setGoal({ ...place, isItem: kind !== "note" });
  };
  const readScheme = () => {
    setPending(undefined);
    setDropped(false);
    // The next document does not have the places of this one.
    setGoal(undefined);
    void read();
  };
  const leaving = useLeave();
  const offNow = useRef(off);
  offNow.current = off;
  // A download has the summary with its edits. No download has the decisions for one insurer.
  const isDownloaded = !isWriting && !isUnsent(summary.summary, insurerFile?.document ?? build?.document);
  const readQuestion = readSchemeAgainQuestion({ summary: hasSummary && !isDownloaded ? { edits, running: isWriting } : undefined, decisions: hasInsurerDecisions(version.choices) });
  const askRead = () =>
    leaving.ask(internal && readQuestion, () => {
      // Other work can start while the question is open.
      if (offNow.current !== undefined) return;
      // "Read again" is off during the read, so it cannot keep the focus.
      if (internal && readQuestion) focusTitle(heading.current);
      readScheme();
    });
  const isReading = state.status === "reading";
  useUnsent((!isEmpty && isUnsent(summary.summary, insurerFile?.document ?? build?.document)) || isWriting, onUnsent);
  useEffect(() => focusTitle(heading.current), []);
  // Cancel goes away at the end of the read. When it had the focus, the focus goes to the title.
  const wasReading = useRef(false);
  useEffect(() => {
    if (wasReading.current && !isReading && document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
    wasReading.current = isReading;
  }, [isReading]);
  const readOff = off !== undefined || isReading;
  const warningOf = (key: string) => insurerFile?.warnings.find((match) => match.key.startsWith(`warning:sentence:${key}\n`));
  const summaryPart = shown !== undefined && !isBuild && (
    <SummaryPart
      state={summary}
      insurer={shown.forInsurer?.name}
      hasGaps={shown.gapLine !== undefined}
      allRules={shown.facts.counts.rules !== null}
      titles={insurerFile && titlesOfItems(shown.facts.facts)}
      blocked={version.open > 0 ? INSURER_TEXT.waitsSummary(version.open) : undefined}
      mark={insurerFile && <OpenCount count={insurerFile.openWarnings} />}
      reviewOf={
        insurerFile &&
        (({ key }) => {
          const match = warningOf(key);
          const isLeft = insurerFile.leftSentences.has(key);
          return {
            isLeft,
            isDecided: isLeft || (match !== undefined && decisionOf(match, version.choices.decisions) !== undefined),
            choice: match && <WarningChoice match={match} out={insurerFile.outs.get(match.key)} state={version} />,
          };
        })
      }
      onGo={goTo}
    />
  );
  return (
    <article ref={root} className="proposal export-panel spec" data-clarity-mask="true">
      <PanelHeader>
        <h1 ref={heading} className="proposal__title" tabIndex={-1}>
          {SPEC_TEXT.title} of {scheme.name || `scheme ${scheme.schemeId}`}: no proposal open
        </h1>
        <EnvTag environment={session.identity.environment} />
      </PanelHeader>
      <LeaveBox leaving={leaving} onNoOpener={() => focusTitle(heading.current)} />
      {state.status !== "ready" && <p className="compare__lead">{SPEC_TEXT.lead}</p>}
      <p className="export-panel__flag">{SPEC_TEXT.readOnly}</p>
      <p className="compare__note">
        Version: {VERSION_TEXT[scheme.version]}. Reader: {isBuild ? BUILD_TEXT.reader : `${version.isInsurer ? (version.own?.version.insurer.name ?? INSURER_TEXT.readers.insurer) : INSURER_TEXT.readers.internal}.`}
      </p>
      <div className="export-row">
        <button type="button" className={state.status === "ready" ? "small-button" : "primary-button primary-button--small"} data-control="read" disabled={readOff} aria-disabled={readOff} onClick={askRead}>
          {state.status === "ready" ? SPEC_TEXT.again : SPEC_TEXT.read}
        </button>
        {isReading && (
          <button type="button" className="small-button" onClick={cancel}>
            {SPEC_TEXT.cancel}
          </button>
        )}
      </div>
      {off && <p className="compare__note">{SPEC_TEXT.off[off]}</p>}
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
      {internal !== undefined && (
        <AskContext.Provider value={pending && { ...pending.asker, text: pendingText!, yes: pending.losesSummary ? INSURER_TEXT.askChange : INSURER_TEXT.askInsurer, no: pending.losesSummary ? SPEC_TEXT.askKeep : INSURER_TEXT.askInsurerKeep, onYes: () => answer(pending.make), onNo: () => answer() }}>
          <InsurerChoices state={version} guard={guard} readers={READERS} texts={INSURER_TEXT} />
          {insurerFile !== undefined && <InsurerReview key={version.choices.insurerId} state={version} file={insurerFile} guard={guard} />}
        </AskContext.Provider>
      )}
      {shown !== undefined && (
        <>
          {/* For an insurer, the summary and the words come before the downloads, because each one can hold back the file. */}
          {insurerFile !== undefined && (
            <>
              {summaryPart}
              <InsurerWords state={version} file={insurerFile} />
            </>
          )}
          {shown.gapLine !== undefined && (
            <div className="spec__gap-line">
              <strong>{shown.gapLine}</strong>
              <button type="button" className="spec__link" onClick={() => setGoal({ section: "gaps" })}>
                {SPEC_TEXT.toGaps}
              </button>
            </div>
          )}
          <div className={insurerFile === undefined ? "spec__send" : "spec__send spec__send--stays"}>
            {!isBuild && !version.isInsurer && <p className="export-panel__flag export-panel__flag--warning">{INTERNAL_TEXT}</p>}
            <div className="export-row">
              {(["md", "docx"] as const).map((extension) => (
                <button
                  key={extension}
                  type="button"
                  className={extension === "docx" ? "primary-button primary-button--small" : "small-button"}
                  disabled={isWriting || waits || isEmpty}
                  // A button that is off loses the focus. So this one stays on while Assist makes the file, and a press then does nothing.
                  aria-disabled={file.kind === "making" || undefined}
                  aria-describedby={isWriting ? "spec-no-file" : waits ? "spec-waits" : undefined}
                  onClick={() => file.kind !== "making" && void save(extension, summary.summary, insurerInput, build)}
                >
                  {extension === "md" ? SPEC_TEXT.markdown : SPEC_TEXT.docx}
                </button>
              ))}
              {/* It has the same checks as the downloads. */}
              {(["md", "docx"] as const).map((extension) => (
                <ViewButton
                  key={extension}
                  label={SPEC_TEXT.view[extension]}
                  file={() => view(extension, summary.summary, insurerInput, build)}
                  disabled={isWriting || waits || isEmpty}
                  describedBy={isWriting ? "spec-no-file" : waits ? "spec-waits" : undefined}
                />
              ))}
            </div>
            {dropped && <p role="status" className="spec__warning">{INSURER_TEXT.dropped}</p>}
            {isWriting && (
              <p id="spec-no-file" className="compare__note">
                {SUMMARY_TEXT.noFile}
              </p>
            )}
            {insurerFile !== undefined && waits && <InsurerWaits id="spec-waits" file={insurerFile} onGo={(wait) => goToOpen(root, wait)} />}
            {file.kind === "failed" ? (
              <p role="alert" className="compare__status compare__status--failed">
                {file.text}
              </p>
            ) : (
              <p role="status" className="compare__note">
                {file.kind === "making" ? SPEC_TEXT.making : file.kind === "done" ? SPEC_TEXT.done(file.name) : ""}
              </p>
            )}
          </div>
          <p className="compare__note">{isBuild ? BUILD_TEXT.again : SPEC_TEXT.againNote}</p>
          <p className="compare__note">{isBuild ? BUILD_TEXT.filesNote : SPEC_TEXT.print}</p>
          {insurerFile === undefined && summaryPart}
          <Document key={shown.forInsurer?.name ?? version.choices.reader} document={shown} goal={goal} onGo={setGoal} buildList={build && <BuildList build={build} />} />
        </>
      )}
    </article>
  );
}

const OPEN_AT_START: ReadonlySet<SpecSection["id"]> = new Set(["scheme", "note-list", "gaps", "build", "build-limits"]);

function Document({ document: { sections, notes, forInsurer, layers: ofBuild }, goal, onGo, buildList }: { document: Specification; goal?: Goal; onGo: (goal: Goal) => void; buildList?: ReactNode }) {
  const layers = ofBuild ?? forInsurer?.layers ?? LAYER_TEXT;
  return (
    <>
      {/* Each part has the name of its mark only. */}
      <div className="spec__layers">
        {[...new Set(sections.map(({ layer }) => layer))].map((layer) => (
          <p key={layer} className="spec__layer">
            <span className={`spec__mark spec__mark--${layer}`}>{layers[layer].name}</span> {layers[layer].what}
          </p>
        ))}
      </div>
      {sections.map((section) => (
        <Section key={section.id} section={section} mark={layers[section.layer].name} goal={goal?.section === section.id ? goal : undefined} actions={section.id === "build-limits" ? buildList : undefined}>
          {section.id === "note-list" && notes.length > 0 ? <NoteList notes={notes} onGo={onGo} /> : undefined}
        </Section>
      ))}
    </>
  );
}

// The list of the files is a table. On the page, each line goes to its note.
const NoteList = ({ notes, onGo }: { notes: readonly NotePlace[]; onGo: (goal: Goal) => void }) => (
  <ul>
    {notes.map((note, index) => (
      <li key={index}>
        <button type="button" className="spec__link" onClick={() => onGo({ section: note.section, entry: note.entry })}>
          {note.item}
        </button>
        {SPEC_TEXT.noteLine(note)}
      </li>
    ))}
  </ul>
);

// children take the place of the entries. actions stand before them.
function Section({ section, mark, goal, actions, children }: { section: SpecSection; mark: string; goal?: Goal; actions?: ReactNode; children?: ReactNode }) {
  const { id, title, layer, unit, lead, entries } = section;
  const bodyId = useId();
  const [isOpen, setIsOpen] = useState(OPEN_AT_START.has(id));
  // A section about the document always shows in full, so no gap is out of sight.
  const [shown, setShown] = useState(() => (layer === "about" ? entries.length : nextPart(entries, 0)));
  const [reached, setReached] = useState<Goal>();
  const box = useRef<HTMLElement>(null);
  // The section opens in the same render, so the effect below finds the note.
  if (goal !== undefined && goal !== reached) {
    setReached(goal);
    setIsOpen(true);
    let to = shown;
    while (goal.entry !== undefined && to <= goal.entry && to < entries.length) to = nextPart(entries, to);
    setShown(to);
  }
  useEffect(() => {
    if (goal === undefined) return;
    const toggle = box.current?.querySelector<HTMLElement>(".spec__toggle");
    const place = goal.entry === undefined ? toggle : (box.current?.querySelector<HTMLElement>(`[${goal.isItem ? "data-item" : "data-entry"}="${goal.entry}"]`) ?? toggle);
    // jsdom has no scrollIntoView.
    place?.scrollIntoView?.({ block: goal.entry === undefined ? "start" : "center" });
    place?.focus({ preventScroll: true });
  }, [goal]);
  // The button goes away with its last part. The focus then goes to the first new entry with a head, or to the title.
  const [lastFrom, setLastFrom] = useState<number>();
  const showMore = () => {
    const next = nextPart(entries, shown);
    if (next === entries.length) setLastFrom(shown);
    setShown(next);
  };
  useEffect(() => {
    if (lastFrom === undefined) return;
    const heads = [...(box.current?.querySelectorAll<HTMLElement>("[data-item]") ?? [])];
    (heads.find(({ dataset }) => Number(dataset.item) >= lastFrom) ?? box.current?.querySelector<HTMLElement>(".spec__toggle"))?.focus();
  }, [lastFrom]);
  const itemsIn = (part: readonly SpecEntry[]) => part.reduce((sum, { items }) => sum + items, 0);
  return (
    <section ref={box} className="export-card" aria-label={title}>
      <div className="spec__head">
        <h2 className="export-card__title">
          <button type="button" className="spec__toggle" aria-expanded={isOpen} aria-controls={isOpen ? bodyId : undefined} onClick={() => setIsOpen(!isOpen)}>
            <Chevron open={isOpen} />
            {sectionTitle(section)}
          </button>
        </h2>
        <span className={`spec__mark spec__mark--${layer}`}>{mark}</span>
      </div>
      {lead !== undefined && <p>{lead}</p>}
      {isOpen && actions}
      {isOpen && children && (
        <div id={bodyId} className="spec__body">
          {children}
        </div>
      )}
      {isOpen && !children && (
        <div id={bodyId} className="spec__body">
          {entries.slice(0, shown).map(({ blocks }, index) => (
            <Fragment key={index}>
              {blocks.map((block, at) => (
                <Block key={at} block={block} entry={index} />
              ))}
            </Fragment>
          ))}
          {shown < entries.length && (
            <button type="button" className="small-button" onClick={showMore}>
              {SPEC_TEXT.more(itemsIn(entries.slice(shown)), itemsIn(entries), unit)}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Run({ run }: { run: DocxRun }) {
  if (typeof run === "string") return <>{run}</>;
  if (run.isRaw) return <small className="spec__raw">{run.text}</small>;
  return run.bold ? <strong>{run.text}</strong> : <>{run.text}</>;
}

const Runs = ({ text }: { text: DocxText }) => <>{typeof text === "string" ? text : text.map((run, index) => <Run key={index} run={run} />)}</>;

// entry is the place of the block in its section, so that a link finds the frame of a note or the head of an item.
function Block({ block, entry }: { block: MarkdownBlock; entry: number }) {
  switch (block.kind) {
    case "heading":
      return block.level < 4 ? (
        <h3 data-item={entry} tabIndex={-1}>
          {plainOf(block.text)}
        </h3>
      ) : (
        <h4 data-item={entry} tabIndex={-1}>
          {plainOf(block.text)}
        </h4>
      );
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
        <figure className="spec__note" aria-label={block.head} data-entry={entry} tabIndex={-1}>
          <figcaption>{block.head}</figcaption>
          <blockquote>{block.text}</blockquote>
        </figure>
      );
    case "pageBreak":
      return null;
  }
}
