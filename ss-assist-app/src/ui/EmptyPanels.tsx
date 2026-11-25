import type { EnvironmentName } from "../client/environments";

// Panel content before the first message. Task 10 replaces the conversation and the composer.

export function greetingText(environment: EnvironmentName): string {
  return `You are signed in on ${environment}. Tell me what must happen to a scheme or a case. I will load what I need, work out the change and show it as a proposal.`;
}

export function Greeting({ environment }: { environment: EnvironmentName }) {
  return (
    <div className="message-bubble">
      <div className="message-bubble__speaker">Assist</div>
      <p className="message-bubble__text">{greetingText(environment)}</p>
    </div>
  );
}

// The composer is inactive until Task 10 connects it.
export function ComposerPlaceholder() {
  return (
    <div className="composer">
      <div className="composer__box">
        <textarea
          className="composer__input"
          aria-label="Message to Assist"
          rows={2}
          placeholder="What must happen?"
          disabled
        />
        <div className="composer__actions">
          <span className="spacer" />
          <button type="button" className="primary-button primary-button--small" disabled>
            Send
          </button>
        </div>
      </div>
      <p className="composer__note">Replies point to a proposal. Only its Confirm button writes.</p>
    </div>
  );
}

export function NothingRead() {
  return <p className="panel__empty">Nothing read yet.</p>;
}
