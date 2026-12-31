import { fireEvent, screen } from "@testing-library/dom";
import { CHAT_META_NAME } from "../src/domain/chat/flag";
import { CHAT_STREAM_TYPE, chatLine, type ChatEvent } from "../src/domain/chat/stream";
import type { ToolCall } from "../src/domain/chat/tool";

// The doubles of the chat for the UI tests (slice 13 Task 10).

// The page has the chat, as the UI Worker of dev and the Vite dev server write it. Give the result to a cleanup.
export function turnChatOn(): () => void {
  const meta = document.createElement("meta");
  meta.name = CHAT_META_NAME;
  meta.content = "on";
  document.head.append(meta);
  return () => meta.remove();
}

export const say = (text: string): ChatEvent => ({ type: "text", text });
export const done = (...calls: ToolCall[]): ChatEvent => ({ type: "end", end: "complete", calls });
export const callOf = (id: string, name: string, args: unknown = {}): ToolCall => ({ id, name, arguments: JSON.stringify(args) });

// A reply that the test sends in parts. closed is true after the browser cancels the body or aborts the request.
export type OpenReply = { response: Response; send(...events: ChatEvent[]): void; end(): void; closed(): boolean };

export function openReply(signal?: AbortSignal | null): OpenReply {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({ start: (given) => void (controller = given), cancel: () => void (cancelled = true) });
  signal?.addEventListener("abort", () => {
    if (!cancelled) controller.error(new DOMException("Aborted", "AbortError"));
    cancelled = true;
  });
  return {
    response: new Response(body, { status: 200, headers: { "content-type": CHAT_STREAM_TYPE } }),
    send: (...events) => {
      if (!cancelled) for (const event of events) controller.enqueue(new TextEncoder().encode(chatLine(event)));
    },
    end: () => {
      if (!cancelled) controller.close();
    },
    closed: () => cancelled,
  };
}

// A whole reply.
export function reply(...events: ChatEvent[]): Response {
  const open = openReply();
  open.send(...events);
  open.end();
  return open.response;
}

// The stored data choice of the user of fakeAccessToken on dev (chat-settings.ts, slice 13 Task 14).
export const storedChoice = (data: string, owner = "dev/7/42"): string => `${data} ${owner}`;

// Presses "New conversation", and says yes to its question.
export function startNewConversation(): void {
  fireEvent.click(screen.getByRole("button", { name: "New conversation" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, start a new conversation" }));
}
