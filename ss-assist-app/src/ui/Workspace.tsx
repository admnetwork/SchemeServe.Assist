import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Divider } from "./Divider";

// The one key for the panel sizes. The value holds two numbers and nothing else.
export const PANEL_SIZES_KEY = "ss-assist.panel-sizes";

export const DEFAULT_SIZES = { conversation: 340, context: 400 } as const;
export const MIN_SIZES = { conversation: 300, context: 320, proposal: 480 } as const;

// Collapse points, from the design README "The frame". They apply to the width of the workspace, not the window.
const DOCK_BELOW = 1100;
const STACK_BELOW = 800;
const NARROW_BELOW = 640;

// Used until the first measure, and in tests that give no width.
const FALLBACK_WIDTH = 1440;

export type PanelStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

type Sizes = { conversation: number; context: number };

export type WorkspaceProps = {
  conversation: ReactNode;
  composer: ReactNode;
  // The dock shows the last reply and the message count.
  lastReply?: string;
  messageCount: number;
  context: ReactNode;
  proposal: ReactNode;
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

export function Workspace(props: WorkspaceProps) {
  const { ref, width } = useWidth(props.width);
  const [storage] = useState(() => (props.storage === undefined ? browserStorage() : props.storage));
  const [sizes, setSizes] = useState<Sizes>(() => readSizes(storage));
  const [dockOpen, setDockOpen] = useState(false);

  const docked = width < DOCK_BELOW;
  const stacked = width < STACK_BELOW;
  const narrow = width < NARROW_BELOW;

  // Fit the kept sizes into the width now. The kept sizes change only when the person moves a divider.
  const conversationWidth = docked
    ? 0
    : clamp(sizes.conversation, MIN_SIZES.conversation, width - MIN_SIZES.context - MIN_SIZES.proposal);
  const contextWidth = clamp(sizes.context, MIN_SIZES.context, width - conversationWidth - MIN_SIZES.proposal);

  function resize(next: Partial<Sizes>) {
    const value = {
      conversation: docked ? sizes.conversation : conversationWidth,
      context: contextWidth,
      ...next,
    };
    setSizes(value);
    writeSizes(storage, value);
  }

  const className = ["workspace", docked ? "workspace--docked" : "", stacked ? "workspace--stacked" : "", narrow ? "narrow" : ""]
    .filter(Boolean)
    .join(" ");

  const contextPanel = (
    <section aria-label="Context" className={stacked ? "panel panel--context-stacked" : "panel panel--context"} style={stacked ? undefined : { width: contextWidth }}>
      <div className="panel__header">
        <span className="part-number">1</span>
        <h2 className="panel__title">Context</h2>
      </div>
      <div className="panel__body">{props.context}</div>
    </section>
  );

  return (
    <main ref={ref} className={className}>
      <div className="workspace__panels">
        {!docked && (
          <>
            <section aria-label="Conversation" className="panel panel--conversation" style={{ width: conversationWidth }}>
              <div className="panel__header">
                <h2 className="panel__title">Conversation</h2>
              </div>
              <div className="panel__body">{props.conversation}</div>
              <div className="panel__footer">{props.composer}</div>
            </section>
            <Divider
              label="Resize conversation panel"
              value={conversationWidth}
              min={MIN_SIZES.conversation}
              max={width - contextWidth - MIN_SIZES.proposal}
              onChange={(conversation) => resize({ conversation })}
            />
          </>
        )}
        {!stacked && (
          <>
            {contextPanel}
            <Divider
              label="Resize context panel"
              value={contextWidth}
              min={MIN_SIZES.context}
              max={width - conversationWidth - MIN_SIZES.proposal}
              onChange={(context) => resize({ context })}
            />
          </>
        )}
        <section aria-label="Proposal" className="panel panel--proposal">
          {stacked && contextPanel}
          <div className="panel__body panel__body--proposal">{props.proposal}</div>
        </section>
      </div>
      {docked && (
        <section aria-label="Conversation" className="dock">
          <div className="dock__bar">
            <button
              type="button"
              className="small-button"
              aria-expanded={dockOpen}
              onClick={() => setDockOpen((open) => !open)}
            >
              Conversation, {plural(props.messageCount, "message")}
            </button>
            {props.lastReply && (
              <span className="dock__last">
                <span className="dock__speaker">Assist:</span> {props.lastReply}
              </span>
            )}
          </div>
          {dockOpen && <div className="dock__messages">{props.conversation}</div>}
          {props.composer}
        </section>
      )}
    </main>
  );
}
