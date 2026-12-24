import type { RefObject } from "react";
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

export type ChatControl = {
  busy: boolean;
  // Absent when there is nothing to stop, to take, or to clear.
  stop?: () => void;
  offer?: ChatOffer;
  // True while the person must make the data choice first. The offer then waits.
  offerOff?: boolean;
  reset?: () => void;
  // What the next message can use.
  sources?: SourcesControl;
  // Fast or Deep, and the data choice.
  settings?: ChatSettingsState;
  feedback?: FeedbackControl;
  report?: ReportControl;
};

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
