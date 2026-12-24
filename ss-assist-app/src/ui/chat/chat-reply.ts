import { plainText } from "./markdown-blocks";

// One turn of Assist in the conversation: its text, its tool calls, and its state (slice 13 Task 10).
// It is a small store outside React state. The text of a reply comes in many parts, and only the element of the reply
// renders for a part. It lives in page memory only.

export type ToolPart = {
  kind: "tool";
  id: number;
  // The name and the arguments as the model gave them, for the open line.
  name: string;
  args: string;
  state: "waiting" | "running" | "done" | "refused" | "failed" | "not-run";
  // The line that the person sees, and the text that went to the model.
  line: string;
  result: string;
  // True when the model got labels in place of personal data. args and result have the real values, for the person.
  hidden?: boolean;
};

export type ReplyPart = { kind: "text"; id: number; text: string } | ToolPart;

export type ReplyState = {
  parts: readonly ReplyPart[];
  // Assist waits for the model since this time, in epoch milliseconds, and no text is ready.
  thinkingSince?: number;
  // True while more can come.
  open: boolean;
  // The reason of an end that is not a complete reply, or of a pause. A fixed text.
  note?: string;
};

export type ChatReply = {
  get(): ReplyState;
  subscribe(listener: () => void): () => void;
  set(change: Partial<Omit<ReplyState, "parts">>): void;
  addText(text: string): void;
  // Remove the text at the end, when the model answers the same message again.
  dropText(): void;
  // Give the id of the new part.
  addTool(name: string, args: string): number;
  setTool(id: number, change: Partial<Pick<ToolPart, "state" | "line" | "result" | "hidden">>): void;
};

// The shortest time between two renders for new text.
export const TEXT_MS = 80;

export function createReply(): ChatReply {
  let state: ReplyState = { parts: [], open: true };
  let nextId = 1;
  let shownAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  const show = () => {
    clearTimeout(timer);
    timer = undefined;
    shownAt = performance.now();
    for (const listener of [...listeners]) listener();
  };

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    set(change) {
      state = { ...state, ...change };
      show();
    },
    addText(text) {
      const { parts } = state;
      const last = parts[parts.length - 1];
      const next: ReplyPart = last?.kind === "text" ? { ...last, text: last.text + text } : { kind: "text", id: nextId++, text };
      state = { ...state, thinkingSince: undefined, parts: [...(last?.kind === "text" ? parts.slice(0, -1) : parts), next] };
      const wait = TEXT_MS - (performance.now() - shownAt);
      if (wait <= 0) show();
      else timer ??= setTimeout(show, wait);
    },
    dropText() {
      if (state.parts[state.parts.length - 1]?.kind !== "text") return;
      state = { ...state, parts: state.parts.slice(0, -1) };
      show();
    },
    addTool(name, args) {
      const id = nextId++;
      state = { ...state, parts: [...state.parts, { kind: "tool", id, name, args, state: "waiting", line: "", result: "" }] };
      show();
      return id;
    },
    setTool(id, change) {
      state = { ...state, parts: state.parts.map((part) => (part.kind === "tool" && part.id === id ? { ...part, ...change } : part)) };
      show();
    },
  };
}

// The most characters of a reply in the line of the dock.
const DOCK_CHARS = 200;

// The reply in one short line, for the dock of a narrow page. Undefined while the reply is open.
export function dockLine(reply: ChatReply): string | undefined {
  const { parts, note, open } = reply.get();
  if (open) return undefined;
  if (note !== undefined) return note;
  const last = plainText(parts.filter((part) => part.kind === "text").at(-1)?.text.trim() ?? "");
  return last.length > DOCK_CHARS ? `${last.slice(0, DOCK_CHARS)}…` : last;
}
