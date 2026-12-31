import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { FetchLike } from "../../client/auth";
import type { Session } from "../../client/session";
import type { OpenScheme } from "../../domain/chat/tool";
import { VERSION_TEXT, type Specification } from "../../domain/scheme-doc/document";
import { XLSX_MIME } from "../../domain/office/xlsx-write";
import { notShown, xlsxTexts } from "../../domain/scheme-doc/other-insurer-check";
import { fixedTableTexts, insurerTables, internalTables, SHEET_NAME, TABLE_SHEETS, tablesVersion, tableTexts, tablesXlsx, type SchemeTables, type TableSheet } from "../../domain/scheme-doc/tables";
import { fileDocument, type FileDocument } from "../../domain/office/file-document";
import { downloadFile } from "../../jobs/download";
import { readSchemeAgainQuestion } from "../../jobs/leave";
import { useLeave } from "../../jobs/useLeave";
import "../bundle/export.css";
import { EnvTag } from "../EnvTag";
import { ViewButton } from "../parts/FileViewer";
import { LeaveBox } from "../parts/LeaveBox";
import { focusTitle, PanelHeader } from "../parts/PanelHeader";
import { WorkingLine } from "../parts/WorkingLine";
import { pageWork } from "../synthetic/page-work";
import { useUnsent, type ReportUnsent } from "../useUnsent";
import type { SpecificationOff } from "../../jobs/off";
import { AskContext, useFocusBack, type Asker, type Guard } from "./ask-first";
import { goToOpen, hasInsurerDecisions, INSURER_TEXT, InsurerChoices, InsurerReview, InsurerWaits, InsurerWords, type ChoiceTexts } from "./InsurerPart";
import "./specification.css";
import { SPEC_TEXT } from "./SpecificationPanel";
import { SPEC_ERROR, useSpecification, type FileState } from "./useSpecification";
import { useInsurerOutput, useOutputFile, type InsurerOutput } from "./useInsurerVersion";

// The scheme tables of the open scheme as one Excel file (slice 13 Task 46). The read is that of the product specification. The choices, the
// decisions, and the check for one insurer are those of Task 34. The panel only reads, so it shows on each environment. Nothing goes to a model.

// The readers of the product specification can be more. Here, each one that is not "insurer" would give the data of all insurers.
const READERS = ["internal", "insurer"] as const;

const CHOICES: ChoiceTexts<(typeof READERS)[number]> = {
  who: "Which insurers does the file have?",
  readers: { internal: "All insurers", insurer: "One insurer" },
  before: "Pick the insurer. Then you can check the file and download it.",
  lead: "The file has the items of this insurer and the items for each insurer. All other items stay out. The file has new numbers in place of the ids of SchemeServe. Read the whole file before you send it.",
  drops: "Below, “the document” means the Excel file. The check reads each sheet, also a sheet that you do not pick. The choices and the decisions here are apart from those of “Product specification”.",
  valuesNote: "The file has no sheet of the ratings or the charges. The answer Yes adds the rules that have a figure of the price, such as a fee or a commission.",
};

export const TABLES_TEXT = {
  title: "Export tables",
  which: "Use this panel to filter the scheme in Excel, “Product specification” for a document to read or for the build of a new scheme, and “Export” for the files that copy the scheme to another environment.",
  internal: "This file is internal. Do not send it to an insurer or a broker.",
  eachSheet: "The check reads each sheet, also a sheet that you did not pick.",
  lead: "Assist reads the scheme and makes one Excel file, with a filter on each sheet. You can find an item of one sheet in another sheet by its id.",
  readOnly: "This panel only reads. It writes nothing to SchemeServe, and Assist keeps no copy of the file.",
  cancelled: "You cancelled the read. Assist made no file.",
  sheets: "Sheets",
  sheetsNote: "The sheet About is always there. It has the counts, the gaps, and the time of the read.",
  notesNote: "For one insurer, the sheet Notes is there only when you pick a note below.",
  pickOne: "Pick at least one sheet.",
  download: "Download Excel file",
  view: "View Excel file",
  about: "About this file",
  aboutNote: "This is the sheet About of the file.",
  againNote: "The file has the scheme at the time of the read. After a change or a new note, read the scheme again. A new read starts with “All insurers” and drops your decisions.",
  who: CHOICES.who,
  readers: CHOICES.readers,
  values: CHOICES.valuesNote,
  failed: (reason: string) => `Assist could not make the Excel file. ${reason}`,
} as const;

