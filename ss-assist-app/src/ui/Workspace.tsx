import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { OfferInBoxContext } from "./chat/offer-place";
import { Divider } from "./Divider";
import { PanelIcon } from "./icons";
import { ShowContext } from "./ingest/ShowInSubmission";
import { PanelBandContext } from "./parts/PanelHeader";

// The one key for the panel sizes. The value holds two numbers and nothing else.
export const PANEL_SIZES_KEY = "ss-assist.panel-sizes";

export const DEFAULT_SIZES = { conversation: 340, context: 400 } as const;
export const MIN_SIZES = { conversation: 300, context: 320, proposal: 480 } as const;

// Collapse points, from the design README "The frame". They apply to the width of the workspace, not the window.
const DOCK_BELOW = 1100;
// Context collapses to its rail first in a view that gives contextRail. Design notes "rulesview", "findpanel", and
// "exportimport" in canvas.json, artboards R09a, C10a, E18a, and E18b.
const RAIL_BELOW = 1000;
// The width of the Context rail in layout.css.
const RAIL_WIDTH = 44;
const STACK_BELOW = 800;
const NARROW_BELOW = 640;

// Used until the first measure, and in tests that give no width.
const FALLBACK_WIDTH = 1440;

export type PanelStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

type Sizes = { conversation: number; context: number };

// Task 10 must keep the composer state, such as the draft text, outside Workspace.
// The composer moves between the conversation panel and the dock when the width crosses 1100, so React mounts it again.
export type WorkspaceProps = {
  conversation: ReactNode;
  composer: ReactNode;
  // The dock shows the last reply and the message count.
  lastReply?: string;
  messageCount: number;
  // Absent for a view with nothing to read, such as the first page. The page then has no Context column.
  context?: ReactNode;
  // A view that needs the width gives its source count and its not-read count.
  // Below 1000 Context then shows as a rail, and one press opens it over the view.
  contextRail?: { sources: number; notRead: number };
  proposal: ReactNode;
  // Names the open panel. The panel shows from its top when the name changes.
  viewKey?: string;
  // Tests give a width. The page measures the workspace element.
  width?: number;
  // Tests give a double. The page uses localStorage.
  storage?: PanelStorage | null;
};

function browserStorage(): PanelStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isSize(value: unknown, min: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min;
}

// Any failure or a value that is not a valid size gives the defaults.
function readSizes(storage: PanelStorage | null): Sizes {
  try {
    const raw = storage?.getItem(PANEL_SIZES_KEY);
    if (!raw) return { ...DEFAULT_SIZES };
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return { ...DEFAULT_SIZES };
    const { conversation, context } = parsed as Record<string, unknown>;
    if (!isSize(conversation, MIN_SIZES.conversation) || !isSize(context, MIN_SIZES.context)) {
      return { ...DEFAULT_SIZES };
    }
    return { conversation: Math.round(conversation), context: Math.round(context) };
  } catch {
    return { ...DEFAULT_SIZES };
  }
}

