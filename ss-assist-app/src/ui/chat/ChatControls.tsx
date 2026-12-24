import { useId, useLayoutEffect, useRef, type RefObject } from "react";
import type { ChatSettingsState } from "./chat-settings";
import type { ChatOffer } from "./useChat";

// The controls of the chat in the composer (slice 13 Task 10): Stop, the offer after a turn that stopped early, and New
// conversation.

export const CHAT_NOTE = "The chat only reads. Only a Confirm button writes.";

export const CHANGE_HINT = 'To change the open scheme, select "Change the scheme". Assist then shows the change as a proposal.';

export type ChatControl = {
  busy: boolean;
  // Absent when there is nothing to stop, to take, or to clear.
  stop?: () => void;
  offer?: ChatOffer;
  // True while the person must make the data choice first. The offer then waits.
  offerOff?: boolean;
  reset?: () => void;
  // The choice between the chat and a scheme edit. Absent when no scheme edit is possible. Temporary until Task 16.
  change?: { on: boolean; set: (on: boolean) => void };
  // Fast or Deep, and the data choice. Absent when the message does not go to the chat.
  settings?: ChatSettingsState;
};

// Temporary until Task 16: "Ask" sends to the chat, and "Change the scheme" sends a scheme edit as before the chat.
export function ChangeChoice({ on, set }: { on: boolean; set: (on: boolean) => void }) {
  const name = useId();
  const hintId = useId();
  return (
    <fieldset className="composer__choice" aria-describedby={hintId}>
      <legend className="visually-hidden">What the message does</legend>
      <label>
        <input type="radio" name={name} checked={!on} onChange={() => set(false)} /> Ask
      </label>
      <label>
        <input type="radio" name={name} checked={on} onChange={() => set(true)} /> Change the scheme
      </label>
      <p id={hintId} className="composer__note">
        {CHANGE_HINT}
      </p>
    </fieldset>
  );
}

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
  const { stop, offer, offerOff, reset } = chat;
  return (
    <>
      {reset && <ChatButton key="reset" label="New conversation" onClick={reset} input={input} />}
      <span className="spacer" />
      {offer && <ChatButton key={offer.label} label={offer.label} onClick={offer.take} disabled={composerBusy || offerOff} input={input} />}
      {stop && <ChatButton key="stop" label="Stop" onClick={stop} input={input} />}
    </>
  );
}
