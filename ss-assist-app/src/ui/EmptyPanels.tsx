import type { EnvironmentName } from "../client/environments";

// Panel content before the first message.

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

export function NothingRead() {
  return <p className="panel__empty">Nothing read yet.</p>;
}