// The hook compares the output by its reference.
const OUTPUT: InsurerOutput<SchemeTables> = { make: insurerTables, fixed: fixedTableTexts, texts: tableTexts, only: tablesVersion, hasRatings: false };
const noSummary = (tables: SchemeTables): SchemeTables => tables;
const NO_FILE: FileState = { kind: "none" };

export type TablesPanelProps = {
  session: Session;
  fetch: FetchLike;
  onSessionEnded: () => void;
  scheme: OpenScheme;
  // Why the read is off now.
  off?: SpecificationOff;
  // Told while a read runs, and while the tables wait for their first download.
  onUnsent?: ReportUnsent;
};

export function TablesPanel({ session, fetch, onSessionEnded, scheme, off, onUnsent }: TablesPanelProps) {
  const { state, read, cancel } = useSpecification({ session, fetch, onSessionEnded, scheme, off });
  const id = useId();
  const root = useRef<HTMLElement>(null);
  const focusBack = useFocusBack(root);
  const [pending, setPending] = useState<{ make: () => void; asker: Asker }>();
  const heading = useRef<HTMLHeadingElement>(null);
  const [picked, setPicked] = useState<readonly TableSheet[]>(TABLE_SHEETS);
  const document = state.status === "ready" ? state.document : undefined;
  const version = useInsurerOutput(document, OUTPUT);
  const insurerFile = useOutputFile(version, undefined, noSummary);
  const own = version.own?.version;
  const hasValues = version.choices.ratingValues === true;
  // What goes in the file. The check of one insurer reads each sheet, and this has only the sheets that the person picked.
  const tables = useMemo(() => {
    if (document === undefined) return undefined;
    if (version.choices.reader === "internal") return internalTables(document.facts, document.made, picked);
    return own && insurerTables(own, document.made, hasValues, document.facts, picked);
  }, [document, version.choices.reader, own, hasValues, picked]);
  const { file, save, view, clearFile, isDownloaded } = useTablesFile(document, tables, insurerFile);
  const isReading = state.status === "reading";
  useUnsent(isReading || (document !== undefined && !isDownloaded), onUnsent);

  useEffect(() => focusTitle(heading.current), []);
  // Cancel goes away at the end of the read. When it had the focus, the focus goes to the title.
  const wasReading = useRef(false);
  useEffect(() => {
    if (wasReading.current && !isReading && window.document.activeElement === window.document.body) heading.current?.focus({ preventScroll: true });
    wasReading.current = isReading;
  }, [isReading]);

  // The tables have no summary. So only another insurer drops the work of the person.
  const guard: Guard = (_alters, change, asker, losesDecisions) => {
    const make = () => {
      setPending(undefined);
      clearFile();
      change();
    };
    if (losesDecisions) setPending({ make, asker });
    else make();
  };
  const answer = (change?: () => void) => {
    if (pending) focusBack(pending.asker.control);
    setPending(undefined);
    change?.();
  };
  const toggle = (sheet: TableSheet) => {
    clearFile();
    setPicked((old) => TABLE_SHEETS.filter((one) => (one === sheet ? !old.includes(one) : old.includes(one))));
  };
  const leaving = useLeave();
  const offNow = useRef(off);
  offNow.current = off;
  const question = document && readSchemeAgainQuestion({ decisions: hasInsurerDecisions(version.choices) });
  const askRead = () =>
    leaving.ask(question, () => {
      // Other work can start while the question is open.
      if (offNow.current !== undefined) return;
      // "Read again" is off during the read, so it cannot keep the focus.
      if (question) focusTitle(heading.current);
      setPending(undefined);
      void read();
    });
  const readOff = off !== undefined || isReading;
  const waits = (insurerFile?.waits.length ?? 0) > 0;
  const isEmpty = picked.length === 0;
  return (
    <article ref={root} className="proposal export-panel spec" data-clarity-mask="true">
      <PanelHeader>
        <h1 ref={heading} className="proposal__title" tabIndex={-1}>
          {TABLES_TEXT.title} of {scheme.name || `scheme ${scheme.schemeId}`}: no proposal open
        </h1>
        <EnvTag environment={session.identity.environment} />
      </PanelHeader>
      <LeaveBox leaving={leaving} onNoOpener={() => focusTitle(heading.current)} />
      <p className="compare__lead">{TABLES_TEXT.which}</p>
      {document === undefined && <p className="compare__lead">{TABLES_TEXT.lead}</p>}
      <p className="export-panel__flag">{TABLES_TEXT.readOnly}</p>
      <p className="compare__note">Version: {VERSION_TEXT[scheme.version]}.</p>
      <div className="export-row">
        <button type="button" className={document === undefined ? "primary-button primary-button--small" : "small-button"} disabled={readOff} aria-disabled={readOff} onClick={askRead}>
          {document !== undefined ? SPEC_TEXT.again : SPEC_TEXT.read}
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
          {TABLES_TEXT.cancelled}
        </p>
      )}
      {state.status === "failed" && (
        <p role="alert" className="compare__status compare__status--failed">
          {state.text}
        </p>
      )}
      {document !== undefined && (
        <AskContext.Provider value={pending && { ...pending.asker, text: INSURER_TEXT.askDecisions, yes: INSURER_TEXT.askInsurer, no: INSURER_TEXT.askInsurerKeep, onYes: () => answer(pending.make), onNo: () => answer() }}>
          <section className="export-card" aria-label={TABLES_TEXT.sheets}>
            <fieldset className="spec__choices">
              <legend>{TABLES_TEXT.sheets}</legend>
              {TABLE_SHEETS.map((sheet) => (
                <label key={sheet} className="spec__choice">
                  <input type="checkbox" checked={picked.includes(sheet)} onChange={() => toggle(sheet)} /> {SHEET_NAME[sheet]}
                </label>
              ))}
              <p className="compare__note">{TABLES_TEXT.sheetsNote}</p>
              {version.isInsurer && <p className="compare__note">{TABLES_TEXT.notesNote}</p>}
            </fieldset>
          </section>
          <InsurerChoices state={version} guard={guard} readers={READERS} texts={CHOICES} />
          {insurerFile !== undefined && (
            <>
              <InsurerReview key={version.choices.insurerId} state={version} file={insurerFile} guard={guard} />
              <InsurerWords state={version} file={insurerFile} />
            </>
          )}
        </AskContext.Provider>
      )}
      {tables !== undefined && (
        <>
          {tables.gapLine !== undefined && (
            <div className="spec__gap-line">
              <strong>{tables.gapLine}</strong>
            </div>
          )}
          <div className={insurerFile === undefined ? "spec__send" : "spec__send spec__send--stays"}>
            {!version.isInsurer && <p className="export-panel__flag export-panel__flag--warning">{TABLES_TEXT.internal}</p>}
            <div className="export-row">
              <button
                type="button"
                className="primary-button primary-button--small"
                disabled={waits || isEmpty}
                // A button that is off loses the focus. So it stays on while Assist makes the file, and a press then does nothing.
                aria-disabled={file.kind === "making" || undefined}
                aria-describedby={isEmpty ? `${id}-pick` : waits ? `${id}-waits` : undefined}
                onClick={() => void save()}
              >
                {TABLES_TEXT.download}
              </button>
              <ViewButton label={TABLES_TEXT.view} file={view} disabled={waits || isEmpty} describedBy={isEmpty ? `${id}-pick` : waits ? `${id}-waits` : undefined} />
            </div>
            {isEmpty && (
              <p id={`${id}-pick`} className="spec__warning">
                {TABLES_TEXT.pickOne}
              </p>
            )}
            {insurerFile !== undefined && waits && <InsurerWaits id={`${id}-waits`} file={insurerFile} onGo={(wait) => goToOpen(root, wait)} more={picked.length < TABLE_SHEETS.length ? TABLES_TEXT.eachSheet : undefined} />}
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
          <p className="compare__note">{TABLES_TEXT.againNote}</p>
          <About tables={tables} />
        </>
      )}
    </article>
  );
}

