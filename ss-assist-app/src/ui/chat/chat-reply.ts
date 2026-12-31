import type { ChatReply, ReplyPart, ReplyState } from "../../jobs/chat/reply";
import { cellsOf, plainText, readBlocks, readInline, type Block, type Inline, type ListBlock } from "./markdown-blocks";

// One turn of Assist in the conversation: its text, its tool calls, and its state (slice 13 Task 10).
// It is a small store outside React state. The text of a reply comes in many parts, and only the element of the reply
// renders for a part. It lives in page memory only.

// The types are in src/jobs/chat/reply.ts, because a job file imports nothing from src/ui. The views take them from here.
export type { ChatReply, ReplyPart, ReplyState, ToolPart } from "../../jobs/chat/reply";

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

// The most characters that the line reads. A table has many marks.
const READ_CHARS = 4000;

const inlineWords = (parts: readonly Inline[]): string => parts.map((part) => (typeof part === "string" ? part : "code" in part ? part.code : inlineWords("bold" in part ? part.bold : part.italic))).join("");
const wordsOf = (text: string): string => inlineWords(readInline(text));
const rowWords = (cells: readonly string[]): string => `${cells.map(wordsOf).join(", ")}.`;
const listWords = ({ items }: ListBlock): string => items.flatMap(({ parts }) => parts.map((part) => (typeof part === "string" ? wordsOf(part) : listWords(part)))).join(" ");

// The words of a block with no Markdown marks.
function blockWords(block: Block): string {
  switch (block.kind) {
    case "rule":
      return "";
    case "code":
      return block.text;
    case "table":
      return [block.head, ...block.rows.map(cellsOf)].map(rowWords).join(" ");
    case "list":
      return listWords(block);
    case "quote":
      return block.blocks.map(blockWords).join(" ");
    default:
      return wordsOf(block.text);
  }
}

// The reply in one short line, for the dock of a narrow page. Undefined while the reply is open.
export function dockLine(reply: ChatReply): string | undefined {
  const { parts, note, open } = reply.get();
  if (open) return undefined;
  if (note !== undefined) return note;
  const text = parts.filter((part) => part.kind === "text").at(-1)?.text ?? "";
  const words = readBlocks(text.slice(0, READ_CHARS), false).map(blockWords).join(" ");
  const last = plainText(words.replace(/\s+/g, " ").trim());
  return last.length > DOCK_CHARS ? `${last.slice(0, DOCK_CHARS)}…` : last;
}
