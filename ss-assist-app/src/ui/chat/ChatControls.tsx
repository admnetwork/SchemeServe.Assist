import { useLayoutEffect, useRef, type RefObject } from "react";
import type { ChatOffer } from "./useChat";

// The controls of the chat in the composer (slice 13 Task 10): Stop, the offer after a turn that stopped early, and New
// conversation.

export const CHAT_NOTE = "The chat reads and writes nothing. Only a Confirm button writes.";

export type ChatControl = {
  busy: boolean;
  // Absent when there is nothing to stop, to take, or to clear.
  stop?: () => void;
  offer?: ChatOffer;
  reset?: () => void;
};

type ChatButtonProps = { label: string; onClick: () => void; disabled?: boolean; input: RefObject<HTMLTextAreaElement> };

// A button that goes away when its work is done. When it has the focus at that time, the focus goes to the message box,
// and not to the top of the page.
function ChatButton({ label, onClick, disabled, input }: ChatButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const element = button.current;
    return () => {
      if (element !== null && document.activeElement === element) input.current?.focus();
    };
  }, [input]);
  return (
    <button ref={button} type="button" className="small-button" disabled={disabled} onClick={onClick}>
      {label}
    </button>
  );
}

// composerBusy is true while any request of the composer runs. An offer then waits.
export function ChatControls({ chat, composerBusy, input }: { chat: ChatControl; composerBusy: boolean; input: RefObject<HTMLTextAreaElement> }) {
  const { stop, offer, reset } = chat;
  return (
    <>
      {reset && <ChatButton key="reset" label="New conversation" onClick={reset} input={input} />}
      <span className="spacer" />
      {offer && <ChatButton key={offer.label} label={offer.label} onClick={offer.take} disabled={composerBusy} input={input} />}
      {stop && <ChatButton key="stop" label="Stop" onClick={stop} input={input} />}
    </>
  );
}
