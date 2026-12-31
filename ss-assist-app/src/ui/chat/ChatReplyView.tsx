import { useSyncExternalStore, type RefObject } from "react";
import { Speaker } from "../EmptyPanels";
import { WorkingLine } from "../parts/WorkingLine";
import { ChatButton } from "./ChatButton";
import type { ChatReply } from "./chat-reply";
import { Markdown } from "./Markdown";
import { ToolLine } from "./ToolLine";
import type { ChatOffer } from "./useChat";

export const THINKING_TEXT = "Assist is thinking";

// The offer after a reply that stopped early, such as "Send again". It is off while other work runs. input is the message box.
export type OfferBelow = ChatOffer & { isOff: boolean; input: RefObject<HTMLTextAreaElement> };

// One turn of Assist in the conversation (slice 13 Task 10). It reads the store of the reply, so a part of the text renders
// this element only. The list item around it is not a live region. The status line of the workspace says when the reply
// starts and ends.
export function ChatReplyView({ reply, at, offer }: { reply: ChatReply; at?: string; offer?: OfferBelow }) {
  const { parts, thinkingSince, open, note, isProblem } = useSyncExternalStore(reply.subscribe, reply.get);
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
        {note !== undefined && <p className={isProblem ? "chat-reply__note chat-reply__note--problem" : "chat-reply__note"}>{note}</p>}
        {offer && <ChatButton key={offer.label} label={offer.label} onClick={offer.take} disabled={offer.isOff} input={offer.input} />}
      </div>
    </>
  );
}