function writeSizes(storage: PanelStorage | null, sizes: Sizes) {
  try {
    storage?.setItem(
      PANEL_SIZES_KEY,
      JSON.stringify({ conversation: Number(sizes.conversation), context: Number(sizes.context) }),
    );
  } catch {
    // The sizes are a convenience. A failed write keeps the sizes for this page only.
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

// Measure the workspace element. A host page can make Assist narrower than the window.
function useWidth(given: number | undefined) {
  const ref = useRef<HTMLElement>(null);
  const [measured, setMeasured] = useState<number | undefined>(undefined);

  useLayoutEffect(() => {
    if (given !== undefined) return;
    const element = ref.current;
    if (!element) return;
    const take = (width: number) => {
      if (width > 0) setMeasured(Math.round(width));
    };
    take(element.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) take(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [given]);

  return { ref, width: given ?? measured ?? FALLBACK_WIDTH };
}

// The Context rail, artboard R09a: the part number, a button that opens Context over the view, and the source count.
// The not-read count is in the name of the button only. The visible label shows the source count.
function ContextRail({
  id,
  sources,
  notRead,
  open,
  area,
  button,
  onToggle,
  onKeyDown,
  onBlur,
}: {
  id: string;
  sources: number;
  notRead: number;
  open: boolean;
  area: RefObject<HTMLDivElement>;
  button: RefObject<HTMLButtonElement>;
  onToggle: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
  onBlur: (event: FocusEvent) => void;
}) {
  const count = plural(sources, "source");
  const name = notRead > 0 ? `Open context panel: ${count}, ${notRead} not read` : `Open context panel: ${count}`;
  return (
    <div ref={area} className="context-rail" onKeyDown={onKeyDown} onBlur={onBlur}>
      <span className="part-number" aria-hidden="true">
        1
      </span>
      <button
        ref={button}
        type="button"
        className="context-rail__button"
        aria-label={name}
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
      >
        <PanelIcon />
      </button>
      <span className="context-rail__label" aria-hidden="true">
        Context, {count}
      </span>
    </div>
  );
}

// Each panel of the workspace can show case or client data, so each has data-clarity-mask="true" (slice 2a Task 19).
export function Workspace(props: WorkspaceProps) {
  const { ref, width } = useWidth(props.width);
  const [storage] = useState(() => (props.storage === undefined ? browserStorage() : props.storage));
  const [sizes, setSizes] = useState<Sizes>(() => readSizes(storage));
  const [dockOpen, setDockOpen] = useState(false);
  const [railOpen, setRailOpen] = useState(false);
  // The element of the band. PanelHeader of the open panel puts the title and the strip in it.
  const [band, setBand] = useState<HTMLElement | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const railButton = useRef<HTMLButtonElement>(null);
  const railArea = useRef<HTMLDivElement>(null);
  // The control in the panel that opened the rail. Escape gives the focus back to it.
  const railOpener = useRef<HTMLElement | null>(null);
  const conversationId = useId();
  const contextId = useId();

  const docked = width < DOCK_BELOW;
  const stacked = width < STACK_BELOW;
  const narrow = width < NARROW_BELOW;
  // A view with contextRail shows the rail in place of Context at every width below 1000, also below 800. The other views
  // keep the Context column down to 800, and stack Context above the panel below 800.
  const hasContext = props.context !== undefined;
  const railed = hasContext && props.contextRail !== undefined && width < RAIL_BELOW;

  // A layout effect, so that a panel that moves the focus to a control below its top still shows that control.
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [props.viewKey]);

  // Each new rail starts closed.
  useEffect(() => {
    if (!railed) setRailOpen(false);
  }, [railed]);

  // The open panel covers part of the view, so it must not keep focus away from it.
  // Escape closes it and moves focus to the control that opened it, as in the find panel.
  function closeRailOnEscape(event: KeyboardEvent) {
    if (event.key !== "Escape" || !railOpen) return;
    event.preventDefault();
    setRailOpen(false);
    const opener = railOpener.current;
    railOpener.current = null;
    (opener?.isConnected ? opener : railButton.current)?.focus();
  }

  // Focus that moves out of both the rail and the panel closes the panel. Focus that goes nowhere, such as
  // a press on text, has no related target and keeps the panel open.
  function closeRailOnFocusOut(event: FocusEvent) {
    const next = event.relatedTarget;
    if (!(next instanceof Node)) return;
    if (railArea.current?.contains(next) || document.getElementById(contextId)?.contains(next)) return;
    setRailOpen(false);
  }

  // Fit the kept sizes into the width now. The kept sizes change only when the person moves a divider.
  const conversationWidth = docked
    ? 0
    : clamp(sizes.conversation, MIN_SIZES.conversation, width - (hasContext ? MIN_SIZES.context : 0) - MIN_SIZES.proposal);
  const contextWidth = hasContext ? clamp(sizes.context, MIN_SIZES.context, width - conversationWidth - MIN_SIZES.proposal) : 0;

  // A drag move changes the size on the page only.
  function change(panel: keyof Sizes, value: number) {
    setSizes((current) => ({ ...current, [panel]: value }));
  }

  // The end of a drag or a key press keeps the size. The other panel keeps its stored size, not its fitted size.
  function commit(panel: keyof Sizes, value: number) {
    const next = { ...sizes, [panel]: value };
    setSizes(next);
    writeSizes(storage, next);
  }

  // "Show in the submission" of a fact opens the rail, because the text is in Context. The focus goes to the button of the
  // rail, so Escape closes it. With Context on the page, there is nothing to open.
  const showContext = useCallback((opener: HTMLElement) => {
    if (!railed) return;
    railOpener.current = opener;
    setRailOpen(true);
    railButton.current?.focus();
  }, [railed]);

  const className = ["workspace", docked ? "workspace--docked" : "", stacked ? "workspace--stacked" : "", narrow ? "narrow" : ""]
    .filter(Boolean)
    .join(" ");

  const contextClass = railed ? "panel panel--context-over" : stacked ? "panel panel--context-stacked" : "panel panel--context";
  const contextStyle = railed ? { width: clamp(sizes.context, MIN_SIZES.context, width - RAIL_WIDTH) } : stacked ? undefined : { width: contextWidth };
  const contextPanel = hasContext && (
    <section
      id={contextId}
      aria-label="Context"
      className={contextClass}
      data-clarity-mask="true"
      style={contextStyle}
      onKeyDown={railed ? closeRailOnEscape : undefined}
      onBlur={railed ? closeRailOnFocusOut : undefined}
    >
      <div className="panel__header">
        <span className="part-number">1</span>
        <h2 className="panel__title">Context</h2>
        <span className="panel__subtitle">what was read</span>
      </div>
      <div className="panel__body">{props.context}</div>
    </section>
  );

  return (
    <main ref={ref} className={className}>
      <div className="workspace__panels">
        {!docked && (
          <>
            <section
              id={conversationId}
              aria-label="Conversation"
              className="panel panel--conversation"
              style={{ width: conversationWidth }}
              data-clarity-mask="true"
            >
              <div className="panel__header">
                <h2 className="panel__title">Conversation</h2>
              </div>
              <div className="panel__body">{props.conversation}</div>
              <div className="panel__footer">{props.composer}</div>
            </section>
            <Divider
              label="Resize conversation panel"
              controls={conversationId}
              value={conversationWidth}
              min={MIN_SIZES.conversation}
              max={width - contextWidth - MIN_SIZES.proposal}
              onChange={(value) => change("conversation", value)}
              onCommit={(value) => commit("conversation", value)}
            />
          </>
        )}
        {hasContext && !railed && !stacked && (
          <>
            {contextPanel}
            <Divider
              label="Resize context panel"
              controls={contextId}
              value={contextWidth}
              min={MIN_SIZES.context}
              max={width - conversationWidth - MIN_SIZES.proposal}
              onChange={(value) => change("context", value)}
              onCommit={(value) => commit("context", value)}
            />
          </>
        )}
        {/* The band covers the width of Context and the panel, and the panel scrolls below it. Both are in the one region of
            the proposal, so the title of a panel stays in the region that it names. */}
        <section aria-label="Proposal" className="panel--proposal" data-clarity-mask="true">
          <div ref={setBand} className="panel-band" />
          {/* The rail and its open Context come after the band, so Tab follows the order on the page. */}
          {railed && props.contextRail && (
            <ContextRail
              id={contextId}
              sources={props.contextRail.sources}
              notRead={props.contextRail.notRead}
              open={railOpen}
              area={railArea}
              button={railButton}
              onToggle={() => {
                railOpener.current = null;
                setRailOpen((open) => !open);
              }}
              onKeyDown={closeRailOnEscape}
              onBlur={closeRailOnFocusOut}
            />
          )}
          {railed && railOpen && contextPanel}
          <div ref={scroll} className="panel__scroll">
            {!railed && stacked && contextPanel}
            <div className="panel__body panel__body--proposal">
              <PanelBandContext.Provider value={band}>
                <ShowContext.Provider value={showContext}>{props.proposal}</ShowContext.Provider>
              </PanelBandContext.Provider>
            </div>
          </div>
        </section>
      </div>
      {docked && (
        <section aria-label="Conversation" className="dock" data-clarity-mask="true">
          <div className="dock__bar">
            <button
              type="button"
              className="small-button"
              aria-expanded={dockOpen}
              onClick={() => setDockOpen((open) => !open)}
            >
              <PanelIcon size={14} />
              Conversation, {plural(props.messageCount, "message")}
            </button>
            {props.lastReply && (
              <span className="dock__last" aria-live="polite">
                <span className="dock__speaker">Assist:</span> {props.lastReply}
              </span>
            )}
          </div>
          {dockOpen && <div className="dock__messages">{props.conversation}</div>}
          <OfferInBoxContext.Provider value={!dockOpen}>{props.composer}</OfferInBoxContext.Provider>
        </section>
      )}
    </main>
  );
}
