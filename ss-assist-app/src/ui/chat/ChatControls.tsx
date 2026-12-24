import type { RefObject } from "react";
import { SegmentedChoice } from "../SegmentedChoice";
import { ChatButton } from "./ChatButton";
import type { ChatSettingsState } from "./chat-settings";
import type { FeedbackControl } from "./FeedbackPanel";
import { ModeSwitch } from "./ChatSettings";
import type { SourcesControl } from "./SourcesPanel";
import type { ChatOffer } from "./useChat";

// The controls of the chat in the composer (slice 13 Task 10): Stop, the offer after a turn that stopped early, and New
// conversation.

export const CHAT_NOTE = "The chat only reads. Only a Confirm button writes.";

export const CHANGE_HINT = 'To change the open scheme, select "Change the scheme". Assist then shows the change as a proposal.';
const CASE_HINT = 'To find a case or change its status, select "Change the case".';

const CHANGES = { scheme: { label: "Change the scheme", hint: CHANGE_HINT }, case: { label: "Change the case", hint: CASE_HINT } } as const;

export type ChatControl = {
  busy: boolean;
  // Absent when there is nothing to stop, to take, or to clear.
  stop?: () => void;
  offer?: ChatOffer;
  // True while the person must make the data choice first. The offer then waits.
  offerOff?: boolean;
  reset?: () => void;
  // The choice between the chat and a scheme edit, or a request on cases. Absent when neither is possible. Temporary until
  // Task 16 for the scheme, and until Task 17 for the case.
  change?: ChangeControl;
  // What the next message can use. Absent when the message does not go to the chat, and no reply runs or waits.
  sources?: SourcesControl;
  // Fast or Deep, and the data choice. Absent when the message does not go to the chat.
  settings?: ChatSettingsState;
  feedback?: FeedbackControl;
  // The receiver of the message, when it is not the chat, or when a tool of the chat changed the view.
  to?: string;
};

export type ChangeControl = { what: keyof typeof CHANGES; on: boolean; set: (on: boolean) => void };

// Temporary until Tasks 16 and 17: "Ask" sends to the chat. The other choice sends a scheme edit or a case request as before
// the chat.
export function ChangeChoice({ what, on, set }: ChangeControl) {
  const { label, hint } = CHANGES[what];
  const choices = [
    { value: "ask", label: "Ask" },
    { value: "change", label },
  ] as const;
  return <SegmentedChoice name="What the message does" choices={choices} value={on ? "change" : "ask"} onChange={(value) => set(value === "change")} hint={hint} />;
}

// composerBusy is true while any request of the composer runs. An offer then waits.
export function ChatControls({ chat, composerBusy, input }: { chat: ChatControl; composerBusy: boolean; input: RefObject<HTMLTextAreaElement> }) {
  const { stop, offer, offerOff, reset, settings } = chat;
  return (
    <>
      {settings && <ModeSwitch settings={settings} />}
      {reset && <ChatButton key="reset" label="New conversation" onClick={reset} input={input} />}
      <span className="spacer" />
      {offer && <ChatButton key={offer.label} label={offer.label} onClick={offer.take} disabled={composerBusy || offerOff} input={input} />}
      {stop && <ChatButton key="stop" label="Stop" onClick={stop} input={input} />}
    </>
  );
}
