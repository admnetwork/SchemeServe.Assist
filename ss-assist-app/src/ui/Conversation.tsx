import { useState } from "react";
import type { EnvironmentName } from "../client/environments";
import { Greeting } from "./EmptyPanels";
import { MethodBadge } from "./parts/MethodBadge";
import type { Message } from "./useLoop";

type ConversationProps = {
  environment: EnvironmentName;
  messages: Message[];
};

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

function Bubble({ message }: { message: Message }) {
  return (
    <>
      <div className="message-bubble__speaker">{message.speaker === "you" ? "You" : "Assist"}</div>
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
export function Conversation({ environment, messages }: ConversationProps) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (fold: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(fold)) next.delete(fold);
      else next.add(fold);
      return next;
    });
  return (
    <ol className="messages" role="log" aria-live="polite" aria-label="Messages">
      <li>
        <Greeting environment={environment} />
      </li>
      {rowsOf(messages).map(({ message, older }) => {
        const fold = message.fold;
        const expanded = fold !== undefined && open.has(fold);
        return (
          <li key={message.id} className={message.speaker === "you" ? "message-bubble message-bubble--you" : "message-bubble"}>
            {fold !== undefined && older.length > 0 && (
              <>
                <button type="button" className="message-bubble__fold" aria-expanded={expanded} onClick={() => toggle(fold)}>
                  {expanded ? FOLD_TEXT.hide(older.length) : FOLD_TEXT.show(older.length)}
                </button>
                {expanded && (
                  <ol className="message-bubble__older" aria-label="Earlier saved changes">
                    {older.map((line) => (
                      <li key={line.id}>
                        <p className="message-bubble__text">{line.text}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </>
            )}
            <Bubble message={message} />
          </li>
        );
      })}
    </ol>
  );
}