// The sheet About, so that the person sees the counts and the gaps before the download.
function About({ tables: { sheets } }: { tables: SchemeTables }) {
  const { head, rows } = sheets[0]!;
  return (
    <section className="export-card" aria-label={TABLES_TEXT.about}>
      <h2 className="export-card__title">{TABLES_TEXT.about}</h2>
      <p className="compare__note">{TABLES_TEXT.aboutNote}</p>
      <div className="export-table spec__about">
        <table>
          <thead>
            <tr>
              {head.map((cell) => (
                <th key={cell} scope="col">
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index}>
                {row.map((cell, at) => (
                  <td key={at}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type InsurerCheck = Pick<NonNullable<ReturnType<typeof useOutputFile<SchemeTables>>>, "search" | "kept" | "waits">;

// The file that the person downloads. document is that of the last read. tables and insurer have what shows now.
function useTablesFile(document: Specification | undefined, tables: SchemeTables | undefined, insurer: InsurerCheck | undefined) {
  const [state, setState] = useState<{ document?: Specification; file: FileState }>({ file: NO_FILE });
  // The line about the last file is not about the tables of a new read.
  const file = state.document === document ? state.file : NO_FILE;
  const [downloaded, setDownloaded] = useState<Specification>();
  const making = useRef(false);
  const now = useRef({ tables, insurer });
  now.current = { tables, insurer };
  const isClosed = useRef(false);
  useEffect(() => {
    isClosed.current = false;
    return () => {
      isClosed.current = true;
    };
  }, []);
  const show = (next: FileState) => setState({ document, file: next });
  // Makes the file, and gives it to one action: the download or the viewer. The checks are the same for the two.
  const make = async (use: (tables: SchemeTables, bytes: Uint8Array) => void) => {
    if (tables === undefined || making.current || (insurer !== undefined && insurer.waits.length > 0)) return;
    making.current = true;
    show({ kind: "making" });
    try {
      // The page can paint before the writer takes the time.
      await pageWork.pause();
      if (isClosed.current) return;
      // The person made another choice, or a new read started. A file of the old choice must not go out.
      const check = now.current.insurer;
      if (now.current.tables !== tables || (check !== undefined && check.waits.length > 0)) return show(NO_FILE);
      const bytes = tablesXlsx(tables);
      // The last look at the text of the finished file, before it leaves the page.
      const names = check === undefined ? [] : notShown(check.search, check.kept, [tables.fileName, ...xlsxTexts(bytes)]);
      if (names.length > 0) return show({ kind: "failed", text: SPEC_ERROR.notShown(names.join(", ")) });
      use(tables, bytes);
    } catch (error) {
      console.error("Assist export tables:", error);
      show({ kind: "failed", text: TABLES_TEXT.failed(error instanceof Error ? error.message : "") });
    } finally {
      making.current = false;
    }
  };
  const save = () =>
    make(({ fileName }, bytes) => {
      downloadFile(fileName, bytes, XLSX_MIME);
      show({ kind: "done", name: fileName });
      setDownloaded(document);
    });
  // The tables still wait for their download. The line about an earlier download stays.
  const view = async (): Promise<FileDocument | undefined> => {
    let made: FileDocument | undefined;
    const before = file.kind === "done" ? file : NO_FILE;
    await make(({ fileName }, bytes) => {
      made = fileDocument({ name: fileName, type: XLSX_MIME, content: bytes, place: "export-tables" });
      show(before);
    });
    return made;
  };
  const clearFile = () => setState((old) => (old.file.kind === "making" ? old : { file: NO_FILE }));
  return { file, save, view, clearFile, isDownloaded: document !== undefined && downloaded === document };
}
