import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { bytesOf, firstPart, isLoaded, type FileDocument } from "../../domain/office/file-document";
import { downloadFile } from "../../jobs/download";
import { sizeText } from "../../jobs/export/words";
import { MarkdownFile } from "../chat/Markdown";
import { leavesCellsOut, MAX_COLUMNS, readBlocks } from "../chat/markdown-blocks";

// The shared viewer of a file that Assist made or read (slice 19 Task 25). The kind of the file selects its view. A Markdown
// file has two tabs. Another file has its name, size, and type. The viewer makes no request, writes nothing, and stores
// nothing. The file stays in the React state of the button that opened the viewer.
// The viewer is a modal dialog of the browser, so the page under it keeps its state and takes no key and no click.

export const FILE_VIEWER_TEXT = {
  view: "View",
  tabs: "How to show the file",
  formatted: "Formatted",
  source: "Source",
  close: "Close",
  download: "Download",
  name: "Name",
  size: "Size",
  type: "Type",
  noType: "Not known",
  cells: `The viewer leaves out some cells of a table. It shows no cell after the last column of the head, and at most ${MAX_COLUMNS} columns. Source has all of the cells.`,
  first: (shown: number, all: number, loaded: boolean) =>
    `This text is long. The viewer shows the first ${shown.toLocaleString("en-GB")} of ${all.toLocaleString("en-GB")} characters. ${loaded ? "Your file" : "The download"} has all of it.`,
} as const;

const TABS = ["formatted", "source"] as const;
type Tab = (typeof TABS)[number];

// The tab that a key goes to.
function nextTab(key: string, tab: Tab): Tab | undefined {
  const at = TABS.indexOf(tab);
  if (key === "ArrowRight") return TABS[(at + 1) % TABS.length];
  if (key === "ArrowLeft") return TABS[(at + TABS.length - 1) % TABS.length];
  if (key === "Home") return TABS[0];
  if (key === "End") return TABS[TABS.length - 1];
  return undefined;
}

function MarkdownView({ text, loaded }: { text: string; loaded: boolean }) {
  const id = useId();
  const [tab, setTab] = useState<Tab>("formatted");
  const tabs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({});
  const shown = useMemo(() => firstPart(text), [text]);
  const blocks = useMemo(() => readBlocks(shown, false, true), [shown]);
  const isCut = useMemo(() => leavesCellsOut(blocks), [blocks]);
  const onKeyDown = (event: KeyboardEvent) => {
    const next = nextTab(event.key, tab);
    if (next === undefined) return;
    event.preventDefault();
    setTab(next);
    tabs.current[next]?.focus();
  };
  return (
    <>
      <div role="tablist" aria-label={FILE_VIEWER_TEXT.tabs} className="rules-tabs file-viewer__tabs" onKeyDown={onKeyDown}>
        {TABS.map((one) => (
          <button
            key={one}
            ref={(element) => {
              tabs.current[one] = element;
            }}
            type="button"
            role="tab"
            id={`${id}-${one}`}
            className="rules-tabs__tab"
            aria-selected={tab === one}
            aria-controls={tab === one ? `${id}-panel` : undefined}
            tabIndex={tab === one ? 0 : -1}
            data-first={one === TABS[0] || undefined}
            onClick={() => setTab(one)}
          >
            {FILE_VIEWER_TEXT[one]}
          </button>
        ))}
      </div>
      {shown.length < text.length && <p className="file-viewer__note">{FILE_VIEWER_TEXT.first(shown.length, text.length, loaded)}</p>}
      {tab === "formatted" && isCut && <p className="file-viewer__note">{FILE_VIEWER_TEXT.cells}</p>}
      {/* The key gives each tab its own scroll position at the top. */}
      <div key={tab} role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab}`} tabIndex={0} className="file-viewer__body">
        {tab === "formatted" ? <MarkdownFile blocks={blocks} /> : <pre className="file-viewer__source">{shown}</pre>}
      </div>
    </>
  );
}

function OtherView({ file }: { file: FileDocument }) {
  const bytes = bytesOf(file);
  return (
    <div className="file-viewer__body">
      <dl className="import-facts">
        {(
          [
            [FILE_VIEWER_TEXT.name, file.name],
            [FILE_VIEWER_TEXT.size, sizeText(bytes.length)],
            [FILE_VIEWER_TEXT.type, file.type || FILE_VIEWER_TEXT.noType],
          ] as const
        ).map(([term, value]) => (
          <div key={term} className="import-facts__row">
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <button type="button" className="small-button" data-first onClick={() => void downloadFile(file.name, bytes, file.type)}>
        {FILE_VIEWER_TEXT.download}
      </button>
    </div>
  );
}

type ViewerProps = { file: FileDocument; onClose: () => void; opener: RefObject<HTMLElement | null> };

function FileViewer({ file, onClose, opener }: ViewerProps) {
  const id = useId();
  const box = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const dialog = box.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>("[data-first]")?.focus();
    return () => {
      dialog?.close();
      opener.current?.focus({ preventScroll: true });
    };
  }, [opener]);

  // The page has its own uses of Escape, such as the menu of the top bar and the recording. This listener comes before them,
  // also when the focus is on no part of the viewer.
  useEffect(() => {
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      close.current();
    };
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, []);

  return createPortal(
    <dialog
      ref={box}
      className="file-viewer"
      aria-labelledby={id}
      data-clarity-mask="true"
      // The events of a portal go up the React tree, to the view that has the button.
      onKeyDown={(event) => event.stopPropagation()}
      // The browser can also ask for the close, such as with the back gesture of a phone.
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // A close with no request first. The event comes late, so the viewer can be open again, such as in StrictMode.
      onClose={() => {
        if (box.current?.open === false) onClose();
      }}
    >
      <div className="file-viewer__head">
        <h2 id={id} className="file-viewer__title">
          {file.name}
        </h2>
        <button type="button" className="small-button" onClick={onClose}>
          {FILE_VIEWER_TEXT.close}
        </button>
      </div>
      {file.kind === "markdown" && typeof file.content === "string" ? <MarkdownView text={file.content} loaded={isLoaded(file.place)} /> : <OtherView file={file} />}
    </dialog>,
    document.body,
  );
}

export type ViewButtonProps = {
  label: string;
  // Gives the file at the press. It gives undefined when there is nothing to show, such as after a check that failed.
  file: () => FileDocument | undefined | Promise<FileDocument | undefined>;
  disabled?: boolean;
  // The id of the text that says why the button is off.
  describedBy?: string;
};

// The button that opens a file in the viewer. Put it beside the download of the file.
export function ViewButton({ label, file, disabled = false, describedBy }: ViewButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  const [shown, setShown] = useState<FileDocument>();
  const open = async () => {
    const made = file();
    setShown(made instanceof Promise ? await made : made);
  };
  return (
    <>
      <button ref={button} type="button" className="small-button" disabled={disabled} aria-haspopup="dialog" aria-describedby={describedBy} onClick={() => void open()}>
        {label}
      </button>
      {shown && <FileViewer file={shown} onClose={() => setShown(undefined)} opener={button} />}
    </>
  );
}
