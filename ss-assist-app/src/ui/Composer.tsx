import { VERSION_TEXT } from "../domain/scheme-version";
import { OpenSavedButton } from "./OpenSavedButton";
import { useEffect, useId, useRef, type KeyboardEvent, type RefObject } from "react";
import { CHAT_NOTE, ChatControls, type ChatControl } from "./chat/ChatControls";
import { isSendOff, OFF_TEXT } from "../jobs/off";
import { ChatSettings } from "./chat/ChatSettings";
import { useFeedbackPanel } from "./chat/FeedbackPanel";
import { useReportPanel } from "./chat/ReportPanel";
import { useSourcesPanel } from "./chat/SourcesPanel";
import { useGrow } from "./useGrow";
import { MicrophoneButton, MicrophoneLine, MicrophoneOff } from "./voice/Microphone";
import type { Dictation } from "./voice/useDictation";

export const COMPOSER_NOTE = "Replies point to a proposal. Only its Confirm button writes.";

type ComposerProps = {
  // The page gives it when another part moves the focus to the message box.
  box?: RefObject<HTMLTextAreaElement>;
  draft: string;
  busy: boolean;
  onDraft: (text: string) => void;
  onSend: (text: string) => void;
  // A note that says why the composer sends nothing now, such as "Open the Saved version to make a change.".
  // With a note, Send stays off.
  note?: string;
  // The controls of the chat. Absent when the page has no chat (slice 13 Task 10).
  chat?: ChatControl;
  // The microphone. Absent when the page has no chat (slice 13 Task 25). While it is busy, the text is not complete, so Send
  // stays off.
  voice?: { dictation: Dictation; off?: string; asSpoken: boolean };
};

// The composer. The draft comes from useLoop, so it stays when Workspace mounts the composer again.
// Enter sends. Shift+Enter adds a line. A typed reply is a message. It never confirms a proposal.
export function Composer({ box, draft, busy, onDraft, onSend, note, chat, voice }: ComposerProps) {
  const own = useRef<HTMLTextAreaElement>(null);
  const input = box ?? own;
  useGrow(input, draft);
  const sendButton = useRef<HTMLButtonElement>(null);
  const noteId = useId();
  const sources = useSourcesPanel(chat?.sources, input);
  const feedback = useFeedbackPanel(chat?.feedback, input);
  const report = useReportPanel(chat?.report, input);
  const footNote = chat ? CHAT_NOTE : COMPOSER_NOTE;
  // The note below the box. The microphone uses its place while it has something to say.
  const line = (text = footNote) => (voice ? <MicrophoneLine dictation={voice.dictation} asSpoken={voice.asSpoken} input={input} note={text} /> : <p className="composer__note">{text}</p>);
  const canSend = !isSendOff({ composerBusy: busy, reason: note, voiceBusy: voice?.dictation.busy === true, text: draft });

  // A click on Send starts the turn and turns Send off. The focus goes back to the message box, and not to nowhere.
  const chatBusy = chat?.busy === true;
  useEffect(() => {
    if (chatBusy && document.activeElement === sendButton.current) input.current?.focus();
  }, [chatBusy]);

  // Before the data choice, Send and the microphone are off for the same reason. One line in view says it for both.
  const isBothOff = note === OFF_TEXT.chatData && voice?.dictation.supported === true && voice.off === OFF_TEXT.microphoneData;

  const microphone = voice && <MicrophoneButton {...voice} input={input} />;

  function submit() {
    if (canSend) onSend(draft);
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // keyCode 229 marks a key event that an input method handles. Some browsers do not set isComposing.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    event.preventDefault();
    submit();
  }

  return (
    <form
      className={voice?.dictation.phase === "on" ? "composer composer--recording" : "composer"}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="composer__box">
        <textarea
          ref={input}
          className="composer__input"
          aria-label="Message to Assist"
          aria-describedby={chat && note !== undefined ? noteId : undefined}
          rows={2}
          placeholder="What must happen?"
          value={draft}
          onChange={(event) => onDraft(event.target.value)}
          onKeyDown={keyDown}
        />
        <div className="composer__actions">
          {chat ? (
            <ChatControls chat={chat} composerBusy={busy} input={input} microphone={microphone} />
          ) : (
            <>
              {microphone}
              <span className="spacer" />
            </>
          )}
          <button ref={sendButton} type="submit" className="primary-button primary-button--small" disabled={!canSend}>
            Send
          </button>
        </div>
      </div>
      {/* The status element stays in the page, so a screen reader announces each new note. */}
      <p id={noteId} className={note === undefined ? "visually-hidden" : "composer__note composer__note--strong"} role="status">
        {isBothOff ? OFF_TEXT.chatAndMicrophoneData : (note ?? "")}
      </p>
      {voice && <MicrophoneOff dictation={voice.dictation} off={voice.off} isHidden={isBothOff} />}
      {note === VERSION_TEXT.openSaved && <OpenSavedButton />}
      {feedback.panel}
      {report.panel}
      {sources.panel}
      {chat?.settings ? (
        <ChatSettings settings={chat.settings} busy={chat.busy} line={line} sources={sources.button} feedback={feedback.button} report={report.button} input={input} />
      ) : (
        <div className="composer__foot">
          {line()}
          {sources.button}
          {feedback.button}
          {report.button}
        </div>
      )}
    </form>
  );
}
