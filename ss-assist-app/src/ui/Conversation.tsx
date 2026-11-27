import type { EnvironmentName } from "../client/environments";
import { Greeting } from "./EmptyPanels";
import { MethodBadge } from "./parts/MethodBadge";
import { changeCount } from "./plain-change";
import type { Message, SessionProposal } from "./useLoop";

type ConversationProps = {
  environment: EnvironmentName;
  messages: Message[];
  proposals: SessionProposal[];
  // The id of the proposal that the proposal panel shows.
  selected?: string;
  onSelect: (id: string) => void;
};

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

// The messages of this session. An Assist reply links to its proposal.
export function Conversation({ environment, messages, proposals, selected, onSelect }: ConversationProps) {
  return (
    <ol className="messages" role="log" aria-live="polite" aria-label="Messages">
      <li>
        <Greeting environment={environment} />
      </li>
      {messages.map((message) => {
        const linked = message.proposalId ? proposals.find((item) => item.proposal.id === message.proposalId) : undefined;
        return (
          <li key={message.id} className={message.speaker === "you" ? "message-bubble message-bubble--you" : "message-bubble"}>
            <div className="message-bubble__speaker">{message.speaker === "you" ? "You" : "Assist"}</div>
            <p className="message-bubble__text">{message.text}</p>
            {message.quote !== undefined && (
              <blockquote className="message-bubble__model-words" aria-label="The model's words">
                {message.quote}
              </blockquote>
            )}
            {/* A reply to a request that a model read shows the model badge, as in artboard C08. */}
            {message.method && <MethodBadge method={message.method} />}
            {linked && (
              <button
                type="button"
                className="proposal-link"
                aria-current={linked.proposal.id === selected ? "true" : undefined}
                onClick={() => onSelect(linked.proposal.id)}
              >
                Proposal {linked.number}: {plural(linked.plain ? changeCount(linked.plain.change) : linked.proposal.change.steps.length, "change")}
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}
