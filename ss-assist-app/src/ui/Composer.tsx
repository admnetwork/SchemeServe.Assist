import type { KeyboardEvent } from "react";

export const COMPOSER_NOTE = "Replies point to a proposal. Only its Confirm button writes.";

type ComposerProps = {
  draft: string;
  busy: boolean;
  onDraft: (text: string) => void;
  onSend: (text: string) => void;
};

// The composer. The draft comes from useLoop, so it stays when Workspace mounts the composer again.
// Enter sends. Shift+Enter adds a line. A typed reply is a message. It never confirms a proposal.
export function Composer({ draft, busy, onDraft, onSend }: ComposerProps) {
  const canSend = !busy && draft.trim() !== "";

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
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="composer__box">
        <textarea
          className="composer__input"
          aria-label="Message to Assist"
          rows={2}
          placeholder="What must happen?"
          value={draft}
          onChange={(event) => onDraft(event.target.value)}
          onKeyDown={keyDown}
        />
        <div className="composer__actions">
          <span className="spacer" />
          <button type="submit" className="primary-button primary-button--small" disabled={!canSend}>
            Send
          </button>
        </div>
      </div>
      <p className="composer__note">{COMPOSER_NOTE}</p>
    </form>
  );
}
