import type { RefObject } from "react";
import { SegmentedChoice } from "../SegmentedChoice";
import { ChatButton } from "./ChatButton";
import type { ChatSettingsState } from "./chat-settings";
import type { FeedbackControl } from "./FeedbackPanel";
import { ModeSwitch } from "./ChatSettings";
import type { ReportControl } from "./ReportPanel";
import type { SourcesControl } from "./SourcesPanel";
import type { ChatOffer } from "./useChat";

// The controls of the chat in the composer (slice 13 Task 10): Stop, the offer after a turn that stopped early, and New
// conversation.

export const CHAT_NOTE = "The chat reads and proposes. Only a Confirm button writes.";

const CASE_HINT = 'To find a case or change its status, select "Change the case".';

export type ChatControl = {
  busy: boolean;
  // Absent when there is nothing to stop, to take, or to clear.
  stop?: () => void;
  offer?: ChatOffer;
  // True while the person must make the data choice first. The offer then waits.
  offerOff?: boolean;
  reset?: () => void;
  // The choice between the chat and a request on cases. Absent when no case shows. Temporary until Task 17.
  change?: ChangeControl;
  // What the next message can use. Absent when the message does not go to the chat, and no reply runs or waits.
  sources?: SourcesControl;
  // Fast or Deep, and the data choice. Absent when the message does not go to the chat.
  settings?: ChatSettingsState;
  feedback?: FeedbackControl;
  report?: ReportControl;
  // The receiver of the message, when it is not the chat, or when a tool of the chat changed the view.
  to?: string;
};

export type ChangeControl = { on: boolean; set: (on: boolean) => void };

const CHOICES = [
  { value: "ask", label: "Ask" },
  { value: "change", label: "Change the case" },
] as const;

// Temporary until Task 17: "Ask" sends to the chat. The other choice sends a case request as before the chat.
export function ChangeChoice({ on, set }: ChangeControl) {
  return <SegmentedChoice name="What the message does" choices={CHOICES} value={on ? "change" : "ask"} onChange={(value) => set(value === "change")} hint={CASE_HINT} />;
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
