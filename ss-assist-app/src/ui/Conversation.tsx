import { useId, useRef, useState, type ReactNode } from "react";
import type { EnvironmentName } from "../client/environments";
import { ChatReplyView, type OfferBelow } from "./chat/ChatReplyView";
import { useFollow } from "./chat/useFollow";
import { Greeting, Speaker } from "./EmptyPanels";
import type { ModelProgress } from "../jobs/usage/model-progress";
import { MethodBadge } from "./parts/MethodBadge";
import { WorkingLine } from "./parts/WorkingLine";
import type { Message } from "./useLoop";

type ConversationProps = {
  environment: EnvironmentName;
  messages: Message[];
  // True when the page has the chat (slice 13 Task 10).
  chat?: boolean;
  // The model call of a request in words on cases or rules. It is absent when no such request is in progress.
  working?: ModelProgress;
  // The offer of the chat. It belongs to the last reply of the chat.
  offer?: OfferBelow;
};

const WORKING_TEXT = "Assist is working on your request";

export const FOLD_TEXT = {
  show: (count: number) => `Show ${count} earlier saved ${count === 1 ? "change" : "changes"}`,
  hide: (count: number) => `Hide ${count} earlier saved ${count === 1 ? "change" : "changes"}`,
} as const;

// One row of the log: a message, or the latest history line of a request with its older lines.
type Row = { message: Message; older: Message[] };

// The rows of the log. The history lines of one request share a fold key. Only the latest line of a key has a row, at
// its own place. It holds the older lines of the key, in order. Each other message has its own row.
function rowsOf(messages: readonly Message[]): Row[] {
  const latest = new Map<string, Message>();
  const older = new Map<string, Message[]>();
  for (const message of messages) {
    if (message.fold === undefined) continue;
    const before = latest.get(message.fold);
    if (before) older.set(message.fold, [...(older.get(message.fold) ?? []), before]);
    latest.set(message.fold, message);
  }
  return messages
    .filter((message) => message.fold === undefined || latest.get(message.fold) === message)
    .map((message) => ({ message, older: message.fold === undefined ? [] : (older.get(message.fold) ?? []) }));
}

// folded is the fold button and the older lines of a history line. It shows below the speaker label.
function Bubble({ message, folded }: { message: Message; folded?: ReactNode }) {
  return (
    <>
      <Speaker name={message.speaker === "you" ? "You" : "Assist"} at={message.at} />
      {folded}
      <p className="message-bubble__text">{message.text}</p>
      {message.quote !== undefined && (
        <blockquote className="message-bubble__model-words" aria-label="The model's words">
          {message.quote}
        </blockquote>
      )}
      {/* A reply to a request that a model read shows the model badge, as in artboard C08. */}
      {message.method && <MethodBadge method={message.method} />}
    </>
  );
}

// The messages of this session. A proposal shows in the proposal panel, so the conversation has no proposal links.
// The "This session" strip of the proposal panel selects an earlier proposal.
// The older history lines of a request fold above its latest line. The person opens them with the button.
export function Conversation({ environment, messages, chat = false, working, offer }: ConversationProps) {
  const list = useRef<HTMLOListElement>(null);
  useFollow(list, messages.length, chat);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const baseId = useId();
  const lastReply = messages.filter((message) => typeof message.chat === "object").at(-1);
  const toggle = (fold: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(fold)) next.delete(fold);
      else next.add(fold);
      return next;
    });
  return (
    <ol ref={list} className="messages" role="log" aria-live="polite" aria-label="Messages" data-clarity-mask="true">
      <li>
        <Greeting environment={environment} chat={chat} />
      </li>
      {rowsOf(messages).map(({ message, older }) => {
        // The text of a chat reply comes in many parts, so its item is not live. See ChatReplyView.
        if (typeof message.chat === "object") {
          return (
            <li key={`message:${message.id}`} className="message-bubble" aria-live="off">
              <ChatReplyView reply={message.chat} at={message.at} offer={message === lastReply ? offer : undefined} />
            </li>
          );
        }
        const fold = message.fold;
        const expanded = fold !== undefined && open.has(fold);
        // A fold row keeps its key when a new line of the request arrives, so the focus on its button stays.
        const key = fold === undefined ? `message:${message.id}` : `fold:${fold}`;
        const olderId = `${baseId}-older-${message.id}`;
        const folded =
          fold !== undefined && older.length > 0 ? (
            <>
              <button
                type="button"
                className="message-bubble__fold"
                aria-expanded={expanded}
                aria-controls={expanded ? olderId : undefined}
                onClick={() => toggle(fold)}
              >
                {expanded ? FOLD_TEXT.hide(older.length) : FOLD_TEXT.show(older.length)}
              </button>
              {/* The live log said each older line when it arrived, so it does not say them again when they open. */}
              {expanded && (
                <ol id={olderId} className="message-bubble__older" aria-label="Earlier saved changes" aria-live="off">
                  {older.map((line) => (
                    <li key={line.id}>
                      <p className="message-bubble__text">{line.text}</p>
                    </li>
                  ))}
                </ol>
              )}
            </>
          ) : undefined;
        return (
          <li key={key} className={message.speaker === "you" ? "message-bubble message-bubble--you" : "message-bubble"}>
            <Bubble message={message} folded={folded} />
          </li>
        );
      })}
      {/* The line is its own live region, so that the log does not say it too. */}
      {working !== undefined && (
        <li className="message-bubble" aria-live="off">
          <WorkingLine text={WORKING_TEXT} progress={working} size="small" />
        </li>
      )}
    </ol>
  );
}
