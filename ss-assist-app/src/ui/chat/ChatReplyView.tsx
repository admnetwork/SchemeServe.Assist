import { useSyncExternalStore } from "react";
import { Speaker } from "../EmptyPanels";
import { WorkingLine } from "../parts/WorkingLine";
import type { ChatReply } from "./chat-reply";
import { Markdown } from "./Markdown";
import { ToolLine } from "./ToolLine";

export const THINKING_TEXT = "Assist is thinking";

// One turn of Assist in the conversation (slice 13 Task 10). It reads the store of the reply, so a part of the text renders
// this element only. The list item around it is not a live region. The status line of the workspace says when the reply
// starts and ends.
export function ChatReplyView({ reply, at }: { reply: ChatReply; at?: string }) {
  const { parts, thinkingSince, open, note } = useSyncExternalStore(reply.subscribe, reply.get);
  return (
    <>
      <Speaker name="Assist" at={at} />
      <div className="chat-reply">
        {parts.map((part, index) =>
          part.kind === "tool" ? (
            <ToolLine key={part.id} part={part} />
          ) : (
            <div key={part.id} className="message-bubble__text">
              <Markdown text={part.text} open={open && index === parts.length - 1} />
            </div>
          ),
        )}
        {thinkingSince !== undefined && <WorkingLine key={thinkingSince} text={THINKING_TEXT} startedAt={thinkingSince} live={false} size="small" />}
        {note !== undefined && <p className="chat-reply__note">{note}</p>}
      </div>
    </>
  );
}
